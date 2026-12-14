import { z } from "zod";
import type {
  AddonInventoryRecipe,
  AddonItem,
  InventoryItem,
  InventoryStatus,
  InventoryUnitType,
  ProductInventoryRecipe,
  SelectedAddon,
} from "@/types/database";

export function roundQuantity(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function kgToGrams(kg: number): number {
  return roundQuantity(kg * 1000);
}

export function gramsToKg(grams: number): number {
  return roundQuantity(grams / 1000);
}

export const createInventoryItemSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Informe o nome do insumo (mín. 2 caracteres).")
      .max(120, "Nome muito longo."),
    unit_type: z.enum(["UNIT", "WEIGHT_PORTION"]),
    current_quantity: z
      .number({ invalid_type_error: "Saldo inicial inválido." })
      .min(0, "O saldo inicial não pode ser negativo.")
      .default(0),
    portion_weight_grams: z
      .number({ invalid_type_error: "Peso da porção inválido." })
      .positive("O peso da porção deve ser maior que zero.")
      .nullable()
      .optional(),
    min_quantity: z
      .number({ invalid_type_error: "Estoque mínimo inválido." })
      .min(0, "O estoque mínimo não pode ser negativo.")
      .default(0),
    active: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    if (
      data.unit_type === "WEIGHT_PORTION" &&
      (data.portion_weight_grams === null ||
        data.portion_weight_grams === undefined ||
        data.portion_weight_grams <= 0)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["portion_weight_grams"],
        message: "Informe o peso em gramas de cada porção (ex: 150).",
      });
    }
  });

export const updateInventoryItemSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Informe o nome do insumo (mín. 2 caracteres).")
    .max(120)
    .optional(),
  unit_type: z.enum(["UNIT", "WEIGHT_PORTION"]).optional(),
  portion_weight_grams: z
    .number()
    .positive("O peso da porção deve ser maior que zero.")
    .nullable()
    .optional(),
  min_quantity: z.number().min(0).optional(),
  active: z.boolean().optional(),
});

export type InventoryMovementInputUnit = "UNIT" | "G" | "KG" | "PORTION";

export const createInventoryMovementSchema = z.object({
  type: z.enum(["RESTOCK", "ADJUSTMENT", "WASTE"]),
  inputUnit: z.enum(["UNIT", "G", "KG", "PORTION"]),
  quantity: z
    .number({ invalid_type_error: "Informe uma quantidade válida." })
    .refine((v) => v !== 0, "A quantidade deve ser diferente de zero."),
  reason: z.string().trim().max(300).optional(),
});

export const saveRecipesSchema = z.object({
  targetType: z.enum(["PRODUCT", "ADDON_ITEM"]),
  targetId: z.string().uuid("Item de cardápio inválido."),
  items: z
    .array(
      z.object({
        inventory_item_id: z.string().uuid("Insumo inválido."),
        quantity_consumed: z
          .number({ invalid_type_error: "Quantidade consumida inválida." })
          .positive("O consumo deve ser maior que zero."),
      })
    )
    .default([]),
});

export function convertInputToBaseQuantity(input: {
  amount: number;
  inputUnit: InventoryMovementInputUnit;
  unitType: InventoryUnitType;
  portionWeightGrams: number | null;
}): number {
  const { amount, inputUnit, unitType, portionWeightGrams } = input;
  if (unitType === "UNIT") {
    if (inputUnit === "G" || inputUnit === "KG") {
      throw new Error("Insumos por unidade não aceitam entrada em gramas ou kg.");
    }
    return roundQuantity(amount);
  }

  // WEIGHT_PORTION base unit is grams
  switch (inputUnit) {
    case "G":
      return roundQuantity(amount);
    case "KG":
      return kgToGrams(amount);
    case "PORTION":
    case "UNIT": {
      if (!portionWeightGrams || portionWeightGrams <= 0) {
        throw new Error("Peso da porção inválido para conversão.");
      }
      return roundQuantity(amount * portionWeightGrams);
    }
  }
}

export function calculateAvailablePortions(
  currentGrams: number,
  portionWeightGrams: number | null
): { portions: number; remainderGrams: number } {
  if (!portionWeightGrams || portionWeightGrams <= 0 || currentGrams <= 0) {
    return { portions: 0, remainderGrams: Math.max(0, roundQuantity(currentGrams)) };
  }
  const portions = Math.floor(currentGrams / portionWeightGrams);
  const remainderGrams = roundQuantity(
    currentGrams - portions * portionWeightGrams
  );
  return { portions, remainderGrams };
}

export function calculateConsumptionInBaseUnit(params: {
  unitType: InventoryUnitType;
  portionWeightGrams: number | null;
  quantityConsumed: number;
  orderItemQuantity: number;
}): number {
  const { unitType, portionWeightGrams, quantityConsumed, orderItemQuantity } =
    params;
  if (quantityConsumed <= 0 || orderItemQuantity <= 0) return 0;

  if (unitType === "UNIT") {
    return roundQuantity(quantityConsumed * orderItemQuantity);
  }

  if (!portionWeightGrams || portionWeightGrams <= 0) {
    return 0;
  }

  return roundQuantity(quantityConsumed * portionWeightGrams * orderItemQuantity);
}

export function getInventoryStatus(
  currentQuantity: number,
  minQuantity: number
): InventoryStatus {
  if (currentQuantity <= 0) {
    return "OUT_OF_STOCK";
  }
  if (currentQuantity <= minQuantity) {
    return "LOW";
  }
  return "OK";
}

