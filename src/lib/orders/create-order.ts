import { z } from "zod";
import {
  calculateItemPrice,
  normalizeAddonGroupPricingRule,
  validateAddonSelections,
  type AddonSelectionsMap,
} from "@/lib/domain/addons";
import {
  calculateOrderTotals,
  validateChangeFor,
  validateCoupon,
} from "@/lib/domain/checkout";
import { resolveProductPricing } from "@/lib/domain/nightly-offer";
import { isStoreCurrentlyOpen } from "@/lib/domain/store-hours";
import { roundCurrency } from "@/lib/utils/currency";
import {
  buildWhatsAppOrderMessage,
  buildWhatsAppOrderUrl,
  sanitizePhoneDigits,
} from "@/lib/utils/whatsapp";
import type {
  CreateOrderResponseData,
  OrderRepository,
  PersistedOrderItem,
} from "@/lib/orders/types";
import type { AddressData, CartItem, SelectedAddon } from "@/types/database";

export const createOrderRequestSchema = z.object({
  customerName: z
    .string()
    .trim()
    .min(2, "Informe seu nome completo.")
    .max(120, "Nome muito longo."),
  customerPhone: z
    .string()
    .trim()
    .refine((val) => {
      const digits = sanitizePhoneDigits(val);
      return digits.length >= 10 && digits.length <= 11;
    }, "Informe um WhatsApp válido com DDD."),
  deliveryType: z.enum(["DELIVERY", "PICKUP", "DINE_IN"]),
  neighborhoodId: z.string().trim().optional(),
  address: z
    .object({
      street: z.string().trim().optional(),
      number: z.string().trim().optional(),
      complement: z.string().trim().max(120).optional(),
      reference: z.string().trim().max(120).optional(),
    })
    .optional(),
  couponCode: z
    .string()
    .trim()
    .max(40)
    .regex(/^[A-Za-z0-9_-]*$/, "Código de cupom inválido.")
    .optional(),
  paymentMethod: z.enum(["PIX", "CARD_ON_DELIVERY", "CASH"]),
  changeFor: z.number().positive().nullable().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().trim().min(1, "Produto inválido."),
        quantity: z.number().int().min(1).max(99),
        selectedAddonItemIds: z
          .array(z.string().trim().min(1))
          .max(50, "Limite de adicionais excedido.")
          .default([]),
        notes: z.string().trim().max(200).optional(),
      })
    )
    .min(1, "Seu carrinho está vazio.")
    .max(100, "Limite de itens por pedido excedido."),
});

export type CreateOrderServiceResult =
  | { ok: true; status: 201; data: CreateOrderResponseData }
  | { ok: false; status: 400 | 409 | 503; error: string };

