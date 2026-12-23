import { createIfoodHttpClient, type IfoodHttpClient } from "@/lib/ifood/client";
import { hasIfoodCredentials } from "@/lib/ifood/config";
import {
  mapIfoodOrderToInternal,
  mapStatusToIfoodAction,
} from "@/lib/ifood/mapper";
import type { IfoodOrderDetails, IfoodSyncResult } from "@/lib/ifood/types";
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
import { safeNotifyOrderStatusChange } from "@/lib/orders/tracking-service";
import { createAdminClient } from "@/lib/supabase/admin";
import { queryCanonicalStoreSettingsRow } from "@/lib/supabase/store-settings";
import type { DeliveryType, OrderStatus, SelectedAddon } from "@/types/database";

export interface IfoodSyncRepository {
  getAutoAcceptFlag(): Promise<boolean>;
  findOrderByExternalId(
    externalId: string
  ): Promise<{ id: string; display_number: number; status: OrderStatus } | null>;
  insertMappedOrder(
    mapped: ReturnType<typeof mapIfoodOrderToInternal>
  ): Promise<{ id: string; display_number: number }>;
  updateOrderStatusByExternalId(
    externalId: string,
    status: OrderStatus
  ): Promise<void>;
}

export class SupabaseIfoodSyncRepository implements IfoodSyncRepository {
  private get admin() {
    return createAdminClient();
  }

  async getAutoAcceptFlag(): Promise<boolean> {
    const { data } = await queryCanonicalStoreSettingsRow(
      this.admin as unknown as Parameters<
        typeof queryCanonicalStoreSettingsRow
      >[0],
      "auto_accept_ifood, features_json"
    );

    const features =
      data?.features_json && typeof data.features_json === "object"
        ? (data.features_json as Record<string, unknown>)
        : null;

    return Boolean(data?.auto_accept_ifood || features?.auto_accept_orders);
  }

  async findOrderByExternalId(
    externalId: string
  ): Promise<{ id: string; display_number: number; status: OrderStatus } | null> {
    const { data, error } = await this.admin
      .from("orders")
      .select("id, display_number, status")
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
    mapped: ReturnType<typeof mapIfoodOrderToInternal>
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
      throw orderError ?? new Error("Falha ao inserir pedido iFood no banco.");
    }

