import { NextResponse } from "next/server";
import { handleStaffCreate } from "@/lib/auth/admin-crud";
import { requireStaffApi } from "@/lib/auth/server-admin";
import { addonItemSchema } from "@/lib/domain/admin-schemas";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET() {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("addon_items")
    .select("*")
    .order("name", { ascending: true });

  if (error) {
    return NextResponse.json(
      { error: "Erro ao carregar itens adicionais." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    addonItems: (data ?? []).map((i) => ({
      ...i,
      price: Number(i.price),
      description: i.description ? String(i.description) : null,
      is_featured: Boolean(i.is_featured),
    })),
  });
}

export async function POST(request: Request) {
  return handleStaffCreate(
    request,
    "addon_items",
    addonItemSchema,
    "addonItem"
  );
}
