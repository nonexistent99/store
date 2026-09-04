import { randomUUID } from "crypto";

import { NextRequest, NextResponse } from "next/server";

import { isAdminRequest } from "@/lib/auth";
import { syncOrderPayment } from "@/lib/payments";
import { claimCheckoutId, findOrderByCheckoutId, getOrders, getProducts, saveOrder } from "@/lib/storage";
import { createSunizeCharge, getSunizeCredentials } from "@/lib/sunize";
import type { CartItem, Order } from "@/lib/types";

function withoutCustomerToken(order: Order) {
  const { customerToken: _customerToken, buyer, ...safeOrder } = order;
  // CPF não volta para o browser após a criação do lead.
  const { taxId: _taxId, ...safeBuyer } = buyer;
  return { ...safeOrder, buyer: safeBuyer };
}

function text(value: unknown, max: number) { return typeof value === "string" ? value.trim().slice(0, max) : ""; }
function digits(value: string) { return value.replace(/\D/g, ""); }
function isCpfOrCnpj(value: string) {
  if (!/^\d{11}$|^\d{14}$/.test(value) || /^(\d)\1+$/.test(value)) return false;
  const checkDigit = (base: string, factors: number[]) => {
    const sum = factors.reduce((total, factor, index) => total + Number(base[index]) * factor, 0);
    const remainder = sum % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };
  if (value.length === 11) {
    const first = checkDigit(value.slice(0, 9), [10, 9, 8, 7, 6, 5, 4, 3, 2]);
    const second = checkDigit(value.slice(0, 9) + first, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
    return value.endsWith(`${first}${second}`);
  }
  const first = checkDigit(value.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const second = checkDigit(value.slice(0, 12) + first, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return value.endsWith(`${first}${second}`);
}

function customerOwns(order: Order, customerToken: string) { return order.customerToken === customerToken; }

export async function GET(request: NextRequest) {
  const orders = await getOrders();
  if (request.nextUrl.searchParams.get("scope") === "admin" && isAdminRequest(request)) {
    return NextResponse.json({ orders: orders.map(withoutCustomerToken) });
  }
  const customerToken = request.nextUrl.searchParams.get("customerToken");
  if (!customerToken || customerToken.length < 16) return NextResponse.json({ error: "Identificação de pedidos ausente." }, { status: 401 });

  const mine = orders.filter((order) => customerOwns(order, customerToken));
  const synced = await Promise.all(mine.filter((order) => order.status === "PAYMENT_PENDING" || order.status === "PIX_GENERATED").slice(0, 8).map(syncOrderPayment));
  const replacements = new Map(synced.map((order) => [order.id, order]));
  return NextResponse.json({ orders: mine.map((order) => withoutCustomerToken(replacements.get(order.id) || order)) });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const buyer = body?.buyer || {};
    const requestedItems = body?.items as CartItem[] | undefined;
    const customerToken = text(body?.customerToken, 128);
    const checkoutId = text(body?.checkoutId, 100);
    const name = text(buyer.name, 100);
    const instagram = text(buyer.instagram, 30);
    const phone = text(buyer.phone, 32);
    const email = text(buyer.email, 160).toLowerCase();
    const taxId = digits(text(buyer.taxId, 20));

    if (!checkoutId || !/^[a-zA-Z0-9_-]{16,100}$/.test(checkoutId) || !customerToken || customerToken.length < 16 ||
      name.length < 2 || !/^\S+@\S+\.\S+$/.test(email) || !isCpfOrCnpj(taxId) || !/^\+?[\d\s().-]{8,32}$/.test(phone) ||
      (instagram && !/^@?[a-zA-Z0-9._]{1,30}$/.test(instagram)) || !Array.isArray(requestedItems) || !requestedItems.length || requestedItems.length > 20) {
      return NextResponse.json({ error: "Informe nome, Instagram, telefone, e-mail e CPF/CNPJ válidos para gerar o PIX." }, { status: 400 });
    }

    const existing = await findOrderByCheckoutId(checkoutId);
    if (existing) {
      if (!customerOwns(existing, customerToken)) return NextResponse.json({ error: "Não foi possível reutilizar este checkout." }, { status: 409 });
      if (existing.payment?.pix) return NextResponse.json({ order: withoutCustomerToken(existing), reused: true });
      return NextResponse.json({ error: "A tentativa anterior não gerou um PIX. Tente novamente." }, { status: 409 });
    }

    const products = await getProducts();
    const quantities = new Map<string, number>();
    for (const item of requestedItems) {
      if (!item || typeof item.productId !== "string" || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 20) {
        return NextResponse.json({ error: "Itens da bolsa inválidos." }, { status: 400 });
      }
      quantities.set(item.productId, (quantities.get(item.productId) || 0) + item.quantity);
    }
    const items = Array.from(quantities.entries()).map(([productId, quantity]) => {
      const product = products.find((candidate) => candidate.id === productId && candidate.active);
      return product ? { productId, name: product.name, price: product.price, quantity } : null;
    });
    if (items.some((item) => !item)) return NextResponse.json({ error: "Um dos produtos não está mais disponível." }, { status: 409 });
    const orderItems = items.filter((item): item is NonNullable<typeof item> => item !== null);
    const total = orderItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
    if (total < 1) return NextResponse.json({ error: "O valor do pedido precisa ser maior que zero." }, { status: 400 });

    const now = new Date().toISOString();
    const order: Order = {
      id: `ORD-${randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase()}`,
      checkoutId,
      customerToken,
      buyer: { name, instagram: instagram ? `@${instagram.replace(/^@+/, "").toLowerCase()}` : "", phone, email, taxId },
      items: orderItems,
      total,
      status: "CHECKOUT_STARTED",
      paymentStatus: "CREATED",
      source: text(body?.source, 120) || "storefront",
      utm: {
        source: text(body?.utm?.source, 120) || undefined,
        medium: text(body?.utm?.medium, 120) || undefined,
        campaign: text(body?.utm?.campaign, 120) || undefined,
      },
      marketingConsent: body?.marketingConsent === true,
      ...(body?.marketingConsent === true ? { consentedAt: now } : {}),
      createdAt: now,
      updatedAt: now,
    };

    // O lead é gravado antes de qualquer chamada ao gateway.
    const claimed = await claimCheckoutId(checkoutId, order.id);
    if (!claimed) {
      const concurrent = await findOrderByCheckoutId(checkoutId);
      if (concurrent?.payment?.pix && customerOwns(concurrent, customerToken)) return NextResponse.json({ order: withoutCustomerToken(concurrent), reused: true });
      return NextResponse.json({ error: "Checkout em processamento. Atualize a página em instantes." }, { status: 409 });
    }
    await saveOrder(order, true);

    const credentials = getSunizeCredentials();
    if (!credentials) {
      const failed = { ...order, status: "ERROR" as const, lastError: "Credenciais Sunize ausentes", updatedAt: new Date().toISOString() };
      await saveOrder(failed);
      return NextResponse.json({ error: "Pagamento PIX ainda não está configurado." }, { status: 503 });
    }

    try {
      const forwardedIp = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
      const ip = request.headers.get("x-nf-client-connection-ip")?.trim() || forwardedIp || "127.0.0.1";
      const charge = await createSunizeCharge({
        credentials,
        externalId: order.id,
        amountCents: total,
        ip,
        customer: { name, taxId, email, phone },
        items: orderItems.map((item) => ({ id: item.productId, title: item.name, description: `Acesso digital ${item.name}`, priceCents: item.price, quantity: item.quantity })),
        tracking: order.utm,
      });
      const updated: Order = {
        ...order,
        status: "PIX_GENERATED",
        paymentStatus: charge.status,
        payment: { provider: "sunize", sunizeTransactionId: charge.transactionId, status: charge.status, pix: { copyAndPaste: charge.copyAndPaste, qrCodeImageBase64: charge.qrCodeImageBase64 } },
        gatewayCreatedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await saveOrder(updated);
      return NextResponse.json({ order: withoutCustomerToken(updated) }, { status: 201 });
    } catch (error) {
      const failed = { ...order, status: "ERROR" as const, lastError: error instanceof Error ? error.message : "Sunize charge failed", updatedAt: new Date().toISOString() };
      await saveOrder(failed);
      return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível gerar o PIX." }, { status: 502 });
    }
  } catch {
    return NextResponse.json({ error: "Não foi possível iniciar o checkout." }, { status: 400 });
  }
}
