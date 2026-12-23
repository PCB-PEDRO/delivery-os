import {
  createNinetyNineFoodClient,
  type NinetyNineFoodClient,
} from "@/lib/integrations/99food/client";
import {
  mapNinetyNineFoodOrderToInternal,
  mapStatusToNinetyNineFoodAction,
  type MappedNinetyNineFoodOrder,
} from "@/lib/integrations/99food/mapper";
import { ninetyNineFoodWebhookEventSchema } from "@/lib/integrations/99food/types";
import {
  resolveExternalItemsCatalogMatches,
  type CatalogMatchAddon,
  type CatalogMatchProduct,
} from "@/lib/integrations/catalog-matcher";
import {
  safeDeductInventoryForOrderItems,
  safeRestoreInventoryForCanceledOrder,
} from "@/lib/orders/inventory-service";
import { getOpenCashRegisterStatusServer } from "@/lib/orders/supabase-cash-register-repository";
import { createAdminClient } from "@/lib/supabase/admin";
import { queryCanonicalStoreSettingsRow } from "@/lib/supabase/store-settings";
import type { DeliveryType, OrderStatus, SelectedAddon } from "@/types/database";

export interface NinetyNineFoodRepository {
  getSettings(): Promise<{
    enabled: boolean;
    autoAccept: boolean;
    storeId: string | null;
  }>;
  findOrderByExternalId(
    externalId: string
  ): Promise<{ id: string; display_number: number; status: OrderStatus } | null>;
  insertMappedOrder(
    mapped: MappedNinetyNineFoodOrder
  ): Promise<{ id: string; display_number: number }>;
  cancelOrderByExternalId(
    externalId: string
  ): Promise<{ id: string; alreadyCancelled: boolean } | null>;
}

