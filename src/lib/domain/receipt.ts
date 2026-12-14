import type { OrderDeliveryType, OrderStatus } from "@/types/database";

export type ReceiptType = "kitchen" | "delivery";

export function parseReceiptType(raw?: string | null): ReceiptType {
  return raw === "kitchen" ? "kitchen" : "delivery";
}

export function parseReceiptItemIds(raw?: string | null): string[] {
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(",")
        .map((id) => id.trim())
        .filter((id) => id.length > 0)
    )
  );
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
  autoPrint = true,
  itemIds?: string[]
): string {
  const params = new URLSearchParams({ type });
  if (autoPrint) {
    params.set("autoprint", "1");
  }
  if (itemIds && itemIds.length > 0) {
    params.set("itemIds", itemIds.join(","));
  }
  return `/admin/pedidos/${orderId}/cupom?${params.toString()}`;
}
