import { z } from "zod";
import { normalizeAddonGroupPricingRule } from "@/lib/domain/addons";
import { isMissingTableError } from "@/lib/orders/supabase-order-repository";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSafeUuid } from "@/lib/utils/security";
import type {
  AddonGroup,
  AddonInventoryRecipe,
  AddonItem,
} from "@/types/database";

export type ApplyAddonGroupConflictStrategy = "skip" | "replace";

export const applyAddonGroupSchema = z.object({
  targetProductIds: z
    .array(z.string().refine(isSafeUuid, "ID de produto inválido."))
    .min(1, "Selecione pelo menos um produto de destino.")
    .max(200, "Selecione no máximo 200 produtos por vez."),
  conflictStrategy: z.enum(["skip", "replace"]).default("skip"),
});

export interface SourceAddonGroupSnapshot {
  group: AddonGroup;
  items: AddonItem[];
  recipes: AddonInventoryRecipe[];
}

export interface TargetProductGroupRow {
  id: string;
  product_id: string;
  name: string;
  sort_order: number;
}

export interface ApplyAddonGroupSummary {
  sourceGroupId: string;
  sourceGroupName: string;
  appliedCount: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  createdGroupIds: string[];
  skippedProductIds: string[];
}

export type ApplyAddonGroupResult =
  | { ok: true; data: ApplyAddonGroupSummary }
  | { ok: false; status: 400 | 404 | 500; error: string };

export interface AddonGroupReplicationRepository {
  getSourceGroupSnapshot(
    groupId: string
  ): Promise<SourceAddonGroupSnapshot | null>;
  getExistingProductIds(productIds: string[]): Promise<string[]>;
  getTargetProductGroups(
    productIds: string[]
  ): Promise<TargetProductGroupRow[]>;
  deleteAddonGroups(groupIds: string[]): Promise<void>;
  cloneGroupToProduct(params: {
    targetProductId: string;
    sortOrder: number;
    snapshot: SourceAddonGroupSnapshot;
  }): Promise<string>;
}

export function normalizeGroupNameKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

export async function applyAddonGroupToProductsService(
  sourceGroupId: string,
  rawBody: unknown,
  repo: AddonGroupReplicationRepository
): Promise<ApplyAddonGroupResult> {
  if (!isSafeUuid(sourceGroupId)) {
    return {
      ok: false,
      status: 400,
      error: "ID do grupo de adicionais inválido.",
    };
  }

  const parsed = applyAddonGroupSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      error:
        parsed.error.issues[0]?.message ??
        "Dados inválidos para aplicar o grupo de adicionais.",
    };
  }

  const snapshot = await repo.getSourceGroupSnapshot(sourceGroupId);
  if (!snapshot) {
    return {
      ok: false,
      status: 404,
      error: "Grupo de adicionais de origem não encontrado.",
    };
  }

  const uniqueTargetIds = Array.from(
    new Set(parsed.data.targetProductIds)
  ).filter((pid) => pid !== snapshot.group.product_id);

  if (uniqueTargetIds.length === 0) {
    return {
      ok: false,
      status: 400,
      error: "Selecione ao menos um produto diferente do produto de origem.",
    };
  }

  const existingIds = await repo.getExistingProductIds(uniqueTargetIds);
  const existingSet = new Set(existingIds);
  const validTargetIds = uniqueTargetIds.filter((pid) => existingSet.has(pid));

  if (validTargetIds.length === 0) {
    return {
      ok: false,
      status: 404,
      error: "Nenhum produto de destino válido encontrado.",
    };
  }

  const targetGroups = await repo.getTargetProductGroups(validTargetIds);
  const groupsByProduct = new Map<string, TargetProductGroupRow[]>();
  for (const row of targetGroups) {
    const list = groupsByProduct.get(row.product_id) ?? [];
    list.push(row);
    groupsByProduct.set(row.product_id, list);
  }

  const sourceNameKey = normalizeGroupNameKey(snapshot.group.name);
  const { conflictStrategy } = parsed.data;

  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  const createdGroupIds: string[] = [];
  const skippedProductIds: string[] = [];

  for (const targetProductId of validTargetIds) {
    const existingForProduct = groupsByProduct.get(targetProductId) ?? [];
    const conflictingGroups = existingForProduct.filter(
      (g) => normalizeGroupNameKey(g.name) === sourceNameKey
    );

    if (conflictingGroups.length > 0) {
      if (conflictStrategy === "skip") {
        skippedCount += 1;
        skippedProductIds.push(targetProductId);
        continue;
      }

      const sortOrder = conflictingGroups[0]!.sort_order;
      await repo.deleteAddonGroups(conflictingGroups.map((g) => g.id));
      const newGroupId = await repo.cloneGroupToProduct({
        targetProductId,
        sortOrder,
        snapshot,
      });
      createdGroupIds.push(newGroupId);
      updatedCount += 1;
      continue;
    }

    const sortOrder =
      existingForProduct.length > 0
        ? Math.max(...existingForProduct.map((g) => g.sort_order)) + 1
        : snapshot.group.sort_order;

    const newGroupId = await repo.cloneGroupToProduct({
      targetProductId,
      sortOrder,
      snapshot,
    });
    createdGroupIds.push(newGroupId);
    createdCount += 1;
  }

  return {
    ok: true,
    data: {
      sourceGroupId: snapshot.group.id,
      sourceGroupName: snapshot.group.name,
      appliedCount: createdCount + updatedCount,
      createdCount,
      updatedCount,
      skippedCount,
      createdGroupIds,
      skippedProductIds,
    },
  };
}

