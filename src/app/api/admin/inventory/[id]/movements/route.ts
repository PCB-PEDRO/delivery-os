import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/server-admin";
import {
  convertInputToBaseQuantity,
  createInventoryMovementSchema,
  roundQuantity,
} from "@/lib/domain/inventory";
import { createAdminClient } from "@/lib/supabase/admin";
import type { InventoryUnitType } from "@/types/database";

export const dynamic = "force-dynamic";

export async function POST(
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

  const parsed = createInventoryMovementSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Movimentação inválida." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: item, error: itemError } = await admin
    .from("inventory_items")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (itemError || !item) {
    return NextResponse.json(
      { error: "Insumo não encontrado." },
      { status: 404 }
    );
  }

  let baseAmount: number;
  try {
    baseAmount = convertInputToBaseQuantity({
      amount: parsed.data.quantity,
      inputUnit: parsed.data.inputUnit,
      unitType: item.unit_type as InventoryUnitType,
      portionWeightGrams:
        item.portion_weight_grams !== null &&
        item.portion_weight_grams !== undefined
          ? Number(item.portion_weight_grams)
          : null,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unidade incompatível." },
      { status: 400 }
    );
  }

  let delta: number;
  if (parsed.data.type === "RESTOCK") {
    delta = Math.abs(baseAmount);
  } else if (parsed.data.type === "WASTE") {
    delta = -Math.abs(baseAmount);
  } else {
    // ADJUSTMENT preserves sign (+/-)
    delta = baseAmount;
  }

  const { data: movement, error: movError } = await admin
    .from("inventory_movements")
    .insert({
      inventory_item_id: id,
      type: parsed.data.type,
      quantity_delta: delta,
      reason: parsed.data.reason?.trim() || null,
      created_by: auth.user.id,
    })
    .select("*")
    .single();

  if (movError || !movement) {
    return NextResponse.json(
      { error: "Erro ao registrar movimentação de estoque." },
      { status: 500 }
    );
  }

  const nextQuantity = roundQuantity(Number(item.current_quantity ?? 0) + delta);
  const { data: updatedItem, error: updateError } = await admin
    .from("inventory_items")
    .update({
      current_quantity: nextQuantity,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select("*")
    .single();

  if (updateError || !updatedItem) {
    return NextResponse.json(
      { error: "Movimentação gravada, mas falha ao atualizar saldo." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    {
      item: {
        ...updatedItem,
        current_quantity: Number(updatedItem.current_quantity ?? 0),
        portion_weight_grams:
          updatedItem.portion_weight_grams !== null &&
          updatedItem.portion_weight_grams !== undefined
            ? Number(updatedItem.portion_weight_grams)
            : null,
        min_quantity: Number(updatedItem.min_quantity ?? 0),
      },
      movement: {
        ...movement,
        quantity_delta: Number(movement.quantity_delta),
      },
    },
    { status: 201 }
  );
}
