import { NextResponse } from "next/server";
import { requireAdminApi, requireStaffApi } from "@/lib/auth/server-admin";
import { categorySchema } from "@/lib/domain/admin-schemas";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET() {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("categories")
    .select("*")
    .order("sort_order", { ascending: true });

  if (error) {
    return NextResponse.json(
      { error: "Erro ao carregar categorias." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    categories: (data ?? []).map((c) => ({
      ...c,
      sort_order: Number(c.sort_order),
    })),
  });
}

export async function POST(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const parsed = categorySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Dados inválidos." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("categories")
    .insert(parsed.data)
    .select("*")
    .single();

  if (error) {
    return NextResponse.json(
      { error: "Erro ao criar categoria." },
      { status: 500 }
    );
  }

  return NextResponse.json({ category: data }, { status: 201 });
}
