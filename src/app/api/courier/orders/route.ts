import { NextResponse } from "next/server";
import { requireCourierApi } from "@/lib/auth/server-courier";
import {
  calculateCourierEarnings,
  getMaceioPeriodRange,
} from "@/lib/domain/courier";
import { createAdminClient } from "@/lib/supabase/admin";
import type { CourierLocation, Order, OrderItem } from "@/types/database";

export interface CourierOrderWithItems extends Order {
  items: OrderItem[];
}

export async function GET() {
  const auth = await requireCourierApi();
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  const todayRange = getMaceioPeriodRange("today");

  const [activeRes, concludedTodayRes, locationRes] = await Promise.all([
    admin
      .from("orders")
      .select("*")
      .eq("courier_id", auth.user.id)
      .in("status", ["PREPARING", "DISPATCHED"])
      .order("created_at", { ascending: true }),
    admin
      .from("orders")
      .select("*")
      .eq("courier_id", auth.user.id)
      .eq("status", "CONCLUDED")
      .gte("created_at", todayRange.startIso),
    admin
      .from("courier_locations")
      .select("*")
      .eq("courier_id", auth.user.id)
      .maybeSingle(),
  ]);

  if (activeRes.error) {
    return NextResponse.json(
      { error: "Falha ao carregar entregas atribuídas." },
      { status: 500 }
    );
  }

  const activeOrders = (activeRes.data ?? []) as Order[];
  const activeIds = activeOrders.map((o) => o.id);

  let items: OrderItem[] = [];
  if (activeIds.length > 0) {
    const { data: itemsData } = await admin
      .from("order_items")
      .select("*")
      .in("order_id", activeIds);

    if (itemsData) {
      items = itemsData.map((it) => ({
        ...it,
        quantity: Number(it.quantity),
        unit_price: Number(it.unit_price),
        addons_json: Array.isArray(it.addons_json) ? it.addons_json : [],
      }));
    }
  }

  const ordersWithItems: CourierOrderWithItems[] = activeOrders.map((o) => ({
    ...o,
    display_number: Number(o.display_number),
    discount_amount: Number(o.discount_amount ?? 0),
    subtotal: Number(o.subtotal),
    delivery_fee: Number(o.delivery_fee ?? 0),
    total: Number(o.total),
    change_for:
      o.change_for !== null && o.change_for !== undefined
        ? Number(o.change_for)
        : null,
    courier_fee:
      o.courier_fee !== null && o.courier_fee !== undefined
        ? Number(o.courier_fee)
        : null,
    items: items.filter((it) => it.order_id === o.id),
  }));

  const todaySummary = calculateCourierEarnings(
    (concludedTodayRes.data ?? []) as Order[],
    auth.user.id,
    "today"
  );

  return NextResponse.json({
    courierId: auth.user.id,
    courierName: auth.profile.full_name,
    orders: ordersWithItems,
    todaySummary: {
      completedCount: todaySummary.completedCount,
      totalEarnings: todaySummary.totalEarnings,
    },
    lastLocation: (locationRes.data ?? null) as CourierLocation | null,
  });
}
