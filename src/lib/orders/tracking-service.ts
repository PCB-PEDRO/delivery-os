import {
  isValidTrackingToken,
  sanitizeOrderTrackingPayload,
  type PublicOrderTrackingData,
} from "@/lib/domain/tracking";
import { normalizeStoreSettings } from "@/lib/domain/store-settings";
import { safeCleanupStaleLocationsThrottled } from "@/lib/orders/maintenance-service";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAdminSupabaseEnv } from "@/lib/supabase/config";
import { queryCanonicalStoreSettingsRow } from "@/lib/supabase/store-settings";
import type {
  OrderDeliveryType,
  OrderPaymentMethod,
  OrderStatus,
  SelectedAddon,
  StoreSettings,
} from "@/types/database";

export function getTrackingChannelName(trackingToken: string): string {
  return `order-tracking:${trackingToken}`;
}

export async function safeBroadcastOrderTracking(
  trackingToken: string | null | undefined,
  event: "status_update" | "location_update",
  payload: Record<string, unknown>
): Promise<void> {
  if (!trackingToken) return;
  const env = getAdminSupabaseEnv();
  if (!env) return;

  try {
    await fetch(`${env.url}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: env.serviceRoleKey,
        Authorization: `Bearer ${env.serviceRoleKey}`,
      },
      body: JSON.stringify({
        messages: [
          {
            topic: getTrackingChannelName(trackingToken),
            event,
            payload,
          },
        ],
      }),
      signal: AbortSignal.timeout(2500),
    });
  } catch (err) {
    console.warn("[tracking-service] Non-blocking broadcast error:", err);
  }
}

export async function safeClearOrderLiveLocation(
  orderId: string
): Promise<void> {
  if (!orderId) return;
  try {
    const admin = createAdminClient();
    await admin.from("order_live_locations").delete().eq("order_id", orderId);
  } catch (err) {
    console.warn(
      "[tracking-service] Non-blocking live location cleanup error:",
      err
    );
  }
}

export async function safeNotifyOrderStatusChange(order: {
  id: string;
  status: OrderStatus;
  tracking_token?: string | null;
}): Promise<void> {
  if (order.status === "CONCLUDED" || order.status === "CANCELLED") {
    await safeClearOrderLiveLocation(order.id);
    // Fire-and-forget throttled cleanup of stale GPS logs (> 48h or finished orders)
    void safeCleanupStaleLocationsThrottled();
  }

  if (order.tracking_token) {
    await safeBroadcastOrderTracking(order.tracking_token, "status_update", {
      status: order.status,
      updatedAt: new Date().toISOString(),
    });
  }
}

export type GetTrackedOrderResult =
  | { ok: true; status: 200; data: PublicOrderTrackingData }
  | { ok: false; status: 400 | 404 | 503; error: string };

export async function getSanitizedOrderTrackingByToken(
  rawToken: string
): Promise<GetTrackedOrderResult> {
  const token = rawToken.trim();
  if (!isValidTrackingToken(token)) {
    return {
      ok: false,
      status: 400,
      error: "Token de acompanhamento inválido.",
    };
  }

  if (!getAdminSupabaseEnv()) {
    return {
      ok: false,
      status: 503,
      error: "Serviço de acompanhamento indisponível no momento.",
    };
  }

  const admin = createAdminClient();

  const { data: order, error: orderError } = await admin
    .from("orders")
    .select(
      "id, display_number, status, delivery_type, subtotal, delivery_fee, discount_amount, total, payment_method, courier_id, created_at, delivered_at, tracking_token"
    )
    .eq("tracking_token", token)
    .maybeSingle();

  if (orderError) {
    console.error("[getSanitizedOrderTrackingByToken] order error:", orderError);
    return {
      ok: false,
      status: 404,
      error: "Pedido não encontrado.",
    };
  }

  if (!order) {
    return {
      ok: false,
      status: 404,
      error: "Pedido não encontrado.",
    };
  }

  const hasAssignedCourier = Boolean(order.courier_id);
  const shouldExposeCourier =
    order.status === "DISPATCHED" &&
    order.delivery_type === "DELIVERY" &&
    hasAssignedCourier;

  const [itemsRes, storeRes, courierProfileRes, liveLocRes] = await Promise.all([
    admin
      .from("order_items")
      .select("product_name, quantity, unit_price, addons_json")
      .eq("order_id", order.id),
    queryCanonicalStoreSettingsRow(
      admin as unknown as Parameters<typeof queryCanonicalStoreSettingsRow>[0],
      "name, logo_url, whatsapp, theme_json"
    ),
    shouldExposeCourier
      ? admin
          .from("profiles")
          .select("full_name")
          .eq("id", order.courier_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    shouldExposeCourier
      ? admin
          .from("order_live_locations")
          .select("lat, lng, accuracy, heading, updated_at")
          .eq("order_id", order.id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  const normalizedStore = normalizeStoreSettings(
    (storeRes.data ?? null) as Record<string, unknown> | null
  );
  const storeForTracking: Pick<
    StoreSettings,
    "name" | "logo_url" | "whatsapp" | "theme_json"
  > = {
    name: normalizedStore.name,
    logo_url: normalizedStore.logo_url,
    whatsapp: normalizedStore.whatsapp,
    theme_json: normalizedStore.theme_json,
  };

  const payload = sanitizeOrderTrackingPayload({
    order: {
      display_number: Number(order.display_number),
      status: order.status as OrderStatus,
      delivery_type: order.delivery_type as OrderDeliveryType,
      subtotal: Number(order.subtotal ?? 0),
      delivery_fee: Number(order.delivery_fee ?? 0),
      discount_amount: Number(order.discount_amount ?? 0),
      total: Number(order.total ?? 0),
      payment_method: order.payment_method as OrderPaymentMethod,
      created_at: String(order.created_at),
      delivered_at: order.delivered_at ? String(order.delivered_at) : null,
    },
    items: (itemsRes.data ?? []).map((row) => ({
      product_name: String(row.product_name),
      quantity: Number(row.quantity),
      unit_price: Number(row.unit_price),
      addons_json: Array.isArray(row.addons_json)
        ? (row.addons_json as SelectedAddon[])
        : [],
    })),
    store: storeForTracking,
    hasAssignedCourier,
    courierFullName:
      courierProfileRes.data && "full_name" in courierProfileRes.data
        ? String(courierProfileRes.data.full_name ?? "")
        : null,
    liveLocation:
      !liveLocRes.error && liveLocRes.data
        ? {
            lat: Number(liveLocRes.data.lat),
            lng: Number(liveLocRes.data.lng),
            accuracy:
              liveLocRes.data.accuracy !== null &&
              liveLocRes.data.accuracy !== undefined
                ? Number(liveLocRes.data.accuracy)
                : null,
            heading:
              liveLocRes.data.heading !== null &&
              liveLocRes.data.heading !== undefined
                ? Number(liveLocRes.data.heading)
                : null,
            updated_at: String(liveLocRes.data.updated_at),
          }
        : null,
  });

  return {
    ok: true,
    status: 200,
    data: payload,
  };
}
