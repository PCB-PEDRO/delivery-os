import type {
  Order,
  OrderDeliveryType,
  OrderOrigin,
  OrderStatus,
} from "@/types/database";

export function getAllowedNextStatuses(
  current: OrderStatus,
  deliveryType: OrderDeliveryType = "DELIVERY"
): OrderStatus[] {
  switch (current) {
    case "PENDING":
      return ["PREPARING", "CANCELLED"];
    case "PREPARING":
      return deliveryType === "DELIVERY"
        ? ["DISPATCHED", "CANCELLED"]
        : ["CONCLUDED", "READY", "CANCELLED"];
    case "READY":
      return deliveryType === "DELIVERY"
        ? ["DISPATCHED", "CONCLUDED", "CANCELLED"]
        : ["CONCLUDED", "CANCELLED"];
    case "DISPATCHED":
      return ["CONCLUDED", "CANCELLED"];
    case "CONCLUDED":
    case "CANCELLED":
      return [];
  }
}

export function canTransitionOrderStatus(
  from: OrderStatus,
  to: OrderStatus,
  deliveryType: OrderDeliveryType = "DELIVERY"
): boolean {
  if (from === to) return true;
  return getAllowedNextStatuses(from, deliveryType).includes(to);
}

export function getNextPrimaryStatus(
  current: OrderStatus,
  deliveryType: OrderDeliveryType = "DELIVERY"
): OrderStatus | null {
  switch (current) {
    case "PENDING":
      return "PREPARING";
    case "PREPARING":
      return deliveryType === "DELIVERY" ? "DISPATCHED" : "CONCLUDED";
    case "READY":
      return "CONCLUDED";
    case "DISPATCHED":
      return "CONCLUDED";
    case "CONCLUDED":
    case "CANCELLED":
      return null;
  }
}

export function formatTableIdentifier(
  tableNumber?: string | null
): string | null {
  const trimmed = tableNumber?.trim();
  if (!trimmed) return null;
  const withoutPrefix = trimmed
    .replace(/^mesa\b[\s:\-\u2013\u2014]*/i, "")
    .trim();
  return withoutPrefix ? `Mesa ${withoutPrefix}` : "Mesa";
}

export function formatOrderType(
  deliveryType: OrderDeliveryType | string,
  tableNumber?: string | null
): string {
  if (deliveryType === "DELIVERY") return "Delivery";
  if (deliveryType === "PICKUP") return "Retirada";
  return formatTableIdentifier(tableNumber) ?? "Mesa";
}

export function formatOrderOrigin(origin: OrderOrigin | string): string {
  if (origin === "IFOOD") return "iFood";
  if (origin === "99FOOD") return "99Food";
  if (origin === "COUNTER") return "Mesa";
  return "Próprio";
}

export function getOrderStatusLabel(status: OrderStatus): string {
  switch (status) {
    case "PENDING":
      return "Novo";
    case "PREPARING":
      return "Em Preparo";
    case "READY":
      return "Pronto";
    case "DISPATCHED":
      return "Saiu p/ Entrega";
    case "CONCLUDED":
      return "Concluído";
    case "CANCELLED":
      return "Cancelado";
  }
}

export function isOrderOpenForItemAppend(
  order: Pick<Order, "status" | "payment_status">
): boolean {
  if (order.status === "CANCELLED") {
    return false;
  }
  if (
    order.status === "PENDING" ||
    order.status === "PREPARING" ||
    order.status === "READY"
  ) {
    return true;
  }
  return order.payment_status === "PAY_LATER";
}

export function getMaceioTodayRange(now: Date = new Date()): {
  startIso: string;
  endIso: string;
  dateLabel: string;
} {
  // America/Maceio is permanently UTC-3 (no DST)
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Maceio",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const datePart = formatter.format(now); // YYYY-MM-DD
  const start = new Date(`${datePart}T00:00:00.000-03:00`);
  const end = new Date(`${datePart}T23:59:59.999-03:00`);

  const [y, m, d] = datePart.split("-");
  return {
    startIso: start.toISOString(),
    endIso: end.toISOString(),
    dateLabel: `${d}/${m}/${y}`,
  };
}

export function formatMaceioDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Maceio",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function formatMaceioTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Maceio",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}
