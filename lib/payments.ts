import { syncOrderWithMarcha } from "@/lib/marcha";
import { syncOrderWithSunize } from "@/lib/sunize";
import type { Order } from "@/lib/types";

/** New payments use Sunize; Marcha remains readable for legacy pending orders. */
export async function syncOrderPayment(order: Order) {
  if (order.payment?.provider === "sunize") return syncOrderWithSunize(order);
  if (order.payment?.provider === "marcha") return syncOrderWithMarcha(order);
  return order;
}
