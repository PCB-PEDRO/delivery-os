import { NextResponse } from "next/server";
import { handleAdminCreate } from "@/lib/auth/admin-crud";
import { requireStaffApi } from "@/lib/auth/server-admin";
import { couponSchema } from "@/lib/domain/admin-schemas";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET() {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("coupons")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json(
      { error: "Erro ao carregar cupons." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    coupons: (data ?? []).map((c) => ({
      ...c,
      discount_value: Number(c.discount_value),
      min_order_value: Number(c.min_order_value),
      max_uses:
        c.max_uses !== null && c.max_uses !== undefined
          ? Number(c.max_uses)
          : null,
      current_uses: Number(c.current_uses ?? 0),
    })),
  });
}

export async function POST(request: Request) {
  return handleAdminCreate(request, "coupons", couponSchema, "coupon");
}
