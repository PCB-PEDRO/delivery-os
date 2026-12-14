import { NextResponse } from "next/server";
import { requireCourierApi } from "@/lib/auth/server-courier";
import { courierLiveLocationSchema } from "@/lib/domain/tracking";
import { safeBroadcastOrderTracking } from "@/lib/orders/tracking-service";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

export async function POST(request: Request) {
  const auth = await requireCourierApi();
  if (!auth.ok) return auth.response;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "JSON inválido." },
      { status: 400, headers: NO_STORE }
    );
  }

  const parsed = courierLiveLocationSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Coordenadas inválidas." },
      { status: 400, headers: NO_STORE }
    );
  }

  const admin = createAdminClient();
  const nowIso = new Date().toISOString();

  const { data: activeOrdersData, error: ordersError } = await admin
    .from("orders")
    .select("id, tracking_token")
    .eq("courier_id", auth.user.id)
    .eq("status", "DISPATCHED")
    .eq("delivery_type", "DELIVERY");

  if (ordersError) {
    return NextResponse.json(
      { error: "Falha ao verificar entregas em rota." },
      { status: 500, headers: NO_STORE }
    );
  }

  const activeOrders = (activeOrdersData ?? []) as Array<{
    id: string;
    tracking_token?: string | null;
  }>;

  if (
    parsed.data.orderId &&
    !activeOrders.some((o) => o.id === parsed.data.orderId)
  ) {
    return NextResponse.json(
      { error: "Você não tem vínculo com esta entrega ativa." },
      { status: 403, headers: NO_STORE }
    );
  }

  const legacyPayload = {
    courier_id: auth.user.id,
    lat: parsed.data.lat,
    lng: parsed.data.lng,
    updated_at: nowIso,
  };

  const { data: legacyLocation, error: legacyError } = await admin
    .from("courier_locations")
    .upsert(legacyPayload, { onConflict: "courier_id" })
    .select("*")
    .single();

  if (legacyError) {
    return NextResponse.json(
      { error: "Falha ao atualizar localização GPS." },
      { status: 500, headers: NO_STORE }
    );
  }

  const targetOrders = parsed.data.orderId
    ? activeOrders.filter((o) => o.id === parsed.data.orderId)
    : activeOrders;

  const accuracy =
    parsed.data.accuracy !== undefined ? parsed.data.accuracy : null;
  const heading =
    parsed.data.heading !== undefined ? parsed.data.heading : null;

  if (targetOrders.length > 0) {
    const liveRows = targetOrders.map((order) => ({
      order_id: order.id,
      courier_id: auth.user.id,
      lat: parsed.data.lat,
      lng: parsed.data.lng,
      accuracy,
      heading,
      updated_at: nowIso,
    }));

    const { error: liveError } = await admin
      .from("order_live_locations")
      .upsert(liveRows, { onConflict: "order_id" });

    if (liveError) {
      return NextResponse.json(
        { error: "Falha ao salvar localização ao vivo da entrega." },
        { status: 500, headers: NO_STORE }
      );
    }

    await Promise.allSettled(
      targetOrders.map((order) =>
        safeBroadcastOrderTracking(order.tracking_token, "location_update", {
          lat: parsed.data.lat,
          lng: parsed.data.lng,
          accuracy,
          heading,
          updatedAt: nowIso,
        })
      )
    );
  }

  return NextResponse.json(
    {
      location: legacyLocation,
      updatedOrdersCount: targetOrders.length,
    },
    { status: 200, headers: NO_STORE }
  );
}
