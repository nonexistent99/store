import { createHash } from "crypto";

import { NextRequest, NextResponse } from "next/server";

import { isPaid } from "@/lib/order-status";
import { getOrder } from "@/lib/storage";

function sha256(value?: string) {
  return value ? createHash("sha256").update(value.trim().toLowerCase()).digest("hex") : undefined;
}

export async function POST(request: NextRequest) {
  const accessToken = process.env.META_CAPI_ACCESS_TOKEN?.trim();
  const pixelId = (process.env.META_PIXEL_ID || process.env.NEXT_PUBLIC_META_PIXEL_ID)?.trim();
  const apiVersion = process.env.META_GRAPH_API_VERSION?.trim();

  if (!accessToken || !pixelId || !apiVersion) {
    return NextResponse.json({ skipped: true, reason: "Meta CAPI não configurada." }, { status: 202 });
  }

  try {
    const body = await request.json();
    const orderId = typeof body?.orderId === "string" ? body.orderId.slice(0, 80) : "";
    const customerToken = typeof body?.customerToken === "string" ? body.customerToken.slice(0, 128) : "";
    const eventId = typeof body?.eventId === "string" ? body.eventId.slice(0, 120) : "";
    const order = orderId ? await getOrder(orderId) : null;

    if (!order || order.customerToken !== customerToken) return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
    if (!isPaid(order)) return NextResponse.json({ error: "Pagamento ainda não confirmado." }, { status: 409 });
    if (!eventId || eventId !== `purchase_${order.id}`) return NextResponse.json({ error: "Identificador de evento inválido." }, { status: 400 });

    const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const eventSourceUrl = request.headers.get("origin") || request.nextUrl.origin;
    const response = await fetch(`https://graph.facebook.com/${encodeURIComponent(apiVersion)}/${encodeURIComponent(pixelId)}/events?access_token=${encodeURIComponent(accessToken)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        data: [{
          event_name: "Purchase",
          event_time: Math.floor(Date.now() / 1000),
          event_id: eventId,
          action_source: "website",
          event_source_url: eventSourceUrl,
          user_data: {
            em: order.buyer.email ? [sha256(order.buyer.email)] : undefined,
            ph: order.buyer.phone ? [sha256(order.buyer.phone.replace(/\D/g, ""))] : undefined,
            client_ip_address: forwarded || undefined,
            client_user_agent: request.headers.get("user-agent") || undefined,
          },
          custom_data: {
            order_id: order.id,
            content_ids: order.items.map((item) => item.productId),
            content_name: order.items.map((item) => item.name).join(", "),
            contents: order.items.map((item) => ({ id: item.productId, quantity: item.quantity, item_price: item.price / 100 })),
            value: order.total / 100,
            currency: "BRL",
          },
        }],
      }),
      cache: "no-store",
    });

    if (!response.ok) {
      console.error("Meta CAPI request failed", { status: response.status, orderId: order.id });
      return NextResponse.json({ error: "Evento não aceito pela Meta." }, { status: 502 });
    }
    return NextResponse.json({ sent: true });
  } catch {
    return NextResponse.json({ error: "Não foi possível enviar o evento." }, { status: 400 });
  }
}
