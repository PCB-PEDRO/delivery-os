import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/server-admin";
import { isValidTrackingToken } from "@/lib/domain/tracking";
import { createAdminClient } from "@/lib/supabase/admin";
import type { OrderStatus } from "@/types/database";

export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

export interface AdminCourierLocationResponse {
  courier: { id: string; name: string };
  activeOrders: Array<{
    orderId: string;
    orderNumber: number;
    status: OrderStatus;
    trackingToken: string | null;
  }>;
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
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isValidTrackingToken(id)) {
    return NextResponse.json(
      { error: "ID de entregador inválido." },
      { status: 400, headers: NO_STORE }
    );
  }

  const admin = createAdminClient();

  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("id, full_name, role, active")
    .eq("id", id)
    .maybeSingle();

  if (profileError || !profile) {
    return NextResponse.json(
      { error: "Entregador não encontrado." },
      { status: 404, headers: NO_STORE }
    );
  }

  const { data: ordersData } = await admin
    .from("orders")
    .select("id, display_number, status, tracking_token")
    .eq("courier_id", id)
    .eq("status", "DISPATCHED")
    .eq("delivery_type", "DELIVERY")
    .order("created_at", { ascending: true });

  const activeOrders = (ordersData ?? []).map((row) => ({
    orderId: String(row.id),
    orderNumber: Number(row.display_number),
    status: row.status as OrderStatus,
    trackingToken:
      typeof row.tracking_token === "string" ? row.tracking_token : null,
  }));

  let location: AdminCourierLocationResponse["location"] = null;
  if (activeOrders.length > 0) {
    const activeOrderIds = activeOrders.map((o) => o.orderId);
    const { data: liveLoc, error: liveLocError } = await admin
      .from("order_live_locations")
      .select("lat, lng, accuracy, heading, updated_at")
      .in("order_id", activeOrderIds)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!liveLocError && liveLoc) {
      location = {
        lat: Number(liveLoc.lat),
        lng: Number(liveLoc.lng),
        accuracy:
          liveLoc.accuracy !== null && liveLoc.accuracy !== undefined
            ? Number(liveLoc.accuracy)
            : null,
        heading:
          liveLoc.heading !== null && liveLoc.heading !== undefined
            ? Number(liveLoc.heading)
            : null,
        updatedAt: String(liveLoc.updated_at),
      };
    }
  }

  const payload: AdminCourierLocationResponse = {
    courier: {
      id: String(profile.id),
      name: String(profile.full_name ?? "Entregador"),
    },
    activeOrders,
    location,
  };

  return NextResponse.json(payload, { status: 200, headers: NO_STORE });
}
