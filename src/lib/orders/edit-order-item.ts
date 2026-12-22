import { z } from "zod";
import {
  calculateAddonsTotalForSelectedAddons,
  calculateItemPrice,
  expandSelectedAddonIds,
  normalizeAddonGroupPricingRule,
  validateAddonSelections,
  type AddonSelectionsMap,
} from "@/lib/domain/addons";
import type { OrderItemForInventory } from "@/lib/domain/inventory";
import { safeAdjustInventoryForEditedOrderItem } from "@/lib/orders/inventory-service";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatBRL, roundCurrency } from "@/lib/utils/currency";
import { escapeLikePattern } from "@/lib/utils/security";
import type {
  AddonGroup,
  AddonItem,
  Coupon,
  Order,
  OrderItem,
  Product,
  ProductWithAddons,
  SelectedAddon,
} from "@/types/database";

export const editOrderItemSchema = z.object({
  notes: z.string().trim().max(300).nullable().optional(),
  orderNotes: z.string().trim().max(300).nullable().optional(),
  selectedAddonItemIds: z
    .array(z.string().trim().min(1))
    .max(50, "Limite de adicionais excedido.")
    .optional(),
});

export type EditOrderItemInput = z.infer<typeof editOrderItemSchema>;

export interface OrderEditSnapshot {
  order: Order;
  items: OrderItem[];
}

export interface EditOrderItemRepository {
  getOrderWithItems(orderId: string): Promise<OrderEditSnapshot | null>;
  getProductWithAddonsById(productId: string): Promise<ProductWithAddons | null>;
  getCouponByCode(code: string): Promise<Coupon | null>;
  updateOrderItemAndOrderTotals(input: {
    orderId: string;
    itemId: string;
    unitPrice: number;
    addonsJson: SelectedAddon[];
    notes: string | null;
    subtotal: number;
    discountAmount: number;
    total: number;
    paymentNotes: string | null;
    updatedAt: string;
  }): Promise<{ order: Order; item: OrderItem }>;
  adjustInventoryForEditedItem(input: {
    orderId: string;
    oldItem: OrderItemForInventory;
    newItem: OrderItemForInventory;
    createdBy?: string | null;
  }): Promise<void>;
}

export class SupabaseEditOrderItemRepository implements EditOrderItemRepository {
  private get client() {
    return createAdminClient();
  }

  async getOrderWithItems(orderId: string): Promise<OrderEditSnapshot | null> {
    const [orderRes, itemsRes] = await Promise.all([
      this.client.from("orders").select("*").eq("id", orderId).maybeSingle(),
      this.client.from("order_items").select("*").eq("order_id", orderId),
    ]);

    if (orderRes.error) throw orderRes.error;
    if (!orderRes.data) return null;
    if (itemsRes.error) throw itemsRes.error;

    const rawOrder = orderRes.data;
    const order: Order = {
      ...(rawOrder as Order),
      display_number: Number(rawOrder.display_number),
      discount_amount: Number(rawOrder.discount_amount ?? 0),
      subtotal: Number(rawOrder.subtotal ?? 0),
      delivery_fee: Number(rawOrder.delivery_fee ?? 0),
      total: Number(rawOrder.total ?? 0),
      payment_status: rawOrder.payment_status ?? "PENDING",
      payment_notes: rawOrder.payment_notes ?? null,
    };

    const items: OrderItem[] = (itemsRes.data ?? []).map((row) => ({
      ...(row as OrderItem),
      product_id: row.product_id ? String(row.product_id) : null,
      quantity: Number(row.quantity),
      unit_price: Number(row.unit_price),
      addons_json: Array.isArray(row.addons_json)
        ? (row.addons_json as SelectedAddon[])
        : [],
      notes: row.notes ?? null,
    }));

    return { order, items };
  }

