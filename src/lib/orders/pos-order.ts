import { z } from "zod";
import {
  calculateItemPrice,
  validateAddonSelections,
  type AddonSelectionsMap,
} from "@/lib/domain/addons";
import { validateChangeFor } from "@/lib/domain/checkout";
import type { CustomerUpsertInput } from "@/lib/domain/customers";
import { getOpenCashRegisterStatusServer } from "@/lib/orders/supabase-cash-register-repository";
import { safeUpsertCustomerFromOrder } from "@/lib/orders/supabase-customer-repository";
import { createAdminClient } from "@/lib/supabase/admin";
import { roundCurrency } from "@/lib/utils/currency";
import { sanitizePhoneDigits } from "@/lib/utils/whatsapp";
import type { PersistedOrderItem } from "@/lib/orders/types";
import type {
  AddressData,
  AddonGroup,
  AddonItem,
  Neighborhood,
  Order,
  OrderDeliveryType,
  OrderPaymentMethod,
  OrderPaymentStatus,
  OrderStatus,
  PaymentMethod,
  Product,
  ProductWithAddons,
  SelectedAddon,
} from "@/types/database";

export const posOrderItemSchema = z.object({
  productId: z.string().trim().min(1, "Produto inválido."),
  quantity: z.number().int().min(1).max(99),
  selectedAddonItemIds: z.array(z.string().trim().min(1)).default([]),
  notes: z.string().trim().max(300).optional(),
});

export const createPosOrderSchema = z
  .object({
    deliveryType: z.enum(["COUNTER", "TABLE", "PICKUP", "DELIVERY"]),
    tableNumber: z.string().trim().max(30).optional(),
    customerName: z.string().trim().max(120).optional(),
    customerPhone: z.string().trim().max(30).optional(),
    neighborhoodId: z.string().trim().optional(),
    address: z
      .object({
        street: z.string().trim().optional(),
        number: z.string().trim().optional(),
        complement: z.string().trim().max(120).optional(),
        reference: z.string().trim().max(120).optional(),
      })
      .optional(),
    manualDiscount: z.number().min(0, "Desconto inválido.").default(0),
    paymentMethod: z.enum(["PIX", "CARD_ON_DELIVERY", "CASH", "PAY_LATER"]),
    paymentStatus: z.enum(["PAID", "PAY_LATER"]),
    changeFor: z.number().positive().nullable().optional(),
    paymentNotes: z.string().trim().max(300).optional(),
    items: z
      .array(posOrderItemSchema)
      .min(1, "Adicione ao menos 1 item ao pedido."),
  })
  .superRefine((data, ctx) => {
    const canUseOpenTab =
      data.deliveryType === "TABLE" || data.deliveryType === "COUNTER";

    if (data.paymentStatus === "PAY_LATER" && !canUseOpenTab) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["paymentStatus"],
        message:
          "Comanda Aberta (Pagar ao final) é permitida apenas para consumo no local (Mesa ou Balcão).",
      });
    }

    if (
      data.paymentStatus === "PAY_LATER" &&
      (!data.customerName || data.customerName.trim().length < 2)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["customerName"],
        message:
          "Informe o nome do cliente para abrir uma comanda (Pagar ao final).",
      });
    }

    if (
      data.deliveryType === "TABLE" &&
      (!data.tableNumber || data.tableNumber.trim().length < 1)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["tableNumber"],
        message: "Informe o número da mesa.",
      });
    }

    if (data.deliveryType === "DELIVERY") {
      if (!data.neighborhoodId || !data.neighborhoodId.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["neighborhoodId"],
          message: "Selecione o bairro para entrega.",
        });
      }
      const street = data.address?.street?.trim() ?? "";
      const number = data.address?.number?.trim() ?? "";
      if (street.length < 3 || !number) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["address", "street"],
          message: "Informe rua e número para entrega.",
        });
      }
    }

    if (data.paymentStatus === "PAID" && data.paymentMethod === "PAY_LATER") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["paymentMethod"],
        message: "Selecione PIX, Cartão ou Dinheiro para pedido já pago.",
      });
    }
  });

