import { createHmac, timingSafeEqual } from "crypto";

import { notifyNewOrder } from "@/lib/notifications";
import { getOrders, getSettings, saveOrder } from "@/lib/storage";
import type { CheckoutStatus, Order } from "@/lib/types";

export const MARCHA_BASE_URL = (process.env.MARCHA_API_URL || "https://api.somosmarcha.com/api/v1").replace(/\/$/, "");

type MarchaPix = { copy_and_paste?: string | null; qr_code_image_base64?: string | null };
type MarchaCreateData = { uuid: string; status?: string; pix?: MarchaPix | null };
type MarchaEnvelope<T> = { message?: string; data?: T };

export type MarchaChargeResult = { uuid: string; status: string; copyAndPaste: string; qrCodeImageBase64: string | null };

function digits(value: string) { return value.replace(/\D/g, ""); }

export function getMarchaApiKey() { return (process.env.MARCHA_API_KEY || "").trim(); }

function publicApiError(status: number) {
  if (status === 400) return "Os dados do pagamento foram recusados. Revise seus dados e tente novamente.";
  if (status === 401 || status === 403) return "O pagamento está temporariamente indisponível. Tente novamente mais tarde.";
  if (status === 429) return "Muitas tentativas de pagamento. Aguarde alguns instantes e tente de novo.";
  return "Não foi possível gerar o PIX agora. Tente novamente em alguns minutos.";
}

async function marchaRequest<T>(path: string, apiKey: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${MARCHA_BASE_URL}${path}`, {
    ...init,
    headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: `Bearer ${apiKey}`, ...(init?.headers || {}) },
    cache: "no-store",
  });
  let payload: unknown = null;
  try { payload = await response.json(); } catch { /* do not expose provider internals */ }
  if (!response.ok) {
    console.error("Marcha API request failed", { path, status: response.status, message: (payload as MarchaEnvelope<unknown> | null)?.message });
    throw new Error(publicApiError(response.status));
  }
  return payload as T;
}

/** Payload estritamente baseado em POST /sellers/orders/ da documentação oficial. */
export async function createMarchaCharge(options: {
  apiKey: string;
  amountCents: number;
  customer: { name: string; taxId: string; email: string; phone?: string };
}): Promise<MarchaChargeResult> {
  const taxId = digits(options.customer.taxId);
  const payload = {
    customer: {
      name: options.customer.name,
      tax_id: taxId,
      tax_id_type: taxId.length === 14 ? "CNPJ" : "CPF",
      email: options.customer.email,
      ...(options.customer.phone ? { phone: digits(options.customer.phone) } : {}),
    },
    // Cobrança avulsa: os produtos da loja não têm UUIDs da Marcha.
    payment: { gross_amount: options.amountCents },
  };
  const response = await marchaRequest<MarchaEnvelope<MarchaCreateData>>("/sellers/orders/", options.apiKey, { method: "POST", body: JSON.stringify(payload) });
  const data = response.data;
  if (!data?.uuid || !data.pix?.copy_and_paste?.trim()) {
    console.error("Marcha API returned incomplete order", { hasUuid: Boolean(data?.uuid), hasPix: Boolean(data?.pix?.copy_and_paste) });
    throw new Error("A Marcha não devolveu um PIX válido. Tente novamente.");
  }
  return { uuid: data.uuid, status: data.status || "PENDING", copyAndPaste: data.pix.copy_and_paste.trim(), qrCodeImageBase64: data.pix.qr_code_image_base64 || null };
}

export async function getMarchaPaymentStatus(apiKey: string, uuid: string) {
  const response = await marchaRequest<MarchaEnvelope<{ payment?: { status?: string }; status?: string }>>(`/sellers/orders/${encodeURIComponent(uuid)}/`, apiKey);
  return (response.data?.payment?.status || response.data?.status || "").toUpperCase();
}

export function mapMarchaStatus(status: string): CheckoutStatus | null {
  switch (status.toUpperCase()) {
    case "PAID": case "APPROVED": return "PAID";
    case "EXPIRED": return "EXPIRED";
    case "CANCELED": case "CANCELLED": case "REFUSED": case "REFUNDED": case "CHARGEBACK": return "CANCELLED";
    case "PENDING": case "PROCESSING": return "PAYMENT_PENDING";
    default: return null;
  }
}

export function isPaid(order: Order) {
  return order.status === "PAID" || order.status === "confirmed" || order.status === "processing" || order.status === "completed";
}

export async function applyPaymentStatus(order: Order, marchaStatus: string, occurredAt?: string) {
  if (!order.payment?.marchaUuid) return order;
  const mapped = mapMarchaStatus(marchaStatus);
  if (!mapped || (isPaid(order) && mapped !== "PAID") || (order.status === mapped && order.paymentStatus === marchaStatus)) return order;
  const now = new Date().toISOString();
  const next: Order = {
    ...order,
    status: mapped,
    paymentStatus: marchaStatus,
    payment: { ...order.payment, status: marchaStatus },
    ...(mapped === "PAID" ? { paidAt: occurredAt || now } : {}),
    updatedAt: now,
  };
  await saveOrder(next);
  if (!isPaid(order) && mapped === "PAID") await notifyNewOrder(next, await getSettings());
  return next;
}

export async function syncOrderWithMarcha(order: Order) {
  if (isPaid(order) || !order.payment?.marchaUuid) return order;
  const apiKey = getMarchaApiKey();
  if (!apiKey) return order;
  try {
    const status = await getMarchaPaymentStatus(apiKey, order.payment.marchaUuid);
    return status ? applyPaymentStatus(order, status) : order;
  } catch { return order; }
}

export function verifyMarchaSignature(rawBody: string, signature: string | null) {
  const secret = (process.env.MARCHA_WEBHOOK_SECRET || "").trim();
  if (!secret || !signature) return false;
  const expected = `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
  const left = Buffer.from(expected);
  const right = Buffer.from(signature);
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function findOrderByMarchaUuid(uuid: string) {
  return (await getOrders()).find((order) => order.payment?.marchaUuid === uuid) || null;
}
