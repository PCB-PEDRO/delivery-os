import { z } from "zod";
import {
  calculateItemPrice,
  normalizeAddonGroupPricingRule,
  validateAddonSelections,
  type AddonSelectionsMap,
} from "@/lib/domain/addons";
import { validateChangeFor } from "@/lib/domain/checkout";
import type { CustomerUpsertInput } from "@/lib/domain/customers";
import {
  applyLinkedProductAvailability,
  type OrderItemForInventory,
} from "@/lib/domain/inventory";
import {
  formatOrderType,
  isOrderOpenForItemAppend,
} from "@/lib/domain/order-status";
import { resolveProductPricing } from "@/lib/domain/nightly-offer";
import { normalizeStoreSettings } from "@/lib/domain/store-settings";
import { safeDeductInventoryForOrderItems } from "@/lib/orders/inventory-service";
import { getOpenCashRegisterStatusServer } from "@/lib/orders/supabase-cash-register-repository";
import { safeUpsertCustomerFromOrder } from "@/lib/orders/supabase-customer-repository";
import { isMissingTableError } from "@/lib/orders/supabase-order-repository";
import type { PersistedOrderItem } from "@/lib/orders/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { queryCanonicalStoreSettingsRow } from "@/lib/supabase/store-settings";
import { roundCurrency } from "@/lib/utils/currency";
import { sanitizePhoneDigits } from "@/lib/utils/whatsapp";
import type {
  AddressData,
  AddonGroup,
  AddonItem,
  Neighborhood,
  NightlyOfferConfig,
  Order,
  OrderDeliveryType,
  OrderItem,
  OrderPaymentMethod,
  OrderPaymentStatus,
  OrderStatus,
  PaymentMethod,
  PrintJobReceiptType,
  Product,
  ProductWithAddons,
  SelectedAddon,
} from "@/types/database";

export const posOrderItemSchema = z.object({
  productId: z.string().trim().min(1, "Produto inválido."),
  quantity: z.number().int().min(1).max(99),
  selectedAddonItemIds: z
    .array(z.string().trim().min(1))
    .max(50, "Limite de adicionais excedido.")
    .default([]),
  notes: z.string().trim().max(300).optional(),
});

export type PosOrderItemInput = z.infer<typeof posOrderItemSchema>;