export const settleOrderPaymentSchema = z.object({
  paymentMethod: z.enum(["PIX", "CARD_ON_DELIVERY", "CASH"]),
  paymentNotes: z.string().trim().max(300).optional(),
});

export interface PersistPosOrderInput {
  origin: "COUNTER";
  status: "PREPARING";
  customer_name: string;
  customer_phone: string;
  delivery_type: OrderDeliveryType;
  table_number: string | null;
  address_json: AddressData | null;
  neighborhood_id: string | null;
  coupon_code: string | null;
  discount_amount: number;
  subtotal: number;
  delivery_fee: number;
  total: number;
  payment_method: OrderPaymentMethod;
  payment_status: OrderPaymentStatus;
  paid_at: string | null;
  payment_notes: string | null;
  change_for: number | null;
  courier_fee: number;
  cash_register_id: string;
  items: PersistedOrderItem[];
}

export interface OrderPaymentSnapshot {
  id: string;
  status: OrderStatus;
  payment_status: OrderPaymentStatus;
  payment_notes: string | null;
}

export interface PosOrderRepository {
  getOpenCashRegisterId(): Promise<string | null>;
  getProductsWithAddonsByIds(ids: string[]): Promise<ProductWithAddons[]>;
  getNeighborhoodById(id: string): Promise<Neighborhood | null>;
  insertPosOrder(
    input: PersistPosOrderInput
  ): Promise<{ orderId: string; displayNumber: number }>;
  getOrderPaymentSnapshot(orderId: string): Promise<OrderPaymentSnapshot | null>;
  markOrderPaid(
    orderId: string,
    payload: {
      payment_method: PaymentMethod;
      payment_status: "PAID";
      paid_at: string;
      payment_notes: string | null;
    }
  ): Promise<Order>;
  upsertCustomer?(input: CustomerUpsertInput): Promise<void>;
}

export class SupabasePosOrderRepository implements PosOrderRepository {
  private get client() {
    return createAdminClient();
  }

  async getOpenCashRegisterId(): Promise<string | null> {
    const status = await getOpenCashRegisterStatusServer();
    return status.isOpen ? status.openCashRegisterId : null;
  }

  async getProductsWithAddonsByIds(
    ids: string[]
  ): Promise<ProductWithAddons[]> {
    if (ids.length === 0) return [];

    const { data: productsData, error: prodError } = await this.client
      .from("products")
      .select("*")
      .in("id", ids);

    if (prodError) throw prodError;
    const products = (productsData ?? []) as Product[];
    if (products.length === 0) return [];

    const { data: groupsData, error: grpError } = await this.client
      .from("addon_groups")
      .select("*")
      .in("product_id", ids)
      .order("sort_order", { ascending: true });

    if (grpError) throw grpError;
    const groups = (groupsData ?? []) as AddonGroup[];
    const groupIds = groups.map((g) => g.id);

    let items: AddonItem[] = [];
    if (groupIds.length > 0) {
      const { data: itemsData, error: itemError } = await this.client
        .from("addon_items")
        .select("*")
        .in("group_id", groupIds);
      if (itemError) throw itemError;
      items = (itemsData ?? []).map((item) => ({
        ...item,
        price: Number(item.price),
      }));
    }

    return products.map((product) => ({
      ...product,
      base_price: Number(product.base_price),
      addon_groups: groups
        .filter((g) => g.product_id === product.id)
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((g) => ({
          ...g,
          min_select: Number(g.min_select),
          max_select: Number(g.max_select),
          sort_order: Number(g.sort_order),
          items: items.filter((item) => item.group_id === g.id),
        })),
    }));
  }

  async getNeighborhoodById(id: string): Promise<Neighborhood | null> {
    const { data, error } = await this.client
      .from("neighborhoods")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (error) throw error;
    if (!data) return null;

    return {
      ...data,
      delivery_fee: Number(data.delivery_fee),
      courier_fee: Number(data.courier_fee),
      estimated_minutes: Number(data.estimated_minutes),
    };
  }

