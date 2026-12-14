import { describe, expect, it } from "vitest";
import {
  evaluateMenuStockAvailability,
  validateCartInventoryAvailability,
} from "@/lib/domain/inventory";
import { createOrderServerSide } from "@/lib/orders/create-order";
import { createMockOrderRepository } from "@/lib/orders/mock-order-repository";
import type {
  AddonGroup,
  AddonInventoryRecipe,
  AddonItem,
  InventoryItem,
  Product,
  ProductInventoryRecipe,
  ProductWithAddons,
} from "@/types/database";

function makeInventoryItem(
  partial: Partial<InventoryItem> & { id: string; name: string }
): InventoryItem {
  return {
    unit_type: "UNIT",
    current_quantity: 10,
    portion_weight_grams: null,
    min_quantity: 2,
    active: true,
    created_at: "",
    updated_at: "",
    ...partial,
  };
}

describe("evaluateMenuStockAvailability", () => {
  it("hides only the out-of-stock soda option in a combo while keeping the other 2 visible", () => {
    const products: Pick<Product, "id" | "name" | "available">[] = [
      { id: "prod-combo", name: "Combo Duplo", available: true },
      { id: "prod-coca", name: "Coca-Cola Lata 350ml", available: true },
      { id: "prod-guarana", name: "Guaraná Lata", available: true },
      { id: "prod-fanta", name: "Fanta Lata", available: true },
    ];
    const addonGroups: Pick<AddonGroup, "id" | "product_id" | "min_select">[] = [
      { id: "grp-drink", product_id: "prod-combo", min_select: 1 },
    ];
    const addonItems: Pick<
      AddonItem,
      "id" | "group_id" | "name" | "available" | "linked_product_id"
    >[] = [
      {
        id: "add-coca",
        group_id: "grp-drink",
        name: "Coca-Cola Lata",
        available: true,
        linked_product_id: "prod-coca",
      },
      {
        id: "add-guarana",
        group_id: "grp-drink",
        name: "Guaraná Lata",
        available: true,
        linked_product_id: "prod-guarana",
      },
      {
        id: "add-fanta",
        group_id: "grp-drink",
        name: "Fanta Lata",
        available: true,
        linked_product_id: "prod-fanta",
      },
    ];
    const productRecipes: Pick<
      ProductInventoryRecipe,
      "product_id" | "inventory_item_id" | "quantity_consumed"
    >[] = [
      { product_id: "prod-coca", inventory_item_id: "inv-coca", quantity_consumed: 1 },
      { product_id: "prod-guarana", inventory_item_id: "inv-guarana", quantity_consumed: 1 },
      { product_id: "prod-fanta", inventory_item_id: "inv-fanta", quantity_consumed: 1 },
    ];
    const inventoryItems: InventoryItem[] = [
      makeInventoryItem({ id: "inv-coca", name: "Coca-Cola", current_quantity: 0 }),
      makeInventoryItem({ id: "inv-guarana", name: "Guaraná", current_quantity: 5 }),
      makeInventoryItem({ id: "inv-fanta", name: "Fanta", current_quantity: 3 }),
    ];

    const { productAvailability, addonAvailability } =
      evaluateMenuStockAvailability({
        products,
        addonGroups,
        addonItems,
        productRecipes,
        addonRecipes: [],
        inventoryItems,
      });

    expect(addonAvailability.get("add-coca")).toMatchObject({
      inStock: false,
      isVisibleToCustomer: false,
      stockSourceLabel: "via Coca-Cola Lata 350ml",
    });
    expect(addonAvailability.get("add-guarana")).toMatchObject({
      inStock: true,
      isVisibleToCustomer: true,
      availableUnits: 5,
    });
    expect(addonAvailability.get("add-fanta")).toMatchObject({
      inStock: true,
      isVisibleToCustomer: true,
      availableUnits: 3,
    });
    // Combo itself stays visible because 2 options remain
    expect(productAvailability.get("prod-combo")?.isVisibleToCustomer).toBe(true);
    expect(productAvailability.get("prod-coca")?.isVisibleToCustomer).toBe(false);
  });

  it("hides the entire combo when a required addon group (min_select > 0) has 0 visible options left", () => {
    const products: Pick<Product, "id" | "name" | "available">[] = [
      { id: "prod-combo", name: "Combo Smash", available: true },
      { id: "prod-coca", name: "Coca-Cola Lata", available: true },
      { id: "prod-guarana", name: "Guaraná Lata", available: true },
    ];
    const addonGroups: Pick<AddonGroup, "id" | "product_id" | "min_select">[] = [
      { id: "grp-drink", product_id: "prod-combo", min_select: 1 },
    ];
    const addonItems: Pick<
      AddonItem,
      "id" | "group_id" | "name" | "available" | "linked_product_id"
    >[] = [
      {
        id: "add-coca",
        group_id: "grp-drink",
        name: "Coca-Cola Lata",
        available: true,
        linked_product_id: "prod-coca",
      },
      {
        id: "add-guarana",
        group_id: "grp-drink",
        name: "Guaraná Lata",
        available: true,
        linked_product_id: "prod-guarana",
      },
    ];
    const productRecipes = [
      { product_id: "prod-coca", inventory_item_id: "inv-coca", quantity_consumed: 1 },
      { product_id: "prod-guarana", inventory_item_id: "inv-guarana", quantity_consumed: 1 },
    ];
    const inventoryItems = [
      makeInventoryItem({ id: "inv-coca", name: "Coca", current_quantity: 0 }),
      makeInventoryItem({ id: "inv-guarana", name: "Guaraná", current_quantity: 0 }),
    ];

    const { productAvailability } = evaluateMenuStockAvailability({
      products,
      addonGroups,
      addonItems,
      productRecipes,
      addonRecipes: [],
      inventoryItems,
    });

    expect(productAvailability.get("prod-combo")).toMatchObject({
      inStock: false,
      isVisibleToCustomer: false,
      unavailableReason: "REQUIRED_GROUP_EMPTY",
    });
  });

  it("hides WEIGHT_PORTION products when remaining grams are smaller than 1 portion (100g < 150g)", () => {
    const products = [{ id: "prod-burger", name: "X-Burger", available: true }];
    const productRecipes = [
      { product_id: "prod-burger", inventory_item_id: "inv-carne", quantity_consumed: 1 },
    ];
    const inventoryItems = [
      makeInventoryItem({
        id: "inv-carne",
        name: "Carne Blend",
        unit_type: "WEIGHT_PORTION",
        portion_weight_grams: 150,
        current_quantity: 100,
      }),
    ];

    const resLow = evaluateMenuStockAvailability({
      products,
      addonGroups: [],
      addonItems: [],
      productRecipes,
      addonRecipes: [],
      inventoryItems,
    });
    expect(resLow.productAvailability.get("prod-burger")).toMatchObject({
      inStock: false,
      isVisibleToCustomer: false,
      availableUnits: 0,
    });
  });

  it("automatically restores visibility on restock/cancel-restore while keeping manually paused items hidden", () => {
    const products = [
      { id: "prod-active", name: "Coca-Cola Lata", available: true },
      { id: "prod-paused", name: "Pepsi Lata", available: false },
    ];
    const productRecipes = [
      { product_id: "prod-active", inventory_item_id: "inv-coca", quantity_consumed: 1 },
      { product_id: "prod-paused", inventory_item_id: "inv-pepsi", quantity_consumed: 1 },
    ];

    const outOfStockRes = evaluateMenuStockAvailability({
      products,
      addonGroups: [],
      addonItems: [],
      productRecipes,
      addonRecipes: [],
      inventoryItems: [
        makeInventoryItem({ id: "inv-coca", name: "Coca", current_quantity: 0 }),
        makeInventoryItem({ id: "inv-pepsi", name: "Pepsi", current_quantity: 10 }),
      ],
    });
    expect(outOfStockRes.productAvailability.get("prod-active")?.isVisibleToCustomer).toBe(false);
    expect(outOfStockRes.productAvailability.get("prod-paused")?.isVisibleToCustomer).toBe(false);

    // After RESTOCK / CANCEL_RESTORE (+4 un)
    const restockedRes = evaluateMenuStockAvailability({
      products,
      addonGroups: [],
      addonItems: [],
      productRecipes,
      addonRecipes: [],
      inventoryItems: [
        makeInventoryItem({ id: "inv-coca", name: "Coca", current_quantity: 4 }),
        makeInventoryItem({ id: "inv-pepsi", name: "Pepsi", current_quantity: 10 }),
      ],
    });
    expect(restockedRes.productAvailability.get("prod-active")?.isVisibleToCustomer).toBe(true);
    // Still manually paused (available === false), so stays hidden
    expect(restockedRes.productAvailability.get("prod-paused")?.isVisibleToCustomer).toBe(false);
  });

  it("keeps products without inventory recipes visible normally", () => {
    const products = [{ id: "prod-no-recipe", name: "Brownie", available: true }];
    const res = evaluateMenuStockAvailability({
      products,
      addonGroups: [],
      addonItems: [],
      productRecipes: [],
      addonRecipes: [],
      inventoryItems: [],
    });

    expect(res.productAvailability.get("prod-no-recipe")).toMatchObject({
      inStock: true,
      hasStockTracking: false,
      availableUnits: null,
      isVisibleToCustomer: true,
    });
  });
});