function isMissingColumnError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error ? String(error.code) : "";
  const message = "message" in error ? String(error.message) : "";
  return (
    code === "42703" ||
    code === "PGRST204" ||
    message.includes("column") ||
    message.includes("schema cache")
  );
}

export class SupabaseAddonGroupReplicationRepository
  implements AddonGroupReplicationRepository
{
  private get client() {
    return createAdminClient();
  }

  async getSourceGroupSnapshot(
    groupId: string
  ): Promise<SourceAddonGroupSnapshot | null> {
    const { data: groupData, error: groupError } = await this.client
      .from("addon_groups")
      .select("*")
      .eq("id", groupId)
      .maybeSingle();

    if (groupError) throw groupError;
    if (!groupData) return null;

    const group: AddonGroup = {
      id: String(groupData.id),
      product_id: String(groupData.product_id),
      name: String(groupData.name),
      min_select: Number(groupData.min_select ?? 0),
      max_select: Number(groupData.max_select ?? 1),
      sort_order: Number(groupData.sort_order ?? 0),
      pricing_rule: normalizeAddonGroupPricingRule(groupData.pricing_rule),
    };

    const { data: itemsData, error: itemsError } = await this.client
      .from("addon_items")
      .select("*")
      .eq("group_id", groupId)
      .order("name", { ascending: true });

    if (itemsError) throw itemsError;

    const items: AddonItem[] = (itemsData ?? []).map((item) => ({
      id: String(item.id),
      group_id: String(item.group_id),
      name: String(item.name),
      description:
        item.description !== null && item.description !== undefined
          ? String(item.description)
          : null,
      price: Number(item.price ?? 0),
      available: Boolean(item.available),
      is_featured: Boolean(item.is_featured),
      external_code:
        item.external_code !== null && item.external_code !== undefined
          ? String(item.external_code)
          : null,
      linked_product_id:
        item.linked_product_id !== null && item.linked_product_id !== undefined
          ? String(item.linked_product_id)
          : null,
    }));

    let recipes: AddonInventoryRecipe[] = [];
    if (items.length > 0) {
      const itemIds = items.map((item) => item.id);
      const { data: recipeData, error: recipeError } = await this.client
        .from("addon_inventory_recipes")
        .select("id, addon_item_id, inventory_item_id, quantity_consumed")
        .in("addon_item_id", itemIds);

      if (recipeError) {
        if (!isMissingTableError(recipeError)) {
          throw recipeError;
        }
      } else if (Array.isArray(recipeData)) {
        recipes = recipeData.map((r) => ({
          id: String(r.id),
          addon_item_id: String(r.addon_item_id),
          inventory_item_id: String(r.inventory_item_id),
          quantity_consumed: Number(r.quantity_consumed),
        }));
      }
    }

    return { group, items, recipes };
  }

  async getExistingProductIds(productIds: string[]): Promise<string[]> {
    if (productIds.length === 0) return [];
    const { data, error } = await this.client
      .from("products")
      .select("id")
      .in("id", productIds);

    if (error) throw error;
    return (data ?? []).map((row) => String(row.id));
  }

  async getTargetProductGroups(
    productIds: string[]
  ): Promise<TargetProductGroupRow[]> {
    if (productIds.length === 0) return [];
    const { data, error } = await this.client
      .from("addon_groups")
      .select("id, product_id, name, sort_order")
      .in("product_id", productIds);

    if (error) throw error;
    return (data ?? []).map((row) => ({
      id: String(row.id),
      product_id: String(row.product_id),
      name: String(row.name),
      sort_order: Number(row.sort_order ?? 0),
    }));
  }

  async deleteAddonGroups(groupIds: string[]): Promise<void> {
    if (groupIds.length === 0) return;
    const { error } = await this.client
      .from("addon_groups")
      .delete()
      .in("id", groupIds);

    if (error) throw error;
  }

  async cloneGroupToProduct(params: {
    targetProductId: string;
    sortOrder: number;
    snapshot: SourceAddonGroupSnapshot;
  }): Promise<string> {
    const { targetProductId, sortOrder, snapshot } = params;

    const pricingRule = normalizeAddonGroupPricingRule(snapshot.group.pricing_rule);
    let createdGroup: { id: string } | null = null;
    const primaryGroupInsert = await this.client
      .from("addon_groups")
      .insert({
        product_id: targetProductId,
        name: snapshot.group.name,
        min_select: snapshot.group.min_select,
        max_select: snapshot.group.max_select,
        sort_order: sortOrder,
        pricing_rule: pricingRule,
      })
      .select("id")
      .single();

    if (primaryGroupInsert.error) {
      if (!isMissingColumnError(primaryGroupInsert.error)) {
        throw primaryGroupInsert.error;
      }
      const fallbackGroupInsert = await this.client
        .from("addon_groups")
        .insert({
          product_id: targetProductId,
          name: snapshot.group.name,
          min_select: snapshot.group.min_select,
          max_select: snapshot.group.max_select,
          sort_order: sortOrder,
        })
        .select("id")
        .single();
      if (fallbackGroupInsert.error || !fallbackGroupInsert.data) {
        throw (
          fallbackGroupInsert.error ??
          new Error("Falha ao criar grupo de adicionais.")
        );
      }
      createdGroup = { id: String(fallbackGroupInsert.data.id) };
    } else if (!primaryGroupInsert.data) {
      throw new Error("Falha ao criar grupo de adicionais.");
    } else {
      createdGroup = { id: String(primaryGroupInsert.data.id) };
    }

    const newGroupId = String(createdGroup.id);
    if (snapshot.items.length === 0) {
      return newGroupId;
    }

    const recipesBySourceItem = new Map<string, AddonInventoryRecipe[]>();
    for (const recipe of snapshot.recipes) {
      const list = recipesBySourceItem.get(recipe.addon_item_id) ?? [];
      list.push(recipe);
      recipesBySourceItem.set(recipe.addon_item_id, list);
    }

    const sourceToNewItemId = new Map<string, string>();
    const fullItemRows = snapshot.items.map((item) => ({
      group_id: newGroupId,
      name: item.name,
      description: item.description ?? null,
      price: item.price,
      available: item.available,
      is_featured: Boolean(item.is_featured),
      linked_product_id:
        item.linked_product_id && item.linked_product_id !== targetProductId
          ? item.linked_product_id
          : null,
      external_code: item.external_code ?? null,
    }));

    let insertedItems: Array<{ id: string }> | null = null;
    const fullInsert = await this.client
      .from("addon_items")
      .insert(fullItemRows)
      .select("id");

    if (fullInsert.error) {
      if (!isMissingColumnError(fullInsert.error)) {
        throw fullInsert.error;
      }

      const pre0014Rows = snapshot.items.map((item) => ({
        group_id: newGroupId,
        name: item.name,
        price: item.price,
        available: item.available,
        linked_product_id:
          item.linked_product_id && item.linked_product_id !== targetProductId
            ? item.linked_product_id
            : null,
        external_code: item.external_code ?? null,
      }));
      const pre0014Insert = await this.client
        .from("addon_items")
        .insert(pre0014Rows)
        .select("id");

      if (pre0014Insert.error) {
        if (!isMissingColumnError(pre0014Insert.error)) {
          throw pre0014Insert.error;
        }
        const fallbackWithLinkRows = snapshot.items.map((item) => ({
          group_id: newGroupId,
          name: item.name,
          price: item.price,
          available: item.available,
          linked_product_id:
            item.linked_product_id && item.linked_product_id !== targetProductId
              ? item.linked_product_id
              : null,
        }));
        const linkInsert = await this.client
          .from("addon_items")
          .insert(fallbackWithLinkRows)
          .select("id");

        if (linkInsert.error) {
          if (!isMissingColumnError(linkInsert.error)) {
            throw linkInsert.error;
          }
          const basicRows = snapshot.items.map((item) => ({
            group_id: newGroupId,
            name: item.name,
            price: item.price,
            available: item.available,
          }));
          const basicInsert = await this.client
            .from("addon_items")
            .insert(basicRows)
            .select("id");
          if (basicInsert.error) {
            throw basicInsert.error;
          }
          insertedItems = (basicInsert.data ?? []).map((row) => ({
            id: String(row.id),
          }));
        } else {
          insertedItems = (linkInsert.data ?? []).map((row) => ({
            id: String(row.id),
          }));
        }
      } else {
        insertedItems = (pre0014Insert.data ?? []).map((row) => ({
          id: String(row.id),
        }));
      }
    } else {
      insertedItems = (fullInsert.data ?? []).map((row) => ({
        id: String(row.id),
      }));
    }

    if (insertedItems) {
      for (let idx = 0; idx < snapshot.items.length; idx += 1) {
        const srcItem = snapshot.items[idx];
        const newItem = insertedItems[idx];
        if (srcItem && newItem) {
          sourceToNewItemId.set(srcItem.id, newItem.id);
        }
      }
    }

    const recipeInsertRows: Array<{
      addon_item_id: string;
      inventory_item_id: string;
      quantity_consumed: number;
    }> = [];

    for (const [sourceItemId, newItemId] of sourceToNewItemId.entries()) {
      const itemRecipes = recipesBySourceItem.get(sourceItemId) ?? [];
      for (const r of itemRecipes) {
        recipeInsertRows.push({
          addon_item_id: newItemId,
          inventory_item_id: r.inventory_item_id,
          quantity_consumed: r.quantity_consumed,
        });
      }
    }

    if (recipeInsertRows.length > 0) {
      const { error: recipeInsertError } = await this.client
        .from("addon_inventory_recipes")
        .insert(recipeInsertRows);
      if (recipeInsertError && !isMissingTableError(recipeInsertError)) {
        throw recipeInsertError;
      }
    }

    return newGroupId;
  }
}