export class SupabaseNinetyNineFoodRepository
  implements NinetyNineFoodRepository
{
  private get admin() {
    return createAdminClient();
  }

  async getSettings(): Promise<{
    enabled: boolean;
    autoAccept: boolean;
    storeId: string | null;
  }> {
    const { data, error } = await queryCanonicalStoreSettingsRow(
      this.admin as unknown as Parameters<
        typeof queryCanonicalStoreSettingsRow
      >[0],
      "ninety_nine_food_enabled, ninety_nine_food_auto_accept, ninety_nine_food_store_id, features_json"
    );

    if (error && error.code === "42703") {
      return { enabled: false, autoAccept: false, storeId: null };
    }

    const features =
      data?.features_json && typeof data.features_json === "object"
        ? (data.features_json as Record<string, unknown>)
        : null;

    return {
      enabled: Boolean(data?.ninety_nine_food_enabled),
      autoAccept: Boolean(
        data?.ninety_nine_food_auto_accept || features?.auto_accept_orders
      ),
      storeId: data?.ninety_nine_food_store_id
        ? String(data.ninety_nine_food_store_id)
        : null,
    };
  }

  async findOrderByExternalId(
    externalId: string
  ): Promise<{ id: string; display_number: number; status: OrderStatus } | null> {
    const { data, error } = await this.admin
      .from("orders")
      .select("id, display_number, status")
      .eq("origin", "99FOOD")
      .eq("external_id", externalId)
      .maybeSingle();

    if (error || !data) return null;
    return {
      id: String(data.id),
      display_number: Number(data.display_number),
      status: data.status as OrderStatus,
    };
  }

  async insertMappedOrder(
    mapped: MappedNinetyNineFoodOrder
  ): Promise<{ id: string; display_number: number }> {
    const cashStatus = await getOpenCashRegisterStatusServer();

    const insertPayload: Record<string, unknown> = {
      origin: mapped.order.origin,
      external_id: mapped.order.external_id,
      status: mapped.order.status,
      customer_name: mapped.order.customer_name,
      customer_phone: mapped.order.customer_phone,
      delivery_type: mapped.order.delivery_type,
      address_json: mapped.order.address_json,
      neighborhood_id: mapped.order.neighborhood_id,
      coupon_code: mapped.order.coupon_code,
      discount_amount: mapped.order.discount_amount,
      subtotal: mapped.order.subtotal,
      delivery_fee: mapped.order.delivery_fee,
      total: mapped.order.total,
      payment_method: mapped.order.payment_method,
      payment_status: mapped.order.payment_status,
      paid_at: mapped.order.paid_at,
      payment_notes: mapped.order.payment_notes,
      change_for: mapped.order.change_for,
      courier_fee: mapped.order.courier_fee,
    };

    if (cashStatus.openCashRegisterId) {
      insertPayload.cash_register_id = cashStatus.openCashRegisterId;
    }

    const { data: orderData, error: orderError } = await this.admin
      .from("orders")
      .insert(insertPayload)
      .select("id, display_number")
      .single();

    if (orderError || !orderData) {
      throw orderError ?? new Error("Falha ao gravar pedido 99Food.");
    }

    if (mapped.items.length > 0) {
      let productsCatalog: CatalogMatchProduct[] = [];
      const prodWithSkuRes = await this.admin
        .from("products")
        .select("id, name, external_code");
      if (prodWithSkuRes.error && prodWithSkuRes.error.code === "42703") {
        const legacyProds = await this.admin
          .from("products")
          .select("id, name");
        productsCatalog = (legacyProds.data ?? []) as CatalogMatchProduct[];
      } else {
        productsCatalog = (prodWithSkuRes.data ?? []) as CatalogMatchProduct[];
      }

      let addonsCatalog: CatalogMatchAddon[] = [];
      const addonsWithSkuRes = await this.admin
        .from("addon_items")
        .select("id, name, external_code");
      if (addonsWithSkuRes.error && addonsWithSkuRes.error.code === "42703") {
        const legacyAddons = await this.admin
          .from("addon_items")
          .select("id, name");
        addonsCatalog = (legacyAddons.data ?? []) as CatalogMatchAddon[];
      } else {
        addonsCatalog = (addonsWithSkuRes.data ?? []) as CatalogMatchAddon[];
      }

      const resolvedItems = resolveExternalItemsCatalogMatches(
        mapped.items,
        productsCatalog,
        addonsCatalog
      );

      let itemsRes = await this.admin
        .from("order_items")
        .insert(
          resolvedItems.map((item) => ({
            order_id: orderData.id,
            product_id: item.product_id,
            product_name: item.product_name,
            quantity: item.quantity,
            unit_price: item.unit_price,
            addons_json: item.addons_json,
            notes: item.notes,
          }))
        )
        .select("id, product_name, quantity, addons_json");

      if (itemsRes.error && itemsRes.error.code === "42703") {
        itemsRes = await this.admin
          .from("order_items")
          .insert(
            resolvedItems.map((item) => ({
              order_id: orderData.id,
              product_name: item.product_name,
              quantity: item.quantity,
              unit_price: item.unit_price,
              addons_json: item.addons_json,
              notes: item.notes,
            }))
          )
          .select("id, product_name, quantity, addons_json");
      }

      if (itemsRes.error) {
        await this.admin.from("orders").delete().eq("id", orderData.id);
        throw itemsRes.error;
      }

      if (itemsRes.data && itemsRes.data.length > 0) {
        await safeDeductInventoryForOrderItems({
          orderId: String(orderData.id),
          items: itemsRes.data.map((row, idx) => ({
            id: String(row.id),
            product_id: resolvedItems[idx]?.product_id ?? null,
            product_name: String(row.product_name),
            quantity: Number(row.quantity),
            addons_json: Array.isArray(row.addons_json)
              ? (row.addons_json as SelectedAddon[])
              : [],
          })),
        });
      }
    }

    return {
      id: String(orderData.id),
      display_number: Number(orderData.display_number),
    };
  }

  async cancelOrderByExternalId(
    externalId: string
  ): Promise<{ id: string; alreadyCancelled: boolean } | null> {
    const existing = await this.findOrderByExternalId(externalId);
    if (!existing) return null;

    if (existing.status === "CANCELLED") {
      return { id: existing.id, alreadyCancelled: true };
    }

    const { error } = await this.admin
      .from("orders")
      .update({ status: "CANCELLED" })
      .eq("id", existing.id);

    if (error) {
      throw error;
    }

    await safeRestoreInventoryForCanceledOrder(existing.id);

    return { id: existing.id, alreadyCancelled: false };
  }
}