describe("Checkout stock validation (POST /api/orders / createOrderServerSide)", () => {
  const nowOpen = new Date("2026-11-25T23:00:00.000Z");

  it("rejects with HTTP 409 when combined cart items (standalone + combo addon) exceed stock", async () => {
    const baseRepo = createMockOrderRepository();

    const products: ProductWithAddons[] = [
      {
        id: "prod-coca",
        category_id: "cat-1",
        name: "Coca-Cola Lata",
        description: "",
        base_price: 7,
        image_url: "/img.svg",
        is_featured: false,
        allow_fractional: false,
        fractional_pricing_rule: null,
        available: true,
        addon_groups: [],
      },
      {
        id: "prod-combo",
        category_id: "cat-1",
        name: "Combo Burger",
        description: "",
        base_price: 35,
        image_url: "/img.svg",
        is_featured: true,
        allow_fractional: false,
        fractional_pricing_rule: null,
        available: true,
        addon_groups: [
          {
            id: "grp-drink",
            product_id: "prod-combo",
            name: "Bebida",
            min_select: 1,
            max_select: 1,
            sort_order: 1,
            items: [
              {
                id: "add-coca",
                group_id: "grp-drink",
                name: "Coca-Cola Lata",
                price: 0,
                available: true,
                linked_product_id: "prod-coca",
              },
            ],
          },
        ],
      },
    ];

    const productRecipes: Pick<
      ProductInventoryRecipe,
      "product_id" | "inventory_item_id" | "quantity_consumed"
    >[] = [
      { product_id: "prod-coca", inventory_item_id: "inv-coca", quantity_consumed: 1 },
    ];
    const addonRecipes: Pick<
      AddonInventoryRecipe,
      "addon_item_id" | "inventory_item_id" | "quantity_consumed"
    >[] = [];
    const inventoryItems: InventoryItem[] = [
      makeInventoryItem({
        id: "inv-coca",
        name: "Coca-Cola Lata",
        current_quantity: 1, // Only 1 unit left in stock!
      }),
    ];

    const repoWithStock = {
      ...baseRepo,
      async getProductsWithAddonsByIds(ids: string[]) {
        return products.filter((p) => ids.includes(p.id));
      },
      async validateCartInventory(
        cartItems: Parameters<
          typeof validateCartInventoryAvailability
        >[0]["cartItems"]
      ) {
        const res = validateCartInventoryAvailability({
          cartItems,
          products,
          addonItems: products.flatMap((p) => p.addon_groups.flatMap((g) => g.items)),
          productRecipes,
          addonRecipes,
          inventoryItems,
        });
        return { ok: res.ok, message: res.message ?? undefined };
      },
    };

    // Cart has 1 standalone Coca + 1 Combo with Coca addon = requires 2 units, but only 1 left
    const result = await createOrderServerSide(
      {
        customerName: "João Teste",
        customerPhone: "(82) 99988-7766",
        deliveryType: "PICKUP",
        paymentMethod: "PIX",
        items: [
          {
            productId: "prod-coca",
            quantity: 1,
            selectedAddonItemIds: [],
          },
          {
            productId: "prod-combo",
            quantity: 1,
            selectedAddonItemIds: ["add-coca"],
          },
        ],
      },
      repoWithStock,
      nowOpen
    );

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.status).toBe(409);
    expect(result.error).toContain("Coca-Cola Lata");
  });
});
