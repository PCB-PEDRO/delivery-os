import { roundCurrency } from "@/lib/utils/currency";
import type {
  AddonGroupWithItems,
  FractionalPricingRule,
  SelectedAddon,
} from "@/types/database";

export type AddonSelectionsMap = Record<string, Record<string, number>>;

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