  async getProductWithAddonsById(
    productId: string
  ): Promise<ProductWithAddons | null> {
    const { data: productData, error: prodError } = await this.client
      .from("products")
      .select("*")
      .eq("id", productId)
      .maybeSingle();

    if (prodError) throw prodError;
    if (!productData) return null;

    const { data: groupsData, error: grpError } = await this.client
      .from("addon_groups")
      .select("*")
      .eq("product_id", productId)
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
        ...(item as AddonItem),
        price: Number(item.price),
        description: item.description ? String(item.description) : null,
        is_featured: Boolean(item.is_featured),
      }));
    }

    const product = productData as Product;
    return {
      ...product,
      base_price: Number(product.base_price),
      addon_groups: groups.map((g) => ({
        ...g,
        min_select: Number(g.min_select),
        max_select: Number(g.max_select),
        sort_order: Number(g.sort_order),
        pricing_rule: normalizeAddonGroupPricingRule(g.pricing_rule),
        items: items.filter((item) => item.group_id === g.id),
      })),
    };
  }

  async getCouponByCode(code: string): Promise<Coupon | null> {
    const normalized = escapeLikePattern(code.trim().toUpperCase());
    const { data, error } = await this.client
      .from("coupons")
      .select("*")
      .ilike("code", normalized)
      .limit(1)
      .maybeSingle();

    if (error) throw error;
    if (!data) return null;

    return {
      ...(data as Coupon),
      discount_value: Number(data.discount_value),
      min_order_value: Number(data.min_order_value),
    };
  }

  async updateOrderItemAndOrderTotals(input: {
    orderId: string;
    itemId: string;
    unitPrice: number;
    addonsJson: SelectedAddon[];
    notes: string | null;
    subtotal: number;
    discountAmount: number;
    total: number;
    paymentNotes: string | null;
    updatedAt: string;
  }): Promise<{ order: Order; item: OrderItem }> {
    const itemPayload: Record<string, unknown> = {
      unit_price: input.unitPrice,
      addons_json: input.addonsJson,
      notes: input.notes,
      updated_at: input.updatedAt,
    };

    let itemRes = await this.client
      .from("order_items")
      .update(itemPayload)
      .eq("id", input.itemId)
      .eq("order_id", input.orderId)
      .select("*")
      .single();

    if (itemRes.error && itemRes.error.code === "42703") {
      delete itemPayload.updated_at;
      itemRes = await this.client
        .from("order_items")
        .update(itemPayload)
        .eq("id", input.itemId)
        .eq("order_id", input.orderId)
        .select("*")
        .single();
    }

    if (itemRes.error || !itemRes.data) {
      throw itemRes.error ?? new Error("Erro ao atualizar item do pedido.");
    }

    const orderPayload: Record<string, unknown> = {
      subtotal: input.subtotal,
      discount_amount: input.discountAmount,
      total: input.total,
      payment_notes: input.paymentNotes,
      updated_at: input.updatedAt,
    };

    let orderRes = await this.client
      .from("orders")
      .update(orderPayload)
      .eq("id", input.orderId)
      .select("*")
      .single();

    if (orderRes.error && orderRes.error.code === "42703") {
      delete orderPayload.updated_at;
      orderRes = await this.client
        .from("orders")
        .update(orderPayload)
        .eq("id", input.orderId)
        .select("*")
        .single();
    }

    if (orderRes.error || !orderRes.data) {
      throw orderRes.error ?? new Error("Erro ao atualizar totais do pedido.");
    }

    return {
      order: {
        ...(orderRes.data as Order),
        display_number: Number(orderRes.data.display_number),
        discount_amount: Number(orderRes.data.discount_amount ?? 0),
        subtotal: Number(orderRes.data.subtotal ?? 0),
        delivery_fee: Number(orderRes.data.delivery_fee ?? 0),
        total: Number(orderRes.data.total ?? 0),
      },
      item: {
        ...(itemRes.data as OrderItem),
        quantity: Number(itemRes.data.quantity),
        unit_price: Number(itemRes.data.unit_price),
        addons_json: Array.isArray(itemRes.data.addons_json)
          ? (itemRes.data.addons_json as SelectedAddon[])
          : [],
      },
    };
  }

  async adjustInventoryForEditedItem(input: {
    orderId: string;
    oldItem: OrderItemForInventory;
    newItem: OrderItemForInventory;
    createdBy?: string | null;
  }): Promise<void> {
    await safeAdjustInventoryForEditedOrderItem(input);
  }
}

export type EditOrderItemResult =
  | {
      ok: true;
      status: 200;
      data: {
        order: Order;
        item: OrderItem;
        previousTotal: number;
        priceDelta: number;
        addonsChanged: boolean;
        notesChanged: boolean;
        orderNotesChanged: boolean;
        shouldPrintKitchenEdit: boolean;
        paymentDivergenceAlert: boolean;
        divergenceMessage: string | null;
      };
    }
  | { ok: false; status: 400 | 404 | 409; error: string };

const EDITABLE_STATUSES = new Set(["PENDING", "PREPARING", "READY"]);

function canonicalAddonsSignature(addons: SelectedAddon[]): string {
  return [...addons]
    .map((a) => `${a.group_id}:${a.item_id}:${Math.max(1, a.quantity || 1)}`)
    .sort()
    .join("|");
}

