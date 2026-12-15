import { NextResponse } from "next/server";
import { requireStaffApi } from "@/lib/auth/server-admin";
import { SupabaseCustomerRepository } from "@/lib/orders/supabase-customer-repository";

export async function GET(request: Request) {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const query = (searchParams.get("q")?.trim() ?? "").slice(0, 80);

  if (query.length < 2) {
    return NextResponse.json({ customers: [] });
  }

  try {
    const repo = new SupabaseCustomerRepository();
    const customers = await repo.search(query, 8);
    return NextResponse.json({ customers });
  } catch (err) {
    console.error("[api/admin/customers] GET error:", err);
    return NextResponse.json(
      { error: "Erro ao buscar clientes." },
      { status: 500 }
    );
  }
}
