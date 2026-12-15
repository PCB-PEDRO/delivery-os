import { roundCurrency } from "@/lib/utils/currency";
import type {
  AddonGroup,
  AddonGroupWithItems,
  AddonItem,
  FractionalPricingRule,
  SelectedAddon,
} from "@/types/database";

export type AddonSelectionsMap = Record<string, Record<string, number>>;

export function expandSelectedAddonIds(
  addons: Pick<SelectedAddon, "item_id" | "quantity">[]
): string[] {
  const result: string[] = [];
  for (const addon of addons) {
    const qty = Math.max(1, Math.floor(Number(addon.quantity) || 1));
    for (let i = 0; i < qty; i += 1) {
      result.push(addon.item_id);
    }
  }
  return result;
}

export function formatSelectedAddonLabel(
  addon: Pick<SelectedAddon, "item_name" | "quantity">
): string {
  const qty = Math.max(1, Math.floor(Number(addon.quantity) || 1));
  return qty > 1 ? `${qty}x ${addon.item_name}` : addon.item_name;
}

export function selectedAddonsToSelectionsMap(
  addons: Pick<SelectedAddon, "group_id" | "item_id" | "quantity">[]
): AddonSelectionsMap {
  const map: AddonSelectionsMap = {};
  for (const addon of addons) {
    const qty = Math.max(1, Math.floor(Number(addon.quantity) || 1));
    if (!map[addon.group_id]) {
      map[addon.group_id] = {};
    }
    map[addon.group_id][addon.item_id] =
      (map[addon.group_id][addon.item_id] ?? 0) + qty;
  }
  return map;
}

export function getAddonOptionMaxSelectable(params: {
  group: Pick<AddonGroup, "max_select">;
  item: Pick<AddonItem, "available_units" | "has_stock_tracking">;
  currentItemQty: number;
  currentGroupTotal: number;
  enforceStockCap?: boolean;
}): number {
  const {
    group,
    item,
    currentItemQty,
    currentGroupTotal,
    enforceStockCap = false,
  } = params;

  const groupMax =
    group.max_select > 0
      ? currentItemQty + Math.max(0, group.max_select - currentGroupTotal)
      : Number.POSITIVE_INFINITY;

  const stockCap =
    enforceStockCap &&
    item.available_units !== null &&
    item.available_units !== undefined
      ? Math.max(0, Math.floor(Number(item.available_units)))
      : Number.POSITIVE_INFINITY;

  return Math.max(0, Math.min(groupMax, stockCap));
}

export function updateAddonSelectionQuantity(
  prev: AddonSelectionsMap,
  group: Pick<AddonGroup, "id" | "min_select" | "max_select">,
  item: Pick<AddonItem, "id" | "available_units" | "has_stock_tracking">,
  delta: 1 | -1,
  options?: { enforceStockCap?: boolean }
): AddonSelectionsMap {
  const currentGroup = { ...(prev[group.id] ?? {}) };
  const currentQty = currentGroup[item.id] ?? 0;

  if (group.max_select === 1) {
    if (delta < 0) {
      if (group.min_select === 0) {
        return { ...prev, [group.id]: {} };
      }
      return prev;
    }
    if (currentQty > 0 && group.min_select === 0) {
      return { ...prev, [group.id]: {} };
    }
    const maxAllowed = getAddonOptionMaxSelectable({
      group,
      item,
      currentItemQty: currentQty,
      currentGroupTotal: currentQty,
      enforceStockCap: options?.enforceStockCap ?? false,
    });
    if (maxAllowed < 1) {
      return prev;
    }
    return { ...prev, [group.id]: { [item.id]: 1 } };
  }

  const currentGroupTotal = Object.values(currentGroup).reduce(
    (sum, q) => sum + (q > 0 ? q : 0),
    0
  );
  const maxAllowed = getAddonOptionMaxSelectable({
    group,
    item,
    currentItemQty: currentQty,
    currentGroupTotal,
    enforceStockCap: options?.enforceStockCap ?? false,
  });

  const nextQty = Math.min(maxAllowed, Math.max(0, currentQty + delta));
  if (nextQty === currentQty) {
    return prev;
  }

  if (nextQty <= 0) {
    delete currentGroup[item.id];
  } else {
    currentGroup[item.id] = nextQty;
  }

  return {
    ...prev,
    [group.id]: currentGroup,
  };
}

export interface GroupValidationState {
  groupId: string;
  selectedCount: number;
  minSelect: number;
  maxSelect: number;
  isSatisfied: boolean;
  exceedsMax: boolean;
}

export interface AddonValidationResult {
  isValid: boolean;
  missingRequiredGroupsCount: number;
  groupStatus: Record<string, GroupValidationState>;
}

export function validateAddonSelections(
  groups: AddonGroupWithItems[],
  selections: AddonSelectionsMap
): AddonValidationResult {
  let isValid = true;
  let missingRequiredGroupsCount = 0;
  const groupStatus: Record<string, GroupValidationState> = {};

  for (const group of groups) {
    const groupSelections = selections[group.id] ?? {};
    const selectedCount = Object.values(groupSelections).reduce(
      (sum, qty) => sum + (qty > 0 ? qty : 0),
      0
    );

    const meetsMin = selectedCount >= group.min_select;
    const withinMax =
      group.max_select <= 0 ? true : selectedCount <= group.max_select;
    const isSatisfied = meetsMin && withinMax;

    if (!meetsMin && group.min_select > 0) {
      missingRequiredGroupsCount += 1;
    }
    if (!isSatisfied) {
      isValid = false;
    }

    groupStatus[group.id] = {
      groupId: group.id,
      selectedCount,
      minSelect: group.min_select,
      maxSelect: group.max_select,
      isSatisfied,
      exceedsMax: !withinMax,
    };
  }

  return {
    isValid,
    missingRequiredGroupsCount,
    groupStatus,
  };
}

export function calculateFractionalBasePrice(
  prices: number[],
  rule: FractionalPricingRule
): number {
  if (prices.length === 0) return 0;
  if (rule === "HIGHEST") {
    return roundCurrency(Math.max(...prices));
  }
  const sum = prices.reduce((acc, p) => acc + p, 0);
  return roundCurrency(sum / prices.length);
}

export interface CalculateItemPriceInput {
  basePrice: number;
  selectedAddons: Pick<SelectedAddon, "price" | "quantity">[];
  quantity: number;
  fractionalPrices?: number[];
  fractionalRule?: FractionalPricingRule | null;
}

export function calculateItemPrice({
  basePrice,
  selectedAddons,
  quantity,
  fractionalPrices,
  fractionalRule,
}: CalculateItemPriceInput): { unitPrice: number; totalPrice: number } {
  const effectiveBase =
    fractionalPrices && fractionalPrices.length > 0 && fractionalRule
      ? calculateFractionalBasePrice(fractionalPrices, fractionalRule)
      : basePrice;

  const addonsTotal = selectedAddons.reduce(
    (sum, addon) => sum + addon.price * addon.quantity,
    0
  );

  const unitPrice = roundCurrency(effectiveBase + addonsTotal);
  const safeQuantity = Math.max(1, Math.floor(quantity));
  const totalPrice = roundCurrency(unitPrice * safeQuantity);

  return { unitPrice, totalPrice };
}
