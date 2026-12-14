import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/server-admin";
import { updateInventoryItemSchema } from "@/lib/domain/inventory";
import { createAdminClient } from "@/lib/supabase/admin";
import type { InventoryMovement } from "@/types/database";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const admin = createAdminClient();

  const [itemRes, movRes] = await Promise.all([
    admin.from("inventory_items").select("*").eq("id", id).maybeSingle(),
    admin
      .from("inventory_movements")
      .select("*")
      .eq("inventory_item_id", id)
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  if (itemRes.error || !itemRes.data) {
    return NextResponse.json(
      { error: "Insumo não encontrado." },
      { status: 404 }
    );
  }

  const movements: InventoryMovement[] = (movRes.data ?? []).map((m) => ({
    ...(m as InventoryMovement),
    quantity_delta: Number(m.quantity_delta),
  }));

  return NextResponse.json({
    item: {
      ...itemRes.data,
      current_quantity: Number(itemRes.data.current_quantity ?? 0),
      portion_weight_grams:
        itemRes.data.portion_weight_grams !== null &&
        itemRes.data.portion_weight_grams !== undefined
          ? Number(itemRes.data.portion_weight_grams)
          : null,
      min_quantity: Number(itemRes.data.min_quantity ?? 0),
    },
    movements,
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const parsed = updateInventoryItemSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Dados inválidos." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: current, error: fetchError } = await admin
    .from("inventory_items")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (fetchError || !current) {
    return NextResponse.json(
      { error: "Insumo não encontrado." },
      { status: 404 }
    );
  }

  const nextUnitType = parsed.data.unit_type ?? current.unit_type;
  const nextPortionWeight =
    parsed.data.portion_weight_grams !== undefined
      ? parsed.data.portion_weight_grams
      : current.portion_weight_grams;

  if (
    nextUnitType === "WEIGHT_PORTION" &&
    (!nextPortionWeight || Number(nextPortionWeight) <= 0)
  ) {
    return NextResponse.json(
      { error: "Informe o peso em gramas da porção (> 0)." },
      { status: 400 }
    );
  }

  const updatePayload: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (parsed.data.name !== undefined) updatePayload.name = parsed.data.name;
  if (parsed.data.unit_type !== undefined)
    updatePayload.unit_type = parsed.data.unit_type;
  if (parsed.data.min_quantity !== undefined)
    updatePayload.min_quantity = parsed.data.min_quantity;
  if (parsed.data.active !== undefined) updatePayload.active = parsed.data.active;
  if (nextUnitType === "UNIT") {
    updatePayload.portion_weight_grams = null;
  } else if (parsed.data.portion_weight_grams !== undefined) {
    updatePayload.portion_weight_grams = parsed.data.portion_weight_grams;
  }

  const { data, error } = await admin
    .from("inventory_items")
    .update(updatePayload)
    .eq("id", id)
    .select("*")
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: "Erro ao atualizar insumo." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    item: {
      ...data,
      current_quantity: Number(data.current_quantity ?? 0),
      portion_weight_grams:
        data.portion_weight_grams !== null &&
        data.portion_weight_grams !== undefined
          ? Number(data.portion_weight_grams)
          : null,
      min_quantity: Number(data.min_quantity ?? 0),
    },
  });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const admin = createAdminClient();
  const { error } = await admin.from("inventory_items").delete().eq("id", id);

  if (error) {
    return NextResponse.json(
      { error: "Erro ao excluir insumo." },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true });
}
