import type { OrderDeliveryType, OrderStatus } from "@/types/database";

export type ReceiptType = "kitchen" | "delivery";

export function parseReceiptType(raw?: string | null): ReceiptType {
  return raw === "kitchen" ? "kitchen" : "delivery";
}

export function getAutoPrintReceiptTypeForTransition(
  nextStatus: OrderStatus,
  deliveryType: OrderDeliveryType
): ReceiptType | null {
  if (nextStatus === "PREPARING") {
    return "kitchen";
  }
  if (nextStatus === "DISPATCHED") {
    return "delivery";
  }
  if (nextStatus === "CONCLUDED" && deliveryType !== "DELIVERY") {
    return "delivery";
  }
  return null;
}

export function buildReceiptUrl(
  orderId: string,
  type: ReceiptType,
  autoPrint = true
): string {
  const params = new URLSearchParams({ type });
  if (autoPrint) {
    params.set("autoprint", "1");
  }
  return `/admin/pedidos/${orderId}/cupom?${params.toString()}`;
}
