import { NextResponse } from "next/server";
import { handleAdminDelete, parseAdminJson } from "@/lib/auth/admin-crud";
import { requireAdminApi } from "@/lib/auth/server-admin";
import { addonGroupSchema } from "@/lib/domain/admin-schemas";
import { createAdminClient } from "@/lib/supabase/admin";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const json = await parseAdminJson(request);
  if (!json.ok) return json.response;

  const partialSchema = addonGroupSchema.innerType().partial();
  const parsed = partialSchema.safeParse(json.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Dados inválidos." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: existing } = await admin
    .from("addon_groups")
    .select("min_select, max_select")
    .eq("id", id)
    .maybeSingle();

  const nextMin = parsed.data.min_select ?? existing?.min_select ?? 0;
  const nextMax = parsed.data.max_select ?? existing?.max_select ?? 1;
  if (nextMax > 0 && nextMax < nextMin) {
    return NextResponse.json(
      { error: "O máximo deve ser maior ou igual ao mínimo." },
      { status: 400 }
    );
  }

  const { data, error } = await admin
    .from("addon_groups")
    .update(parsed.data)
    .eq("id", id)
    .select("*")
    .single();

  if (error) {
    return NextResponse.json(
      { error: "Erro ao atualizar grupo de adicionais." },
      { status: 500 }
    );
  }

  return NextResponse.json({ addonGroup: data });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  return handleAdminDelete("addon_groups", id);
}
