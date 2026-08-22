import { NextRequest, NextResponse } from "next/server";

import { syncOrderWithMarcha } from "@/lib/marcha";
import { getOrder } from "@/lib/storage";
import type { Order } from "@/lib/types";

function withoutCustomerToken(order: Order) {
  const { customerToken: _customerToken, buyer, ...safeOrder } = order;
  const { taxId: _taxId, ...safeBuyer } = buyer;
  return { ...safeOrder, buyer: safeBuyer };
}

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const customerToken = request.nextUrl.searchParams.get("customerToken");
  if (!customerToken || customerToken.length < 16) {
    return NextResponse.json({ error: "Identificação de pedidos ausente." }, { status: 401 });
  }

  const order = await getOrder(params.id);
  if (!order || order.customerToken !== customerToken) {
    return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
  }

  const synced = await syncOrderWithMarcha(order);
  return NextResponse.json({ order: withoutCustomerToken(synced) });
}
