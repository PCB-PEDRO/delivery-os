import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mapIfoodOrderToInternal } from "@/lib/ifood/mapper";
import {
  calculateCashRegisterSummary,
  classifySalesChannel,
} from "@/lib/domain/cash-register";
import {
  aggregateSalesDashboard,
  resolveDashboardDateRange,
} from "@/lib/domain/sales-dashboard";
import {
  computeNinetyNineFoodHmacSignature,
  verifyNinetyNineFoodWebhookSignature,
} from "@/lib/integrations/99food/config";
import { mapNinetyNineFoodOrderToInternal } from "@/lib/integrations/99food/mapper";
import {
  processNinetyNineFoodWebhookEvent,
  type NinetyNineFoodRepository,
} from "@/lib/integrations/99food/service";
import type { NinetyNineFoodClient } from "@/lib/integrations/99food/client";
import { resolveExternalItemsCatalogMatches } from "@/lib/integrations/catalog-matcher";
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
  Order,
  OrderStatus,
  ProductInventoryRecipe,
  Profile,
} from "@/types/database";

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

class InMemoryInvRepo implements InventoryServiceRepository {
  public items: InventoryItem[] = [
    {
      id: "inv-carne",
      name: "Carne Blend",
      unit_type: "WEIGHT_PORTION",
      current_quantity: 1000,
      portion_weight_grams: 150,
      min_quantity: 300,
      active: true,
      created_at: "",
      updated_at: "",
    },
    {
      id: "inv-coca",
      name: "Coca-Cola Lata",
      unit_type: "UNIT",
      current_quantity: 10,
      portion_weight_grams: null,
      min_quantity: 2,
      active: true,
      created_at: "",
      updated_at: "",
    },
  ];
  public productRecipes: ProductInventoryRecipe[] = [
    {
      id: "pr-1",
      product_id: "prod-burger",
      inventory_item_id: "inv-carne",
      quantity_consumed: 1,
    },
  ];
  public addonRecipes: AddonInventoryRecipe[] = [
    {
      id: "ar-1",
      addon_item_id: "add-coca",
      inventory_item_id: "inv-coca",
      quantity_consumed: 1,
    },
  ];
  public addonItems: Pick<AddonItem, "id" | "linked_product_id">[] = [
    { id: "add-coca", linked_product_id: null },
  ];
  public movements: InventoryMovement[] = [];
  private seq = 1;

  async getAllInventoryItems() {
    return this.items;
  }
  async getInventoryItemById(id: string) {
    return this.items.find((i) => i.id === id) ?? null;
  }
  async getProductRecipesByProductIds(productIds: string[]) {
    return this.productRecipes.filter((r) => productIds.includes(r.product_id));
  }
  async getAddonRecipesByAddonIds(addonIds: string[]) {
    return this.addonRecipes.filter((r) => addonIds.includes(r.addon_item_id));
  }
  async getAddonItemsByIds(addonIds: string[]) {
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
  }) {
    if (input.order_item_id) {
      const exists = this.movements.some(
        (m) =>
          m.inventory_item_id === input.inventory_item_id &&
          m.order_item_id === input.order_item_id &&
          m.type === input.type
      );
      if (exists) return { inserted: false, movement: null };
    }
    const mov: InventoryMovement = {
      id: `m-${this.seq++}`,
      ...input,
      created_at: new Date().toISOString(),
    };
    this.movements.push(mov);
    return { inserted: true, movement: mov };
  }
  async adjustInventoryItemQuantity(inventoryItemId: string, delta: number) {
    const it = this.items.find((i) => i.id === inventoryItemId);
    if (it) it.current_quantity += delta;
  }
  async getSaleMovementsByOrderId(orderId: string) {
    return this.movements.filter(
      (m) => m.order_id === orderId && m.type === "SALE"
    );
  }
  async updateLinkedAddonsAvailability() {
    return 0;
  }
}

class InMemory99FoodRepo implements NinetyNineFoodRepository {
  public orders: Array<{
    id: string;
    display_number: number;
    external_id: string;
    status: OrderStatus;
  }> = [];
  public autoAccept = true;
  private seq = 1;
  constructor(private readonly invRepo: InMemoryInvRepo) {}

