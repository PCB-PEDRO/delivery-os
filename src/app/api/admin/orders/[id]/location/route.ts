import { NextResponse } from "next/server";
import { requireStaffApi } from "@/lib/auth/server-admin";
import { isValidTrackingToken } from "@/lib/domain/tracking";
import { createAdminClient } from "@/lib/supabase/admin";
import type { OrderDeliveryType, OrderStatus } from "@/types/database";

export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

export interface AdminOrderLocationResponse {
  orderId: string;
  orderNumber: number;
  status: OrderStatus;
  deliveryType: OrderDeliveryType;
  trackingToken: string | null;
  courier: { id: string; name: string } | null;
  location: {
    lat: number;
    lng: number;
    accuracy: number | null;
    heading: number | null;
    updatedAt: string;
  } | null;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isValidTrackingToken(id)) {
    return NextResponse.json(
      { error: "ID de pedido inválido." },
      { status: 400, headers: NO_STORE }
    );
  }

  const admin = createAdminClient();
  const { data: order, error: orderError } = await admin
    .from("orders")
    .select(
      "id, display_number, status, delivery_type, courier_id, tracking_token"
    )
    .eq("id", id)
    .maybeSingle();

  if (orderError || !order) {
    return NextResponse.json(
      { error: "Pedido não encontrado." },
      { status: 404, headers: NO_STORE }
    );
  }

  const isDispatched = order.status === "DISPATCHED";

  const [courierRes, liveLocRes] = await Promise.all([
    order.courier_id
      ? admin
          .from("profiles")
          .select("id, full_name")
          .eq("id", order.courier_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    isDispatched
      ? admin
          .from("order_live_locations")
          .select("lat, lng, accuracy, heading, updated_at")
          .eq("order_id", order.id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  const courier =
    courierRes.data && "id" in courierRes.data
      ? {
          id: String(courierRes.data.id),
          name: String(courierRes.data.full_name ?? "Entregador"),
        }
      : null;

  const location =
    isDispatched && !liveLocRes.error && liveLocRes.data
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
          updatedAt: String(liveLocRes.data.updated_at),
        }
      : null;

  const payload: AdminOrderLocationResponse = {
    orderId: String(order.id),
    orderNumber: Number(order.display_number),
    status: order.status as OrderStatus,
    deliveryType: order.delivery_type as OrderDeliveryType,
    trackingToken:
      typeof order.tracking_token === "string" ? order.tracking_token : null,
    courier,
    location,
  };

  return NextResponse.json(payload, { status: 200, headers: NO_STORE });
}
