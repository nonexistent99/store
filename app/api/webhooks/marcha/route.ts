import { NextRequest, NextResponse } from "next/server";

import { applyPaymentStatus, findOrderByMarchaUuid, verifyMarchaSignature } from "@/lib/marcha";
import { saveOrder } from "@/lib/storage";

/** Recebe somente webhooks globais da Marcha, autenticados por HMAC-SHA256. */
export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  if (!verifyMarchaSignature(rawBody, request.headers.get("x-webhook-signature"))) {
    console.warn("Rejected Marcha webhook with invalid signature");
    return NextResponse.json({ error: "Assinatura inválida." }, { status: 401 });
  }

  let payload: any;
  try { payload = JSON.parse(rawBody); } catch { return NextResponse.json({ error: "Payload inválido." }, { status: 400 }); }

  const eventId = request.headers.get("x-webhook-event-id");
  const orderUuid = payload?.data?.order?.uuid;
  const status = payload?.data?.order?.status || payload?.data?.transaction?.status;
  if (!eventId || typeof orderUuid !== "string" || !orderUuid) {
    return NextResponse.json({ error: "Webhook sem identificador obrigatório." }, { status: 400 });
  }

  const order = await findOrderByMarchaUuid(orderUuid);
  // A Marcha pode enviar eventos de pedidos que não pertencem a esta loja.
  if (!order) return NextResponse.json({ received: true });
  if (order.processedWebhookEventIds?.includes(eventId)) return NextResponse.json({ received: true, duplicate: true });

  const marked = {
    ...order,
    processedWebhookEventIds: [...(order.processedWebhookEventIds || []), eventId].slice(-50),
    updatedAt: new Date().toISOString(),
  };
  if (typeof status === "string" && status) {
    await applyPaymentStatus(marked, status, typeof payload?.occurred_at === "string" ? payload.occurred_at : undefined);
  } else {
    // Mantém o evento para deduplicação mesmo se a Marcha adicionar evento novo.
    await saveOrder(marked);
  }
  return NextResponse.json({ received: true });
}