export function formatInventoryBalance(
  item: Pick<
    InventoryItem,
    "unit_type" | "current_quantity" | "portion_weight_grams"
  >
): string {
  const qty = Number(item.current_quantity ?? 0);
  if (item.unit_type === "UNIT") {
    return `${qty} un`;
  }

  const portionWeight = Number(item.portion_weight_grams ?? 0);
  const { portions } = calculateAvailablePortions(qty, portionWeight);
  const formattedKg = gramsToKg(qty).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  return `${portions} ${portions === 1 ? "porção" : "porções"} (${formattedKg} kg • ${portionWeight}g/porção)`;
}

export function applyLinkedProductAvailability<
  T extends Pick<AddonItem, "available" | "linked_product_id">,
>(items: T[], productAvailabilityMap: Map<string, boolean>): T[] {
  return items.map((item) => {
    if (!item.linked_product_id) return item;
    const linkedAvail = productAvailabilityMap.get(item.linked_product_id);
    if (linkedAvail === false && item.available) {
      return { ...item, available: false };
    }
    return item;
  });
}

export interface OrderItemForInventory {
  id: string;
  product_id?: string | null;
  product_name: string;
  quantity: number;
  addons_json: SelectedAddon[];
}

export interface ResolvedInventoryDeduction {
  inventory_item_id: string;
  order_item_id: string;
  quantity_delta: number; // negative for SALE
}

export function resolveOrderInventoryDeductions(params: {
  items: OrderItemForInventory[];
  inventoryItems: Pick<
    InventoryItem,
    "id" | "unit_type" | "portion_weight_grams" | "active"
  >[];
  productRecipes: Pick<
    ProductInventoryRecipe,
    "product_id" | "inventory_item_id" | "quantity_consumed"
  >[];
  addonRecipes: Pick<
    AddonInventoryRecipe,
    "addon_item_id" | "inventory_item_id" | "quantity_consumed"
  >[];
  addonItems: Pick<AddonItem, "id" | "linked_product_id">[];
}): ResolvedInventoryDeduction[] {
  const invMap = new Map(params.inventoryItems.map((i) => [i.id, i]));

  const prodRecipesByProd = new Map<
    string,
    Pick<ProductInventoryRecipe, "inventory_item_id" | "quantity_consumed">[]
  >();
  for (const r of params.productRecipes) {
    const list = prodRecipesByProd.get(r.product_id) ?? [];
    list.push(r);
    prodRecipesByProd.set(r.product_id, list);
  }

  const addonRecipesByAddon = new Map<
    string,
    Pick<AddonInventoryRecipe, "inventory_item_id" | "quantity_consumed">[]
  >();
  for (const r of params.addonRecipes) {
    const list = addonRecipesByAddon.get(r.addon_item_id) ?? [];
    list.push(r);
    addonRecipesByAddon.set(r.addon_item_id, list);
  }

  const linkedProductByAddonId = new Map<string, string>();
  for (const addon of params.addonItems) {
    if (addon.linked_product_id) {
      linkedProductByAddonId.set(addon.id, addon.linked_product_id);
    }
  }

  // Aggregate per (inventory_item_id, order_item_id) so partial unique index idempotency holds cleanly
  const aggregated = new Map<string, ResolvedInventoryDeduction>();

  const addUsage = (
    inventoryItemId: string,
    orderItemId: string,
    quantityConsumed: number,
    multiplier: number
  ) => {
    const inv = invMap.get(inventoryItemId);
    if (!inv || !inv.active) return;

    const baseDelta = calculateConsumptionInBaseUnit({
      unitType: inv.unit_type,
      portionWeightGrams: inv.portion_weight_grams,
      quantityConsumed,
      orderItemQuantity: multiplier,
    });
    if (baseDelta <= 0) return;

    const key = `${inventoryItemId}::${orderItemId}`;
    const existing = aggregated.get(key);
    if (existing) {
      existing.quantity_delta = roundQuantity(
        existing.quantity_delta - baseDelta
      );
    } else {
      aggregated.set(key, {
        inventory_item_id: inventoryItemId,
        order_item_id: orderItemId,
        quantity_delta: roundQuantity(-baseDelta),
      });
    }
  };

  for (const orderItem of params.items) {
    if (orderItem.product_id) {
      const recipes = prodRecipesByProd.get(orderItem.product_id) ?? [];
      for (const r of recipes) {
        addUsage(
          r.inventory_item_id,
          orderItem.id,
          Number(r.quantity_consumed),
          orderItem.quantity
        );
      }
    }

    for (const addon of orderItem.addons_json ?? []) {
      const addonMultiplier =
        Math.max(1, Number(addon.quantity ?? 1)) * orderItem.quantity;
      const ownRecipes = addonRecipesByAddon.get(addon.item_id) ?? [];

      if (ownRecipes.length > 0) {
        for (const r of ownRecipes) {
          addUsage(
            r.inventory_item_id,
            orderItem.id,
            Number(r.quantity_consumed),
            addonMultiplier
          );
        }
      } else {
        // Automatic inheritance from linked product when addon has no own recipe
        const linkedProductId = linkedProductByAddonId.get(addon.item_id);
        if (linkedProductId) {
          const linkedRecipes = prodRecipesByProd.get(linkedProductId) ?? [];
          for (const r of linkedRecipes) {
            addUsage(
              r.inventory_item_id,
              orderItem.id,
              Number(r.quantity_consumed),
              addonMultiplier
            );
          }
        }
      }
    }
  }

  return Array.from(aggregated.values());
}
