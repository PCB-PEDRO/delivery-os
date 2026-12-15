import {
  resolveOrderInventoryDeductions,
  resolveOrderItemEditInventoryDeltas,
  roundQuantity,
  type OrderItemForInventory,
} from "@/lib/domain/inventory";
import { isMissingTableError } from "@/lib/orders/supabase-order-repository";
import { createAdminClient } from "@/lib/supabase/admin";
import type {
  AddonInventoryRecipe,
  AddonItem,
  InventoryItem,
  InventoryMovement,
  InventoryMovementType,
  ProductInventoryRecipe,
} from "@/types/database";

export interface InventoryServiceRepository {
  getAllInventoryItems(): Promise<InventoryItem[]>;
  getInventoryItemById(id: string): Promise<InventoryItem | null>;
  getProductRecipesByProductIds(
    productIds: string[]
  ): Promise<ProductInventoryRecipe[]>;
  getAddonRecipesByAddonIds(
    addonIds: string[]
  ): Promise<AddonInventoryRecipe[]>;
  getAddonItemsByIds(
    addonIds: string[]
  ): Promise<Pick<AddonItem, "id" | "linked_product_id">[]>;
  insertMovementIdempotent(input: {
    inventory_item_id: string;
    type: InventoryMovementType;
    quantity_delta: number;
    order_id: string | null;
    order_item_id: string | null;
    reason: string | null;
    created_by: string | null;
  }): Promise<{ inserted: boolean; movement: InventoryMovement | null }>;
  adjustInventoryItemQuantity(
    inventoryItemId: string,
    quantityDelta: number
  ): Promise<void>;
  getSaleMovementsByOrderId(orderId: string): Promise<InventoryMovement[]>;
  getOrderStockMovementsByOrderId?(orderId: string): Promise<InventoryMovement[]>;
  updateLinkedAddonsAvailability(
    productId: string,
    available: boolean
  ): Promise<number>;
}

export class SupabaseInventoryRepository implements InventoryServiceRepository {
  private get client() {
    return createAdminClient();
  }

  async getAllInventoryItems(): Promise<InventoryItem[]> {
    const { data, error } = await this.client
      .from("inventory_items")
      .select("*")
      .order("name", { ascending: true });

    if (error) throw error;
    return (data ?? []).map((row) => ({
      ...row,
      current_quantity: Number(row.current_quantity ?? 0),
      portion_weight_grams:
        row.portion_weight_grams !== null &&
        row.portion_weight_grams !== undefined
          ? Number(row.portion_weight_grams)
          : null,
      min_quantity: Number(row.min_quantity ?? 0),
    }));
  }

  async getInventoryItemById(id: string): Promise<InventoryItem | null> {
    const { data, error } = await this.client
      .from("inventory_items")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (error) throw error;
    if (!data) return null;

    return {
      ...data,
      current_quantity: Number(data.current_quantity ?? 0),
      portion_weight_grams:
        data.portion_weight_grams !== null &&
        data.portion_weight_grams !== undefined
          ? Number(data.portion_weight_grams)
          : null,
      min_quantity: Number(data.min_quantity ?? 0),
    };
  }

  async getProductRecipesByProductIds(
    productIds: string[]
  ): Promise<ProductInventoryRecipe[]> {
    if (productIds.length === 0) return [];
    const { data, error } = await this.client
      .from("product_inventory_recipes")
      .select("*")
      .in("product_id", productIds);

    if (error) throw error;
    return (data ?? []).map((row) => ({
      ...row,
      quantity_consumed: Number(row.quantity_consumed),
    }));
  }

  async getAddonRecipesByAddonIds(
    addonIds: string[]
  ): Promise<AddonInventoryRecipe[]> {
    if (addonIds.length === 0) return [];
    const { data, error } = await this.client
      .from("addon_inventory_recipes")
      .select("*")
      .in("addon_item_id", addonIds);

    if (error) throw error;
    return (data ?? []).map((row) => ({
      ...row,
      quantity_consumed: Number(row.quantity_consumed),
    }));
  }