  async getSettings() {
    return {
      enabled: true,
      autoAccept: this.autoAccept,
      storeId: "store-99-1",
    };
  }
  async findOrderByExternalId(externalId: string) {
    return this.orders.find((o) => o.external_id === externalId) ?? null;
  }
  async insertMappedOrder(
    mapped: ReturnType<typeof mapNinetyNineFoodOrderToInternal>
  ) {
    const id = `ord-99-${this.seq}`;
    const display_number = 100 + this.seq++;
    this.orders.push({
      id,
      display_number,
      external_id: mapped.externalOrderId,
      status: mapped.order.status,
    });

    const resolved = resolveExternalItemsCatalogMatches(
      mapped.items,
      [
        {
          id: "prod-burger",
          name: "Burger Smash da Casa",
          external_code: "SKU-BURGER-01",
        },
      ],
      [
        {
          id: "add-coca",
          name: "Coca-Cola Lata 350ml",
          external_code: "SKU-COCA-LATA",
        },
      ]
    );

    await deductInventoryForOrderItems(
      {
        orderId: id,
        items: resolved.map((r, idx) => ({
          id: `${id}-oi-${idx + 1}`,
          product_id: r.product_id,
          product_name: r.product_name,
          quantity: r.quantity,
          addons_json: r.addons_json,
        })),
      },
      this.invRepo
    );

    return { id, display_number };
  }
  async cancelOrderByExternalId(externalId: string) {
    const existing = this.orders.find((o) => o.external_id === externalId);
    if (!existing) return null;
    if (existing.status === "CANCELLED") {
      return { id: existing.id, alreadyCancelled: true };
    }
    existing.status = "CANCELLED";
    await restoreInventoryForCanceledOrder(existing.id, this.invRepo);
    return { id: existing.id, alreadyCancelled: false };
  }
}

