import { NextResponse } from "next/server";
import { handleAdminCreate } from "@/lib/auth/admin-crud";
import { requireStaffApi } from "@/lib/auth/server-admin";
import { productSchema } from "@/lib/domain/admin-schemas";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET() {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("products")
    .select("*")
    .order("name", { ascending: true });

  if (error) {
    return NextResponse.json(
      { error: "Erro ao carregar produtos." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    products: (data ?? []).map((p) => ({
      ...p,
      base_price: Number(p.base_price),
    })),
  });
}

export async function POST(request: Request) {
  return handleAdminCreate(request, "products", productSchema, "product");
}