export const createPosOrderSchema = z
  .object({
    deliveryType: z.enum(["COUNTER", "PICKUP", "DELIVERY"], {
      errorMap: () => ({
        message: "Modalidade inválida. Utilize Mesa, Retirada ou Delivery.",
      }),
    }),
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
      .min(1, "Adicione ao menos 1 item ao pedido.")
      .max(100, "Limite de itens por pedido excedido."),
  })
  .superRefine((data, ctx) => {
    const canUseOpenTab = data.deliveryType === "COUNTER";

    if (data.paymentStatus === "PAY_LATER" && !canUseOpenTab) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["paymentStatus"],
        message:
          "Comanda Aberta (Pagar ao final) é permitida apenas para consumo no local (Mesa).",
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

export const appendOrderItemsSchema = z.object({
  items: z
    .array(posOrderItemSchema)
    .min(1, "Selecione ao menos 1 item para adicionar.")
    .max(100, "Limite de itens por pedido excedido."),
});

export const settleOrderPaymentSchema = z.object({
  paymentMethod: z.enum(["PIX", "CARD_ON_DELIVERY", "CASH"]),
  changeFor: z
    .number({ invalid_type_error: "Informe um valor recebido válido." })
    .positive("Valor recebido deve ser maior que zero.")
    .nullable()
    .optional(),
  paymentNotes: z.string().trim().max(300).optional(),
  concludeOrder: z.boolean().optional(),
  autoPrintReceipt: z.boolean().optional(),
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
  created_by?: string | null;
  items: PersistedOrderItem[];
}

export interface OrderPaymentSnapshot {
  id: string;
  display_number?: number;
  status: OrderStatus;
  delivery_type?: OrderDeliveryType;
  total?: number;
  payment_status: OrderPaymentStatus;
  payment_notes: string | null;
}

export interface OrderAppendSnapshot {
  id: string;
  display_number: number;
  status: OrderStatus;
  payment_status: OrderPaymentStatus;
  subtotal: number;
  discount_amount: number;
  delivery_fee: number;
  total: number;
}

export interface AppendOrderItemsPersistenceResult {
  order: Order;
  addedItems: OrderItem[];
  addedItemIds: string[];
}

export interface PosOrderRepository {
  getOpenCashRegisterId(): Promise<string | null>;
  getNightlyOffer?(): Promise<NightlyOfferConfig | null>;
  getProductsWithAddonsByIds(ids: string[]): Promise<ProductWithAddons[]>;
  getNeighborhoodById(id: string): Promise<Neighborhood | null>;
  insertPosOrder(input: PersistPosOrderInput): Promise<{
    orderId: string;
    displayNumber: number;
    insertedItems?: OrderItemForInventory[];
  }>;
  deductInventory?(input: {
    orderId: string;
    items: OrderItemForInventory[];
    createdBy?: string | null;
  }): Promise<void>;
  getOrderPaymentSnapshot(orderId: string): Promise<OrderPaymentSnapshot | null>;
  markOrderPaid(
    orderId: string,
    payload: {
      payment_method: PaymentMethod;
      payment_status: "PAID";
      paid_at: string;
      payment_notes: string | null;
      change_for?: number | null;
      cash_register_id?: string;
      status?: OrderStatus;
      delivered_at?: string;
    }
  ): Promise<Order>;
  enqueuePrintJob?(input: {
    orderId: string;
    receiptType: PrintJobReceiptType;
    requestedBy?: string | null;
  }): Promise<{ id: string } | null>;
  getOrderAppendSnapshot?(orderId: string): Promise<OrderAppendSnapshot | null>;
  appendItemsToOrder?(
    orderId: string,
    input: {
      items: PersistedOrderItem[];
      nextSubtotal: number;
      nextTotal: number;
      nextStatus: "PREPARING";
    }
  ): Promise<AppendOrderItemsPersistenceResult>;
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

  async getNightlyOffer(): Promise<NightlyOfferConfig | null> {
    const { data, error } = await queryCanonicalStoreSettingsRow(
      this.client as unknown as Parameters<
        typeof queryCanonicalStoreSettingsRow
      >[0],
      "features_json"
    );
    if (error || !data) return null;
    return normalizeStoreSettings(data).features_json.nightly_offer ?? null;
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
      const rawItems = (itemsData ?? []).map((item) => ({
        ...item,
        price: Number(item.price),
        description: item.description ? String(item.description) : null,
        is_featured: Boolean(item.is_featured),
      })) as AddonItem[];

      const linkedIds = Array.from(
        new Set(
          rawItems
            .map((it) => it.linked_product_id)
            .filter((id): id is string => Boolean(id))
        )
      );
      if (linkedIds.length > 0) {
        const { data: linkedProds, error: linkedError } = await this.client
          .from("products")
          .select("id, available")
          .in("id", linkedIds);
        if (!linkedError && linkedProds) {
          const availMap = new Map(
            linkedProds.map((p) => [p.id as string, Boolean(p.available)])
          );
          items = applyLinkedProductAvailability(rawItems, availMap);
        } else {
          items = rawItems;
        }
      } else {
        items = rawItems;
      }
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
          pricing_rule: normalizeAddonGroupPricingRule(g.pricing_rule),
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

  private isMissingProductIdColumnError(error: unknown): boolean {
    if (!error || typeof error !== "object") return false;
    const code = "code" in error ? String(error.code ?? "") : "";
    const message = "message" in error ? String(error.message ?? "") : "";
    return (
      code === "42703" ||
      (message.toLowerCase().includes("product_id") &&
        message.toLowerCase().includes("column"))
    );
  }

  async insertPosOrder(input: PersistPosOrderInput): Promise<{
    orderId: string;
    displayNumber: number;
    insertedItems?: OrderItemForInventory[];
  }> {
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

    if (input.created_by) {
      insertPayload.created_by = input.created_by;
    }

    const { data: orderData, error: orderError } = await this.client
      .from("orders")
      .insert(insertPayload)
      .select("id, display_number")
      .single();

    if (orderError || !orderData) {
      throw orderError ?? new Error("Erro ao gravar pedido.");
    }

    const orderItemsRowsWithProduct = input.items.map((item) => ({
      order_id: orderData.id,
      product_id: item.product_id ?? null,
      product_name: item.product_name,
      quantity: item.quantity,
      unit_price: item.unit_price,
      addons_json: item.addons_json,
      notes: item.notes,
    }));

    let insertedRowsData: Array<Record<string, unknown>> | null = null;
    const { data: itemsWithProductData, error: itemsError } = await this.client
      .from("order_items")
      .insert(orderItemsRowsWithProduct)
      .select("id, product_id, product_name, quantity, addons_json");

    if (itemsError && this.isMissingProductIdColumnError(itemsError)) {
      const fallbackRows = input.items.map((item) => ({
        order_id: orderData.id,
        product_name: item.product_name,
        quantity: item.quantity,
        unit_price: item.unit_price,
        addons_json: item.addons_json,
        notes: item.notes,
      }));
      const { data: fallbackData, error: fallbackError } = await this.client
        .from("order_items")
        .insert(fallbackRows)
        .select("id, product_name, quantity, addons_json");

      if (fallbackError) {
        await this.client.from("orders").delete().eq("id", orderData.id);
        throw fallbackError;
      }
      insertedRowsData = (fallbackData ?? []) as Array<Record<string, unknown>>;
    } else if (itemsError) {
      await this.client.from("orders").delete().eq("id", orderData.id);
      throw itemsError;
    } else {
      insertedRowsData = (itemsWithProductData ?? []) as Array<
        Record<string, unknown>
      >;
    }

    const insertedItems: OrderItemForInventory[] = insertedRowsData.map(
      (row, idx) => ({
        id: String(row.id),
        product_id:
          (row.product_id as string | null | undefined) ??
          input.items[idx]?.product_id ??
          null,
        product_name: String(row.product_name),
        quantity: Number(row.quantity),
        addons_json: Array.isArray(row.addons_json)
          ? (row.addons_json as SelectedAddon[])
          : [],
      })
    );

    return {
      orderId: String(orderData.id),
      displayNumber: Number(orderData.display_number),
      insertedItems,
    };
  }

  async deductInventory(input: {
    orderId: string;
    items: OrderItemForInventory[];
    createdBy?: string | null;
  }): Promise<void> {
    await safeDeductInventoryForOrderItems(input);
  }

  async getOrderPaymentSnapshot(
    orderId: string
  ): Promise<OrderPaymentSnapshot | null> {
    const { data, error } = await this.client
      .from("orders")
      .select(
        "id, display_number, status, delivery_type, total, payment_status, payment_notes"
      )
      .eq("id", orderId)
      .maybeSingle();

    if (error) throw error;
    if (!data) return null;

    return {
      id: String(data.id),
      display_number: Number(data.display_number ?? 0),
      status: data.status as OrderStatus,
      delivery_type: (data.delivery_type ?? "COUNTER") as OrderDeliveryType,
      total: Number(data.total ?? 0),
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
      change_for?: number | null;
      cash_register_id?: string;
      status?: OrderStatus;
      delivered_at?: string;
    }
  ): Promise<Order> {
    const updatePayload: Record<string, unknown> = {
      payment_method: payload.payment_method,
      payment_status: payload.payment_status,
      paid_at: payload.paid_at,
      payment_notes: payload.payment_notes,
    };
    if (payload.change_for !== undefined) {
      updatePayload.change_for = payload.change_for;
    }
    if (payload.cash_register_id) {
      updatePayload.cash_register_id = payload.cash_register_id;
    }
    if (payload.status) {
      updatePayload.status = payload.status;
    }
    if (payload.delivered_at) {
      updatePayload.delivered_at = payload.delivered_at;
    }

    let { data, error } = await this.client
      .from("orders")
      .update(updatePayload)
      .eq("id", orderId)
      .select("*")
      .single();

    if (error && error.code === "42703" && payload.cash_register_id) {
      // Fallback if cash_register_id column missing
      delete updatePayload.cash_register_id;
      const fallbackRes = await this.client
        .from("orders")
        .update(updatePayload)
        .eq("id", orderId)
        .select("*")
        .single();
      data = fallbackRes.data;
      error = fallbackRes.error;
    }

    if (error || !data) {
      throw error ?? new Error("Erro ao registrar pagamento do pedido.");
    }

    return data as Order;
  }

  async enqueuePrintJob(input: {
    orderId: string;
    receiptType: PrintJobReceiptType;
    requestedBy?: string | null;
  }): Promise<{ id: string } | null> {
    try {
      const { data, error } = await this.client
        .from("print_jobs")
        .insert({
          order_id: input.orderId,
          receipt_type: input.receiptType,
          status: "PENDING",
          requested_by: input.requestedBy ?? null,
        })
        .select("id")
        .single();

      if (error) {
        if (!isMissingTableError(error)) {
          console.warn(
            "[SupabasePosOrderRepository.enqueuePrintJob] non-blocking error:",
            error
          );
        }
        return null;
      }

      return data?.id ? { id: String(data.id) } : null;
    } catch (err) {
      console.warn(
        "[SupabasePosOrderRepository.enqueuePrintJob] non-blocking exception:",
        err
      );
      return null;
    }
  }

  async getOrderAppendSnapshot(
    orderId: string
  ): Promise<OrderAppendSnapshot | null> {
    const { data, error } = await this.client
      .from("orders")
      .select(
        "id, display_number, status, payment_status, subtotal, discount_amount, delivery_fee, total"
      )
      .eq("id", orderId)
      .maybeSingle();

    if (error) throw error;
    if (!data) return null;

    return {
      id: String(data.id),
      display_number: Number(data.display_number),
      status: data.status as OrderStatus,
      payment_status: (data.payment_status ?? "PENDING") as OrderPaymentStatus,
      subtotal: Number(data.subtotal ?? 0),
      discount_amount: Number(data.discount_amount ?? 0),
      delivery_fee: Number(data.delivery_fee ?? 0),
      total: Number(data.total ?? 0),
    };
  }

  async appendItemsToOrder(
    orderId: string,
    input: {
      items: PersistedOrderItem[];
      nextSubtotal: number;
      nextTotal: number;
      nextStatus: "PREPARING";
    }
  ): Promise<AppendOrderItemsPersistenceResult> {
    const nowIso = new Date().toISOString();
    const rowsWithProduct = input.items.map((item) => ({
      order_id: orderId,
      product_id: item.product_id ?? null,
      product_name: item.product_name,
      quantity: item.quantity,
      unit_price: item.unit_price,
      addons_json: item.addons_json,
      notes: item.notes,
      added_at: nowIso,
    }));

    let insertedRows: Array<Record<string, unknown>> | null = null;
    const { data: primaryInserted, error: insertError } = await this.client
      .from("order_items")
      .insert(rowsWithProduct)
      .select("*");

    if (insertError && this.isMissingProductIdColumnError(insertError)) {
      const fallbackRows = input.items.map((item) => ({
        order_id: orderId,
        product_name: item.product_name,
        quantity: item.quantity,
        unit_price: item.unit_price,
        addons_json: item.addons_json,
        notes: item.notes,
        added_at: nowIso,
      }));
      const { data: fallbackInserted, error: fallbackError } = await this.client
        .from("order_items")
        .insert(fallbackRows)
        .select("*");
      if (fallbackError || !fallbackInserted) {
        throw fallbackError ?? new Error("Erro ao inserir novos itens no pedido.");
      }
      insertedRows = fallbackInserted as Array<Record<string, unknown>>;
    } else if (insertError || !primaryInserted) {
      throw insertError ?? new Error("Erro ao inserir novos itens no pedido.");
    } else {
      insertedRows = primaryInserted as Array<Record<string, unknown>>;
    }

    const addedItems: OrderItem[] = insertedRows.map((row) => ({
      ...(row as unknown as OrderItem),
      quantity: Number(row.quantity),
      unit_price: Number(row.unit_price),
      addons_json: Array.isArray(row.addons_json)
        ? (row.addons_json as SelectedAddon[])
        : [],
    }));
    const addedItemIds = addedItems.map((it) => it.id);

    const { data: updatedOrder, error: updateError } = await this.client
      .from("orders")
      .update({
        subtotal: input.nextSubtotal,
        total: input.nextTotal,
        status: input.nextStatus,
      })
      .eq("id", orderId)
      .select("*")
      .single();

    if (updateError || !updatedOrder) {
      try {
        await this.client.from("order_items").delete().in("id", addedItemIds);
      } catch {
        // Ignore rollback failure
      }
      throw updateError ?? new Error("Erro ao atualizar totais do pedido.");
    }

    return {
      order: {
        ...(updatedOrder as Order),
        display_number: Number(updatedOrder.display_number),
        discount_amount: Number(updatedOrder.discount_amount ?? 0),
        subtotal: Number(updatedOrder.subtotal),
        delivery_fee: Number(updatedOrder.delivery_fee ?? 0),
        total: Number(updatedOrder.total),
      },
      addedItems,
      addedItemIds,
    };
  }

  async upsertCustomer(input: CustomerUpsertInput): Promise<void> {
    await safeUpsertCustomerFromOrder(input);
  }
}

async function resolveValidatedOrderItems(
  items: PosOrderItemInput[],
  repo: Pick<PosOrderRepository, "getProductsWithAddonsByIds" | "getNightlyOffer">
): Promise<
  | { ok: true; persistedItems: PersistedOrderItem[]; subtotal: number }
  | { ok: false; status: 400; error: string }
> {
  const uniqueProductIds = Array.from(
    new Set(items.map((item) => item.productId))
  );
  const dbProducts = await repo.getProductsWithAddonsByIds(uniqueProductIds);
  const productMap = new Map(dbProducts.map((p) => [p.id, p]));

  const persistedItems: PersistedOrderItem[] = [];
  let subtotalAccumulator = 0;

  const nightlyOffer = repo.getNightlyOffer
    ? await repo.getNightlyOffer().catch(() => null)
    : null;

  for (const reqItem of items) {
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

    subtotalAccumulator = roundCurrency(subtotalAccumulator + totalPrice);
    const trimmedNotes = reqItem.notes?.trim() ?? "";

    persistedItems.push({
      product_id: dbProduct.id,
      product_name: dbProduct.name,
      quantity: reqItem.quantity,
      unit_price: unitPrice,
      addons_json: selectedAddons,
      notes: trimmedNotes || null,
    });
  }

  return {
    ok: true,
    persistedItems,
    subtotal: roundCurrency(subtotalAccumulator),
  };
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
  now: Date = new Date(),
  options?: { createdBy?: string | null }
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
  const resolvedItems = await resolveValidatedOrderItems(payload.items, repo);
  if (!resolvedItems.ok) {
    return resolvedItems;
  }

  const subtotal = resolvedItems.subtotal;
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

  const resolvedCustomerName =
    payload.customerName?.trim() || formatOrderType("COUNTER");
  const resolvedCustomerPhone = payload.customerPhone
    ? sanitizePhoneDigits(payload.customerPhone)
    : "";

  const paidAt = payload.paymentStatus === "PAID" ? now.toISOString() : null;
  const paymentNotes = payload.paymentNotes?.trim() || null;

  const { orderId, displayNumber, insertedItems } = await repo.insertPosOrder({
    origin: "COUNTER",
    status: "PREPARING",
    customer_name: resolvedCustomerName,
    customer_phone: resolvedCustomerPhone,
    delivery_type: payload.deliveryType,
    table_number: null,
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
    created_by: options?.createdBy ?? null,
    items: resolvedItems.persistedItems,
  });

  if (repo.deductInventory && insertedItems && insertedItems.length > 0) {
    try {
      await repo.deductInventory({
        orderId,
        items: insertedItems,
        createdBy: options?.createdBy ?? null,
      });
    } catch (err) {
      console.warn(
        "[createPosOrderServerSide] Non-blocking inventory deduction failed:",
        err
      );
    }
  }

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

export type AppendOrderItemsResult =
  | {
    ok: true;
    status: 201;
    data: AppendOrderItemsPersistenceResult & { addedSubtotal: number };
  }
  | { ok: false; status: 400 | 404 | 409; error: string };

export async function appendOrderItemsServerSide(
  orderId: string,
  rawBody: unknown,
  repo: PosOrderRepository
): Promise<AppendOrderItemsResult> {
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
      error: "Abra o caixa antes de adicionar itens ao pedido.",
    };
  }

  const parsed = appendOrderItemsSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      error: parsed.error.issues[0]?.message ?? "Itens inválidos.",
    };
  }

  if (!repo.getOrderAppendSnapshot || !repo.appendItemsToOrder) {
    throw new Error("Repositório não suporta acréscimo de itens.");
  }

  const snapshot = await repo.getOrderAppendSnapshot(orderId);
  if (!snapshot) {
    return {
      ok: false,
      status: 404,
      error: "Pedido não encontrado.",
    };
  }

  if (!isOrderOpenForItemAppend(snapshot)) {
    return {
      ok: false,
      status: 400,
      error:
        snapshot.status === "CANCELLED"
          ? "Não é possível adicionar itens a um pedido cancelado."
          : "Este pedido já foi finalizado e pago.",
    };
  }

  const resolvedItems = await resolveValidatedOrderItems(
    parsed.data.items,
    repo
  );
  if (!resolvedItems.ok) {
    return resolvedItems;
  }

  const nextSubtotal = roundCurrency(snapshot.subtotal + resolvedItems.subtotal);
  const nextTotal = roundCurrency(
    Math.max(0, nextSubtotal - snapshot.discount_amount) + snapshot.delivery_fee
  );

  const persisted = await repo.appendItemsToOrder(orderId, {
    items: resolvedItems.persistedItems,
    nextSubtotal,
    nextTotal,
    nextStatus: "PREPARING",
  });

  if (repo.deductInventory && persisted.addedItems.length > 0) {
    try {
      const itemsForInventory: OrderItemForInventory[] = persisted.addedItems.map(
        (item, idx) => ({
          id: item.id,
          product_id:
            item.product_id ??
            resolvedItems.persistedItems[idx]?.product_id ??
            null,
          product_name: item.product_name,
          quantity: item.quantity,
          addons_json: item.addons_json,
        })
      );
      await repo.deductInventory({
        orderId,
        items: itemsForInventory,
        createdBy: null,
      });
    } catch (err) {
      console.warn(
        "[appendOrderItemsServerSide] Non-blocking inventory deduction failed:",
        err
      );
    }
  }

  return {
    ok: true,
    status: 201,
    data: {
      ...persisted,
      addedSubtotal: resolvedItems.subtotal,
    },
  };
}

export type SettleOrderPaymentResult =
  | {
      ok: true;
      status: 200;
      data: {
        order: Order;
        changeAmount: number;
        printJobId: string | null;
        printQueued: boolean;
      };
    }
  | { ok: false; status: 400 | 404 | 409; error: string };

export async function settleOrderPaymentServerSide(
  orderId: string,
  rawBody: unknown,
  repo: PosOrderRepository,
  now: Date = new Date(),
  options?: { requestedBy?: string | null }
): Promise<SettleOrderPaymentResult> {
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
      error:
        "Abra o caixa em /admin/caixa antes de receber o pagamento de uma comanda em aberto.",
    };
  }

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

  const orderTotal = roundCurrency(Number(snapshot.total ?? 0));
  const rawChangeFor =
    parsed.data.paymentMethod === "CASH" &&
    parsed.data.changeFor !== null &&
    parsed.data.changeFor !== undefined
      ? roundCurrency(parsed.data.changeFor)
      : null;

  let changeAmount = 0;
  if (parsed.data.paymentMethod === "CASH" && rawChangeFor !== null) {
    const changeValidation = validateChangeFor("CASH", rawChangeFor, orderTotal);
    if (!changeValidation.valid) {
      return {
        ok: false,
        status: 400,
        error: changeValidation.error ?? "Valor recebido inferior ao total.",
      };
    }
    changeAmount = roundCurrency(Math.max(0, rawChangeFor - orderTotal));
  }

  const nextNotes =
    parsed.data.paymentNotes?.trim() || snapshot.payment_notes || null;
  const nowIso = now.toISOString();

  const isLocalOrder = snapshot.delivery_type !== "DELIVERY";
  const shouldConcludeDirectly =
    isLocalOrder &&
    (snapshot.status === "READY"
      ? parsed.data.concludeOrder !== false
      : snapshot.status === "PENDING" || snapshot.status === "PREPARING"
      ? parsed.data.concludeOrder === true
      : false);

  const updatedOrder = await repo.markOrderPaid(orderId, {
    payment_method: parsed.data.paymentMethod,
    payment_status: "PAID",
    paid_at: nowIso,
    payment_notes: nextNotes,
    change_for: parsed.data.paymentMethod === "CASH" ? rawChangeFor : null,
    cash_register_id: openCashRegisterId,
    ...(shouldConcludeDirectly
      ? { status: "CONCLUDED" as const, delivered_at: nowIso }
      : {}),
  });

  let queuedJob: { id: string } | null = null;
  if (parsed.data.autoPrintReceipt === true && repo.enqueuePrintJob) {
    queuedJob = await repo.enqueuePrintJob({
      orderId,
      receiptType: "customer",
      requestedBy: options?.requestedBy ?? null,
    });
  }

  return {
    ok: true,
    status: 200,
    data: {
      order: updatedOrder,
      changeAmount,
      printJobId: queuedJob?.id ?? null,
      printQueued: Boolean(queuedJob?.id),
    },
  };
}