    if (mapped.items.length > 0) {
      let productsCatalog: CatalogMatchProduct[] = [];
      const prodWithSkuRes = await this.admin
        .from("products")
        .select("id, name, external_code");
      if (prodWithSkuRes.error && prodWithSkuRes.error.code === "42703") {
        const legacyProdsRes = await this.admin
          .from("products")
          .select("id, name");
        productsCatalog = (legacyProdsRes.data ?? []) as CatalogMatchProduct[];
      } else {
        productsCatalog = (prodWithSkuRes.data ?? []) as CatalogMatchProduct[];
      }

      let addonsCatalog: CatalogMatchAddon[] = [];
      const addonsWithSkuRes = await this.admin
        .from("addon_items")
        .select("id, name, external_code");
      if (addonsWithSkuRes.error && addonsWithSkuRes.error.code === "42703") {
        const legacyAddonsRes = await this.admin
          .from("addon_items")
          .select("id, name");
        addonsCatalog = (legacyAddonsRes.data ?? []) as CatalogMatchAddon[];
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

  async updateOrderStatusByExternalId(
    externalId: string,
    status: OrderStatus
  ): Promise<void> {
    const { data: currentOrder } = await this.admin
      .from("orders")
      .select("id, status, tracking_token")
      .eq("external_id", externalId)
      .maybeSingle();

    if (!currentOrder) return;
    if (
      currentOrder.status === status ||
      currentOrder.status === "CANCELLED" ||
      currentOrder.status === "CONCLUDED"
    ) {
      return;
    }

    const update: Record<string, unknown> = { status };
    if (status === "CONCLUDED") {
      update.delivered_at = new Date().toISOString();
    }
    const { data: updatedOrder } = await this.admin
      .from("orders")
      .update(update)
      .eq("id", currentOrder.id)
      .eq("status", currentOrder.status)
      .select("id, tracking_token")
      .maybeSingle();

    if (!updatedOrder?.id) return;

    if (status === "CANCELLED") {
      await safeRestoreInventoryForCanceledOrder(String(updatedOrder.id));
    }

    await safeNotifyOrderStatusChange({
      id: String(updatedOrder.id),
      status,
      tracking_token:
        typeof updatedOrder.tracking_token === "string"
          ? updatedOrder.tracking_token
          : null,
    });
  }
}

export interface IngestIfoodOrderResult {
  action: "created" | "duplicate";
  orderId: string;
  displayNumber: number;
  status: OrderStatus;
  autoAccepted: boolean;
}

export async function ingestIfoodOrder(
  orderDetails: IfoodOrderDetails,
  repo: IfoodSyncRepository,
  ifoodClient?: Pick<IfoodHttpClient, "confirmOrder">,
  options?: { confirmWithIfood?: boolean }
): Promise<IngestIfoodOrderResult> {
  const existing = await repo.findOrderByExternalId(orderDetails.id);
  if (existing) {
    return {
      action: "duplicate",
      orderId: existing.id,
      displayNumber: existing.display_number,
      status: existing.status,
      autoAccepted: false,
    };
  }

  const autoAccept = await repo.getAutoAcceptFlag();
  let initialStatus: OrderStatus = autoAccept ? "PREPARING" : "PENDING";
  let autoAccepted = autoAccept;

  if (autoAccept && options?.confirmWithIfood !== false && ifoodClient) {
    try {
      await ifoodClient.confirmOrder(orderDetails.id);
    } catch {
      // Keep order as PENDING if remote confirm failed so operator can confirm manually
      initialStatus = "PENDING";
      autoAccepted = false;
    }
  }

  const mapped = mapIfoodOrderToInternal(orderDetails, initialStatus);
  const created = await repo.insertMappedOrder(mapped);

  return {
    action: "created",
    orderId: created.id,
    displayNumber: created.display_number,
    status: initialStatus,
    autoAccepted,
  };
}

export interface PollIfoodSummary {
  eventsReceived: number;
  acknowledgedCount: number;
  createdCount: number;
  duplicateCount: number;
  errors: string[];
}

export async function pollIfoodEvents(
  ifoodClient: IfoodHttpClient,
  repo: IfoodSyncRepository
): Promise<PollIfoodSummary> {
  const events = await ifoodClient.pollEvents();
  const ackIds: string[] = [];
  const errors: string[] = [];
  let createdCount = 0;
  let duplicateCount = 0;

  for (const event of events) {
    try {
      const code = (event.code || event.fullCode || "").toUpperCase();

      if (code === "PLC" || code === "PLACED") {
        const details = await ifoodClient.getOrderDetails(event.orderId);
        const res = await ingestIfoodOrder(details, repo, ifoodClient);
        if (res.action === "created") {
          createdCount += 1;
        } else {
          duplicateCount += 1;
        }
      } else if (code === "CAN" || code === "CANCELLED") {
        await repo.updateOrderStatusByExternalId(event.orderId, "CANCELLED");
      } else if (code === "CON" || code === "CONCLUDED") {
        await repo.updateOrderStatusByExternalId(event.orderId, "CONCLUDED");
      }

      ackIds.push(event.id);
    } catch (err) {
      errors.push(
        err instanceof Error
          ? err.message
          : `Erro ao processar evento ${event.id}`
      );
    }
  }

  if (ackIds.length > 0) {
    await ifoodClient.acknowledgeEvents(ackIds);
  }

  return {
    eventsReceived: events.length,
    acknowledgedCount: ackIds.length,
    createdCount,
    duplicateCount,
    errors,
  };
}

export async function syncStatusToIfood(
  order: {
    origin: string;
    external_id: string | null;
    delivery_type: DeliveryType;
  },
  newStatus: OrderStatus,
  ifoodClientOverride?: Pick<
    IfoodHttpClient,
    "confirmOrder" | "dispatchOrder" | "readyToPickup" | "requestCancellation"
  >
): Promise<IfoodSyncResult> {
  if (order.origin !== "IFOOD" || !order.external_id) {
    return { synced: false, skipped: true };
  }

  const action = mapStatusToIfoodAction(newStatus, order.delivery_type);
  if (!action) {
    return { synced: false, skipped: true };
  }

  // Simulated orders (ifood-sim-*) are local-only test records
  if (order.external_id.startsWith("ifood-sim-") && !ifoodClientOverride) {
    return { synced: false, skipped: true, action };
  }

  if (!ifoodClientOverride && !hasIfoodCredentials()) {
    return {
      synced: false,
      skipped: true,
      action,
      error: "Credenciais iFood não configuradas; status atualizado apenas localmente.",
    };
  }

  try {
    const client = ifoodClientOverride ?? createIfoodHttpClient();
    switch (action) {
      case "confirm":
        await client.confirmOrder(order.external_id);
        break;
      case "dispatch":
        await client.dispatchOrder(order.external_id);
        break;
      case "readyToPickup":
        await client.readyToPickup(order.external_id);
        break;
      case "requestCancellation":
        await client.requestCancellation(order.external_id);
        break;
    }

    return { synced: true, skipped: false, action };
  } catch (err) {
    return {
      synced: false,
      skipped: false,
      action,
      error:
        err instanceof Error
          ? err.message
          : "Falha ao sincronizar status com o iFood.",
    };
  }
}