  async getAddonItemsByIds(
    addonIds: string[]
  ): Promise<Pick<AddonItem, "id" | "linked_product_id">[]> {
    if (addonIds.length === 0) return [];
    const { data, error } = await this.client
      .from("addon_items")
      .select("id, linked_product_id")
      .in("id", addonIds);

    if (error) throw error;
    return (data ?? []).map((row) => ({
      id: String(row.id),
      linked_product_id: row.linked_product_id
        ? String(row.linked_product_id)
        : null,
    }));
  }

  async insertMovementIdempotent(input: {
    inventory_item_id: string;
    type: InventoryMovementType;
    quantity_delta: number;
    order_id: string | null;
    order_item_id: string | null;
    reason: string | null;
    created_by: string | null;
  }): Promise<{ inserted: boolean; movement: InventoryMovement | null }> {
    const { data, error } = await this.client
      .from("inventory_movements")
      .insert(input)
      .select("*")
      .single();

    if (error) {
      if (error.code === "23505") {
        return { inserted: false, movement: null };
      }
      throw error;
    }

    return {
      inserted: true,
      movement: {
        ...(data as InventoryMovement),
        quantity_delta: Number(data.quantity_delta),
      },
    };
  }

  async adjustInventoryItemQuantity(
    inventoryItemId: string,
    quantityDelta: number
  ): Promise<void> {
    const current = await this.getInventoryItemById(inventoryItemId);
    if (!current) return;

    const nextQuantity = roundQuantity(
      Number(current.current_quantity) + quantityDelta
    );

    const { error } = await this.client
      .from("inventory_items")
      .update({
        current_quantity: nextQuantity,
        updated_at: new Date().toISOString(),
      })
      .eq("id", inventoryItemId);

    if (error) throw error;
  }

  async getSaleMovementsByOrderId(
    orderId: string
  ): Promise<InventoryMovement[]> {
    const { data, error } = await this.client
      .from("inventory_movements")
      .select("*")
      .eq("order_id", orderId)
      .eq("type", "SALE");

    if (error) throw error;
    return (data ?? []).map((row) => ({
      ...(row as InventoryMovement),
      quantity_delta: Number(row.quantity_delta),
    }));
  }

  async getOrderStockMovementsByOrderId(
    orderId: string
  ): Promise<InventoryMovement[]> {
    const { data, error } = await this.client
      .from("inventory_movements")
      .select("*")
      .eq("order_id", orderId)
      .in("type", ["SALE", "ADJUSTMENT"]);

    if (error) throw error;
    return (data ?? []).map((row) => ({
      ...(row as InventoryMovement),
      quantity_delta: Number(row.quantity_delta),
    }));
  }

  async updateLinkedAddonsAvailability(
    productId: string,
    available: boolean
  ): Promise<number> {
    const { data, error } = await this.client
      .from("addon_items")
      .update({ available })
      .eq("linked_product_id", productId)
      .select("id");

    if (error) throw error;
    return (data ?? []).length;
  }
}

export async function deductInventoryForOrderItems(
  input: {
    orderId: string;
    items: OrderItemForInventory[];
    createdBy?: string | null;
  },
  repo: InventoryServiceRepository = new SupabaseInventoryRepository()
): Promise<{ deductedCount: number }> {
  if (input.items.length === 0) {
    return { deductedCount: 0 };
  }

  const addonIds = Array.from(
    new Set(
      input.items.flatMap((it) =>
        (it.addons_json ?? []).map((a) => a.item_id).filter(Boolean)
      )
    )
  );

  const [inventoryItems, addonItems, addonRecipes] = await Promise.all([
    repo.getAllInventoryItems(),
    repo.getAddonItemsByIds(addonIds),
    repo.getAddonRecipesByAddonIds(addonIds),
  ]);

  if (inventoryItems.length === 0) {
    return { deductedCount: 0 };
  }

  const productIds = Array.from(
    new Set([
      ...input.items
        .map((it) => it.product_id)
        .filter((id): id is string => Boolean(id)),
      ...addonItems
        .map((a) => a.linked_product_id)
        .filter((id): id is string => Boolean(id)),
    ])
  );

  const productRecipes = await repo.getProductRecipesByProductIds(productIds);
  if (productRecipes.length === 0 && addonRecipes.length === 0) {
    return { deductedCount: 0 };
  }

  const deductions = resolveOrderInventoryDeductions({
    items: input.items,
    inventoryItems,
    productRecipes,
    addonRecipes,
    addonItems,
  });

  let deductedCount = 0;
  for (const deduction of deductions) {
    const res = await repo.insertMovementIdempotent({
      inventory_item_id: deduction.inventory_item_id,
      type: "SALE",
      quantity_delta: deduction.quantity_delta,
      order_id: input.orderId,
      order_item_id: deduction.order_item_id,
      reason: `Venda pedido`,
      created_by: input.createdBy ?? null,
    });

    if (res.inserted) {
      await repo.adjustInventoryItemQuantity(
        deduction.inventory_item_id,
        deduction.quantity_delta
      );
      deductedCount += 1;
    }
  }

  return { deductedCount };
}

