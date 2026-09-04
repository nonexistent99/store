import { NextRequest, NextResponse } from "next/server";

import { applySunizePaymentStatus, findOrderBySunizeReference, sunizeWebhookEventId, verifySunizeWebhookSecret } from "@/lib/sunize";
import { saveOrder } from "@/lib/storage";

/** Receives Sunize v2 transaction status changes and validates x-api-secret. */
export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  if (!verifySunizeWebhookSecret(request.headers.get("x-api-secret"))) {
    console.warn("Rejected Sunize webhook with invalid secret");
    return NextResponse.json({ error: "Credencial inválida." }, { status: 401 });
  }

  let payload: unknown;
  try { payload = JSON.parse(rawBody); } catch { return NextResponse.json({ error: "Payload inválido." }, { status: 400 }); }
  const event = payload as { id?: unknown; external_id?: unknown; status?: unknown };
  const transactionId = typeof event.id === "string" ? event.id : "";
  const externalId = typeof event.external_id === "string" ? event.external_id : undefined;
  const status = typeof event.status === "string" ? event.status : "";
  if (!transactionId || !status) return NextResponse.json({ error: "Webhook sem identificador obrigatório." }, { status: 400 });

  const order = await findOrderBySunizeReference(transactionId, externalId);
  if (!order) return NextResponse.json({ received: true });
  const eventId = sunizeWebhookEventId(rawBody);
  if (order.processedWebhookEventIds?.includes(eventId)) return NextResponse.json({ received: true, duplicate: true });

  const marked = {
    ...order,
    processedWebhookEventIds: [...(order.processedWebhookEventIds || []), eventId].slice(-50),
    updatedAt: new Date().toISOString(),
  };
  const updated = await applySunizePaymentStatus(marked, status);
  if (updated === marked) await saveOrder(marked);
  return NextResponse.json({ received: true });
}
