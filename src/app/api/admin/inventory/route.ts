import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/server-admin";
import {
  createInventoryItemSchema,
  getInventoryStatus,
} from "@/lib/domain/inventory";
import { createAdminClient } from "@/lib/supabase/admin";
import type { InventoryItem, InventoryMovement } from "@/types/database";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  const [itemsRes, movRes] = await Promise.all([
    admin
      .from("inventory_items")
      .select("*")
      .order("name", { ascending: true }),
    admin
      .from("inventory_movements")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(30),
  ]);

  if (itemsRes.error) {
    return NextResponse.json(
      { error: "Erro ao carregar insumos do estoque." },
      { status: 500 }
    );
  }

  const items: InventoryItem[] = (itemsRes.data ?? []).map((row) => ({
    ...row,
    current_quantity: Number(row.current_quantity ?? 0),
    portion_weight_grams:
      row.portion_weight_grams !== null && row.portion_weight_grams !== undefined
        ? Number(row.portion_weight_grams)
        : null,
    min_quantity: Number(row.min_quantity ?? 0),
  }));

  let lowCount = 0;
  let outOfStockCount = 0;
  for (const item of items) {
    if (!item.active) continue;
    const status = getInventoryStatus(item.current_quantity, item.min_quantity);
    if (status === "OUT_OF_STOCK") {
      outOfStockCount += 1;
    } else if (status === "LOW") {
      lowCount += 1;
    }
  }

  const recentMovements: InventoryMovement[] = movRes.error
    ? []
    : (movRes.data ?? []).map((m) => ({
        ...(m as InventoryMovement),
        quantity_delta: Number(m.quantity_delta),
      }));

  return NextResponse.json(
    {
      items,
      summary: {
        total: items.length,
        lowCount,
        outOfStockCount,
      },
      recentMovements,
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      },
    }
  );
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

  const parsed = createInventoryItemSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Dados do insumo inválidos." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const insertData = {
    name: parsed.data.name,
    unit_type: parsed.data.unit_type,
    current_quantity: parsed.data.current_quantity,
    portion_weight_grams:
      parsed.data.unit_type === "WEIGHT_PORTION"
        ? parsed.data.portion_weight_grams ?? null
        : null,
    min_quantity: parsed.data.min_quantity,
    active: parsed.data.active,
  };

  const { data, error } = await admin
    .from("inventory_items")
    .insert(insertData)
    .select("*")
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: "Erro ao criar insumo no estoque." },
      { status: 500 }
    );
  }

  if (Number(data.current_quantity) > 0) {
    await admin.from("inventory_movements").insert({
      inventory_item_id: data.id,
      type: "RESTOCK",
      quantity_delta: Number(data.current_quantity),
      reason: "Saldo inicial no cadastro",
      created_by: auth.user.id,
    });
  }

  return NextResponse.json(
    {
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
    },
    { status: 201 }
  );
}