describe("99Food integration, catalog SKU matching & inventory sync", () => {
  const originalSecret = process.env.NINETY_NINE_FOOD_WEBHOOK_SECRET;

  beforeEach(() => {
    process.env.NINETY_NINE_FOOD_WEBHOOK_SECRET = "super-secret-99food";
  });

  afterEach(() => {
    process.env.NINETY_NINE_FOOD_WEBHOOK_SECRET = originalSecret;
  });

  it("prioritizes external_code over normalized name for both 99Food and iFood items/addons", () => {
    const products = [
      { id: "prod-burger", name: "Burger Smash da Casa", external_code: "SKU-BURGER-01" },
      { id: "prod-drink", name: "Guaraná Lata 350ml", external_code: null },
    ];
    const addons = [
      { id: "add-coca", name: "Coca-Cola Lata", external_code: "SKU-COCA-LATA" },
    ];

    // 99Food item with different external title but exact SKU (trim + case-insensitive)
    const nnfMapped = mapNinetyNineFoodOrderToInternal(
      {
        external_order_id: "99f-sku-1",
        display_code: "8812",
        delivery_mode: "PLATFORM_DELIVERY",
        customer: { name: "Carlos", phone: "82999990000" },
        address: { street: "Rua A", number: "10", neighborhood: "Centro" },
        payment: { method: "ONLINE", is_prepaid: true },
        items: [
          {
            external_code: " sku-burger-01 ",
            name: "Nome Promocional 99Food Combo",
            quantity: 2,
            unit_price: 30,
            options: [
              {
                external_code: "sku-coca-lata",
                name: "Refri Coca Gelada",
                quantity: 1,
                unit_price: 5,
              },
            ],
          },
        ],
        delivery_fee: 6,
        discount_amount: 0,
      },
      "PREPARING"
    );

    const nnfResolved = resolveExternalItemsCatalogMatches(
      nnfMapped.items,
      products,
      addons
    );
    expect(nnfResolved[0]?.product_id).toBe("prod-burger");
    expect(nnfResolved[0]?.addons_json[0]?.item_id).toBe("add-coca");

    // iFood fallback by normalized name without accents/case when externalCode absent
    const ifoodMapped = mapIfoodOrderToInternal({
      id: "ifood-sku-1",
      items: [
        {
          name: "  GUARANA LATA 350ML ",
          quantity: 1,
          unitPrice: 7,
          options: [
            {
              externalCode: "SKU-COCA-LATA",
              name: "Coca Promo",
              quantity: 1,
              unitPrice: 0,
            },
          ],
        },
      ],
    });
    const ifoodResolved = resolveExternalItemsCatalogMatches(
      ifoodMapped.items,
      products,
      addons
    );
    expect(ifoodResolved[0]?.product_id).toBe("prod-drink");
    expect(ifoodResolved[0]?.addons_json[0]?.item_id).toBe("add-coca");
  });

  it("ingests 99Food ORDER_CREATED idempotently (deducts once) and restores idempotently on ORDER_CANCELLED", async () => {
    const invRepo = new InMemoryInvRepo();
    const repo = new InMemory99FoodRepo(invRepo);
    const confirmCalls: string[] = [];
    const mockClient: NinetyNineFoodClient = {
      confirmOrder: async (id) => {
        confirmCalls.push(id);
        return { ok: true, dryRun: true };
      },
      markOrderReady: async () => ({ ok: true, dryRun: true }),
      dispatchOrder: async () => ({ ok: true, dryRun: true }),
      cancelOrder: async () => ({ ok: true, dryRun: true }),
    };

    const payload = {
      event_type: "ORDER_CREATED",
      order: {
        external_order_id: "ext-99-abc",
        display_code: "9901",
        delivery_mode: "OWN_DELIVERY",
        customer: { name: "Ana", phone: "82988887777" },
        address: { street: "Rua B", number: "50", neighborhood: "Jatiúca" },
        payment: { method: "ONLINE", is_prepaid: true },
        items: [
          {
            external_code: "SKU-BURGER-01",
            name: "Nome Qualquer",
            quantity: 2,
            unit_price: 25,
            options: [
              {
                external_code: "SKU-COCA-LATA",
                name: "Coca",
                quantity: 1,
                unit_price: 6,
              },
            ],
          },
        ],
        delivery_fee: 5,
        discount_amount: 0,
      },
    };

    const first = await processNinetyNineFoodWebhookEvent(
      payload,
      repo,
      mockClient
    );
    expect(first).toMatchObject({ ok: true, status: 201, action: "created" });
    expect(confirmCalls).toEqual(["ext-99-abc"]);
    // 2 * 150g = 300g deducted (1000 -> 700), 2 * 1 un coca = 2 deducted (10 -> 8)
    expect(invRepo.items.find((i) => i.id === "inv-carne")?.current_quantity).toBe(
      700
    );
    expect(invRepo.items.find((i) => i.id === "inv-coca")?.current_quantity).toBe(
      8
    );

    // Duplicate webhook -> no new order, no double deduction
    const dup = await processNinetyNineFoodWebhookEvent(
      payload,
      repo,
      mockClient
    );
    expect(dup).toMatchObject({ ok: true, status: 200, action: "duplicate" });
    expect(repo.orders).toHaveLength(1);
    expect(invRepo.items.find((i) => i.id === "inv-carne")?.current_quantity).toBe(
      700
    );

    // Cancel event -> restores +300g and +2 un
    const cancel1 = await processNinetyNineFoodWebhookEvent(
      { event_type: "ORDER_CANCELLED", external_order_id: "ext-99-abc" },
      repo,
      mockClient
    );
    expect(cancel1).toMatchObject({ ok: true, status: 200, action: "cancelled" });
    expect(invRepo.items.find((i) => i.id === "inv-carne")?.current_quantity).toBe(
      1000
    );
    expect(invRepo.items.find((i) => i.id === "inv-coca")?.current_quantity).toBe(
      10
    );

    // Duplicate cancel event -> idempotent
    const cancel2 = await processNinetyNineFoodWebhookEvent(
      { event_type: "ORDER_CANCELLED", external_order_id: "ext-99-abc" },
      repo,
      mockClient
    );
    expect(cancel2).toMatchObject({
      ok: true,
      status: 200,
      action: "already_cancelled",
    });
    expect(invRepo.items.find((i) => i.id === "inv-carne")?.current_quantity).toBe(
      1000
    );
  });

  it("rejects POST /api/99food/webhook with 401 when signature/secret is missing or invalid", async () => {
    const route = await import("@/app/api/99food/webhook/route");

    const resMissing = await route.POST(
      new Request("http://localhost/api/99food/webhook", {
        method: "POST",
        body: JSON.stringify({ event_type: "ORDER_CANCELLED", external_order_id: "1" }),
      })
    );
    expect(resMissing.status).toBe(401);

    const resWrong = await route.POST(
      new Request("http://localhost/api/99food/webhook", {
        method: "POST",
        headers: { "x-99food-signature": "invalid-signature" },
        body: JSON.stringify({ event_type: "ORDER_CANCELLED", external_order_id: "1" }),
      })
    );
    expect(resWrong.status).toBe(401);

    const rawBody = JSON.stringify({
      event_type: "ORDER_CREATED",
      order: { external_order_id: "1" },
    });
    const validHmac = computeNinetyNineFoodHmacSignature(
      rawBody,
      "super-secret-99food"
    );
    expect(
      verifyNinetyNineFoodWebhookSignature(
        new Request("http://localhost/api/99food/webhook", {
          method: "POST",
          headers: { "x-99food-signature": `sha256=${validHmac}` },
        }),
        rawBody
      )
    ).toBe(true);
  });

  it("separates all 4 sales channels (Delivery Próprio, iFood, 99Food, Local) in cash register and dashboard", () => {
    expect(
      classifySalesChannel({ origin: "99FOOD", delivery_type: "DELIVERY" })
    ).toBe("99FOOD");
    expect(
      classifySalesChannel({ origin: "99FOOD", delivery_type: "PICKUP" })
    ).toBe("99FOOD");

    const baseDate = "2026-12-14T18:00:00.000Z";
    const orders: Order[] = [
      {
        id: "o1",
        display_number: 1,
        origin: "OWN_MENU",
        external_id: null,
        status: "CONCLUDED",
        customer_name: "Cliente Site",
        customer_phone: "82999990001",
        delivery_type: "DELIVERY",
        address_json: null,
        neighborhood_id: null,
        coupon_code: null,
        discount_amount: 0,
        subtotal: 45,
        delivery_fee: 5,
        total: 50,
        payment_method: "PIX",
        payment_status: "PAID",
        change_for: null,
        courier_id: null,
        courier_fee: 4,
        created_at: baseDate,
        delivered_at: baseDate,
      },
      {
        id: "o2",
        display_number: 2,
        origin: "IFOOD",
        external_id: "if-1",
        status: "CONCLUDED",
        customer_name: "Cliente iFood",
        customer_phone: "82999990002",
        delivery_type: "DELIVERY",
        address_json: null,
        neighborhood_id: null,
        coupon_code: null,
        discount_amount: 0,
        subtotal: 70,
        delivery_fee: 0,
        total: 70,
        payment_method: "CARD_ON_DELIVERY",
        payment_status: "PAID",
        change_for: null,
        courier_id: null,
        courier_fee: 0,
        created_at: baseDate,
        delivered_at: baseDate,
      },
      {
        id: "o3",
        display_number: 3,
        origin: "99FOOD",
        external_id: "99-1",
        status: "PREPARING",
        customer_name: "Cliente 99",
        customer_phone: "82999990003",
        delivery_type: "DELIVERY",
        address_json: null,
        neighborhood_id: null,
        coupon_code: null,
        discount_amount: 0,
        subtotal: 55,
        delivery_fee: 5,
        total: 60,
        payment_method: "CARD_ON_DELIVERY",
        payment_status: "PAID",
        change_for: null,
        courier_id: null,
        courier_fee: 0,
        created_at: baseDate,
        delivered_at: null,
      },
      {
        id: "o4",
        display_number: 4,
        origin: "COUNTER",
        external_id: null,
        status: "CONCLUDED",
        customer_name: "Balcão",
        customer_phone: "",
        delivery_type: "COUNTER",
        address_json: null,
        neighborhood_id: null,
        coupon_code: null,
        discount_amount: 0,
        subtotal: 30,
        delivery_fee: 0,
        total: 30,
        payment_method: "CASH",
        payment_status: "PAID",
        change_for: null,
        courier_id: null,
        courier_fee: 0,
        created_at: baseDate,
        delivered_at: baseDate,
      },
    ];

    const summary = calculateCashRegisterSummary({
      openingBalance: 100,
      orders,
      movements: [],
    });

    expect(summary.channels.own_delivery).toEqual({ count: 1, total: 50 });
    expect(summary.channels.ifood).toEqual({ count: 1, total: 70 });
    expect(summary.channels.ninety_nine_food).toEqual({ count: 1, total: 60 });
    expect(summary.channels.local).toEqual({ count: 1, total: 30 });
    expect(summary.gross_revenue).toBe(210);

    const range = resolveDashboardDateRange(
      "today",
      null,
      null,
      new Date("2026-12-14T19:00:00.000Z")
    );
    const dashboard = aggregateSalesDashboard({ range, orders, items: [] });
    expect(dashboard.channels.own_delivery).toEqual({ count: 1, total: 50 });
    expect(dashboard.channels.ifood).toEqual({ count: 1, total: 70 });
    expect(dashboard.channels.ninety_nine_food).toEqual({ count: 1, total: 60 });
    expect(dashboard.channels.local).toEqual({ count: 1, total: 30 });
    expect(dashboard.kpis.totalRevenue).toBe(210);
  });

  it("blocks ATTENDANT with 403 on POST /api/99food/simulate and external_code edits on products", async () => {
    mockAuthUser = { id: "att-1", email: "atendente@delis.test" };
    mockProfile = {
      id: "att-1",
      full_name: "Atendente",
      phone: "82999990000",
      role: "ATTENDANT",
      active: true,
    };

    const simulateRoute = await import("@/app/api/99food/simulate/route");
    const simRes = await simulateRoute.POST();
    expect(simRes.status).toBe(403);

    const productRoute = await import("@/app/api/admin/products/[id]/route");
    const prodRes = await productRoute.PATCH(
      new Request("http://localhost/api/admin/products/prod-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ external_code: "SKU-HACK" }),
      }),
      { params: Promise.resolve({ id: "prod-1" }) }
    );
    expect(prodRes.status).toBe(403);
  });
});
