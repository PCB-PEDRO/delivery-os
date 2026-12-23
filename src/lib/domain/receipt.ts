import type { OrderDeliveryType, OrderStatus } from "@/types/database";

export type ReceiptType = "kitchen" | "delivery";
export type ReceiptMode = "normal" | "addition" | "edit";

export function parseReceiptType(raw?: string | null): ReceiptType {
  return raw === "kitchen" ? "kitchen" : "delivery";
}

export function parseReceiptMode(
  raw?: string | null,
  hasItemIds = false
): ReceiptMode {
  if (raw === "edit") return "edit";
  if (raw === "addition") return "addition";
  return hasItemIds ? "addition" : "normal";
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

/**
 * Clean thermal printing triggers:
 * - PREPARING (accepted) -> prints Kitchen slip + Customer/Delivery slip in sequence
 * - DISPATCHED / READY / CONCLUDED / CANCELLED / PENDING -> NEVER auto-prints
 */
export function getAutoPrintReceiptTypesForTransition(
  nextStatus: OrderStatus,
  _deliveryType?: OrderDeliveryType
): ReceiptType[] {
  void _deliveryType;
  if (nextStatus === "PREPARING") {
    return ["kitchen", "delivery"];
  }
  return [];
}

/**
 * Compatibility helper returning the first auto-print receipt type for a transition.
 */
export function getAutoPrintReceiptTypeForTransition(
  nextStatus: OrderStatus,
  deliveryType?: OrderDeliveryType
): ReceiptType | null {
  return getAutoPrintReceiptTypesForTransition(nextStatus, deliveryType)[0] ?? null;
}

export function formatReceiptPaymentMethod(method: string): string {
  if (method === "PIX") return "PIX";
  if (method === "CARD_ON_DELIVERY") return "Cartão";
  if (method === "PAY_LATER") return "Comanda Aberta (Pagar ao final)";
  return "Dinheiro";
}

export function buildReceiptUrl(
  orderId: string,
  type: ReceiptType,
  autoPrint = true,
  itemIds?: string[],
  mode?: ReceiptMode
): string {
  const params = new URLSearchParams({ type });
  if (autoPrint) {
    params.set("autoprint", "1");
  }
  if (itemIds && itemIds.length > 0) {
    params.set("itemIds", itemIds.join(","));
  }
  if (mode === "edit" || mode === "addition") {
    params.set("mode", mode);
  }
  return `/admin/pedidos/${orderId}/cupom?${params.toString()}`;
}