export async function editOrderItemServerSide(
  orderId: string,
  itemId: string,
  rawBody: unknown,
  repo: EditOrderItemRepository,
  options?: { editedBy?: string | null; now?: Date }
): Promise<EditOrderItemResult> {
  const parsed = editOrderItemSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      error: parsed.error.issues[0]?.message ?? "Dados de edição inválidos.",
    };
  }

  const snapshot = await repo.getOrderWithItems(orderId);
  if (!snapshot) {
    return {
      ok: false,
      status: 404,
      error: "Pedido não encontrado.",
    };
  }

  const { order, items } = snapshot;
  if (!EDITABLE_STATUSES.has(order.status)) {
    return {
      ok: false,
      status: 409,
      error:
        "Somente pedidos em aberto (Novos ou Em Preparo) podem ser editados.",
    };
  }

  const targetItem = items.find((it) => it.id === itemId);
  if (!targetItem) {
    return {
      ok: false,
      status: 404,
      error: "Item do pedido não encontrado.",
    };
  }

  let nextAddons = targetItem.addons_json;
  let nextUnitPrice = roundCurrency(targetItem.unit_price);
  let addonsChanged = false;

  if (parsed.data.selectedAddonItemIds !== undefined) {
    const incomingAddonIds = [...parsed.data.selectedAddonItemIds];
    const existingAddonIds = expandSelectedAddonIds(targetItem.addons_json);
    const sameRawSelection =
      incomingAddonIds.length === existingAddonIds.length &&
      [...incomingAddonIds].sort().join("|") ===
        [...existingAddonIds].sort().join("|");

    if (!sameRawSelection) {
      if (!targetItem.product_id) {
        return {
          ok: false,
          status: 400,
          error:
            "Este item não possui vínculo de catálogo para alterar opcionais; edite apenas a observação.",
        };
      }

      const dbProduct = await repo.getProductWithAddonsById(
        targetItem.product_id
      );
      if (!dbProduct) {
        return {
          ok: false,
          status: 400,
          error: "Produto deste item não foi encontrado no catálogo.",
        };
      }

      // Preserve existing addon quantities already attached to this order item
      const existingQtyById = new Map<string, number>();
      for (const a of targetItem.addons_json) {
        existingQtyById.set(
          a.item_id,
          (existingQtyById.get(a.item_id) ?? 0) + Math.max(1, a.quantity || 1)
        );
      }

      const addonLookup = new Map<
        string,
        {
          groupId: string;
          groupName: string;
          pricingRule: ReturnType<typeof normalizeAddonGroupPricingRule>;
          name: string;
          price: number;
          available: boolean;
        }
      >();

      for (const group of dbProduct.addon_groups) {
        const groupPricingRule = normalizeAddonGroupPricingRule(group.pricing_rule);
        for (const addonItem of group.items) {
          addonLookup.set(addonItem.id, {
            groupId: group.id,
            groupName: group.name,
            pricingRule: groupPricingRule,
            name: addonItem.name,
            price: Number(addonItem.price),
            available: Boolean(addonItem.available),
          });
        }
      }

      const selectionsMap: AddonSelectionsMap = {};
      const resolvedAddons: SelectedAddon[] = [];
      const seenCountById = new Map<string, number>();

      for (const addonId of incomingAddonIds) {
        const found = addonLookup.get(addonId);
        if (!found) {
          return {
            ok: false,
            status: 400,
            error: `Adicional inválido para ${targetItem.product_name}.`,
          };
        }

        const nextSeen = (seenCountById.get(addonId) ?? 0) + 1;
        seenCountById.set(addonId, nextSeen);
        const alreadyOnItem = existingQtyById.get(addonId) ?? 0;

        if (!found.available && nextSeen > alreadyOnItem) {
          return {
            ok: false,
            status: 400,
            error: `O opcional '${found.name}' está pausado ou indisponível.`,
          };
        }

        if (!selectionsMap[found.groupId]) {
          selectionsMap[found.groupId] = {};
        }
        selectionsMap[found.groupId][addonId] =
          (selectionsMap[found.groupId][addonId] ?? 0) + 1;

        const existingSelected = resolvedAddons.find(
          (a) => a.item_id === addonId
        );
        if (existingSelected) {
          existingSelected.quantity += 1;
        } else {
          resolvedAddons.push({
            group_id: found.groupId,
            group_name: found.groupName,
            item_id: addonId,
            item_name: found.name,
            price: found.price,
            quantity: 1,
            pricing_rule: found.pricingRule,
          });
        }
      }

      const validation = validateAddonSelections(
        dbProduct.addon_groups,
        selectionsMap
      );
      if (!validation.isValid) {
        return {
          ok: false,
          status: 400,
          error: `Seleção de adicionais inválida para ${targetItem.product_name}. Respeite os mínimos e máximos de cada grupo.`,
        };
      }

      // Compute effective base price using group-aware pricing rules (handles SUM, AVERAGE and HIGHEST)
      const oldAddonsTotal = calculateAddonsTotalForSelectedAddons(
        targetItem.addons_json,
        dbProduct.addon_groups
      );
      const preservedBasePrice = Math.max(
        0,
        roundCurrency(targetItem.unit_price - oldAddonsTotal)
      );

      const { unitPrice } = calculateItemPrice({
        basePrice: preservedBasePrice,
        selectedAddons: resolvedAddons,
        quantity: targetItem.quantity,
        addonGroups: dbProduct.addon_groups,
      });

      addonsChanged =
        canonicalAddonsSignature(resolvedAddons) !==
        canonicalAddonsSignature(targetItem.addons_json);
      nextAddons = resolvedAddons;
      nextUnitPrice = unitPrice;
    }
  }

  const nextNotes =
    parsed.data.notes !== undefined
      ? parsed.data.notes?.trim() || null
      : targetItem.notes ?? null;
  const notesChanged = (nextNotes ?? null) !== (targetItem.notes ?? null);

  const nextOrderNotes =
    parsed.data.orderNotes !== undefined
      ? parsed.data.orderNotes?.trim() || null
      : order.payment_notes ?? null;
  const orderNotesChanged =
    (nextOrderNotes ?? null) !== (order.payment_notes ?? null);

  const nextSubtotal = roundCurrency(
    items.reduce((sum, item) => {
      const unit = item.id === targetItem.id ? nextUnitPrice : item.unit_price;
      return sum + unit * item.quantity;
    }, 0)
  );

  let nextDiscount = roundCurrency(Math.min(order.discount_amount, nextSubtotal));
  if (order.coupon_code && order.coupon_code !== "MANUAL" && order.discount_amount > 0) {
    const coupon = await repo.getCouponByCode(order.coupon_code);
    if (coupon && coupon.discount_type === "PERCENTAGE") {
      nextDiscount = roundCurrency(
        Math.min(nextSubtotal, (nextSubtotal * coupon.discount_value) / 100)
      );
    }
  }

  const nextTotal = roundCurrency(
    Math.max(0, nextSubtotal - nextDiscount) + Number(order.delivery_fee ?? 0)
  );
  const previousTotal = roundCurrency(order.total);
  const priceDelta = roundCurrency(nextTotal - previousTotal);
  const nowIso = (options?.now ?? new Date()).toISOString();

  const updated = await repo.updateOrderItemAndOrderTotals({
    orderId,
    itemId,
    unitPrice: nextUnitPrice,
    addonsJson: nextAddons,
    notes: nextNotes,
    subtotal: nextSubtotal,
    discountAmount: nextDiscount,
    total: nextTotal,
    paymentNotes: nextOrderNotes,
    updatedAt: nowIso,
  });

  if (addonsChanged) {
    await repo.adjustInventoryForEditedItem({
      orderId,
      oldItem: {
        id: targetItem.id,
        product_id: targetItem.product_id ?? null,
        product_name: targetItem.product_name,
        quantity: targetItem.quantity,
        addons_json: targetItem.addons_json,
      },
      newItem: {
        id: targetItem.id,
        product_id: targetItem.product_id ?? null,
        product_name: targetItem.product_name,
        quantity: targetItem.quantity,
        addons_json: nextAddons,
      },
      createdBy: options?.editedBy ?? null,
    });
  }

  const hasAnyKitchenChange =
    addonsChanged || notesChanged || orderNotesChanged;
  const shouldPrintKitchenEdit =
    order.status === "PREPARING" && hasAnyKitchenChange;
  const paymentDivergenceAlert =
    order.payment_status === "PAID" && priceDelta !== 0;

  let divergenceMessage: string | null = null;
  if (paymentDivergenceAlert) {
    divergenceMessage =
      priceDelta > 0
        ? `Pedido já estava PAGO. Cobrar diferença de +${formatBRL(priceDelta)} no caixa/entrega.`
        : `Pedido já estava PAGO. Diferença de -${formatBRL(Math.abs(priceDelta))} a reembolsar/ajustar.`;
  }

  return {
    ok: true,
    status: 200,
    data: {
      order: updated.order,
      item: updated.item,
      previousTotal,
      priceDelta,
      addonsChanged,
      notesChanged,
      orderNotesChanged,
      shouldPrintKitchenEdit,
      paymentDivergenceAlert,
      divergenceMessage,
    },
  };
}
