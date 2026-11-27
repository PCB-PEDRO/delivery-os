import { describe, expect, it } from "vitest";
import {
  calculateFractionalBasePrice,
  calculateItemPrice,
  validateAddonSelections,
} from "@/lib/domain/addons";
import type { AddonGroupWithItems } from "@/types/database";

const requiredSingleGroup: AddonGroupWithItems = {
  id: "grp-ponto",
  product_id: "prod-1",
  name: "Ponto da Carne",
  min_select: 1,
  max_select: 1,
  sort_order: 1,
  items: [
    { id: "i1", group_id: "grp-ponto", name: "Mal Passado", price: 0, available: true },
    { id: "i2", group_id: "grp-ponto", name: "Ao Ponto", price: 0, available: true },
  ],
};

const optionalMultiGroup: AddonGroupWithItems = {
  id: "grp-extras",
  product_id: "prod-1",
  name: "Turbine seu Burger",
  min_select: 0,
  max_select: 3,
  sort_order: 2,
  items: [
    { id: "e1", group_id: "grp-extras", name: "Bacon", price: 5, available: true },
    { id: "e2", group_id: "grp-extras", name: "Cheddar", price: 4, available: true },
    { id: "e3", group_id: "grp-extras", name: "Blend", price: 8, available: true },
    { id: "e4", group_id: "grp-extras", name: "Ovo", price: 3, available: true },
  ],
};

const requiredMultiGroup: AddonGroupWithItems = {
  id: "grp-bebidas",
  product_id: "prod-combo",
  name: "Escolha 2 Bebidas",
  min_select: 2,
  max_select: 4,
  sort_order: 1,
  items: [
    { id: "b1", group_id: "grp-bebidas", name: "Coca", price: 0, available: true },
    { id: "b2", group_id: "grp-bebidas", name: "Guaraná", price: 0, available: true },
    { id: "b3", group_id: "grp-bebidas", name: "Suco", price: 3, available: true },
    { id: "b4", group_id: "grp-bebidas", name: "Água", price: 0, available: true },
    { id: "b5", group_id: "grp-bebidas", name: "Chá", price: 2, available: true },
  ],
};

describe("validateAddonSelections", () => {
  it("blocks when required min_select=1 group has 0 selections", () => {
    const result = validateAddonSelections(
      [requiredSingleGroup, optionalMultiGroup],
      {}
    );

    expect(result.isValid).toBe(false);
    expect(result.missingRequiredGroupsCount).toBe(1);
    expect(result.groupStatus["grp-ponto"].isSatisfied).toBe(false);
  });

  it("passes when required group has 1 selection and rejects > max_select", () => {
    const valid = validateAddonSelections([requiredSingleGroup], {
      "grp-ponto": { i2: 1 },
    });
    expect(valid.isValid).toBe(true);
    expect(valid.missingRequiredGroupsCount).toBe(0);

    const exceeded = validateAddonSelections([requiredSingleGroup], {
      "grp-ponto": { i1: 1, i2: 1 },
    });
    expect(exceeded.isValid).toBe(false);
    expect(exceeded.groupStatus["grp-ponto"].exceedsMax).toBe(true);
  });

  it("enforces optional multi-select max_select=3", () => {
    const zeroSelected = validateAddonSelections([optionalMultiGroup], {});
    expect(zeroSelected.isValid).toBe(true);

    const threeSelected = validateAddonSelections([optionalMultiGroup], {
      "grp-extras": { e1: 1, e2: 1, e3: 1 },
    });
    expect(threeSelected.isValid).toBe(true);

    const fourSelected = validateAddonSelections([optionalMultiGroup], {
      "grp-extras": { e1: 1, e2: 1, e3: 1, e4: 1 },
    });
    expect(fourSelected.isValid).toBe(false);
    expect(fourSelected.groupStatus["grp-extras"].exceedsMax).toBe(true);
  });

  it("enforces required multi-select min_select=2 max_select=4", () => {
    const oneSelected = validateAddonSelections([requiredMultiGroup], {
      "grp-bebidas": { b1: 1 },
    });
    expect(oneSelected.isValid).toBe(false);
    expect(oneSelected.missingRequiredGroupsCount).toBe(1);

    const twoSelected = validateAddonSelections([requiredMultiGroup], {
      "grp-bebidas": { b1: 1, b2: 1 },
    });
    expect(twoSelected.isValid).toBe(true);
  });
});

describe("calculateItemPrice & fractional rules", () => {
  it("computes (base_price + sum(addons)) * quantity with decimal precision", () => {
    const price = calculateItemPrice({
      basePrice: 29.9,
      selectedAddons: [
        { price: 5.0, quantity: 1 },
        { price: 2.5, quantity: 1 },
      ],
      quantity: 2,
    });

    expect(price.unitPrice).toBe(37.4);
    expect(price.totalPrice).toBe(74.8);
  });

  it("supports fractional pricing rules HIGHEST and AVERAGE", () => {
    expect(calculateFractionalBasePrice([42.0, 56.0], "HIGHEST")).toBe(56.0);
    expect(calculateFractionalBasePrice([42.0, 56.0], "AVERAGE")).toBe(49.0);

    const fractionalItem = calculateItemPrice({
      basePrice: 40,
      fractionalPrices: [42.0, 56.0],
      fractionalRule: "AVERAGE",
      selectedAddons: [{ price: 6.0, quantity: 1 }],
      quantity: 2,
    });
    expect(fractionalItem.unitPrice).toBe(55.0);
    expect(fractionalItem.totalPrice).toBe(110.0);
  });
});
