import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/server-admin";
import { SupabaseCustomerRepository } from "@/lib/orders/supabase-customer-repository";

export async function GET(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(request.url);
  const query = searchParams.get("q")?.trim() ?? "";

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
