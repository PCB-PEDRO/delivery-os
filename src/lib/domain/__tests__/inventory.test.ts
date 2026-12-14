import { beforeEach, describe, expect, it, vi } from "vitest";
import { isAttendantAllowedAdminPath } from "@/lib/auth/admin-guard";
import {
  applyLinkedProductAvailability,
  calculateAvailablePortions,
  convertInputToBaseQuantity,
  formatInventoryBalance,
  getInventoryStatus,
  resolveOrderInventoryDeductions,
} from "@/lib/domain/inventory";
import {
  deductInventoryForOrderItems,
  restoreInventoryForCanceledOrder,
  type InventoryServiceRepository,
} from "@/lib/orders/inventory-service";
import type {
  AddonInventoryRecipe,
  AddonItem,
  InventoryItem,
  InventoryMovement,
  InventoryMovementType,
  ProductInventoryRecipe,
  Profile,
} from "@/types/database";

let mockAuthUser: { id: string; email?: string } | null = null;
let mockProfile: Profile | null = null;
const mockDbUpdates: Array<{
  table: string;
  payload: unknown;
  filterCol: string;
  filterVal: string;
}> = [];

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
      update: (payload: unknown) => ({
        eq: (filterCol: string, filterVal: string) => {
          mockDbUpdates.push({ table, payload, filterCol, filterVal });
          return {
            select: () => ({
              single: async () => ({
                data: { id: filterVal, ...(payload as Record<string, unknown>) },
                error: null,
              }),
              then: (resolve: (val: unknown) => void) =>
                resolve({ data: [{ id: "addon-1" }], error: null }),
            }),
          };
        },
      }),
    }),
  }),
}));

class InMemoryInventoryRepo implements InventoryServiceRepository {
  public items: InventoryItem[] = [];
  public productRecipes: ProductInventoryRecipe[] = [];
  public addonRecipes: AddonInventoryRecipe[] = [];
  public addonItems: Pick<AddonItem, "id" | "linked_product_id">[] = [];
  public movements: InventoryMovement[] = [];
  private seq = 1;

  async getAllInventoryItems(): Promise<InventoryItem[]> {
    return this.items;
  }

  async getInventoryItemById(id: string): Promise<InventoryItem | null> {
    return this.items.find((i) => i.id === id) ?? null;
  }

  async getProductRecipesByProductIds(
    productIds: string[]
  ): Promise<ProductInventoryRecipe[]> {
    return this.productRecipes.filter((r) => productIds.includes(r.product_id));
  }

  async getAddonRecipesByAddonIds(
    addonIds: string[]
  ): Promise<AddonInventoryRecipe[]> {
    return this.addonRecipes.filter((r) => addonIds.includes(r.addon_item_id));
  }

  async getAddonItemsByIds(
    addonIds: string[]
  ): Promise<Pick<AddonItem, "id" | "linked_product_id">[]> {
    return this.addonItems.filter((a) => addonIds.includes(a.id));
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
    if (input.order_item_id) {
      const exists = this.movements.some(
        (m) =>
          m.inventory_item_id === input.inventory_item_id &&
          m.order_item_id === input.order_item_id &&
          m.type === input.type
      );
      if (exists) {
        return { inserted: false, movement: null };
      }
    }

    const movement: InventoryMovement = {
      id: `mov-${this.seq++}`,
      inventory_item_id: input.inventory_item_id,
      type: input.type,
      quantity_delta: input.quantity_delta,
      order_id: input.order_id,
      order_item_id: input.order_item_id,
      reason: input.reason,
      created_by: input.created_by,
      created_at: new Date().toISOString(),
    };
    this.movements.push(movement);
    return { inserted: true, movement };
  }

  async adjustInventoryItemQuantity(
    inventoryItemId: string,
    quantityDelta: number
  ): Promise<void> {
    const item = this.items.find((i) => i.id === inventoryItemId);
    if (!item) return;
    item.current_quantity =
      Math.round((item.current_quantity + quantityDelta) * 1000) / 1000;
  }

  async getSaleMovementsByOrderId(
    orderId: string
  ): Promise<InventoryMovement[]> {
    return this.movements.filter(
      (m) => m.order_id === orderId && m.type === "SALE"
    );
  }

