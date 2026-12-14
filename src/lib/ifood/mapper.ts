import { roundCurrency } from "@/lib/utils/currency";
import type {
  IfoodOrderDetails,
  IfoodSyncAction,
} from "@/lib/ifood/types";
import type {
  AddressData,
  DeliveryType,
  OrderStatus,
  PaymentMethod,
  SelectedAddon,
} from "@/types/database";

export interface MappedIfoodOrder {
  order: {
    origin: "IFOOD";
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
    change_for: number | null;
    courier_fee: number;
    created_at?: string;
  };
  items: Array<{
    external_code?: string | null;
    product_name: string;
    quantity: number;
    unit_price: number;
    addons_json: SelectedAddon[];
    addon_external_codes?: Array<string | null | undefined>;
    notes: string | null;
  }>;
  ifoodDisplayId: string | null;
}

function mapDeliveryType(orderType?: string): DeliveryType {
  if (orderType === "TAKEOUT") return "PICKUP";
  if (orderType === "INDOOR") return "DINE_IN";
  return "DELIVERY";
}

function mapPaymentMethod(ifoodOrder: IfoodOrderDetails): {
  method: PaymentMethod;
  changeFor: number | null;
} {
  const firstMethod = ifoodOrder.payments?.methods?.[0];
  const rawMethod = (firstMethod?.method ?? "").toUpperCase();

  if (rawMethod === "CASH") {
    const rawChange = firstMethod?.cash?.changeFor;
    return {
      method: "CASH",
      changeFor:
        typeof rawChange === "number" && rawChange > 0
          ? roundCurrency(rawChange)
          : null,
    };
  }

  if (rawMethod === "PIX") {
    return { method: "PIX", changeFor: null };
  }

  // CREDIT / DEBIT / DIGITAL_WALLET / ONLINE fallback
  return { method: "CARD_ON_DELIVERY", changeFor: null };
}

export function mapIfoodOrderToInternal(
  ifoodOrder: IfoodOrderDetails,
  initialStatus: OrderStatus = "PENDING"
): MappedIfoodOrder {
  const deliveryType = mapDeliveryType(ifoodOrder.orderType);
  const { method, changeFor } = mapPaymentMethod(ifoodOrder);

  const addr = ifoodOrder.delivery?.deliveryAddress;
  const addressJson: AddressData | null =
    deliveryType === "DELIVERY" && addr
      ? {
          street: addr.streetName?.trim() || addr.formattedAddress?.trim() || "Endereço iFood",
          number: addr.streetNumber?.trim() || "S/N",
          complement: addr.complement?.trim() || undefined,
          reference:
            addr.reference?.trim() ||
            ifoodOrder.delivery?.observations?.trim() ||
            undefined,
          neighborhood_name: addr.neighborhood?.trim() || "iFood",
        }
      : null;

  const items = (ifoodOrder.items ?? []).map((item, itemIdx) => {
    const quantity = Math.max(1, Math.round(Number(item.quantity) || 1));
    const addons: SelectedAddon[] = (item.options ?? []).map((opt, optIdx) => ({
      group_id: opt.groupName || `ifood-grp-${itemIdx}`,
      group_name: opt.groupName || "Adicional",
      item_id: opt.id || `ifood-opt-${itemIdx}-${optIdx}`,
      item_name: opt.name,
      price: roundCurrency(Number(opt.unitPrice ?? opt.price ?? opt.addition ?? 0)),
      quantity: Math.max(1, Math.round(Number(opt.quantity) || 1)),
    }));

    const optionsSumPerUnit = addons.reduce(
      (sum, a) => sum + a.price * a.quantity,
      0
    );

    const computedUnitPrice =
      typeof item.totalPrice === "number" && item.totalPrice > 0
        ? roundCurrency(item.totalPrice / quantity)
        : roundCurrency(Number(item.unitPrice ?? 0) + optionsSumPerUnit);

    return {
      external_code: item.externalCode?.trim() || null,
      product_name: item.name,
      quantity,
      unit_price: computedUnitPrice,
      addons_json: addons,
      addon_external_codes: (item.options ?? []).map(
        (opt) => opt.externalCode?.trim() || null
      ),
      notes: item.observations?.trim() || null,
    };
  });

  const computedItemsSubtotal = roundCurrency(
    items.reduce((sum, it) => sum + it.unit_price * it.quantity, 0)
  );

  const subtotal = roundCurrency(
    Number(ifoodOrder.total?.subTotal ?? computedItemsSubtotal)
  );
  const deliveryFee = roundCurrency(
    deliveryType === "DELIVERY" ? Number(ifoodOrder.total?.deliveryFee ?? 0) : 0
  );
  const benefitsTotal =
    typeof ifoodOrder.total?.benefits === "number"
      ? roundCurrency(ifoodOrder.total.benefits)
      : roundCurrency(
          (ifoodOrder.benefits ?? []).reduce(
            (sum, b) => sum + Number(b.value ?? 0),
            0
          )
        );
  const total = roundCurrency(
    Number(
      ifoodOrder.total?.orderAmount ??
        Math.max(0, subtotal - benefitsTotal) + deliveryFee
    )
  );

  const localizer = ifoodOrder.customer?.phone?.localizer?.trim();
  const rawPhone = ifoodOrder.customer?.phone?.number?.trim() || "0000000000";
  const customerPhone = localizer ? `${rawPhone} (Loc: ${localizer})` : rawPhone;

  const baseName = ifoodOrder.customer?.name?.trim() || "Cliente iFood";
  const customerName = ifoodOrder.displayId
    ? `${baseName} (iFood #${ifoodOrder.displayId})`
    : baseName;

  return {
    order: {
      origin: "IFOOD",
      external_id: ifoodOrder.id,
      status: initialStatus,
      customer_name: customerName,
      customer_phone: customerPhone,
      delivery_type: deliveryType,
      address_json: addressJson,
      neighborhood_id: null,
      coupon_code: benefitsTotal > 0 ? "IFOOD" : null,
      discount_amount: benefitsTotal,
      subtotal,
      delivery_fee: deliveryFee,
      total,
      payment_method: method,
      change_for: changeFor,
      courier_fee: 0,
      created_at: ifoodOrder.createdAt,
    },
    items,
    ifoodDisplayId: ifoodOrder.displayId ?? null,
  };
}