export type ProcessNinetyNineFoodEventResult =
  | {
      ok: true;
      status: 200 | 201;
      action:
        | "created"
        | "duplicate"
        | "cancelled"
        | "already_cancelled"
        | "not_found";
      orderId?: string;
      displayNumber?: number;
      confirmed?: boolean;
    }
  | { ok: false; status: 400; error: string };

export async function processNinetyNineFoodWebhookEvent(
  rawBody: unknown,
  repo: NinetyNineFoodRepository = new SupabaseNinetyNineFoodRepository(),
  client: NinetyNineFoodClient = createNinetyNineFoodClient()
): Promise<ProcessNinetyNineFoodEventResult> {
  const parsed = ninetyNineFoodWebhookEventSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      error: parsed.error.issues[0]?.message ?? "Payload 99Food inválido.",
    };
  }

  const event = parsed.data;

  if (event.event_type === "ORDER_CANCELLED") {
    const cancelled = await repo.cancelOrderByExternalId(
      event.external_order_id
    );
    if (!cancelled) {
      return {
        ok: true,
        status: 200,
        action: "not_found",
      };
    }
    return {
      ok: true,
      status: 200,
      action: cancelled.alreadyCancelled ? "already_cancelled" : "cancelled",
      orderId: cancelled.id,
    };
  }

  // ORDER_CREATED or NEW_ORDER
  const existing = await repo.findOrderByExternalId(
    event.order.external_order_id
  );
  if (existing) {
    return {
      ok: true,
      status: 200,
      action: "duplicate",
      orderId: existing.id,
      displayNumber: existing.display_number,
    };
  }

  const settings = await repo.getSettings();
  const initialStatus: OrderStatus = settings.autoAccept
    ? "PREPARING"
    : "PENDING";
  const mapped = mapNinetyNineFoodOrderToInternal(event.order, initialStatus);
  const created = await repo.insertMappedOrder(mapped);

  let confirmed = false;
  if (settings.autoAccept) {
    try {
      const res = await client.confirmOrder(event.order.external_order_id);
      confirmed = res.ok;
    } catch (err) {
      console.warn(
        "[99Food] Non-blocking auto-confirm error:",
        err
      );
    }
  }

  return {
    ok: true,
    status: 201,
    action: "created",
    orderId: created.id,
    displayNumber: created.display_number,
    confirmed,
  };
}

export async function syncStatusToNinetyNineFood(
  order: {
    origin: string;
    external_id: string | null;
    delivery_type: DeliveryType;
  },
  nextStatus: OrderStatus,
  client: NinetyNineFoodClient = createNinetyNineFoodClient()
): Promise<{ synced: boolean; action: string | null; message?: string }> {
  if (order.origin !== "99FOOD" || !order.external_id) {
    return { synced: false, action: null };
  }

  const action = mapStatusToNinetyNineFoodAction(
    nextStatus,
    order.delivery_type
  );
  if (!action) {
    return { synced: false, action: null };
  }

  try {
    let result;
    if (action === "CONFIRM") {
      result = await client.confirmOrder(order.external_id);
    } else if (action === "MARK_READY") {
      result = await client.markOrderReady(order.external_id);
    } else if (action === "DISPATCH") {
      result = await client.dispatchOrder(order.external_id);
    } else {
      result = await client.cancelOrder(order.external_id);
    }

    if (!result.ok) {
      console.warn("[99Food] Non-blocking status sync failure:", result.message);
    }
    return {
      synced: result.ok,
      action,
      message: result.message,
    };
  } catch (err) {
    console.warn("[99Food] Non-blocking status sync exception:", err);
    return {
      synced: false,
      action,
      message: err instanceof Error ? err.message : "Erro ao sincronizar 99Food",
    };
  }
}