  async updateLinkedAddonsAvailability(): Promise<number> {
    return 0;
  }
}

describe("Inventory domain calculations & weight portioning", () => {
  it("calculates available portions from 5000g with 150g portion = 33 portions + 50g remainder", () => {
    expect(calculateAvailablePortions(5000, 150)).toEqual({
      portions: 33,
      remainderGrams: 50,
    });
    expect(calculateAvailablePortions(0, 150)).toEqual({
      portions: 0,
      remainderGrams: 0,
    });
    expect(
      formatInventoryBalance({
        unit_type: "WEIGHT_PORTION",
        current_quantity: 5000,
        portion_weight_grams: 150,
      })
    ).toBe("33 porções (5,00 kg • 150g/porção)");
  });

  it("converts kg, grams, portions and units accurately and rejects incompatible units", () => {
    expect(
      convertInputToBaseQuantity({
        amount: 5,
        inputUnit: "KG",
        unitType: "WEIGHT_PORTION",
        portionWeightGrams: 150,
      })
    ).toBe(5000);

    expect(
      convertInputToBaseQuantity({
        amount: 2,
        inputUnit: "PORTION",
        unitType: "WEIGHT_PORTION",
        portionWeightGrams: 150,
      })
    ).toBe(300);

    expect(
      convertInputToBaseQuantity({
        amount: 12,
        inputUnit: "UNIT",
        unitType: "UNIT",
        portionWeightGrams: null,
      })
    ).toBe(12);

    expect(() =>
      convertInputToBaseQuantity({
        amount: 1,
        inputUnit: "KG",
        unitType: "UNIT",
        portionWeightGrams: null,
      })
    ).toThrow();
  });

  it("classifies OUT_OF_STOCK, LOW, and OK statuses", () => {
    expect(getInventoryStatus(0, 10)).toBe("OUT_OF_STOCK");
    expect(getInventoryStatus(-5, 10)).toBe("OUT_OF_STOCK");
    expect(getInventoryStatus(10, 10)).toBe("LOW");
    expect(getInventoryStatus(150, 300)).toBe("LOW");
    expect(getInventoryStatus(500, 300)).toBe("OK");
  });

  it("resolves linked_product_id recipe inheritance automatically when addon has no own recipe", () => {
    const deductions = resolveOrderInventoryDeductions({
      items: [
        {
          id: "oi-1",
          product_id: "prod-combo",
          product_name: "Combo X-Salada",
          quantity: 2,
          addons_json: [
            {
              group_id: "g-1",
              group_name: "Bebida do Combo",
              item_id: "addon-coca",
              item_name: "Coca-Cola Lata",
              price: 0,
              quantity: 1,
            },
          ],
        },
      ],
      inventoryItems: [
        {
          id: "inv-carne",
          unit_type: "WEIGHT_PORTION",
          portion_weight_grams: 150,
          active: true,
        },
        {
          id: "inv-coca",
          unit_type: "UNIT",
          portion_weight_grams: null,
          active: true,
        },
      ],
      productRecipes: [
        {
          product_id: "prod-combo",
          inventory_item_id: "inv-carne",
          quantity_consumed: 1,
        },
        {
          product_id: "prod-coca-standalone",
          inventory_item_id: "inv-coca",
          quantity_consumed: 1,
        },
      ],
      addonRecipes: [],
      addonItems: [
        {
          id: "addon-coca",
          linked_product_id: "prod-coca-standalone",
        },
      ],
    });

    expect(deductions).toEqual(
      expect.arrayContaining([
        {
          inventory_item_id: "inv-carne",
          order_item_id: "oi-1",
          quantity_delta: -300,
        },
        {
          inventory_item_id: "inv-coca",
          order_item_id: "oi-1",
          quantity_delta: -2,
        },
      ])
    );
  });

  it("forces linked addon items unavailable when their linked product is paused", () => {
    const updated = applyLinkedProductAvailability(
      [
        {
          id: "a1",
          available: true,
          linked_product_id: "prod-coca",
        },
        {
          id: "a2",
          available: true,
          linked_product_id: "prod-fanta",
        },
      ],
      new Map([
        ["prod-coca", false],
        ["prod-fanta", true],
      ])
    );

    expect(updated[0]?.available).toBe(false);
    expect(updated[1]?.available).toBe(true);
  });
});