export function mapStatusToIfoodAction(
  newStatus: OrderStatus,
  deliveryType: DeliveryType
): IfoodSyncAction | null {
  switch (newStatus) {
    case "PREPARING":
      return "confirm";
    case "READY":
      return deliveryType === "PICKUP" ? "readyToPickup" : null;
    case "DISPATCHED":
      return "dispatch";
    case "CONCLUDED":
      return deliveryType === "PICKUP" ? "readyToPickup" : null;
    case "CANCELLED":
      return "requestCancellation";
    default:
      return null;
  }
}

export function createSimulatedIfoodOrderPayload(): IfoodOrderDetails {
  const randomDigits = String(Math.floor(1000 + Math.random() * 9000));
  const uniqueId = `ifood-sim-${Date.now()}-${randomDigits}`;

  return {
    id: uniqueId,
    displayId: randomDigits,
    orderType: "DELIVERY",
    createdAt: new Date().toISOString(),
    customer: {
      name: "Carlos Eduardo (Teste)",
      phone: {
        number: "82999445566",
        localizer: randomDigits,
      },
    },
    delivery: {
      mode: "DEFAULT",
      observations: "Tocar interfone 204",
      deliveryAddress: {
        streetName: "Av. Dr. Antônio Gomes de Barros",
        streetNumber: "780",
        complement: "Apto 204",
        neighborhood: "Jatiúca",
        city: "Maceió",
        state: "AL",
      },
    },
    items: [
      {
        name: "Bacon Supreme na Brasa",
        quantity: 1,
        unitPrice: 36.9,
        observations: "Sem cebola caramelizada",
        options: [
          {
            groupName: "Ponto da Carne",
            name: "Ao Ponto",
            quantity: 1,
            unitPrice: 0,
          },
          {
            groupName: "Adicionais Especiais",
            name: "Dobro de Cheddar",
            quantity: 1,
            unitPrice: 5.5,
          },
        ],
      },
      {
        name: "Coca-Cola Lata 350ml",
        quantity: 2,
        unitPrice: 7.5,
      },
    ],
    total: {
      subTotal: 57.4,
      deliveryFee: 6.0,
      benefits: 5.0,
      orderAmount: 58.4,
    },
    payments: {
      methods: [
        {
          value: 58.4,
          method: "CASH",
          type: "OFFLINE",
          cash: {
            changeFor: 100,
          },
        },
      ],
    },
  };
}