export async function adjustInventoryForEditedOrderItem(
  input: {
    orderId: string;
    oldItem: OrderItemForInventory;
    newItem: OrderItemForInventory;
    createdBy?: string | null;
  },
  repo: InventoryServiceRepository = new SupabaseInventoryRepository()
): Promise<{ adjustedCount: number }> {
  const addonIds = Array.from(
    new Set(
      [
        ...(input.oldItem.addons_json ?? []),
        ...(input.newItem.addons_json ?? []),
      ]
        .map((a) => a.item_id)
        .filter(Boolean)
    )
  );

  const [inventoryItems, addonItems, addonRecipes] = await Promise.all([
    repo.getAllInventoryItems(),
    repo.getAddonItemsByIds(addonIds),
    repo.getAddonRecipesByAddonIds(addonIds),
  ]);

  if (inventoryItems.length === 0) {
    return { adjustedCount: 0 };
  }

  const productIds = Array.from(
    new Set(
      [
        input.oldItem.product_id,
        input.newItem.product_id,
        ...addonItems.map((a) => a.linked_product_id),
      ].filter((id): id is string => Boolean(id))
    )
  );

  const productRecipes = await repo.getProductRecipesByProductIds(productIds);
  if (productRecipes.length === 0 && addonRecipes.length === 0) {
    return { adjustedCount: 0 };
  }

  const deltas = resolveOrderItemEditInventoryDeltas({
    oldItem: input.oldItem,
    newItem: input.newItem,
    inventoryItems,
    productRecipes,
    addonRecipes,
    addonItems,
  });

  if (deltas.length === 0) {
    return { adjustedCount: 0 };
  }

  let adjustedCount = 0;
  for (const delta of deltas) {
    const res = await repo.insertMovementIdempotent({
      inventory_item_id: delta.inventory_item_id,
      type: "ADJUSTMENT",
      quantity_delta: delta.quantity_delta,
      order_id: input.orderId,
      order_item_id: null,
      reason: `Ajuste por edição do item (${input.newItem.product_name}) [item:${input.newItem.id}]`,
      created_by: input.createdBy ?? null,
    });

    if (res.inserted) {
      await repo.adjustInventoryItemQuantity(
        delta.inventory_item_id,
        delta.quantity_delta
      );
      adjustedCount += 1;
    }
  }

  return { adjustedCount };
}