describe("Idempotent inventory sale deduction & cancellation restore", () => {
  it("deducts on sale/append idempotently and restores idempotently on cancellation", async () => {
    const repo = new InMemoryInventoryRepo();
    repo.items.push(
      {
        id: "inv-carne",
        name: "Carne Blend",
        unit_type: "WEIGHT_PORTION",
        current_quantity: 5000,
        portion_weight_grams: 150,
        min_quantity: 1000,
        active: true,
        created_at: "",
        updated_at: "",
      },
      {
        id: "inv-coca",
        name: "Coca-Cola Lata",
        unit_type: "UNIT",
        current_quantity: 20,
        portion_weight_grams: null,
        min_quantity: 5,
        active: true,
        created_at: "",
        updated_at: "",
      }
    );
    repo.productRecipes.push(
      {
        id: "r1",
        product_id: "prod-burger",
        inventory_item_id: "inv-carne",
        quantity_consumed: 1,
      },
      {
        id: "r2",
        product_id: "prod-coca",
        inventory_item_id: "inv-coca",
        quantity_consumed: 1,
      }
    );
    repo.addonItems.push({
      id: "addon-coca",
      linked_product_id: "prod-coca",
    });

    const firstOrderItems = [
      {
        id: "oi-1",
        product_id: "prod-burger",
        product_name: "Burger",
        quantity: 2,
        addons_json: [
          {
            group_id: "g-1",
            group_name: "Bebida",
            item_id: "addon-coca",
            item_name: "Coca",
            price: 6,
            quantity: 1,
          },
        ],
      },
    ];

    // 1. Initial deduction (2 burgers -> -300g, 2 cocas -> -2 un)
    await deductInventoryForOrderItems(
      { orderId: "order-1", items: firstOrderItems, createdBy: "staff-1" },
      repo
    );
    expect(repo.items.find((i) => i.id === "inv-carne")?.current_quantity).toBe(
      4700
    );
    expect(repo.items.find((i) => i.id === "inv-coca")?.current_quantity).toBe(
      18
    );

    // 2. Duplicate call with same order_item_id does nothing
    await deductInventoryForOrderItems(
      { orderId: "order-1", items: firstOrderItems, createdBy: "staff-1" },
      repo
    );
    expect(repo.items.find((i) => i.id === "inv-carne")?.current_quantity).toBe(
      4700
    );
    expect(repo.items.find((i) => i.id === "inv-coca")?.current_quantity).toBe(
      18
    );

    // 3. Append new item (+1 burger -> -150g)
    await deductInventoryForOrderItems(
      {
        orderId: "order-1",
        items: [
          {
            id: "oi-2",
            product_id: "prod-burger",
            product_name: "Burger",
            quantity: 1,
            addons_json: [],
          },
        ],
      },
      repo
    );
    expect(repo.items.find((i) => i.id === "inv-carne")?.current_quantity).toBe(
      4550
    );

    // 4. Cancel order -> restores +450g and +2 un
    await restoreInventoryForCanceledOrder("order-1", repo, "admin-1");
    expect(repo.items.find((i) => i.id === "inv-carne")?.current_quantity).toBe(
      5000
    );
    expect(repo.items.find((i) => i.id === "inv-coca")?.current_quantity).toBe(
      20
    );

    // 5. Repeat cancel call -> idempotent, no double restore
    await restoreInventoryForCanceledOrder("order-1", repo, "admin-1");
    expect(repo.items.find((i) => i.id === "inv-carne")?.current_quantity).toBe(
      5000
    );
    expect(repo.items.find((i) => i.id === "inv-coca")?.current_quantity).toBe(
      20
    );
  });
});

