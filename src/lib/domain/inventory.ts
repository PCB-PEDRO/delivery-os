import { z } from "zod";
import type {
  AddonGroup,
  AddonInventoryRecipe,
  AddonItem,
  InventoryItem,
  InventoryStatus,
  InventoryUnitType,
  Product,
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

export interface StockEvaluation {
  inStock: boolean;
  hasStockTracking: boolean;
  availableUnits: number | null;
  isVisibleToCustomer: boolean;
  stockSourceLabel: string | null;
  unavailableReason: "PAUSED" | "OUT_OF_STOCK" | "REQUIRED_GROUP_EMPTY" | null;
}

type RecipeLine = {
  inventory_item_id: string;
  quantity_consumed: number;
};

type InventoryStockSnapshot = Pick<
  InventoryItem,
  "id" | "name" | "unit_type" | "current_quantity" | "portion_weight_grams" | "active"
>;

function evaluateRecipeStock(
  recipes: RecipeLine[],
  invMap: Map<string, InventoryStockSnapshot>
): {
  inStock: boolean;
  hasStockTracking: boolean;
  availableUnits: number | null;
} {
  let hasStockTracking = false;
  let inStock = true;
  let minAvailableUnits: number | null = null;

  for (const r of recipes) {
    const inv = invMap.get(r.inventory_item_id);
    if (!inv || !inv.active) continue;

    const requiredBase = calculateConsumptionInBaseUnit({
      unitType: inv.unit_type,
      portionWeightGrams: inv.portion_weight_grams,
      quantityConsumed: Number(r.quantity_consumed),
      orderItemQuantity: 1,
    });
    if (requiredBase <= 0) continue;

    hasStockTracking = true;
    const currentQty = Math.max(0, Number(inv.current_quantity ?? 0));
    const units = Math.floor(currentQty / requiredBase);
    minAvailableUnits =
      minAvailableUnits === null ? units : Math.min(minAvailableUnits, units);

    if (currentQty < requiredBase) {
      inStock = false;
    }
  }

  return {
    inStock,
    hasStockTracking,
    availableUnits: minAvailableUnits,
  };
}

export function evaluateMenuStockAvailability(params: {
  products: Pick<Product, "id" | "name" | "available">[];
  addonGroups: Pick<AddonGroup, "id" | "product_id" | "min_select">[];
  addonItems: Pick<AddonItem, "id" | "group_id" | "name" | "available" | "linked_product_id">[];
  productRecipes: Pick<ProductInventoryRecipe, "product_id" | "inventory_item_id" | "quantity_consumed">[];
  addonRecipes: Pick<AddonInventoryRecipe, "addon_item_id" | "inventory_item_id" | "quantity_consumed">[];
  inventoryItems: InventoryStockSnapshot[];
}): {
  productAvailability: Map<string, StockEvaluation>;
  addonAvailability: Map<string, StockEvaluation>;
} {
  const invMap = new Map(params.inventoryItems.map((i) => [i.id, i]));
  const prodMap = new Map(params.products.map((p) => [p.id, p]));

  const prodRecipesByProd = new Map<string, RecipeLine[]>();
  for (const r of params.productRecipes) {
    const list = prodRecipesByProd.get(r.product_id) ?? [];
    list.push({
      inventory_item_id: r.inventory_item_id,
      quantity_consumed: Number(r.quantity_consumed),
    });
    prodRecipesByProd.set(r.product_id, list);
  }

  const addonRecipesByAddon = new Map<string, RecipeLine[]>();
  for (const r of params.addonRecipes) {
    const list = addonRecipesByAddon.get(r.addon_item_id) ?? [];
    list.push({
      inventory_item_id: r.inventory_item_id,
      quantity_consumed: Number(r.quantity_consumed),
    });
    addonRecipesByAddon.set(r.addon_item_id, list);
  }

  const addonAvailability = new Map<string, StockEvaluation>();

  for (const addon of params.addonItems) {
    const ownRecipes = addonRecipesByAddon.get(addon.id) ?? [];
    let stockEval: {
      inStock: boolean;
      hasStockTracking: boolean;
      availableUnits: number | null;
    };
    let linkedProductAvailable = true;
    let stockSourceLabel: string | null = null;

    if (ownRecipes.length > 0) {
      stockEval = evaluateRecipeStock(ownRecipes, invMap);
      if (addon.linked_product_id) {
        const linked = prodMap.get(addon.linked_product_id);
        linkedProductAvailable = linked ? Boolean(linked.available) : false;
        if (linked) {
          stockSourceLabel = `via ${linked.name}`;
        }
      }
    } else if (addon.linked_product_id) {
      const linked = prodMap.get(addon.linked_product_id);
      linkedProductAvailable = linked ? Boolean(linked.available) : false;
      const linkedRecipes = prodRecipesByProd.get(addon.linked_product_id) ?? [];
      stockEval = evaluateRecipeStock(linkedRecipes, invMap);
      if (linked) {
        stockSourceLabel = `via ${linked.name}`;
      }
    } else {
      stockEval = {
        inStock: true,
        hasStockTracking: false,
        availableUnits: null,
      };
    }

    const isPaused = !addon.available || !linkedProductAvailable;
    const isVisibleToCustomer = !isPaused && stockEval.inStock;

    addonAvailability.set(addon.id, {
      inStock: stockEval.inStock,
      hasStockTracking: stockEval.hasStockTracking,
      availableUnits: stockEval.availableUnits,
      isVisibleToCustomer,
      stockSourceLabel,
      unavailableReason: isPaused
        ? "PAUSED"
        : !stockEval.inStock
          ? "OUT_OF_STOCK"
          : null,
    });
  }

  const groupsByProduct = new Map<
    string,
    Pick<AddonGroup, "id" | "product_id" | "min_select">[]
  >();
  for (const grp of params.addonGroups) {
    const list = groupsByProduct.get(grp.product_id) ?? [];
    list.push(grp);
    groupsByProduct.set(grp.product_id, list);
  }

  const addonsByGroup = new Map<string, string[]>();
  for (const addon of params.addonItems) {
    const list = addonsByGroup.get(addon.group_id) ?? [];
    list.push(addon.id);
    addonsByGroup.set(addon.group_id, list);
  }

  const productAvailability = new Map<string, StockEvaluation>();

  for (const prod of params.products) {
    const recipes = prodRecipesByProd.get(prod.id) ?? [];
    const baseEval = evaluateRecipeStock(recipes, invMap);

    let requiredGroupEmpty = false;
    const groups = groupsByProduct.get(prod.id) ?? [];
    for (const grp of groups) {
      if (Number(grp.min_select) > 0) {
        const groupAddonIds = addonsByGroup.get(grp.id) ?? [];
        const visibleOptionsCount = groupAddonIds.filter(
          (id) => addonAvailability.get(id)?.isVisibleToCustomer === true
        ).length;
        if (visibleOptionsCount === 0) {
          requiredGroupEmpty = true;
          break;
        }
      }
    }

    const inStock = baseEval.inStock && !requiredGroupEmpty;
    const isPaused = !prod.available;
    const isVisibleToCustomer = !isPaused && inStock;

    productAvailability.set(prod.id, {
      inStock,
      hasStockTracking: baseEval.hasStockTracking,
      availableUnits: inStock ? baseEval.availableUnits : 0,
      isVisibleToCustomer,
      stockSourceLabel: null,
      unavailableReason: isPaused
        ? "PAUSED"
        : !baseEval.inStock
          ? "OUT_OF_STOCK"
          : requiredGroupEmpty
            ? "REQUIRED_GROUP_EMPTY"
            : null,
    });
  }

  return { productAvailability, addonAvailability };
}

export interface CartInventoryCheckItem {
  product_id: string;
  product_name?: string;
  quantity: number;
  selected_addons?: Array<{
    item_id: string;
    item_name?: string;
    quantity?: number;
  }>;
}

export interface CartInventoryShortage {
  inventory_item_id: string;
  inventory_name: string;
  item_label: string;
  required_quantity: number;
  available_quantity: number;
}

export function validateCartInventoryAvailability(params: {
  cartItems: CartInventoryCheckItem[];
  products: Pick<Product, "id" | "name" | "available">[];
  addonItems: Pick<AddonItem, "id" | "name" | "available" | "linked_product_id">[];
  productRecipes: Pick<ProductInventoryRecipe, "product_id" | "inventory_item_id" | "quantity_consumed">[];
  addonRecipes: Pick<AddonInventoryRecipe, "addon_item_id" | "inventory_item_id" | "quantity_consumed">[];
  inventoryItems: InventoryStockSnapshot[];
}): {
  ok: boolean;
  shortages: CartInventoryShortage[];
  message: string | null;
} {
  const invMap = new Map(params.inventoryItems.map((i) => [i.id, i]));
  const prodMap = new Map(params.products.map((p) => [p.id, p]));
  const addonMap = new Map(params.addonItems.map((a) => [a.id, a]));

  const prodRecipesByProd = new Map<string, RecipeLine[]>();
  for (const r of params.productRecipes) {
    const list = prodRecipesByProd.get(r.product_id) ?? [];
    list.push({
      inventory_item_id: r.inventory_item_id,
      quantity_consumed: Number(r.quantity_consumed),
    });
    prodRecipesByProd.set(r.product_id, list);
  }

  const addonRecipesByAddon = new Map<string, RecipeLine[]>();
  for (const r of params.addonRecipes) {
    const list = addonRecipesByAddon.get(r.addon_item_id) ?? [];
    list.push({
      inventory_item_id: r.inventory_item_id,
      quantity_consumed: Number(r.quantity_consumed),
    });
    addonRecipesByAddon.set(r.addon_item_id, list);
  }

  const requiredMap = new Map<
    string,
    { requiredBase: number; minUnitBase: number; label: string }
  >();

  const accumulateRecipes = (
    recipes: RecipeLine[],
    multiplier: number,
    itemLabel: string
  ) => {
    for (const r of recipes) {
      const inv = invMap.get(r.inventory_item_id);
      if (!inv || !inv.active) continue;

      const unitBase = calculateConsumptionInBaseUnit({
        unitType: inv.unit_type,
        portionWeightGrams: inv.portion_weight_grams,
        quantityConsumed: Number(r.quantity_consumed),
        orderItemQuantity: 1,
      });
      const totalAdd = calculateConsumptionInBaseUnit({
        unitType: inv.unit_type,
        portionWeightGrams: inv.portion_weight_grams,
        quantityConsumed: Number(r.quantity_consumed),
        orderItemQuantity: multiplier,
      });
      if (totalAdd <= 0) continue;

      const current = requiredMap.get(inv.id);
      if (current) {
        current.requiredBase = roundQuantity(current.requiredBase + totalAdd);
        current.minUnitBase = Math.max(current.minUnitBase, unitBase);
      } else {
        requiredMap.set(inv.id, {
          requiredBase: totalAdd,
          minUnitBase: unitBase,
          label: itemLabel,
        });
      }
    }
  };

  for (const cartItem of params.cartItems) {
    const prod = prodMap.get(cartItem.product_id);
    const prodLabel = prod?.name ?? cartItem.product_name ?? "Produto";
    if (prod && !prod.available) {
      return {
        ok: false,
        shortages: [],
        message: `O item '${prodLabel}' está esgotado ou pausado no momento.`,
      };
    }

    accumulateRecipes(
      prodRecipesByProd.get(cartItem.product_id) ?? [],
      cartItem.quantity,
      prodLabel
    );

    for (const addonSel of cartItem.selected_addons ?? []) {
      const addon = addonMap.get(addonSel.item_id);
      const addonLabel = addonSel.item_name ?? addon?.name ?? "Adicional";
      if (addon && !addon.available) {
        return {
          ok: false,
          shortages: [],
          message: `O item '${addonLabel}' está esgotado no momento.`,
        };
      }

      const addonQty = Math.max(1, Number(addonSel.quantity ?? 1)) * cartItem.quantity;
      const ownRecipes = addonRecipesByAddon.get(addonSel.item_id) ?? [];

      if (ownRecipes.length > 0) {
        if (addon?.linked_product_id) {
          const linked = prodMap.get(addon.linked_product_id);
          if (linked && !linked.available) {
            return {
              ok: false,
              shortages: [],
              message: `O item '${addonLabel}' está esgotado no momento.`,
            };
          }
        }
        accumulateRecipes(ownRecipes, addonQty, addonLabel);
      } else if (addon?.linked_product_id) {
        const linked = prodMap.get(addon.linked_product_id);
        if (!linked || !linked.available) {
          return {
            ok: false,
            shortages: [],
            message: `O item '${addonLabel}' está esgotado no momento.`,
          };
        }
        accumulateRecipes(
          prodRecipesByProd.get(addon.linked_product_id) ?? [],
          addonQty,
          addonLabel
        );
      }
    }
  }

  const shortages: CartInventoryShortage[] = [];

  for (const [invId, usage] of requiredMap.entries()) {
    const inv = invMap.get(invId);
    if (!inv || !inv.active) continue;
    const currentQty = Math.max(0, Number(inv.current_quantity ?? 0));
    if (currentQty < usage.requiredBase) {
      shortages.push({
        inventory_item_id: invId,
        inventory_name: inv.name,
        item_label: usage.label,
        required_quantity: usage.requiredBase,
        available_quantity: currentQty,
      });
    }
  }

  if (shortages.length === 0) {
    return { ok: true, shortages: [], message: null };
  }

  const first = shortages[0]!;
  const usageInfo = requiredMap.get(first.inventory_item_id)!;
  const message =
    first.available_quantity <= 0 ||
    first.available_quantity < usageInfo.minUnitBase
      ? `O item '${first.item_label}' está esgotado no momento.`
      : `Estoque insuficiente para '${first.item_label}'. Reduza a quantidade para continuar.`;

  return {
    ok: false,
    shortages,
    message,
  };
}

export interface EditedOrderItemInventoryDelta {
  inventory_item_id: string;
  quantity_delta: number; // positive restores stock, negative deducts extra stock
}

export function resolveOrderItemEditInventoryDeltas(params: {
  oldItem: OrderItemForInventory;
  newItem: OrderItemForInventory;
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
}): EditedOrderItemInventoryDelta[] {
  const oldDeductions = resolveOrderInventoryDeductions({
    items: [params.oldItem],
    inventoryItems: params.inventoryItems,
    productRecipes: params.productRecipes,
    addonRecipes: params.addonRecipes,
    addonItems: params.addonItems,
  });

  const newDeductions = resolveOrderInventoryDeductions({
    items: [params.newItem],
    inventoryItems: params.inventoryItems,
    productRecipes: params.productRecipes,
    addonRecipes: params.addonRecipes,
    addonItems: params.addonItems,
  });

  const oldConsumed = new Map<string, number>();
  for (const d of oldDeductions) {
    oldConsumed.set(
      d.inventory_item_id,
      roundQuantity((oldConsumed.get(d.inventory_item_id) ?? 0) + Math.abs(d.quantity_delta))
    );
  }

  const newConsumed = new Map<string, number>();
  for (const d of newDeductions) {
    newConsumed.set(
      d.inventory_item_id,
      roundQuantity((newConsumed.get(d.inventory_item_id) ?? 0) + Math.abs(d.quantity_delta))
    );
  }

  const allInventoryIds = new Set<string>([
    ...oldConsumed.keys(),
    ...newConsumed.keys(),
  ]);

  const deltas: EditedOrderItemInventoryDelta[] = [];
  for (const inventoryItemId of allInventoryIds) {
    const prevUsed = oldConsumed.get(inventoryItemId) ?? 0;
    const nextUsed = newConsumed.get(inventoryItemId) ?? 0;
    const stockDelta = roundQuantity(prevUsed - nextUsed);
    if (stockDelta !== 0) {
      deltas.push({
        inventory_item_id: inventoryItemId,
        quantity_delta: stockDelta,
      });
    }
  }

  return deltas;
}
