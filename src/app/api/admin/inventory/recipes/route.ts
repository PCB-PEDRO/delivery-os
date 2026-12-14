import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/server-admin";
import { saveRecipesSchema } from "@/lib/domain/inventory";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  const [prodRecRes, addonRecRes, prodRes, grpRes, itemRes, invRes] =
    await Promise.all([
      admin.from("product_inventory_recipes").select("*"),
      admin.from("addon_inventory_recipes").select("*"),
      admin.from("products").select("id, name, category_id, available").order("name"),
      admin.from("addon_groups").select("id, product_id, name").order("sort_order"),
      admin
        .from("addon_items")
        .select("id, group_id, name, available, linked_product_id")
        .order("name"),
      admin.from("inventory_items").select("*").order("name"),
    ]);

  const firstError =
    prodRecRes.error ??
    addonRecRes.error ??
    prodRes.error ??
    grpRes.error ??
    itemRes.error ??
    invRes.error;

  if (firstError) {
    return NextResponse.json(
      { error: "Erro ao carregar fichas técnicas." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    productRecipes: (prodRecRes.data ?? []).map((r) => ({
      ...r,
      quantity_consumed: Number(r.quantity_consumed),
    })),
    addonRecipes: (addonRecRes.data ?? []).map((r) => ({
      ...r,
      quantity_consumed: Number(r.quantity_consumed),
    })),
    products: prodRes.data ?? [],
    addonGroups: grpRes.data ?? [],
    addonItems: (itemRes.data ?? []).map((it) => ({
      ...it,
      linked_product_id: it.linked_product_id ? String(it.linked_product_id) : null,
    })),
    inventoryItems: (invRes.data ?? []).map((inv) => ({
      ...inv,
      current_quantity: Number(inv.current_quantity ?? 0),
      portion_weight_grams:
        inv.portion_weight_grams !== null &&
        inv.portion_weight_grams !== undefined
          ? Number(inv.portion_weight_grams)
          : null,
      min_quantity: Number(inv.min_quantity ?? 0),
    })),
  });
}

export async function PUT(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const parsed = saveRecipesSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Ficha técnica inválida." },
      { status: 400 }
    );
  }

  const { targetType, targetId, items } = parsed.data;
  const admin = createAdminClient();

  const table =
    targetType === "PRODUCT"
      ? "product_inventory_recipes"
      : "addon_inventory_recipes";
  const fkCol = targetType === "PRODUCT" ? "product_id" : "addon_item_id";

  // Deduplicate by inventory_item_id
  const deduped = new Map<string, number>();
  for (const row of items) {
    deduped.set(row.inventory_item_id, row.quantity_consumed);
  }

  const { error: deleteErr } = await admin
    .from(table)
    .delete()
    .eq(fkCol, targetId);

  if (deleteErr) {
    return NextResponse.json(
      { error: "Erro ao atualizar ficha técnica." },
      { status: 500 }
    );
  }

  let savedRows: unknown[] = [];
  if (deduped.size > 0) {
    const insertRows = Array.from(deduped.entries()).map(
      ([inventory_item_id, quantity_consumed]) => ({
        [fkCol]: targetId,
        inventory_item_id,
        quantity_consumed,
      })
    );
    const { data, error: insertErr } = await admin
      .from(table)
      .insert(insertRows)
      .select("*");

    if (insertErr) {
      return NextResponse.json(
        { error: "Erro ao salvar itens da ficha técnica." },
        { status: 500 }
      );
    }
    savedRows = data ?? [];
  }

  return NextResponse.json({ ok: true, recipes: savedRows });
}