describe("Cascade pause and ATTENDANT restrictions on inventory routes", () => {
  beforeEach(() => {
    mockDbUpdates.length = 0;
  });

  it("blocks ATTENDANT from /admin/estoque page and returns 403 on all /api/admin/inventory endpoints", async () => {
    expect(isAttendantAllowedAdminPath("/admin/estoque")).toBe(false);

    mockAuthUser = { id: "att-1", email: "atendente@delis.test" };
    mockProfile = {
      id: "att-1",
      full_name: "Atendente",
      phone: "82999990000",
      role: "ATTENDANT",
      active: true,
    };

    const invRoute = await import("@/app/api/admin/inventory/route");
    const invIdRoute = await import("@/app/api/admin/inventory/[id]/route");
    const movRoute = await import(
      "@/app/api/admin/inventory/[id]/movements/route"
    );
    const recRoute = await import("@/app/api/admin/inventory/recipes/route");

    expect((await invRoute.GET()).status).toBe(403);
    expect(
      (
        await invRoute.POST(
          new Request("http://localhost/api/admin/inventory", {
            method: "POST",
            body: JSON.stringify({ name: "Carne", unit_type: "UNIT" }),
          })
        )
      ).status
    ).toBe(403);

    expect(
      (
        await invIdRoute.GET(
          new Request("http://localhost/api/admin/inventory/1"),
          { params: Promise.resolve({ id: "1" }) }
        )
      ).status
    ).toBe(403);

    expect(
      (
        await invIdRoute.PATCH(
          new Request("http://localhost/api/admin/inventory/1", {
            method: "PATCH",
            body: JSON.stringify({ name: "X" }),
          }),
          { params: Promise.resolve({ id: "1" }) }
        )
      ).status
    ).toBe(403);

    expect(
      (
        await invIdRoute.DELETE(
          new Request("http://localhost/api/admin/inventory/1", {
            method: "DELETE",
          }),
          { params: Promise.resolve({ id: "1" }) }
        )
      ).status
    ).toBe(403);

    expect(
      (
        await movRoute.POST(
          new Request("http://localhost/api/admin/inventory/1/movements", {
            method: "POST",
            body: JSON.stringify({
              type: "RESTOCK",
              inputUnit: "UNIT",
              quantity: 5,
            }),
          }),
          { params: Promise.resolve({ id: "1" }) }
        )
      ).status
    ).toBe(403);

    expect((await recRoute.GET()).status).toBe(403);
    expect(
      (
        await recRoute.PUT(
          new Request("http://localhost/api/admin/inventory/recipes", {
            method: "PUT",
            body: JSON.stringify({
              targetType: "PRODUCT",
              targetId: "00000000-0000-0000-0000-000000000001",
              items: [],
            }),
          })
        )
      ).status
    ).toBe(403);
  });

  it("cascades product availability pause to linked addon_items for both ADMIN and ATTENDANT", async () => {
    const productRoute = await import("@/app/api/admin/products/[id]/route");

    // 1. ATTENDANT pauses a product
    mockAuthUser = { id: "att-1" };
    mockProfile = {
      id: "att-1",
      full_name: "Atendente",
      phone: "82999990000",
      role: "ATTENDANT",
      active: true,
    };

    const resAtt = await productRoute.PATCH(
      new Request("http://localhost/api/admin/products/prod-coca", {
        method: "PATCH",
        body: JSON.stringify({ available: false }),
      }),
      { params: Promise.resolve({ id: "prod-coca" }) }
    );
    expect(resAtt.status).toBe(200);
    expect(mockDbUpdates).toContainEqual({
      table: "products",
      payload: { available: false },
      filterCol: "id",
      filterVal: "prod-coca",
    });
    expect(mockDbUpdates).toContainEqual({
      table: "addon_items",
      payload: { available: false },
      filterCol: "linked_product_id",
      filterVal: "prod-coca",
    });

    // 2. ADMIN reactivates the product
    mockDbUpdates.length = 0;
    mockAuthUser = { id: "admin-1" };
    mockProfile = {
      id: "admin-1",
      full_name: "Admin",
      phone: "82999990001",
      role: "ADMIN",
      active: true,
    };

    const resAdmin = await productRoute.PATCH(
      new Request("http://localhost/api/admin/products/prod-coca", {
        method: "PATCH",
        body: JSON.stringify({ available: true }),
      }),
      { params: Promise.resolve({ id: "prod-coca" }) }
    );
    expect(resAdmin.status).toBe(200);
    expect(mockDbUpdates).toContainEqual({
      table: "addon_items",
      payload: { available: true },
      filterCol: "linked_product_id",
      filterVal: "prod-coca",
    });
  });
});
