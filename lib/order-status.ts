import type { Order } from "@/lib/types";

export function isPaid(order: Order) {
  return order.status === "PAID" || order.status === "confirmed" || order.status === "processing" || order.status === "completed";
}
