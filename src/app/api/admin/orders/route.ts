import { NextResponse } from "next/server";
import { requireStaffApi } from "@/lib/auth/server-admin";
import { getMaceioTodayRange } from "@/lib/domain/order-status";
import { normalizeStoreSettings } from "@/lib/domain/store-settings";
import { createAdminClient } from "@/lib/supabase/admin";
import { queryCanonicalStoreSettingsRow } from "@/lib/supabase/store-settings";
import { roundCurrency } from "@/lib/utils/currency";
import type { CourierLocation, Order, OrderItem, Profile } from "@/types/database";

export const dynamic = "force-dynamic";

export interface OrderWithItems extends Order {
  items: OrderItem[];
}

function normalizeOrder(order: Order, items: OrderItem[]): OrderWithItems {
  return {
    ...order,
    display_number: Number(order.display_number),
    discount_amount: Number(order.discount_amount ?? 0),
    subtotal: Number(order.subtotal),
    delivery_fee: Number(order.delivery_fee ?? 0),
    total: Number(order.total),
    table_number: order.table_number ?? null,
    payment_status: order.payment_status ?? "PENDING",
    paid_at: order.paid_at ?? null,
    payment_notes: order.payment_notes ?? null,
    change_for:
      order.change_for !== null && order.change_for !== undefined
        ? Number(order.change_for)
        : null,
    courier_fee:
      order.courier_fee !== null && order.courier_fee !== undefined
        ? Number(order.courier_fee)
        : null,
    items: items.filter((it) => it.order_id === order.id),
  };
}

export async function GET(request: Request) {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const scope = searchParams.get("scope") === "all" ? "all" : "today";

  const admin = createAdminClient();

  let ordersQuery = admin
    .from("orders")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(200);

  if (scope === "today") {
    const { startIso, endIso } = getMaceioTodayRange();
    ordersQuery = ordersQuery.gte("created_at", startIso).lte("created_at", endIso);
  }

  const payLaterQuery = admin
    .from("orders")
    .select("*")
    .eq("payment_status", "PAY_LATER")
    .neq("status", "CANCELLED")
    .order("created_at", { ascending: false })
    .limit(200);

  const [
    ordersRes,
    payLaterRes,
    couriersRes,
    locationsRes,
    openCashRes,
    settingsRes,
  ] = await Promise.all([
    ordersQuery,
    payLaterQuery,
    admin
      .from("profiles")
      .select("id, full_name, phone, role, active")
      .eq("role", "COURIER")
      .eq("active", true)
      .order("full_name", { ascending: true }),
    admin.from("courier_locations").select("*"),
    admin
      .from("cash_registers")
      .select("id, opened_at, opening_balance")
      .eq("status", "OPEN")
      .limit(1)
      .maybeSingle(),
    queryCanonicalStoreSettingsRow(
      admin as unknown as Parameters<typeof queryCanonicalStoreSettingsRow>[0],
      "features_json"
    ),
  ]);

  if (ordersRes.error) {
    return NextResponse.json(
      { error: "Falha ao carregar pedidos." },
      { status: 500 }
    );
  }

  const orders = (ordersRes.data ?? []) as Order[];
  // Resilient fallback if migration 0003 has not been applied yet on DB
  const payLaterRaw = payLaterRes.error
    ? []
    : ((payLaterRes.data ?? []) as Order[]);

  const allOrderIds = Array.from(
    new Set([...orders.map((o) => o.id), ...payLaterRaw.map((o) => o.id)])
  );

  let items: OrderItem[] = [];
  if (allOrderIds.length > 0) {
    const { data: itemsData, error: itemsError } = await admin
      .from("order_items")
      .select("*")
      .in("order_id", allOrderIds);
    if (!itemsError && itemsData) {
      items = itemsData
        .map((it) => ({
          ...it,
          quantity: Number(it.quantity),
          unit_price: Number(it.unit_price),
          addons_json: Array.isArray(it.addons_json) ? it.addons_json : [],
        }))
        .sort((a, b) => {
          const tA = a.added_at ? new Date(String(a.added_at)).getTime() : 0;
          const tB = b.added_at ? new Date(String(b.added_at)).getTime() : 0;
          return tA - tB;
        });
    }
  }

  const ordersWithItems = orders.map((order) => normalizeOrder(order, items));
  const payLaterOrders = payLaterRaw.map((order) =>
    normalizeOrder(order, items)
  );
  const payLaterTotal = roundCurrency(
    payLaterOrders.reduce((acc, o) => acc + o.total, 0)
  );

  const openCashRegister =
    !openCashRes.error && openCashRes.data
      ? {
          id: String(openCashRes.data.id),
          opened_at: String(openCashRes.data.opened_at),
          opening_balance: Number(openCashRes.data.opening_balance ?? 0),
        }
      : null;

  const autoAcceptOrders = Boolean(
    normalizeStoreSettings(settingsRes.data).features_json.auto_accept_orders
  );

  return NextResponse.json(
    {
      orders: ordersWithItems,
      payLaterOrders,
      payLaterTotal,
      couriers: (couriersRes.data ?? []) as Profile[],
      courierLocations: (locationsRes.data ?? []) as CourierLocation[],
      openCashRegister,
      autoAcceptOrders,
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      },
    }
  );
}