export async function createOrderServerSide(
  rawBody: unknown,
  repo: OrderRepository,
  now: Date = new Date()
): Promise<CreateOrderServiceResult> {
  const parsed = createOrderRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return {
      ok: false,
      status: 400,
      error: firstIssue?.message ?? "Dados do pedido inválidos.",
    };
  }

  const payload = parsed.data;

  const settings = await repo.getStoreSettings();
  if (!settings) {
    return {
      ok: false,
      status: 503,
      error: "Configurações da loja indisponíveis no momento.",
    };
  }

  let cashStatus: { isOpen: boolean; openCashRegisterId: string | null } = {
    isOpen: false,
    openCashRegisterId: null,
  };
  if (repo.getCashRegisterStatus) {
    try {
      cashStatus = await repo.getCashRegisterStatus();
    } catch {
      cashStatus = { isOpen: false, openCashRegisterId: null };
    }
  }

  const storeStatus = isStoreCurrentlyOpen(settings, now, {
    hasOpenCashRegister: Boolean(
      cashStatus.isOpen && cashStatus.openCashRegisterId
    ),
  });
  if (!storeStatus.isOpen) {
    return {
      ok: false,
      status: 409,
      error: settings.features_json.closed_message,
    };
  }

  // Validate delivery modality against store feature flags
  const isDeliveryAllowed =
    (payload.deliveryType === "DELIVERY" &&
      settings.features_json.enable_delivery) ||
    (payload.deliveryType === "PICKUP" &&
      settings.features_json.enable_pickup) ||
    (payload.deliveryType === "DINE_IN" &&
      settings.features_json.enable_dine_in);

  if (!isDeliveryAllowed) {
    return {
      ok: false,
      status: 400,
      error: "Modalidade de entrega não habilitada para esta loja.",
    };
  }

  if (!settings.features_json.payment_methods.includes(payload.paymentMethod)) {
    return {
      ok: false,
      status: 400,
      error: "Forma de pagamento não habilitada para esta loja.",
    };
  }

  // Load authoritative products and addons from database
  const uniqueProductIds = Array.from(
    new Set(payload.items.map((item) => item.productId))
  );
  const dbProducts = await repo.getProductsWithAddonsByIds(uniqueProductIds);
  const productMap = new Map(dbProducts.map((p) => [p.id, p]));

  const nightlyOffer = settings.features_json.nightly_offer ?? null;
  const persistedItems: PersistedOrderItem[] = [];
  const summaryCartItems: CartItem[] = [];

  for (const reqItem of payload.items) {
    const dbProduct = productMap.get(reqItem.productId);
    if (!dbProduct || !dbProduct.available) {
      return {
        ok: false,
        status: 400,
        error: "Um ou mais produtos do carrinho não estão mais disponíveis.",
      };
    }

    // Build lookup of available addon items belonging strictly to this product
    const addonLookup = new Map<
      string,
      {
        groupId: string;
        groupName: string;
        pricingRule: ReturnType<typeof normalizeAddonGroupPricingRule>;
        name: string;
        price: number;
      }
    >();
    for (const group of dbProduct.addon_groups) {
      const groupPricingRule = normalizeAddonGroupPricingRule(group.pricing_rule);
      for (const addonItem of group.items) {
        if (addonItem.available) {
          addonLookup.set(addonItem.id, {
            groupId: group.id,
            groupName: group.name,
            pricingRule: groupPricingRule,
            name: addonItem.name,
            price: Number(addonItem.price),
          });
        }
      }
    }

    const selectionsMap: AddonSelectionsMap = {};
    const selectedAddons: SelectedAddon[] = [];

    for (const addonId of reqItem.selectedAddonItemIds) {
      const foundAddon = addonLookup.get(addonId);
      if (!foundAddon) {
        return {
          ok: false,
          status: 400,
          error: `Adicional inválido ou indisponível para ${dbProduct.name}.`,
        };
      }

      if (!selectionsMap[foundAddon.groupId]) {
        selectionsMap[foundAddon.groupId] = {};
      }
      selectionsMap[foundAddon.groupId][addonId] =
        (selectionsMap[foundAddon.groupId][addonId] ?? 0) + 1;

      const existingAddon = selectedAddons.find(
        (a) => a.item_id === addonId && a.group_id === foundAddon.groupId
      );
      if (existingAddon) {
        existingAddon.quantity += 1;
      } else {
        selectedAddons.push({
          group_id: foundAddon.groupId,
          group_name: foundAddon.groupName,
          item_id: addonId,
          item_name: foundAddon.name,
          price: foundAddon.price,
          quantity: 1,
          pricing_rule: foundAddon.pricingRule,
        });
      }
    }

    const addonValidation = validateAddonSelections(
      dbProduct.addon_groups,
      selectionsMap
    );
    if (!addonValidation.isValid) {
      return {
        ok: false,
        status: 400,
        error: `Seleção de adicionais inválida para ${dbProduct.name}.`,
      };
    }

    const pricing = resolveProductPricing(dbProduct, nightlyOffer);
    const { unitPrice, totalPrice } = calculateItemPrice({
      basePrice: pricing.effectiveBasePrice,
      selectedAddons,
      quantity: reqItem.quantity,
      addonGroups: dbProduct.addon_groups,
    });

    const trimmedNotes = reqItem.notes?.trim() ?? "";

    persistedItems.push({
      product_id: dbProduct.id,
      product_name: dbProduct.name,
      quantity: reqItem.quantity,
      unit_price: unitPrice,
      addons_json: selectedAddons,
      notes: trimmedNotes || null,
    });

    summaryCartItems.push({
      cartItemId: dbProduct.id,
      product_id: dbProduct.id,
      product_name: dbProduct.name,
      product_image: pricing.displayImageUrl,
      base_price: pricing.effectiveBasePrice,
      quantity: reqItem.quantity,
      selected_addons: selectedAddons,
      unit_price: unitPrice,
      total_price: totalPrice,
      notes: trimmedNotes,
    });
  }

  const preliminarySubtotal = roundCurrency(
    summaryCartItems.reduce((sum, item) => sum + item.total_price, 0)
  );

  if (preliminarySubtotal < settings.min_order_value) {
    return {
      ok: false,
      status: 400,
      error: `O pedido mínimo é de R$ ${settings.min_order_value
        .toFixed(2)
        .replace(".", ",")}.`,
    };
  }

  // Delivery & Neighborhood validation
  let selectedNeighborhood = null;
  let addressJson: AddressData | null = null;

  if (payload.deliveryType === "DELIVERY") {
    if (!payload.neighborhoodId) {
      return {
        ok: false,
        status: 400,
        error: "Selecione o bairro de entrega.",
      };
    }
    const street = payload.address?.street?.trim() ?? "";
    const number = payload.address?.number?.trim() ?? "";
    if (street.length < 3 || !number) {
      return {
        ok: false,
        status: 400,
        error: "Informe rua e número para entrega.",
      };
    }

    selectedNeighborhood = await repo.getNeighborhoodById(
      payload.neighborhoodId
    );
    if (!selectedNeighborhood || !selectedNeighborhood.active) {
      return {
        ok: false,
        status: 400,
        error: "Bairro selecionado inválido ou inativo.",
      };
    }

    addressJson = {
      street,
      number,
      complement: payload.address?.complement?.trim() || undefined,
      reference: payload.address?.reference?.trim() || undefined,
      neighborhood_name: selectedNeighborhood.name,
    };
  }

  // Coupon validation
  let appliedCoupon = null;
  if (payload.couponCode && payload.couponCode.trim()) {
    if (!settings.features_json.enable_coupons) {
      return {
        ok: false,
        status: 400,
        error: "Cupons estão desabilitados nesta loja.",
      };
    }

    const dbCoupon = await repo.getCouponByCode(payload.couponCode);
    const couponCheck = validateCoupon(
      payload.couponCode,
      dbCoupon ? [dbCoupon] : [],
      preliminarySubtotal,
      now
    );

    if (!couponCheck.valid || !couponCheck.coupon) {
      return {
        ok: false,
        status: 400,
        error: couponCheck.error ?? "Cupom inválido.",
      };
    }

    appliedCoupon = couponCheck.coupon;
  }

  const totals = calculateOrderTotals({
    items: summaryCartItems,
    deliveryType: payload.deliveryType,
    neighborhood: selectedNeighborhood,
    coupon: appliedCoupon,
    freeDeliveryMinValue: settings.free_delivery_min_value,
    now,
  });

  const normalizedChangeFor =
    payload.paymentMethod === "CASH" &&
    payload.changeFor !== null &&
    payload.changeFor !== undefined
      ? roundCurrency(payload.changeFor)
      : null;

  const changeValidation = validateChangeFor(
    payload.paymentMethod,
    normalizedChangeFor,
    totals.total
  );
  if (!changeValidation.valid) {
    return {
      ok: false,
      status: 400,
      error: changeValidation.error ?? "Troco inválido.",
    };
  }

  const courierFee =
    payload.deliveryType === "DELIVERY" && selectedNeighborhood
      ? roundCurrency(selectedNeighborhood.courier_fee)
      : 0;

  if (repo.validateCartInventory) {
    const stockCheck = await repo.validateCartInventory(
      summaryCartItems.map((it) => ({
        product_id: it.product_id,
        product_name: it.product_name,
        quantity: it.quantity,
        selected_addons: it.selected_addons,
      }))
    );
    if (!stockCheck.ok) {
      return {
        ok: false,
        status: 409,
        error:
          stockCheck.message ??
          "Um ou mais itens do carrinho estão esgotados no momento.",
      };
    }
  }

  const { orderId, displayNumber, trackingToken, insertedItems } = await repo.insertOrder({
    customer_name: payload.customerName,
    customer_phone: sanitizePhoneDigits(payload.customerPhone),
    delivery_type: payload.deliveryType,
    address_json: addressJson,
    neighborhood_id: selectedNeighborhood?.id ?? null,
    coupon_code: appliedCoupon?.code ?? null,
    discount_amount: totals.discountAmount,
    subtotal: totals.subtotal,
    delivery_fee: totals.deliveryFee,
    total: totals.total,
    payment_method: payload.paymentMethod,
    change_for: normalizedChangeFor,
    courier_fee: courierFee,
    cash_register_id: cashStatus.openCashRegisterId,
    items: persistedItems,
  });

  if (repo.deductInventory && insertedItems && insertedItems.length > 0) {
    try {
      await repo.deductInventory({
        orderId,
        items: insertedItems,
      });
    } catch (err) {
      console.warn("[createOrderServerSide] Non-blocking inventory deduction failed:", err);
    }
  }

  if (appliedCoupon) {
    await repo.incrementCouponUses(appliedCoupon.id);
  }

  if (repo.upsertCustomer) {
    try {
      await repo.upsertCustomer({
        phone: payload.customerPhone,
        fullName: payload.customerName,
        neighborhoodId: selectedNeighborhood?.id ?? null,
        street: addressJson?.street ?? null,
        addressNumber: addressJson?.number ?? null,
        complement: addressJson?.complement ?? null,
        reference: addressJson?.reference ?? null,
        orderDate: now,
      });
    } catch (err) {
      console.warn("[createOrderServerSide] Non-blocking customer upsert failed:", err);
    }
  }

  const whatsappMessage = buildWhatsAppOrderMessage({
    displayNumber,
    storeName: settings.name,
    customerName: payload.customerName,
    customerPhone: payload.customerPhone,
    deliveryType: payload.deliveryType,
    address: addressJson,
    items: summaryCartItems,
    subtotal: totals.subtotal,
    couponCode: appliedCoupon?.code ?? null,
    discountAmount: totals.discountAmount,
    deliveryFee: totals.deliveryFee,
    total: totals.total,
    paymentMethod: payload.paymentMethod,
    changeFor: normalizedChangeFor,
  });

  const whatsappUrl = buildWhatsAppOrderUrl(settings.whatsapp, whatsappMessage);

  return {
    ok: true,
    status: 201,
    data: {
      orderId,
      displayNumber,
      trackingToken: trackingToken ?? orderId,
      subtotal: totals.subtotal,
      discountAmount: totals.discountAmount,
      deliveryFee: totals.deliveryFee,
      total: totals.total,
      whatsappMessage,
      whatsappUrl,
    },
  };
}
