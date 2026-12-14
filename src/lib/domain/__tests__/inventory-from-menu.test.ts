import { describe, expect, it, vi } from "vitest";
import { extractInventoryPlanFromMenu } from "@/lib/domain/inventory-from-menu";
import type { Profile } from "@/types/database";

let mockAuthUser: { id: string; email?: string } | null = null;
let mockProfile: Profile | null = null;

vi.mock("@/lib/supabase/config", () => ({
  hasPublicSupabaseEnv: () => true,
  hasAdminSupabaseEnv: () => true,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({
        data: { user: mockAuthUser },
        error: null,
      }),
    },
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: table === "profiles" ? mockProfile : null,
            error: null,
          }),
        }),
      }),
    }),
  }),
}));

describe("extractInventoryPlanFromMenu", () => {
  it("extracts ingredients with explicit weight, title multiplier (duplo), bread as UNIT, and normalizes duplicates", () => {
    const plan = extractInventoryPlanFromMenu({
      products: [
        {
          id: "p-1",
          category_id: "c-1",
          name: "Duplo Cheddar Bacon",
          description:
            "Delicioso pão brioche, blend bovino 150g, queijo cheddar, bacon crocante e maionese artesanal da casa",
          available: true,
        },
        {
          id: "p-2",
          category_id: "c-1",
          name: "Classic Burger",
          description: "Pão brioche + carne bovina 150g + cheddar + 2x ovo",
          available: true,
        },
      ],
      categories: [{ id: "c-1", name: "Hambúrgueres" }],
      addonGroups: [],
      addonItems: [],
      existingInventoryItems: [],
      existingProductRecipes: [],
    });

    const byName = new Map(plan.inventoryItems.map((i) => [i.name, i]));

    // Normalized without duplicates (blend bovino == carne bovina, cheddar == queijo cheddar)
    expect(byName.get("Carne Bovina (Blend)")).toMatchObject({
      unit_type: "WEIGHT_PORTION",
      portion_weight_grams: 150,
      action: "CREATE",
    });
    expect(byName.get("Pão Brioche")).toMatchObject({
      unit_type: "UNIT",
      portion_weight_grams: null,
    });
    expect(byName.get("Queijo Cheddar")).toMatchObject({
      unit_type: "WEIGHT_PORTION",
      portion_weight_grams: 40,
    });
    expect(byName.get("Bacon")).toMatchObject({
      unit_type: "WEIGHT_PORTION",
      portion_weight_grams: 40,
    });
    expect(byName.get("Ovo")).toMatchObject({
      unit_type: "UNIT",
      portion_weight_grams: null,
    });

    // Duplo applies 2x multiplier to Carne Bovina (Blend)
    const p1Recipe = plan.productRecipes.find((r) => r.product_id === "p-1");
    expect(
      p1Recipe?.lines.find((l) => l.inventory_name === "Carne Bovina (Blend)")
        ?.quantity_consumed
    ).toBe(2);

    // 2x ovo extracted as quantity 2
    const p2Recipe = plan.productRecipes.find((r) => r.product_id === "p-2");
    expect(
      p2Recipe?.lines.find((l) => l.inventory_name === "Ovo")?.quantity_consumed
    ).toBe(2);
  });

  it("handles products without description as UNIT and suggests linked_product_id for combo addons", () => {
    const plan = extractInventoryPlanFromMenu({
      products: [
        {
          id: "p-combo",
          category_id: "c-combos",
          name: "Combo Smash",
          description: "Pão de hambúrguer, blend 150g, batata frita 200g, refrigerante",
          available: true,
        },
        {
          id: "p-coca",
          category_id: "c-drinks",
          name: "Coca-Cola Lata 350ml",
          description: "",
          available: true,
        },
      ],
      categories: [
        { id: "c-combos", name: "Combos" },
        { id: "c-drinks", name: "Bebidas" },
      ],
      addonGroups: [
        {
          id: "g-drink",
          product_id: "p-combo",
          name: "Escolha sua bebida",
        },
      ],
      addonItems: [
        {
          id: "a-coca",
          group_id: "g-drink",
          name: "Coca-Cola Lata",
          linked_product_id: null,
        },
      ],
      existingInventoryItems: [],
      existingProductRecipes: [],
    });

    const cocaItem = plan.inventoryItems.find(
      (i) => i.name === "Coca-Cola Lata 350ml"
    );
    expect(cocaItem).toMatchObject({
      unit_type: "UNIT",
      portion_weight_grams: null,
    });

    // Generic "refrigerante" placeholder skipped on combo recipe because drink addon is linked
    const comboRecipe = plan.productRecipes.find(
      (r) => r.product_id === "p-combo"
    );
    expect(
      comboRecipe?.lines.some((l) => l.inventory_name === "Refrigerante")
    ).toBe(false);

    // Combo addon link suggested
    expect(plan.addonLinks).toEqual([
      expect.objectContaining({
        addon_item_id: "a-coca",
        suggested_product_id: "p-coca",
        already_linked: false,
      }),
    ]);
  });

  it("is idempotent when run again with existing inventory items and recipes", () => {
    const plan = extractInventoryPlanFromMenu({
      products: [
        {
          id: "p-1",
          category_id: "c-1",
          name: "X-Burger",
          description: "Pão brioche, carne 150g",
          available: true,
        },
      ],
      addonGroups: [],
      addonItems: [],
      existingInventoryItems: [
        {
          id: "inv-pao",
          name: "Pão Brioche",
          unit_type: "UNIT",
          portion_weight_grams: null,
        },
        {
          id: "inv-carne",
          name: "Carne Bovina (Blend)",
          unit_type: "WEIGHT_PORTION",
          portion_weight_grams: 150,
        },
      ],
      existingProductRecipes: [
        { product_id: "p-1", inventory_item_id: "inv-pao" },
        { product_id: "p-1", inventory_item_id: "inv-carne" },
      ],
    });

    expect(plan.summary.itemsToCreate).toBe(0);
    expect(plan.summary.itemsToReuse).toBe(2);
    expect(plan.summary.newRecipeLinks).toBe(0);
    expect(plan.summary.existingRecipeLinks).toBe(2);
  });
});

describe("Inventory quick-create & product recipe API protection for ATTENDANT", () => {
  it("returns 403 Forbidden for ATTENDANT on POST /api/admin/inventory and PUT /api/admin/inventory/recipes", async () => {
    mockAuthUser = { id: "att-1", email: "atendente@delis.test" };
    mockProfile = {
      id: "att-1",
      full_name: "Atendente",
      phone: "82999990000",
      role: "ATTENDANT",
      active: true,
    };

    const invRoute = await import("@/app/api/admin/inventory/route");
    const recipesRoute = await import("@/app/api/admin/inventory/recipes/route");

    const postInvRes = await invRoute.POST(
      new Request("http://localhost/api/admin/inventory", {
        method: "POST",
        body: JSON.stringify({
          name: "Blend Novo",
          unit_type: "WEIGHT_PORTION",
          portion_weight_grams: 150,
        }),
      })
    );
    expect(postInvRes.status).toBe(403);

    const putRecipeRes = await recipesRoute.PUT(
      new Request("http://localhost/api/admin/inventory/recipes", {
        method: "PUT",
        body: JSON.stringify({
          targetType: "PRODUCT",
          targetId: "00000000-0000-0000-0000-000000000001",
          items: [],
        }),
      })
    );
    expect(putRecipeRes.status).toBe(403);
  });
});
