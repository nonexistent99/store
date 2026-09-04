import { createHash, timingSafeEqual } from "crypto";
import QRCode from "qrcode";

import { notifyNewOrder } from "@/lib/notifications";
import { isPaid } from "@/lib/order-status";
import { getOrders, getSettings, saveOrder } from "@/lib/storage";
import type { CheckoutStatus, Order } from "@/lib/types";

export const SUNIZE_BASE_URL = (process.env.SUNIZE_API_URL || "https://api.sunize.com.br/v2").replace(/\/$/, "");

type SunizeCredentials = { apiKey: string; apiSecret: string };
type SunizePix = { payload?: string | null };
type SunizeTransaction = {
  id?: string;
  external_id?: string;
  status?: string;
  amount?: number;
  pix?: SunizePix | null;
  hasError?: boolean;
  message?: string;
  error?: string;
};

export type SunizeChargeResult = {
  transactionId: string;
  status: string;
  copyAndPaste: string;
  qrCodeImageBase64: string;
};

function digits(value: string) { return value.replace(/\D/g, ""); }

function normalizePhone(value: string) {
  const clean = digits(value);
  if (clean.startsWith("55") && (clean.length === 12 || clean.length === 13)) return `+${clean}`;
  if (clean.length === 10 || clean.length === 11) return `+55${clean}`;
  return `+${clean}`;
}

export function getSunizeCredentials(): SunizeCredentials | null {
  const apiKey = (process.env.SUNIZE_API_KEY || "").trim();
  const apiSecret = (process.env.SUNIZE_API_SECRET || "").trim();
  return apiKey && apiSecret ? { apiKey, apiSecret } : null;
}

function publicApiError(status: number) {
  if (status === 400) return "Os dados do pagamento foram recusados. Revise seus dados e tente novamente.";
  if (status === 401 || status === 403) return "O pagamento está temporariamente indisponível. Tente novamente mais tarde.";
  if (status === 429) return "Muitas tentativas de pagamento. Aguarde alguns instantes e tente de novo.";
  return "Não foi possível gerar o PIX agora. Tente novamente em alguns minutos.";
}

async function sunizeRequest<T>(path: string, credentials: SunizeCredentials, init?: RequestInit): Promise<T> {
  const response = await fetch(`${SUNIZE_BASE_URL}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "x-api-key": credentials.apiKey,
      "x-api-secret": credentials.apiSecret,
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });
  let payload: unknown = null;
  try { payload = await response.json(); } catch { /* do not expose provider internals */ }
  if (!response.ok) {
    const providerMessage = (payload as SunizeTransaction | null)?.message || (payload as SunizeTransaction | null)?.error;
    console.error("Sunize API request failed", { path, status: response.status, message: providerMessage });
    throw new Error(publicApiError(response.status));
  }
  return payload as T;
}

export async function createSunizeCharge(options: {
  credentials: SunizeCredentials;
  externalId: string;
  amountCents: number;
  ip: string;
  customer: { name: string; taxId: string; email: string; phone: string };
  items: Array<{ id: string; title: string; description: string; priceCents: number; quantity: number }>;
  tracking?: { source?: string; medium?: string; campaign?: string };
}): Promise<SunizeChargeResult> {
  const taxId = digits(options.customer.taxId);
  const payload = {
    external_id: options.externalId,
    amount: options.amountCents / 100,
    payment_method: "PIX",
    items: options.items.map((item) => ({
      id: item.id,
      title: item.title,
      description: item.description,
      price: item.priceCents / 100,
      quantity: item.quantity,
      is_physical: false,
    })),
    ip: options.ip,
    customer: {
      name: options.customer.name,
      email: options.customer.email,
      phone: normalizePhone(options.customer.phone),
      document_type: taxId.length === 14 ? "CNPJ" : "CPF",
      document: taxId,
    },
    tracking: {
      ...(options.tracking?.source ? { utm_source: options.tracking.source } : {}),
      ...(options.tracking?.medium ? { utm_medium: options.tracking.medium } : {}),
      ...(options.tracking?.campaign ? { utm_campaign: options.tracking.campaign } : {}),
    },
  };
  const transaction = await sunizeRequest<SunizeTransaction>("/transactions", options.credentials, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  const copyAndPaste = transaction.pix?.payload?.trim();
  if (!transaction.id || !copyAndPaste) {
    console.error("Sunize API returned incomplete transaction", { hasId: Boolean(transaction.id), hasPix: Boolean(copyAndPaste) });
    throw new Error("A Sunize não devolveu um PIX válido. Tente novamente.");
  }
  const dataUrl = await QRCode.toDataURL(copyAndPaste, { errorCorrectionLevel: "M", margin: 1, width: 448 });
  return {
    transactionId: transaction.id,
    status: (transaction.status || "PENDING").toUpperCase(),
    copyAndPaste,
    qrCodeImageBase64: dataUrl.replace(/^data:image\/png;base64,/, ""),
  };
}

export async function getSunizePaymentStatus(credentials: SunizeCredentials, transactionId: string) {
  const transaction = await sunizeRequest<SunizeTransaction>(`/transactions/${encodeURIComponent(transactionId)}`, credentials);
  return (transaction.status || "").toUpperCase();
}

export function mapSunizeStatus(status: string): CheckoutStatus | null {
  switch (status.toUpperCase()) {
    case "AUTHORIZED": return "PAID";
    case "PENDING": return "PAYMENT_PENDING";
    case "FAILED": return "ERROR";
    case "CHARGEBACK": case "REFUNDED": case "IN_DISPUTE": return "CANCELLED";
    default: return null;
  }
}

export async function applySunizePaymentStatus(order: Order, sunizeStatus: string, occurredAt?: string) {
  if (!order.payment?.sunizeTransactionId) return order;
  const normalizedStatus = sunizeStatus.toUpperCase();
  const mapped = mapSunizeStatus(normalizedStatus);
  if (!mapped || (isPaid(order) && mapped !== "PAID") || (order.status === mapped && order.paymentStatus === normalizedStatus)) return order;
  const now = new Date().toISOString();
  const next: Order = {
    ...order,
    status: mapped,
    paymentStatus: normalizedStatus,
    payment: { ...order.payment, status: normalizedStatus },
    ...(mapped === "PAID" ? { paidAt: occurredAt || now } : {}),
    updatedAt: now,
  };
  await saveOrder(next);
  if (!isPaid(order) && mapped === "PAID") await notifyNewOrder(next, await getSettings());
  return next;
}

export async function syncOrderWithSunize(order: Order) {
  if (isPaid(order) || !order.payment?.sunizeTransactionId) return order;
  const credentials = getSunizeCredentials();
  if (!credentials) return order;
  try {
    const status = await getSunizePaymentStatus(credentials, order.payment.sunizeTransactionId);
    return status ? applySunizePaymentStatus(order, status) : order;
  } catch { return order; }
}

export function verifySunizeWebhookSecret(receivedSecret: string | null) {
  const expectedSecret = (process.env.SUNIZE_API_SECRET || "").trim();
  if (!expectedSecret || !receivedSecret) return false;
  const expected = Buffer.from(expectedSecret);
  const received = Buffer.from(receivedSecret);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

export function sunizeWebhookEventId(rawBody: string) {
  return `sunize_${createHash("sha256").update(rawBody).digest("hex")}`;
}

export async function findOrderBySunizeReference(transactionId: string, externalId?: string) {
  return (await getOrders()).find((order) =>
    order.payment?.sunizeTransactionId === transactionId || (externalId && order.id === externalId)
  ) || null;
}