  async insertPosOrder(
    input: PersistPosOrderInput
  ): Promise<{ orderId: string; displayNumber: number }> {
    const insertPayload: Record<string, unknown> = {
      origin: input.origin,
      status: input.status,
      customer_name: input.customer_name,
      customer_phone: input.customer_phone,
      delivery_type: input.delivery_type,
      table_number: input.table_number,
      address_json: input.address_json,
      neighborhood_id: input.neighborhood_id,
      coupon_code: input.coupon_code,
      discount_amount: input.discount_amount,
      subtotal: input.subtotal,
      delivery_fee: input.delivery_fee,
      total: input.total,
      payment_method: input.payment_method,
      payment_status: input.payment_status,
      paid_at: input.paid_at,
      payment_notes: input.payment_notes,
      change_for: input.change_for,
      courier_fee: input.courier_fee,
    };

    if (input.cash_register_id) {
      insertPayload.cash_register_id = input.cash_register_id;
    }

    const { data: orderData, error: orderError } = await this.client
      .from("orders")
      .insert(insertPayload)
      .select("id, display_number")
      .single();

    if (orderError || !orderData) {
      throw orderError ?? new Error("Erro ao gravar pedido de balcão.");
    }

    const orderItemsRows = input.items.map((item) => ({
      order_id: orderData.id,
      product_name: item.product_name,
      quantity: item.quantity,
      unit_price: item.unit_price,
      addons_json: item.addons_json,
      notes: item.notes,
    }));

    const { error: itemsError } = await this.client
      .from("order_items")
      .insert(orderItemsRows);

    if (itemsError) {
      await this.client.from("orders").delete().eq("id", orderData.id);
      throw itemsError;
    }

    return {
      orderId: String(orderData.id),
      displayNumber: Number(orderData.display_number),
    };
  }

  async getOrderPaymentSnapshot(
    orderId: string
  ): Promise<OrderPaymentSnapshot | null> {
    const { data, error } = await this.client
      .from("orders")
      .select("id, status, payment_status, payment_notes")
      .eq("id", orderId)
      .maybeSingle();

    if (error) throw error;
    if (!data) return null;

    return {
      id: String(data.id),
      status: data.status as OrderStatus,
      payment_status: (data.payment_status ?? "PENDING") as OrderPaymentStatus,
      payment_notes: data.payment_notes ?? null,
    };
  }

  async markOrderPaid(
    orderId: string,
    payload: {
      payment_method: PaymentMethod;
      payment_status: "PAID";
      paid_at: string;
      payment_notes: string | null;
    }
  ): Promise<Order> {
    const { data, error } = await this.client
      .from("orders")
      .update(payload)
      .eq("id", orderId)
      .select("*")
      .single();

    if (error || !data) {
      throw error ?? new Error("Erro ao registrar pagamento do pedido.");
    }

    return data as Order;
  }

  async upsertCustomer(input: CustomerUpsertInput): Promise<void> {
    await safeUpsertCustomerFromOrder(input);
  }
}

export interface CreatePosOrderResponseData {
  orderId: string;
  displayNumber: number;
  subtotal: number;
  discountAmount: number;
  deliveryFee: number;
  total: number;
  paymentStatus: OrderPaymentStatus;
  paymentMethod: OrderPaymentMethod;
}

export type CreatePosOrderResult =
  | { ok: true; status: 201; data: CreatePosOrderResponseData }
  | { ok: false; status: 400 | 409; error: string };

