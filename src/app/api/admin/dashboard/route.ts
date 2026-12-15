import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/server-admin";
import {
  aggregateSalesDashboard,
  resolveDashboardDateRange,
} from "@/lib/domain/sales-dashboard";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Order, OrderItem } from "@/types/database";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const period = searchParams.get("period");
  const start = searchParams.get("start");
  const end = searchParams.get("end");

  const range = resolveDashboardDateRange(period, start, end);
  const admin = createAdminClient();

  try {
    const selectFields =
      "id, origin, delivery_type, status, payment_method, payment_status, delivery_fee, discount_amount, total, created_at, paid_at";

    const [createdRes, paidRes] = await Promise.all([
      admin
        .from("orders")
        .select(selectFields)
        .gte("created_at", range.startIso)
        .lte("created_at", range.endIso)
        .order("created_at", { ascending: true }),
      admin
        .from("orders")
        .select(selectFields)
        .gte("paid_at", range.startIso)
        .lte("paid_at", range.endIso)
        .order("created_at", { ascending: true }),
    ]);

    if (createdRes.error) {
      return NextResponse.json(
        { error: "Erro ao consultar vendas." },
        { status: 500 }
      );
    }

    type DashboardOrderRow = Pick<
      Order,
      | "id"
      | "origin"
      | "delivery_type"
      | "status"
      | "payment_method"
      | "payment_status"
      | "delivery_fee"
      | "discount_amount"
      | "total"
      | "created_at"
      | "paid_at"
    >;

    const ordersById = new Map<string, DashboardOrderRow>();
    for (const row of (createdRes.data ?? []) as DashboardOrderRow[]) {
      ordersById.set(String(row.id), row);
    }
    if (!paidRes.error && paidRes.data) {
      for (const row of paidRes.data as DashboardOrderRow[]) {
        ordersById.set(String(row.id), row);
      }
    }

    const orders = Array.from(ordersById.values());

    const activeOrderIds = orders
      .filter((o) => o.status !== "CANCELLED")
      .map((o) => o.id);

    let items: Pick<
      OrderItem,
      "order_id" | "product_name" | "quantity" | "unit_price"
    >[] = [];

    if (activeOrderIds.length > 0) {
      const { data: itemsData, error: itemsError } = await admin
        .from("order_items")
        .select("order_id, product_name, quantity, unit_price")
        .in("order_id", activeOrderIds);

      if (!itemsError && itemsData) {
        items = itemsData.map((row) => ({
          order_id: String(row.order_id),
          product_name: String(row.product_name),
          quantity: Number(row.quantity),
          unit_price: Number(row.unit_price),
        }));
      }
    }

    const summary = aggregateSalesDashboard({
      range,
      orders,
      items,
    });

    return NextResponse.json(summary, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    console.error("[api/admin/dashboard] GET error:", err);
    return NextResponse.json(
      { error: "Erro ao gerar dashboard de vendas." },
      { status: 500 }
    );
  }
}