export async function restoreInventoryForCanceledOrder(
  orderId: string,
  repo: InventoryServiceRepository = new SupabaseInventoryRepository(),
  createdBy: string | null = null
): Promise<{ restoredCount: number }> {
  const movements = repo.getOrderStockMovementsByOrderId
    ? await repo.getOrderStockMovementsByOrderId(orderId)
    : await repo.getSaleMovementsByOrderId(orderId);

  const saleMovements = movements.filter((m) => m.type === "SALE");
  const adjustmentMovements = movements.filter((m) => m.type === "ADJUSTMENT");

  if (saleMovements.length === 0 && adjustmentMovements.length === 0) {
    return { restoredCount: 0 };
  }

  // If no edit ADJUSTMENT exists, keep exact per-order-item SALE restoration
  if (adjustmentMovements.length === 0) {
    let restoredCount = 0;
    for (const sale of saleMovements) {
      const restoreDelta = roundQuantity(Math.abs(Number(sale.quantity_delta)));
      if (restoreDelta <= 0) continue;

      const res = await repo.insertMovementIdempotent({
        inventory_item_id: sale.inventory_item_id,
        type: "CANCEL_RESTORE",
        quantity_delta: restoreDelta,
        order_id: orderId,
        order_item_id: sale.order_item_id,
        reason: "Estorno automático por cancelamento de pedido",
        created_by: createdBy,
      });

      if (res.inserted) {
        await repo.adjustInventoryItemQuantity(
          sale.inventory_item_id,
          restoreDelta
        );
        restoredCount += 1;
      }
    }

    return { restoredCount };
  }

  // When edit ADJUSTMENTs exist, compute net consumed delta per inventory_item_id
  const netDeltaByItem = new Map<
    string,
    { netDelta: number; anchorOrderItemId: string | null }
  >();

  for (const mov of [...saleMovements, ...adjustmentMovements]) {
    const existing = netDeltaByItem.get(mov.inventory_item_id);
    if (existing) {
      existing.netDelta = roundQuantity(
        existing.netDelta + Number(mov.quantity_delta)
      );
      if (!existing.anchorOrderItemId && mov.order_item_id) {
        existing.anchorOrderItemId = mov.order_item_id;
      }
    } else {
      netDeltaByItem.set(mov.inventory_item_id, {
        netDelta: roundQuantity(Number(mov.quantity_delta)),
        anchorOrderItemId: mov.order_item_id ?? null,
      });
    }
  }

  let restoredCount = 0;
  for (const [inventoryItemId, entry] of netDeltaByItem.entries()) {
    const restoreDelta = roundQuantity(-entry.netDelta);
    if (restoreDelta <= 0) continue;

    const res = await repo.insertMovementIdempotent({
      inventory_item_id: inventoryItemId,
      type: "CANCEL_RESTORE",
      quantity_delta: restoreDelta,
      order_id: orderId,
      order_item_id: entry.anchorOrderItemId,
      reason: "Estorno automático por cancelamento de pedido",
      created_by: createdBy,
    });

    if (res.inserted) {
      await repo.adjustInventoryItemQuantity(inventoryItemId, restoreDelta);
      restoredCount += 1;
    }
  }

  return { restoredCount };
}

export async function safeAdjustInventoryForEditedOrderItem(input: {
  orderId: string;
  oldItem: OrderItemForInventory;
  newItem: OrderItemForInventory;
  createdBy?: string | null;
}): Promise<void> {
  try {
    await adjustInventoryForEditedOrderItem(input);
  } catch (err) {
    if (!isMissingTableError(err)) {
      console.warn("[inventory] Non-blocking edit adjustment warning:", err);
    }
  }
}

export async function safeDeductInventoryForOrderItems(input: {
  orderId: string;
  items: OrderItemForInventory[];
  createdBy?: string | null;
}): Promise<void> {
  try {
    await deductInventoryForOrderItems(input);
  } catch (err) {
    if (!isMissingTableError(err)) {
      console.warn("[inventory] Non-blocking deduction warning:", err);
    }
  }
}

export async function safeRestoreInventoryForCanceledOrder(
  orderId: string,
  createdBy: string | null = null
): Promise<void> {
  try {
    await restoreInventoryForCanceledOrder(
      orderId,
      new SupabaseInventoryRepository(),
      createdBy
    );
  } catch (err) {
    if (!isMissingTableError(err)) {
      console.warn("[inventory] Non-blocking cancel restore warning:", err);
    }
  }
}

export async function syncLinkedAddonsAvailability(
  productId: string,
  available: boolean,
  repo: InventoryServiceRepository = new SupabaseInventoryRepository()
): Promise<number> {
  return repo.updateLinkedAddonsAvailability(productId, available);
}