export async function createPosOrderServerSide(
  rawBody: unknown,
  repo: PosOrderRepository,
  now: Date = new Date()
): Promise<CreatePosOrderResult> {
  let openCashRegisterId: string | null = null;
  try {
    openCashRegisterId = await repo.getOpenCashRegisterId();
  } catch {
    openCashRegisterId = null;
  }

  if (!openCashRegisterId) {
    return {
      ok: false,
      status: 409,
      error: "Abra o caixa antes de lançar pedidos.",
    };
  }

  const parsed = createPosOrderSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      error: parsed.error.issues[0]?.message ?? "Dados do pedido inválidos.",
    };
  }

  const payload = parsed.data;

  // Authoritative product & addon lookup from database (never trust client prices)
  const uniqueProductIds = Array.from(
    new Set(payload.items.map((item) => item.productId))
  );
  const dbProducts = await repo.getProductsWithAddonsByIds(uniqueProductIds);
  const productMap = new Map(dbProducts.map((p) => [p.id, p]));

  const persistedItems: PersistedOrderItem[] = [];
  let subtotalAccumulator = 0;

  for (const reqItem of payload.items) {
    const dbProduct = productMap.get(reqItem.productId);
    if (!dbProduct || !dbProduct.available) {
      return {
        ok: false,
        status: 400,
        error: "Um ou mais produtos selecionados estão indisponíveis.",
      };
    }

    const addonLookup = new Map<
      string,
      { groupId: string; groupName: string; name: string; price: number }
    >();
    for (const group of dbProduct.addon_groups) {
      for (const addonItem of group.items) {
        if (addonItem.available) {
          addonLookup.set(addonItem.id, {
            groupId: group.id,
            groupName: group.name,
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

    const { unitPrice, totalPrice } = calculateItemPrice({
      basePrice: Number(dbProduct.base_price),
      selectedAddons,
      quantity: reqItem.quantity,
    });

    subtotalAccumulator = roundCurrency(subtotalAccumulator + totalPrice);
    const trimmedNotes = reqItem.notes?.trim() ?? "";

    persistedItems.push({
      product_name: dbProduct.name,
      quantity: reqItem.quantity,
      unit_price: unitPrice,
      addons_json: selectedAddons,
      notes: trimmedNotes || null,
    });
  }

  const subtotal = roundCurrency(subtotalAccumulator);
  const discountAmount = roundCurrency(
    Math.min(Math.max(0, payload.manualDiscount), subtotal)
  );

  // Delivery / neighborhood fee lookup
  let selectedNeighborhood: Neighborhood | null = null;
  let addressJson: AddressData | null = null;

  if (payload.deliveryType === "DELIVERY") {
    selectedNeighborhood = await repo.getNeighborhoodById(
      payload.neighborhoodId ?? ""
    );
    if (!selectedNeighborhood || !selectedNeighborhood.active) {
      return {
        ok: false,
        status: 400,
        error: "Bairro selecionado inválido ou inativo.",
      };
    }

    addressJson = {
      street: payload.address?.street?.trim() ?? "",
      number: payload.address?.number?.trim() ?? "",
      complement: payload.address?.complement?.trim() || undefined,
      reference: payload.address?.reference?.trim() || undefined,
      neighborhood_name: selectedNeighborhood.name,
    };
  }

  const deliveryFee =
    payload.deliveryType === "DELIVERY" && selectedNeighborhood
      ? roundCurrency(selectedNeighborhood.delivery_fee)
      : 0;

  const courierFee =
    payload.deliveryType === "DELIVERY" && selectedNeighborhood
      ? roundCurrency(selectedNeighborhood.courier_fee)
      : 0;

  const total = roundCurrency(Math.max(0, subtotal - discountAmount) + deliveryFee);

  const effectivePaymentMethod: OrderPaymentMethod =
    payload.paymentStatus === "PAY_LATER"
      ? "PAY_LATER"
      : payload.paymentMethod;

  const normalizedChangeFor =
    payload.paymentStatus === "PAID" &&
    effectivePaymentMethod === "CASH" &&
    payload.changeFor !== null &&
    payload.changeFor !== undefined
      ? roundCurrency(payload.changeFor)
      : null;

  if (payload.paymentStatus === "PAID" && effectivePaymentMethod === "CASH") {
    const changeValidation = validateChangeFor("CASH", normalizedChangeFor, total);
    if (!changeValidation.valid) {
      return {
        ok: false,
        status: 400,
        error: changeValidation.error ?? "Troco inválido.",
      };
    }
  }

  const tableNumber =
    payload.deliveryType === "TABLE" ? payload.tableNumber?.trim() || null : null;

  const resolvedCustomerName =
    payload.customerName?.trim() ||
    (tableNumber ? `Mesa ${tableNumber}` : "Balcão");

  const resolvedCustomerPhone = payload.customerPhone
    ? sanitizePhoneDigits(payload.customerPhone)
    : "";

  const paidAt = payload.paymentStatus === "PAID" ? now.toISOString() : null;
  const paymentNotes = payload.paymentNotes?.trim() || null;

  const { orderId, displayNumber } = await repo.insertPosOrder({
    origin: "COUNTER",
    status: "PREPARING",
    customer_name: resolvedCustomerName,
    customer_phone: resolvedCustomerPhone,
    delivery_type: payload.deliveryType,
    table_number: tableNumber,
    address_json: addressJson,
    neighborhood_id: selectedNeighborhood?.id ?? null,
    coupon_code: discountAmount > 0 ? "MANUAL" : null,
    discount_amount: discountAmount,
    subtotal,
    delivery_fee: deliveryFee,
    total,
    payment_method: effectivePaymentMethod,
    payment_status: payload.paymentStatus,
    paid_at: paidAt,
    payment_notes: paymentNotes,
    change_for: normalizedChangeFor,
    courier_fee: courierFee,
    cash_register_id: openCashRegisterId,
    items: persistedItems,
  });

  if (repo.upsertCustomer && resolvedCustomerPhone.length >= 8) {
    try {
      await repo.upsertCustomer({
        phone: resolvedCustomerPhone,
        fullName: resolvedCustomerName,
        neighborhoodId: selectedNeighborhood?.id ?? null,
        street: addressJson?.street ?? null,
        addressNumber: addressJson?.number ?? null,
        complement: addressJson?.complement ?? null,
        reference: addressJson?.reference ?? null,
        notes: paymentNotes,
        orderDate: now,
      });
    } catch (err) {
      console.warn("[createPosOrderServerSide] Non-blocking customer upsert failed:", err);
    }
  }

  return {
    ok: true,
    status: 201,
    data: {
      orderId,
      displayNumber,
      subtotal,
      discountAmount,
      deliveryFee,
      total,
      paymentStatus: payload.paymentStatus,
      paymentMethod: effectivePaymentMethod,
    },
  };
}

export type SettleOrderPaymentResult =
  | { ok: true; status: 200; data: { order: Order } }
  | { ok: false; status: 400 | 404; error: string };

export async function settleOrderPaymentServerSide(
  orderId: string,
  rawBody: unknown,
  repo: PosOrderRepository,
  now: Date = new Date()
): Promise<SettleOrderPaymentResult> {
  const parsed = settleOrderPaymentSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      error: parsed.error.issues[0]?.message ?? "Dados de pagamento inválidos.",
    };
  }

  const snapshot = await repo.getOrderPaymentSnapshot(orderId);
  if (!snapshot) {
    return {
      ok: false,
      status: 404,
      error: "Pedido não encontrado.",
    };
  }

  if (snapshot.status === "CANCELLED") {
    return {
      ok: false,
      status: 400,
      error: "Não é possível dar baixa em um pedido cancelado.",
    };
  }

  if (snapshot.payment_status === "PAID") {
    return {
      ok: false,
      status: 400,
      error: "Este pedido já foi marcado como pago.",
    };
  }

  const nextNotes =
    parsed.data.paymentNotes?.trim() || snapshot.payment_notes || null;

  const updatedOrder = await repo.markOrderPaid(orderId, {
    payment_method: parsed.data.paymentMethod,
    payment_status: "PAID",
    paid_at: now.toISOString(),
    payment_notes: nextNotes,
  });

  return {
    ok: true,
    status: 200,
    data: { order: updatedOrder },
  };
}
