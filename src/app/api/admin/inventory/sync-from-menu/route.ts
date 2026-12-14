import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/server-admin";
import {
  applyInventorySyncPlanSchema,
  extractInventoryPlanFromMenu,
  normalizeIngredientKey,
} from "@/lib/domain/inventory-from-menu";
import { createAdminClient } from "@/lib/supabase/admin";
import type {
  AddonGroup,
  AddonItem,
  Category,
  InventoryItem,
  Product,
  ProductInventoryRecipe,
} from "@/types/database";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  const [prodRes, catRes, grpRes, addonRes, invRes, recRes] =
    await Promise.all([
      admin.from("products").select("*").order("name", { ascending: true }),
      admin.from("categories").select("id, name"),
      admin.from("addon_groups").select("id, product_id, name"),
      admin
        .from("addon_items")
        .select("id, group_id, name, linked_product_id")
        .order("name", { ascending: true }),
      admin.from("inventory_items").select("*"),
      admin
        .from("product_inventory_recipes")
        .select("product_id, inventory_item_id"),
    ]);

  const firstError =
    prodRes.error ??
    catRes.error ??
    grpRes.error ??
    addonRes.error ??
    invRes.error ??
    recRes.error;

  if (firstError) {
    return NextResponse.json(
      { error: "Erro ao analisar cardápio para gerar insumos." },
      { status: 500 }
    );
  }

  const plan = extractInventoryPlanFromMenu({
    products: (prodRes.data ?? []) as Product[],
    categories: (catRes.data ?? []) as Pick<Category, "id" | "name">[],
    addonGroups: (grpRes.data ?? []) as Pick<
      AddonGroup,
      "id" | "product_id" | "name"
    >[],
    addonItems: (addonRes.data ?? []).map((a) => ({
      ...(a as Pick<AddonItem, "id" | "group_id" | "name" | "linked_product_id">),
      linked_product_id: a.linked_product_id ? String(a.linked_product_id) : null,
    })),
    existingInventoryItems: (invRes.data ?? []).map((inv) => ({
      ...(inv as Pick<
        InventoryItem,
        "id" | "name" | "unit_type" | "portion_weight_grams"
      >),
      portion_weight_grams:
        inv.portion_weight_grams !== null &&
        inv.portion_weight_grams !== undefined
          ? Number(inv.portion_weight_grams)
          : null,
    })),
    existingProductRecipes: (recRes.data ?? []) as Pick<
      ProductInventoryRecipe,
      "product_id" | "inventory_item_id"
    >[],
  });

  return NextResponse.json(plan, {
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
    },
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

  const parsed = applyInventorySyncPlanSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Plano de sincronização inválido.",
      },
      { status: 400 }
    );
  }

  const admin = createAdminClient();

  const { data: existingInvRows, error: existingInvErr } = await admin
    .from("inventory_items")
    .select("id, name");

  if (existingInvErr) {
    return NextResponse.json(
      { error: "Erro ao consultar insumos existentes." },
      { status: 500 }
    );
  }

  const existingByKey = new Map<string, string>(
    (existingInvRows ?? []).map((row) => [
      normalizeIngredientKey(String(row.name)),
      String(row.id),
    ])
  );

  const keyToInventoryId = new Map<string, string>();
  let createdItemsCount = 0;
  let reusedItemsCount = 0;

  for (const item of parsed.data.inventoryItems) {
    if (!item.included) continue;

    if (item.existing_inventory_item_id) {
      keyToInventoryId.set(item.temp_key, item.existing_inventory_item_id);
      reusedItemsCount += 1;
      continue;
    }

    const normKey = normalizeIngredientKey(item.name);
    const matchedId = existingByKey.get(normKey);
    if (matchedId) {
      keyToInventoryId.set(item.temp_key, matchedId);
      reusedItemsCount += 1;
      continue;
    }

    const portionGrams =
      item.unit_type === "WEIGHT_PORTION"
        ? (item.portion_weight_grams ?? 100)
        : null;
    const minQuantity =
      item.unit_type === "UNIT" ? 5 : Math.round((portionGrams ?? 100) * 5);

    const { data: created, error: createErr } = await admin
      .from("inventory_items")
      .insert({
        name: item.name.trim(),
        unit_type: item.unit_type,
        current_quantity: 0,
        portion_weight_grams: portionGrams,
        min_quantity: minQuantity,
        active: true,
      })
      .select("id")
      .single();

    if (createErr || !created) {
      return NextResponse.json(
        { error: `Erro ao criar insumo "${item.name}".` },
        { status: 500 }
      );
    }

    const createdId = String(created.id);
    existingByKey.set(normKey, createdId);
    keyToInventoryId.set(item.temp_key, createdId);
    createdItemsCount += 1;
  }

  const recipeRowsToUpsert: Array<{
    product_id: string;
    inventory_item_id: string;
    quantity_consumed: number;
  }> = [];

  const dedupedRecipes = new Map<string, number>();

  for (const pr of parsed.data.productRecipes) {
    for (const line of pr.lines) {
      if (!line.included) continue;
      const invId = keyToInventoryId.get(line.temp_key);
      if (!invId) continue;
      const pairKey = `${pr.product_id}::${invId}`;
      dedupedRecipes.set(
        pairKey,
        (dedupedRecipes.get(pairKey) ?? 0) + line.quantity_consumed
      );
    }
  }

  for (const [pairKey, quantityConsumed] of dedupedRecipes.entries()) {
    const [productId, inventoryItemId] = pairKey.split("::");
    if (productId && inventoryItemId) {
      recipeRowsToUpsert.push({
        product_id: productId,
        inventory_item_id: inventoryItemId,
        quantity_consumed: quantityConsumed,
      });
    }
  }

  let linkedRecipesCount = 0;
  if (recipeRowsToUpsert.length > 0) {
    const { error: upsertErr } = await admin
      .from("product_inventory_recipes")
      .upsert(recipeRowsToUpsert, {
        onConflict: "product_id,inventory_item_id",
      });

    if (upsertErr) {
      return NextResponse.json(
        { error: "Erro ao vincular fichas técnicas dos produtos." },
        { status: 500 }
      );
    }
    linkedRecipesCount = recipeRowsToUpsert.length;
  }

  let linkedAddonsCount = 0;
  for (const link of parsed.data.addonLinks) {
    if (!link.included) continue;
    const { data: updatedAddon, error: addonErr } = await admin
      .from("addon_items")
      .update({ linked_product_id: link.suggested_product_id })
      .eq("id", link.addon_item_id)
      .is("linked_product_id", null)
      .select("id");

    if (!addonErr && updatedAddon && updatedAddon.length > 0) {
      linkedAddonsCount += 1;
    }
  }

  return NextResponse.json({
    createdItemsCount,
    reusedItemsCount,
    linkedRecipesCount,
    linkedAddonsCount,
  });
}
