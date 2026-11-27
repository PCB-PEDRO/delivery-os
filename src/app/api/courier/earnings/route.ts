import { NextResponse } from "next/server";
import { requireCourierApi } from "@/lib/auth/server-courier";
import {
  calculateCourierEarnings,
  getMaceioPeriodRange,
  type EarningsPeriod,
} from "@/lib/domain/courier";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Order } from "@/types/database";

export async function GET(request: Request) {
  const auth = await requireCourierApi();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const rawPeriod = searchParams.get("period");
  const period: EarningsPeriod =
    rawPeriod === "week" || rawPeriod === "month" ? rawPeriod : "today";

  const range = getMaceioPeriodRange(period);
  const admin = createAdminClient();

  // Pull concluded orders from a slightly padded lower bound to safely handle delivered_at vs created_at
  const paddedStart = new Date(
    new Date(range.startIso).getTime() - 24 * 3600 * 1000
  ).toISOString();

  const { data, error } = await admin
    .from("orders")
    .select(
      "id, display_number, courier_id, status, courier_fee, customer_name, address_json, delivered_at, created_at"
    )
    .eq("courier_id", auth.user.id)
    .eq("status", "CONCLUDED")
    .gte("created_at", paddedStart)
    .order("delivered_at", { ascending: false });

  if (error) {
    return NextResponse.json(
      { error: "Erro ao carregar extrato de ganhos." },
      { status: 500 }
    );
  }

  const summary = calculateCourierEarnings(
    (data ?? []) as Order[],
    auth.user.id,
    period
  );

  return NextResponse.json({
    period,
    ...summary,
  });
}
