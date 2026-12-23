import {
  formatOrderType,
  formatTableIdentifier,
} from "@/lib/domain/order-status";
import type {
  Order,
  OrderDeliveryType,
  OrderOrigin,
  OrderStatus,
} from "@/types/database";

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

export function formatReceiptOriginLabel(origin: OrderOrigin): string {
  if (origin === "IFOOD") return "IFOOD";
  if (origin === "99FOOD") return "99FOOD";
  if (origin === "COUNTER") return "MESA";
  return "CARDÁPIO PRÓPRIO";
}

export function formatReceiptDeliveryLabel(
  order: Pick<Order, "delivery_type" | "table_number">
): string {
  if (order.delivery_type === "DELIVERY") return "ENTREGA";
  if (order.delivery_type === "PICKUP") return "RETIRADA";
  return formatOrderType(order.delivery_type, order.table_number).toUpperCase();
}

export function formatReceiptBannerTitle(
  order: Pick<Order, "origin" | "delivery_type" | "table_number">
): string | null {
  if (order.origin === "IFOOD") return "*** PEDIDO IFOOD ***";
  if (order.origin === "99FOOD") return "*** PEDIDO 99FOOD ***";
  const tableLabel = formatTableIdentifier(order.table_number);
  if (tableLabel) {
    return `*** ${tableLabel.toUpperCase()} ***`;
  }
  if (
    order.delivery_type === "COUNTER" ||
    order.delivery_type === "TABLE" ||
    order.delivery_type === "DINE_IN"
  ) {
    return "*** PEDIDO MESA ***";
  }
  if (order.origin === "COUNTER" && order.delivery_type === "PICKUP") {
    return "*** PEDIDO RETIRADA ***";
  }
  if (order.origin === "COUNTER" && order.delivery_type === "DELIVERY") {
    return "*** PEDIDO DELIVERY ***";
  }
  return null;
}

export function formatReceiptMetaLine(
  order: Pick<Order, "origin" | "delivery_type" | "table_number">,
  variant: "kitchen" | "delivery"
): string {
  const deliveryLabel = formatReceiptDeliveryLabel(order);
  const originLabel = formatReceiptOriginLabel(order.origin);
  const isMesaBoth = originLabel === "MESA" && deliveryLabel.startsWith("MESA");

  if (variant === "kitchen") {
    return isMesaBoth ? deliveryLabel : `${deliveryLabel} • ${originLabel}`;
  }
  return isMesaBoth
    ? `TIPO: ${deliveryLabel}`
    : `ORIGEM: ${originLabel} • ${deliveryLabel}`;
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
