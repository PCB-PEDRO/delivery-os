import type { ExternalMappedItemInput } from "@/lib/integrations/catalog-matcher";
import type {
  NinetyNineFoodOrderPayload,
  NinetyNineFoodSyncAction,
} from "@/lib/integrations/99food/types";
import { roundCurrency } from "@/lib/utils/currency";
import type {
  AddressData,
  DeliveryType,
  OrderPaymentStatus,
  OrderStatus,
  PaymentMethod,
  SelectedAddon,
} from "@/types/database";

export interface MappedNinetyNineFoodOrder {
  order: {
    origin: "99FOOD";
    external_id: string;
    status: OrderStatus;
    customer_name: string;
    customer_phone: string;
    delivery_type: DeliveryType;
    address_json: AddressData | null;
    neighborhood_id: null;
    coupon_code: string | null;
    discount_amount: number;
    subtotal: number;
    delivery_fee: number;
    total: number;
    payment_method: PaymentMethod;
    payment_status: OrderPaymentStatus;
    paid_at: string | null;
    payment_notes: string | null;
    change_for: number | null;
    courier_fee: number;
  };
  items: ExternalMappedItemInput[];
  externalOrderId: string;
  displayCode: string | null;
}

function mapDeliveryType(
  mode: NinetyNineFoodOrderPayload["delivery_mode"]
): DeliveryType {
  if (mode === "PICKUP") return "PICKUP";
  return "DELIVERY";
}

function mapPayment(payment: NinetyNineFoodOrderPayload["payment"]): {
  method: PaymentMethod;
  status: OrderPaymentStatus;
  changeFor: number | null;
} {
  if (payment.method === "CASH") {
    return {
      method: "CASH",
      status: payment.is_prepaid ? "PAID" : "PENDING",
      changeFor:
        payment.change_for && payment.change_for > 0
          ? roundCurrency(payment.change_for)
          : null,
    };
  }
  if (payment.method === "PIX") {
    return {
      method: "PIX",
      status: payment.is_prepaid ? "PAID" : "PENDING",
      changeFor: null,
    };
  }
  // ONLINE / CARD
  return {
    method: "CARD_ON_DELIVERY",
    status: payment.is_prepaid ? "PAID" : "PENDING",
    changeFor: null,
  };
}

export function mapNinetyNineFoodOrderToInternal(
  payload: NinetyNineFoodOrderPayload,
  initialStatus: OrderStatus = "PENDING",
  now: Date = new Date()
): MappedNinetyNineFoodOrder {
  const deliveryType = mapDeliveryType(payload.delivery_mode);
  const payment = mapPayment(payload.payment);

  const logisticsNote =
    payload.delivery_mode === "PLATFORM_DELIVERY"
      ? "Logística 99Food"
      : payload.delivery_mode === "OWN_DELIVERY"
        ? "Entrega Própria (99Food)"
        : "Retirada (99Food)";

  const addr = payload.address;
  const addressJson: AddressData | null =
    deliveryType === "DELIVERY" && addr
      ? {
          street:
            addr.street?.trim() ||
            addr.formatted_address?.trim() ||
            "Endereço 99Food",
          number: addr.number?.trim() || "S/N",
          complement: addr.complement?.trim() || undefined,
          reference:
            [addr.reference?.trim(), logisticsNote]
              .filter(Boolean)
              .join(" • ") || undefined,
          neighborhood_name: addr.neighborhood?.trim() || "99Food",
        }
      : null;

  const items: ExternalMappedItemInput[] = payload.items.map((item, idx) => {
    const qty = Math.max(1, Math.round(Number(item.quantity) || 1));
    const addons: SelectedAddon[] = item.options.map((opt, optIdx) => ({
      group_id: opt.group_name || `99food-grp-${idx}`,
      group_name: opt.group_name || "Adicional",
      item_id: opt.id || `99food-opt-${idx}-${optIdx}`,
      item_name: opt.name,
      price: roundCurrency(Number(opt.unit_price ?? 0)),
      quantity: Math.max(1, Math.round(Number(opt.quantity) || 1)),
    }));

    const optionsSumPerUnit = addons.reduce(
      (sum, a) => sum + a.price * a.quantity,
      0
    );

    const unitPrice =
      typeof item.total_price === "number" && item.total_price > 0
        ? roundCurrency(item.total_price / qty)
        : roundCurrency(Number(item.unit_price ?? 0) + optionsSumPerUnit);

    return {
      external_code: item.external_code?.trim() || item.sku?.trim() || null,
      product_name: item.name,
      quantity: qty,
      unit_price: unitPrice,
      addons_json: addons,
      addon_external_codes: item.options.map(
        (opt) => opt.external_code?.trim() || opt.sku?.trim() || null
      ),
      notes: item.notes?.trim() || null,
    };
  });

  const computedSubtotal = roundCurrency(
    items.reduce((sum, it) => sum + it.unit_price * it.quantity, 0)
  );
  const subtotal = roundCurrency(
    typeof payload.subtotal === "number" ? payload.subtotal : computedSubtotal
  );
  const deliveryFee = roundCurrency(
    deliveryType === "DELIVERY" ? Number(payload.delivery_fee ?? 0) : 0
  );
  const discountAmount = roundCurrency(Number(payload.discount_amount ?? 0));
  const total = roundCurrency(
    typeof payload.total === "number"
      ? payload.total
      : Math.max(0, subtotal - discountAmount) + deliveryFee
  );

  const rawCustomerName = payload.customer.name?.trim() || "Cliente 99Food";
  const displayCode = payload.display_code?.trim() || null;
  const customerName = displayCode
    ? `${rawCustomerName} (99Food #${displayCode})`
    : rawCustomerName;

  const paymentNotesParts = [logisticsNote, payload.notes?.trim()].filter(
    Boolean
  );

  return {
    order: {
      origin: "99FOOD",
      external_id: payload.external_order_id,
      status: initialStatus,
      customer_name: customerName,
      customer_phone: payload.customer.phone?.trim() || "0000000000",
      delivery_type: deliveryType,
      address_json: addressJson,
      neighborhood_id: null,
      coupon_code: discountAmount > 0 ? "99FOOD" : null,
      discount_amount: discountAmount,
      subtotal,
      delivery_fee: deliveryFee,
      total,
      payment_method: payment.method,
      payment_status: payment.status,
      paid_at: payment.status === "PAID" ? now.toISOString() : null,
      payment_notes:
        paymentNotesParts.length > 0 ? paymentNotesParts.join(" | ") : null,
      change_for: payment.changeFor,
      courier_fee: 0,
    },
    items,
    externalOrderId: payload.external_order_id,
    displayCode,
  };
}

export function mapStatusToNinetyNineFoodAction(
  nextStatus: OrderStatus,
  deliveryType: DeliveryType
): NinetyNineFoodSyncAction | null {
  switch (nextStatus) {
    case "PREPARING":
      return "CONFIRM";
    case "READY":
      return "MARK_READY";
    case "DISPATCHED":
      return "DISPATCH";
    case "CONCLUDED":
      return deliveryType === "PICKUP" ? "MARK_READY" : null;
    case "CANCELLED":
      return "CANCEL";
    default:
      return null;
  }
}
