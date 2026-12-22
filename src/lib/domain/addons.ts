import { roundCurrency } from "@/lib/utils/currency";
import type {
  AddonGroup,
  AddonGroupPricingRule,
  AddonGroupWithItems,
  AddonItem,
  FractionalPricingRule,
  ProductWithAddons,
  SelectedAddon,
} from "@/types/database";

export type AddonSelectionsMap = Record<string, Record<string, number>>;

export function normalizeAddonGroupPricingRule(
  rule?: string | null
): AddonGroupPricingRule {
  if (rule === "AVERAGE" || rule === "HIGHEST") return rule;
  return "SUM";
}

export function isSplitPricingGroup(
  group: Pick<AddonGroup, "pricing_rule">
): boolean {
  const rule = normalizeAddonGroupPricingRule(group.pricing_rule);
  return rule === "AVERAGE" || rule === "HIGHEST";
}

export function shouldShowIndividualAddonPrice(
  addon: Pick<SelectedAddon, "price" | "quantity" | "pricing_rule">
): boolean {
  const rule = normalizeAddonGroupPricingRule(addon.pricing_rule);
  if (rule !== "SUM") return false;
  return Number(addon.price) * Math.max(1, Math.floor(Number(addon.quantity) || 1)) > 0;
}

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
  addon: Partial<Pick<SelectedAddon, "group_id" | "pricing_rule">> &
    Pick<SelectedAddon, "item_name" | "quantity">,
  siblingAddons?: Array<
    Partial<Pick<SelectedAddon, "group_id" | "pricing_rule">> &
      Pick<SelectedAddon, "quantity">
  >
): string {
  const qty = Math.max(1, Math.floor(Number(addon.quantity) || 1));
  const rule = normalizeAddonGroupPricingRule(addon.pricing_rule);

  if ((rule === "AVERAGE" || rule === "HIGHEST") && siblingAddons && addon.group_id) {
    const totalInGroup = siblingAddons.reduce((sum, sibling) => {
      if (sibling.group_id !== addon.group_id) return sum;
      return sum + Math.max(1, Math.floor(Number(sibling.quantity) || 1));
    }, 0);
    if (totalInGroup >= 2) {
      return `${qty}/${totalInGroup} ${addon.item_name}`;
    }
    return addon.item_name;
  }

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

export function toggleSplitAddonOption(
  prev: AddonSelectionsMap,
  group: Pick<AddonGroup, "id" | "min_select" | "max_select" | "pricing_rule">,
  item: Pick<AddonItem, "id" | "available_units" | "has_stock_tracking">,
  options?: { enforceStockCap?: boolean }
): AddonSelectionsMap {
  const currentGroup = { ...(prev[group.id] ?? {}) };
  const currentQty = currentGroup[item.id] ?? 0;

  if (currentQty > 0) {
    delete currentGroup[item.id];
    return {
      ...prev,
      [group.id]: currentGroup,
    };
  }

  const currentGroupTotal = Object.values(currentGroup).reduce(
    (sum, q) => sum + (q > 0 ? q : 0),
    0
  );
  if (group.max_select > 0 && currentGroupTotal >= group.max_select) {
    return prev;
  }

  const maxAllowed = getAddonOptionMaxSelectable({
    group,
    item,
    currentItemQty: 0,
    currentGroupTotal,
    enforceStockCap: options?.enforceStockCap ?? false,
  });
  if (maxAllowed < 1) {
    return prev;
  }

  currentGroup[item.id] = 1;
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

export function calculateAddonGroupPrice(
  group: Pick<AddonGroup, "pricing_rule">,
  selectedItems: Array<Pick<SelectedAddon, "price" | "quantity">>
): number {
  const expandedPrices: number[] = [];
  for (const item of selectedItems) {
    const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
    const price = Number(item.price) || 0;
    for (let i = 0; i < qty; i += 1) {
      expandedPrices.push(price);
    }
  }

  if (expandedPrices.length === 0) return 0;

  const rule = normalizeAddonGroupPricingRule(group.pricing_rule);
  if (rule === "HIGHEST") {
    return roundCurrency(Math.max(...expandedPrices));
  }
  if (rule === "AVERAGE") {
    const sum = expandedPrices.reduce((acc, p) => acc + p, 0);
    return roundCurrency(sum / expandedPrices.length);
  }
  return roundCurrency(expandedPrices.reduce((acc, p) => acc + p, 0));
}

export function calculateProductUnitPrice(
  basePrice: number,
  groupsWithSelections: Array<{
    group: Pick<AddonGroup, "pricing_rule">;
    selectedItems: Array<Pick<SelectedAddon, "price" | "quantity">>;
  }>
): number {
  const addonsTotal = groupsWithSelections.reduce(
    (sum, entry) =>
      sum + calculateAddonGroupPrice(entry.group, entry.selectedItems),
    0
  );
  return roundCurrency((Number(basePrice) || 0) + addonsTotal);
}

export function calculateAddonsTotalForSelectedAddons(
  selectedAddons: Array<
    Pick<SelectedAddon, "price" | "quantity"> &
      Partial<Pick<SelectedAddon, "group_id" | "pricing_rule">>
  >,
  addonGroups?: Array<Pick<AddonGroup, "id" | "pricing_rule">>
): number {
  if (selectedAddons.length === 0) return 0;

  const ruleByGroupId = new Map<string, AddonGroupPricingRule>();
  if (addonGroups) {
    for (const grp of addonGroups) {
      ruleByGroupId.set(grp.id, normalizeAddonGroupPricingRule(grp.pricing_rule));
    }
  }

  const grouped = new Map<
    string,
    {
      rule: AddonGroupPricingRule;
      items: Array<Pick<SelectedAddon, "price" | "quantity">>;
    }
  >();

  let fallbackIndex = 0;
  for (const addon of selectedAddons) {
    const hasGroupId = Boolean(addon.group_id);
    const key = hasGroupId ? String(addon.group_id) : `__nogroup_${fallbackIndex++}`;
    const resolvedRule = hasGroupId
      ? ruleByGroupId.get(String(addon.group_id)) ??
        normalizeAddonGroupPricingRule(addon.pricing_rule)
      : normalizeAddonGroupPricingRule(addon.pricing_rule);

    const existing = grouped.get(key);
    if (existing) {
      existing.items.push(addon);
    } else {
      grouped.set(key, { rule: resolvedRule, items: [addon] });
    }
  }

  let total = 0;
  for (const entry of grouped.values()) {
    total += calculateAddonGroupPrice(
      { pricing_rule: entry.rule },
      entry.items
    );
  }
  return roundCurrency(total);
}

export function getProductDisplayPrice(
  product: Pick<ProductWithAddons, "base_price" | "addon_groups">
): { price: number; isStartingFrom: boolean } {
  const basePrice = roundCurrency(Number(product.base_price) || 0);
  const groups = product.addon_groups ?? [];

  let minRequiredAddonsPrice = 0;
  let hasPricedRequiredGroup = false;

  for (const group of groups) {
    if (group.min_select <= 0) continue;
    const availableItems = group.items.filter((it) => it.available !== false);
    if (availableItems.length === 0) continue;

    const sortedPrices = availableItems
      .map((it) => Math.max(0, Number(it.price) || 0))
      .sort((a, b) => a - b);

    if (sortedPrices.some((p) => p > 0)) {
      hasPricedRequiredGroup = true;
    }

    const rule = normalizeAddonGroupPricingRule(group.pricing_rule);
    const minCount = Math.max(1, group.min_select);

    if (rule === "AVERAGE") {
      if (minCount === 1) {
        minRequiredAddonsPrice += sortedPrices[0]!;
      } else {
        const distinctPrices = Array.from(new Set(sortedPrices));
        const pick =
          distinctPrices.length >= minCount
            ? distinctPrices.slice(0, minCount)
            : sortedPrices.slice(0, minCount);
        const avg =
          pick.length > 0
            ? pick.reduce((sum, p) => sum + p, 0) / pick.length
            : 0;
        minRequiredAddonsPrice += roundCurrency(avg);
      }
    } else if (rule === "HIGHEST") {
      if (minCount === 1) {
        minRequiredAddonsPrice += sortedPrices[0]!;
      } else {
        const distinctPrices = Array.from(new Set(sortedPrices));
        const idx = Math.min(minCount - 1, distinctPrices.length - 1);
        minRequiredAddonsPrice += distinctPrices[idx] ?? sortedPrices[0]!;
      }
    } else {
      minRequiredAddonsPrice += roundCurrency(sortedPrices[0]! * minCount);
    }
  }

  const minPossiblePrice = roundCurrency(basePrice + minRequiredAddonsPrice);
  if (
    hasPricedRequiredGroup &&
    (basePrice === 0 || basePrice < minPossiblePrice)
  ) {
    return { price: minPossiblePrice, isStartingFrom: true };
  }

  return { price: basePrice, isStartingFrom: false };
}

export interface CalculateItemPriceInput {
  basePrice: number;
  selectedAddons: Array<
    Pick<SelectedAddon, "price" | "quantity"> &
      Partial<Pick<SelectedAddon, "group_id" | "pricing_rule">>
  >;
  quantity: number;
  addonGroups?: Array<Pick<AddonGroup, "id" | "pricing_rule">>;
  fractionalPrices?: number[];
  fractionalRule?: FractionalPricingRule | null;
}

export function calculateItemPrice({
  basePrice,
  selectedAddons,
  quantity,
  addonGroups,
  fractionalPrices,
  fractionalRule,
}: CalculateItemPriceInput): { unitPrice: number; totalPrice: number } {
  const effectiveBase =
    fractionalPrices && fractionalPrices.length > 0 && fractionalRule
      ? calculateFractionalBasePrice(fractionalPrices, fractionalRule)
      : basePrice;

  const hasGroupAwareInput =
    Boolean(addonGroups && addonGroups.length > 0) ||
    selectedAddons.some(
      (addon) => Boolean(addon.pricing_rule && addon.pricing_rule !== "SUM")
    );

  const addonsTotal = hasGroupAwareInput
    ? calculateAddonsTotalForSelectedAddons(selectedAddons, addonGroups)
    : selectedAddons.reduce(
        (sum, addon) => sum + addon.price * addon.quantity,
        0
      );

  const unitPrice = roundCurrency(effectiveBase + addonsTotal);
  const safeQuantity = Math.max(1, Math.floor(quantity));
  const totalPrice = roundCurrency(unitPrice * safeQuantity);

  return { unitPrice, totalPrice };
}
