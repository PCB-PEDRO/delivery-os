import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderWithItems } from "@/app/api/admin/orders/route";
import {
  expandSelectedAddonIds,
  formatSelectedAddonLabel,
  selectedAddonsToSelectionsMap,
  updateAddonSelectionQuantity,
} from "@/lib/domain/addons";
import { storeSettingsPatchSchema } from "@/lib/domain/admin-schemas";
import { validateCartInventoryAvailability } from "@/lib/domain/inventory";
import {
  DEFAULT_KITCHEN_AUTO_PRINT_SETTINGS,
  detectKitchenAutoPrintJobs,
  parseKitchenAutoPrintSettings,
  prunePrintedEventsMap,
  SequentialPrintQueue,
  type KitchenPrintJob,
} from "@/lib/domain/kitchen-print-queue";
import {
  getAutoPrintReceiptTypeForTransition,
  getAutoPrintReceiptTypesForTransition,
} from "@/lib/domain/receipt";
import {
  mergeStoreSettings,
  normalizeStoreSettings,
} from "@/lib/domain/store-settings";
import { createOrderServerSide } from "@/lib/orders/create-order";
import {
  editOrderItemServerSide,
  type EditOrderItemRepository,
} from "@/lib/orders/edit-order-item";
import {
  adjustInventoryForEditedOrderItem,
  deductInventoryForOrderItems,
  restoreInventoryForCanceledOrder,
  type InventoryServiceRepository,
} from "@/lib/orders/inventory-service";
import { createMockOrderRepository } from "@/lib/orders/mock-order-repository";
import {
  settleOrderPaymentServerSide,
  type PosOrderRepository,
} from "@/lib/orders/pos-order";
import type {
  AddonGroupWithItems,
  AddonInventoryRecipe,
  AddonItem,
  InventoryItem,
  InventoryMovement,
  Order,
  OrderItem,
  ProductWithAddons,
  SelectedAddon,
} from "@/types/database";

const mockRequireStaffApi = vi.fn();

vi.mock("@/lib/auth/server-admin", () => ({
  requireStaffApi: () => mockRequireStaffApi(),
}));

import { PATCH as patchOrderItemRoute } from "@/app/api/admin/orders/[id]/items/[itemId]/route";

describe("Part 1: Repeated units in combo/addon groups", () => {
  const comboGroup: AddonGroupWithItems = {
    id: "grp-drinks",
    product_id: "prod-combo",
    name: "Escolha 2 Refrigerantes",
    min_select: 2,
    max_select: 2,
    sort_order: 1,
    items: [
      {
        id: "add-coca",
        group_id: "grp-drinks",
        name: "Coca-Cola Lata",
        price: 6,
        available: true,
        available_units: 2,
        has_stock_tracking: true,
      },
      {
        id: "add-guarana",
        group_id: "grp-drinks",
        name: "Guaraná Lata",
        price: 5,
        available: true,
        available_units: 5,
        has_stock_tracking: true,
      },
    ],
  };

  it("allows selecting the same addon multiple times up to max_select and formats grouped labels", () => {
    let map = updateAddonSelectionQuantity({}, comboGroup, comboGroup.items[0], 1, {
      enforceStockCap: true,
    });
    map = updateAddonSelectionQuantity(map, comboGroup, comboGroup.items[0], 1, {
      enforceStockCap: true,
    });
    // Attempting a 3rd unit exceeds max_select=2 -> ignored
    map = updateAddonSelectionQuantity(map, comboGroup, comboGroup.items[0], 1, {
      enforceStockCap: true,
    });
    expect(map["grp-drinks"]["add-coca"]).toBe(2);

    const addons: SelectedAddon[] = [
      {
        group_id: "grp-drinks",
        group_name: "Escolha 2 Refrigerantes",
        item_id: "add-coca",
        item_name: "Coca-Cola Lata",
        price: 6,
        quantity: 2,
      },
    ];
    expect(expandSelectedAddonIds(addons)).toEqual(["add-coca", "add-coca"]);
    expect(formatSelectedAddonLabel(addons[0])).toBe("2x Coca-Cola Lata");
    expect(selectedAddonsToSelectionsMap(addons)).toEqual({
      "grp-drinks": { "add-coca": 2 },
    });
  });

  it("preserves repeated addon IDs in createOrderServerSide (2x price) and rejects > max_select", async () => {
    const repo = createMockOrderRepository();
    const baseComboProduct: ProductWithAddons = {
      id: "prod-combo-test",
      category_id: "cat-1",
      name: "Combo Duplo",
      description: "Lanche + 2 bebidas",
      base_price: 40,
      image_url: "",
      is_featured: false,
      allow_fractional: false,
      fractional_pricing_rule: null,
      available: true,
      addon_groups: [comboGroup],
    };

    const originalGet = repo.getProductsWithAddonsByIds.bind(repo);
    repo.getProductsWithAddonsByIds = async (ids) => {
      if (ids.includes("prod-combo-test")) return [baseComboProduct];
      return originalGet(ids);
    };

    const nowOpen = new Date("2026-11-25T23:00:00.000Z");

    const okRes = await createOrderServerSide(
      {
        customerName: "Cliente Combo",
        customerPhone: "82999112233",
        deliveryType: "PICKUP",
        paymentMethod: "PIX",
        items: [
          {
            productId: "prod-combo-test",
            quantity: 1,
            selectedAddonItemIds: ["add-coca", "add-coca"],
          },
        ],
      },
      repo,
      nowOpen
    );

    expect(okRes.ok).toBe(true);
    if (!okRes.ok) return;
    // 40 + 2 * 6 = 52.00
    expect(okRes.data.subtotal).toBe(52);
    expect(okRes.data.total).toBe(52);

    const overMaxRes = await createOrderServerSide(
      {
        customerName: "Cliente Combo",
        customerPhone: "82999112233",
        deliveryType: "PICKUP",
        paymentMethod: "PIX",
        items: [
          {
            productId: "prod-combo-test",
            quantity: 1,
            selectedAddonItemIds: ["add-coca", "add-coca", "add-coca"],
          },
        ],
      },
      repo,
      nowOpen
    );
    expect(overMaxRes.ok).toBe(false);
    if (!overMaxRes.ok) expect(overMaxRes.status).toBe(400);
  });

  it("blocks storefront checkout when only 1 unit exists for 2x addon and deducts/restores 2 units cleanly", async () => {
    const invItem: InventoryItem = {
      id: "inv-coca",
      name: "Coca-Cola Lata",
      unit_type: "UNIT",
      current_quantity: 1,
      portion_weight_grams: null,
      min_quantity: 2,
      active: true,
      created_at: "",
      updated_at: "",
    };
    const addonRecipes: AddonInventoryRecipe[] = [
      {
        id: "ar-1",
        addon_item_id: "add-coca",
        inventory_item_id: "inv-coca",
        quantity_consumed: 1,
      },
    ];
    const addonItems: Pick<AddonItem, "id" | "name" | "available" | "linked_product_id">[] = [
      {
        id: "add-coca",
        name: "Coca-Cola Lata",
        available: true,
        linked_product_id: null,
      },
    ];

    const blockedCheck = validateCartInventoryAvailability({
      cartItems: [
        {
          product_id: "prod-combo",
          product_name: "Combo",
          quantity: 1,
          selected_addons: [
            { item_id: "add-coca", item_name: "Coca-Cola Lata", quantity: 2 },
          ],
        },
      ],
      products: [{ id: "prod-combo", name: "Combo", available: true }],
      addonItems,
      productRecipes: [],
      addonRecipes,
      inventoryItems: [invItem],
    });
    expect(blockedCheck.ok).toBe(false);

    const passedCheck = validateCartInventoryAvailability({
      cartItems: [
        {
          product_id: "prod-combo",
          product_name: "Combo",
          quantity: 1,
          selected_addons: [
            { item_id: "add-coca", item_name: "Coca-Cola Lata", quantity: 2 },
          ],
        },
      ],
      products: [{ id: "prod-combo", name: "Combo", available: true }],
      addonItems,
      productRecipes: [],
      addonRecipes,
      inventoryItems: [{ ...invItem, current_quantity: 2 }],
    });
    expect(passedCheck.ok).toBe(true);

    // Deduction & restoration test
    let stockQty = 5;
    const movements: InventoryMovement[] = [];
    const invRepo: InventoryServiceRepository = {
      getAllInventoryItems: async () => [{ ...invItem, current_quantity: stockQty }],
      getInventoryItemById: async () => ({ ...invItem, current_quantity: stockQty }),
      getProductRecipesByProductIds: async () => [],
      getAddonRecipesByAddonIds: async () => addonRecipes,
      getAddonItemsByIds: async () => [{ id: "add-coca", linked_product_id: null }],
      insertMovementIdempotent: async (input) => {
        const dup = movements.some(
          (m) =>
            m.inventory_item_id === input.inventory_item_id &&
            m.order_item_id !== null &&
            m.order_item_id === input.order_item_id &&
            m.type === input.type
        );
        if (dup) return { inserted: false, movement: null };
        const mov: InventoryMovement = {
          id: `mov-${movements.length + 1}`,
          ...input,
          created_at: new Date().toISOString(),
        };
        movements.push(mov);
        return { inserted: true, movement: mov };
      },
      adjustInventoryItemQuantity: async (_id, delta) => {
        stockQty += delta;
      },
      getSaleMovementsByOrderId: async (orderId) =>
        movements.filter((m) => m.order_id === orderId && m.type === "SALE"),
      getOrderStockMovementsByOrderId: async (orderId) =>
        movements.filter(
          (m) =>
            m.order_id === orderId &&
            (m.type === "SALE" || m.type === "ADJUSTMENT")
        ),
      updateLinkedAddonsAvailability: async () => 0,
    };

    await deductInventoryForOrderItems(
      {
        orderId: "ord-combo-1",
        items: [
          {
            id: "oi-combo-1",
            product_id: "prod-combo",
            product_name: "Combo",
            quantity: 1,
            addons_json: [
              {
                group_id: "grp-drinks",
                group_name: "Bebidas",
                item_id: "add-coca",
                item_name: "Coca-Cola Lata",
                price: 6,
                quantity: 2,
              },
            ],
          },
        ],
      },
      invRepo
    );
    expect(stockQty).toBe(3);

    await restoreInventoryForCanceledOrder("ord-combo-1", invRepo);
    expect(stockQty).toBe(5);
  });
});

describe("Part 2: Editing already-placed open orders (notes, addons, delta inventory)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated requests (401) and malformed UUIDs (400) on PATCH /api/admin/orders/[id]/items/[itemId]", async () => {
    mockRequireStaffApi.mockResolvedValue({
      ok: false,
      response: NextResponse.json({ error: "Não autenticado" }, { status: 401 }),
    });

    const unauthRes = await patchOrderItemRoute(
      new Request(
        "http://localhost:3000/api/admin/orders/550e8400-e29b-41d4-a716-446655440001/items/550e8400-e29b-41d4-a716-446655440002",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ notes: "Sem cebola" }),
        }
      ),
      {
        params: Promise.resolve({
          id: "550e8400-e29b-41d4-a716-446655440001",
          itemId: "550e8400-e29b-41d4-a716-446655440002",
        }),
      }
    );
    expect(unauthRes.status).toBe(401);

    mockRequireStaffApi.mockResolvedValue({
      ok: true,
      user: { id: "staff-1" },
      profile: { role: "ATTENDANT", active: true },
    });

    const badUuidRes = await patchOrderItemRoute(
      new Request(
        "http://localhost:3000/api/admin/orders/invalid-id/items/also-bad",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ notes: "Sem cebola" }),
        }
      ),
      { params: Promise.resolve({ id: "invalid-id", itemId: "also-bad" }) }
    );
    expect(badUuidRes.status).toBe(400);
  });

  function createFakeEditEnvironment(initialStatus: Order["status"], paymentStatus: Order["payment_status"] = "PAY_LATER") {
    const product: ProductWithAddons = {
      id: "prod-burger",
      category_id: "cat-1",
      name: "Burger",
      description: "",
      base_price: 25,
      image_url: "",
      is_featured: false,
      allow_fractional: false,
      fractional_pricing_rule: null,
      available: true,
      addon_groups: [
        {
          id: "grp-extra",
          product_id: "prod-burger",
          name: "Adicionais",
          min_select: 0,
          max_select: 3,
          sort_order: 1,
          items: [
            { id: "add-bacon", group_id: "grp-extra", name: "Bacon", price: 5, available: true },
            { id: "add-cheddar", group_id: "grp-extra", name: "Cheddar", price: 4, available: true },
          ],
        },
      ],
    };

    let order: Order = {
      id: "ord-edit-1",
      display_number: 501,
      origin: "COUNTER",
      external_id: null,
      status: initialStatus,
      customer_name: "João",
      customer_phone: "",
      delivery_type: "COUNTER",
      table_number: null,
      address_json: null,
      neighborhood_id: null,
      coupon_code: null,
      discount_amount: 0,
      subtotal: 30,
      delivery_fee: 0,
      total: 30,
      payment_method: paymentStatus === "PAID" ? "PIX" : "PAY_LATER",
      payment_status: paymentStatus,
      paid_at: paymentStatus === "PAID" ? "2026-12-15T12:00:00.000Z" : null,
      payment_notes: null,
      change_for: null,
      courier_id: null,
      courier_fee: 0,
      created_at: "2026-12-15T12:00:00.000Z",
      delivered_at: null,
    };

    let item: OrderItem = {
      id: "oi-edit-1",
      order_id: "ord-edit-1",
      product_id: "prod-burger",
      product_name: "Burger",
      quantity: 1,
      unit_price: 30, // 25 base + 5 bacon
      addons_json: [
        {
          group_id: "grp-extra",
          group_name: "Adicionais",
          item_id: "add-bacon",
          item_name: "Bacon",
          price: 5,
          quantity: 1,
        },
      ],
      notes: null,
    };

    const stockById: Record<string, number> = {
      "inv-bacon": 9, // 10 - 1 from sale
      "inv-cheddar": 10,
    };
    const movements: InventoryMovement[] = [
      {
        id: "mov-sale-bacon",
        inventory_item_id: "inv-bacon",
        type: "SALE",
        quantity_delta: -1,
        order_id: "ord-edit-1",
        order_item_id: "oi-edit-1",
        reason: "Venda pedido",
        created_by: null,
        created_at: "2026-12-15T12:00:00.000Z",
      },
    ];

    const invRepo: InventoryServiceRepository = {
      getAllInventoryItems: async () => [
        {
          id: "inv-bacon",
          name: "Bacon",
          unit_type: "UNIT",
          current_quantity: stockById["inv-bacon"],
          portion_weight_grams: null,
          min_quantity: 1,
          active: true,
          created_at: "",
          updated_at: "",
        },
        {
          id: "inv-cheddar",
          name: "Cheddar",
          unit_type: "UNIT",
          current_quantity: stockById["inv-cheddar"],
          portion_weight_grams: null,
          min_quantity: 1,
          active: true,
          created_at: "",
          updated_at: "",
        },
      ],
      getInventoryItemById: async () => null,
      getProductRecipesByProductIds: async () => [],
      getAddonRecipesByAddonIds: async () => [
        { id: "r-b", addon_item_id: "add-bacon", inventory_item_id: "inv-bacon", quantity_consumed: 1 },
        { id: "r-c", addon_item_id: "add-cheddar", inventory_item_id: "inv-cheddar", quantity_consumed: 1 },
      ],
      getAddonItemsByIds: async () => [
        { id: "add-bacon", linked_product_id: null },
        { id: "add-cheddar", linked_product_id: null },
      ],
      insertMovementIdempotent: async (input) => {
        const dup = movements.some(
          (m) =>
            m.inventory_item_id === input.inventory_item_id &&
            m.order_item_id !== null &&
            m.order_item_id === input.order_item_id &&
            m.type === input.type
        );
        if (dup) return { inserted: false, movement: null };
        const created: InventoryMovement = {
          id: `mov-${movements.length + 1}`,
          ...input,
          created_at: new Date().toISOString(),
        };
        movements.push(created);
        return { inserted: true, movement: created };
      },
      adjustInventoryItemQuantity: async (id, delta) => {
        stockById[id] = (stockById[id] ?? 0) + delta;
      },
      getSaleMovementsByOrderId: async (orderId) =>
        movements.filter((m) => m.order_id === orderId && m.type === "SALE"),
      getOrderStockMovementsByOrderId: async (orderId) =>
        movements.filter(
          (m) =>
            m.order_id === orderId &&
            (m.type === "SALE" || m.type === "ADJUSTMENT")
        ),
      updateLinkedAddonsAvailability: async () => 0,
    };

    const editRepo: EditOrderItemRepository = {
      getOrderWithItems: async (id) =>
        id === order.id ? { order, items: [item] } : null,
      getProductWithAddonsById: async (pid) =>
        pid === product.id ? product : null,
      getCouponByCode: async () => null,
      updateOrderItemAndOrderTotals: async (input) => {
        item = {
          ...item,
          unit_price: input.unitPrice,
          addons_json: input.addonsJson,
          notes: input.notes,
          updated_at: input.updatedAt,
        };
        order = {
          ...order,
          subtotal: input.subtotal,
          discount_amount: input.discountAmount,
          total: input.total,
          payment_notes: input.paymentNotes,
          updated_at: input.updatedAt,
        };
        return { order, item };
      },
      adjustInventoryForEditedItem: async (input) => {
        await adjustInventoryForEditedOrderItem(input, invRepo);
      },
    };

    return { editRepo, invRepo, stockById, movements };
  }

  it("blocks edits with 409 Conflict for DISPATCHED, CONCLUDED, and CANCELLED orders", async () => {
    for (const terminalStatus of ["DISPATCHED", "CONCLUDED", "CANCELLED"] as const) {
      const { editRepo } = createFakeEditEnvironment(terminalStatus);
      const res = await editOrderItemServerSide(
        "ord-edit-1",
        "oi-edit-1",
        { notes: "Sem cebola" },
        editRepo
      );
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.status).toBe(409);
    }
  });

  it("saves notes-only edits with ZERO inventory movements and keeps totals unchanged", async () => {
    const { editRepo, movements, stockById } = createFakeEditEnvironment("PREPARING");
    const res = await editOrderItemServerSide(
      "ord-edit-1",
      "oi-edit-1",
      { notes: "Bem passado", orderNotes: "Sem guardanapo" },
      editRepo
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.priceDelta).toBe(0);
    expect(res.data.addonsChanged).toBe(false);
    expect(res.data.notesChanged).toBe(true);
    expect(res.data.shouldPrintKitchenEdit).toBe(true);
    expect(movements).toHaveLength(1); // Only the initial SALE
    expect(stockById["inv-bacon"]).toBe(9);
  });

  it("recalculates totals, signals PAID divergence, adjusts delta stock (+1 old, -1 new), and restores exact net balance on cancel", async () => {
    const { editRepo, invRepo, stockById } = createFakeEditEnvironment("PREPARING", "PAID");

    // Swap Bacon (5.00) -> 2x Cheddar (2 * 4.00 = 8.00) => +3.00 delta
    const res = await editOrderItemServerSide(
      "ord-edit-1",
      "oi-edit-1",
      {
        selectedAddonItemIds: ["add-cheddar", "add-cheddar"],
        notes: "Extra queijo",
      },
      editRepo
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.data.item.unit_price).toBe(33);
    expect(res.data.order.total).toBe(33);
    expect(res.data.priceDelta).toBe(3);
    expect(res.data.paymentDivergenceAlert).toBe(true);
    expect(res.data.divergenceMessage).toContain("+R$");
    expect(res.data.shouldPrintKitchenEdit).toBe(true);

    // Bacon restored (+1 -> 10), Cheddar deducted (-2 -> 8)
    expect(stockById["inv-bacon"]).toBe(10);
    expect(stockById["inv-cheddar"]).toBe(8);

    // Later cancel restores exact net balance -> Bacon stays 10, Cheddar returns to 10
    await restoreInventoryForCanceledOrder("ord-edit-1", invRepo);
    expect(stockById["inv-bacon"]).toBe(10);
    expect(stockById["inv-cheddar"]).toBe(10);
  });
});

describe("Part 3 & 4: 80mm Receipt triggers, SequentialPrintQueue, 24h dedup, and Paper Kitchen mode", () => {
  it("auto-prints kitchen + customer slips on PREPARING and never auto-prints on DISPATCHED, READY or CONCLUDED", () => {
    expect(getAutoPrintReceiptTypesForTransition("PREPARING", "COUNTER")).toEqual([
      "kitchen",
      "delivery",
    ]);
    expect(getAutoPrintReceiptTypeForTransition("PREPARING", "COUNTER")).toBe("kitchen");
    expect(getAutoPrintReceiptTypesForTransition("DISPATCHED", "DELIVERY")).toEqual([]);
    expect(getAutoPrintReceiptTypeForTransition("DISPATCHED", "DELIVERY")).toBeNull();
    expect(getAutoPrintReceiptTypesForTransition("READY", "COUNTER")).toEqual([]);
    expect(getAutoPrintReceiptTypesForTransition("CONCLUDED", "COUNTER")).toEqual([]);
    expect(getAutoPrintReceiptTypesForTransition("CONCLUDED", "DELIVERY")).toEqual([]);
  });

  it("detects new waiter orders, additions, and edits without printing historical orders on initial load, and deduplicates for 24h", () => {
    const baseOrder: OrderWithItems = {
      id: "ord-10",
      display_number: 10,
      origin: "COUNTER",
      external_id: null,
      status: "PREPARING",
      customer_name: "Mesa 1",
      customer_phone: "",
      delivery_type: "COUNTER",
      table_number: null,
      address_json: null,
      neighborhood_id: null,
      coupon_code: null,
      discount_amount: 0,
      subtotal: 25,
      delivery_fee: 0,
      total: 25,
      payment_method: "PAY_LATER",
      payment_status: "PAY_LATER",
      paid_at: null,
      payment_notes: null,
      change_for: null,
      courier_id: null,
      courier_fee: 0,
      created_at: "2026-12-15T12:00:00.000Z",
      delivered_at: null,
      items: [
        {
          id: "oi-10",
          order_id: "ord-10",
          product_id: "p1",
          product_name: "Burger",
          quantity: 1,
          unit_price: 25,
          addons_json: [],
          notes: null,
        },
      ],
    };

    const settings = {
      ...DEFAULT_KITCHEN_AUTO_PRINT_SETTINGS,
      enabled: true,
    };
    const now = new Date("2026-12-15T12:05:00.000Z").getTime();

    // 1. Initial load (prevSnapshot === null) must produce ZERO jobs
    const init = detectKitchenAutoPrintJobs(null, [baseOrder], settings, {}, now);
    expect(init.jobs).toHaveLength(0);

    // 2. New waiter order arrives in PREPARING -> emits NEW_ORDER
    const waiterOrder: OrderWithItems = {
      ...baseOrder,
      id: "ord-11",
      display_number: 11,
      items: [{ ...baseOrder.items[0], id: "oi-11", order_id: "ord-11" }],
    };
    const step2 = detectKitchenAutoPrintJobs(
      init.nextSnapshot,
      [waiterOrder, baseOrder],
      settings,
      {},
      now + 1000
    );
    expect(step2.jobs).toHaveLength(2);
    expect(step2.jobs[0].kind).toBe("NEW_ORDER");
    expect(step2.jobs[0].eventKey).toBe("order:ord-11:kitchen");
    expect(step2.jobs[0].url).toContain("type=kitchen");
    expect(step2.jobs[1].kind).toBe("NEW_ORDER");
    expect(step2.jobs[1].eventKey).toBe("order:ord-11:customer");
    expect(step2.jobs[1].url).toContain("type=delivery");

    // 3. Re-poll with printedEvents recorded -> deduplicated (0 jobs)
    const printed: Record<string, number> = {
      [step2.jobs[0].eventKey]: now + 1000,
      [step2.jobs[1].eventKey]: now + 1000,
    };
    const step3 = detectKitchenAutoPrintJobs(
      init.nextSnapshot, // even if snapshot reset (e.g., F5 after recording)
      [waiterOrder, baseOrder],
      settings,
      printed,
      now + 2000
    );
    expect(step3.jobs).toHaveLength(0);

    // 4. Addition on existing order -> emits ADDITION only for addedItemIds
    const withAddition: OrderWithItems = {
      ...baseOrder,
      items: [
        ...baseOrder.items,
        {
          id: "oi-10-add",
          order_id: "ord-10",
          product_id: "p2",
          product_name: "Batata",
          quantity: 1,
          unit_price: 15,
          addons_json: [],
          notes: null,
        },
      ],
    };
    const step4 = detectKitchenAutoPrintJobs(
      step2.nextSnapshot,
      [waiterOrder, withAddition],
      settings,
      printed,
      now + 3000
    );
    expect(step4.jobs).toHaveLength(1);
    expect(step4.jobs[0].kind).toBe("ADDITION");
    expect(step4.jobs[0].url).toContain("mode=addition");
    expect(step4.jobs[0].url).toContain("itemIds=oi-10-add");

    // 5. Edit on existing item -> emits EDIT with mode=edit
    const withEdit: OrderWithItems = {
      ...withAddition,
      items: [
        { ...withAddition.items[0], notes: "Sem cebola" },
        withAddition.items[1],
      ],
    };
    const step5 = detectKitchenAutoPrintJobs(
      step4.nextSnapshot,
      [waiterOrder, withEdit],
      settings,
      printed,
      now + 4000
    );
    expect(step5.jobs).toHaveLength(1);
    expect(step5.jobs[0].kind).toBe("EDIT");
    expect(step5.jobs[0].url).toContain("mode=edit");
    expect(step5.jobs[0].url).toContain("itemIds=oi-10");

    // 6. Pruning 24h TTL
    const pruned = prunePrintedEventsMap(
      {
        fresh: now,
        stale: now - 25 * 60 * 60 * 1000,
      },
      now
    );
    expect(Object.keys(pruned)).toEqual(["fresh"]);
    expect(parseKitchenAutoPrintSettings(null).enabled).toBe(false);
  });

  it("executes SequentialPrintQueue jobs strictly one at a time in FIFO order without duplicating keys", async () => {
    const trace: string[] = [];
    const queue = new SequentialPrintQueue<KitchenPrintJob>(async (job) => {
      trace.push(`start:${job.eventKey}`);
      await new Promise((r) => setTimeout(r, 15));
      trace.push(`end:${job.eventKey}`);
    });

    const jobA: KitchenPrintJob = {
      eventKey: "k-1",
      kind: "NEW_ORDER",
      orderId: "o1",
      displayNumber: 1,
      url: "/a",
      toastMessage: "A",
    };
    const jobB: KitchenPrintJob = {
      eventKey: "k-2",
      kind: "ADDITION",
      orderId: "o2",
      displayNumber: 2,
      url: "/b",
      toastMessage: "B",
    };

    const added = queue.enqueue([jobA, jobA, jobB]);
    expect(added).toBe(2);

    await new Promise((r) => setTimeout(r, 70));
    expect(trace).toEqual(["start:k-1", "end:k-1", "start:k-2", "end:k-2"]);
  });

  it("persists enable_waiter_ready_alert (default false) and settles+concludes local PREPARING open tabs directly", async () => {
    const normalized = normalizeStoreSettings({ name: "Loja Papel" });
    expect(normalized.features_json.enable_waiter_ready_alert).toBe(false);

    const patchParsed = storeSettingsPatchSchema.safeParse({
      features_json: { enable_waiter_ready_alert: true },
    });
    expect(patchParsed.success).toBe(true);

    const merged = mergeStoreSettings(normalized, {
      features_json: { enable_waiter_ready_alert: true },
    });
    expect(merged.features_json.enable_waiter_ready_alert).toBe(true);

    // Direct settlement from PREPARING without requiring READY step
    let markedPayload: Record<string, unknown> | null = null;
    const posRepo: Pick<
      PosOrderRepository,
      "getOpenCashRegisterId" | "getOrderPaymentSnapshot" | "markOrderPaid"
    > = {
      getOpenCashRegisterId: async () => "cash-1",
      getOrderPaymentSnapshot: async () => ({
        id: "ord-tab-1",
        status: "PREPARING",
        delivery_type: "COUNTER",
        payment_status: "PAY_LATER",
        payment_notes: null,
      }),
      markOrderPaid: async (id, payload) => {
        markedPayload = payload;
        return {
          id,
          display_number: 99,
          origin: "COUNTER",
          external_id: null,
          status: payload.status ?? "PREPARING",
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
          payment_method: payload.payment_method,
          payment_status: "PAID",
          paid_at: payload.paid_at,
          payment_notes: payload.payment_notes,
          change_for: null,
          courier_id: null,
          courier_fee: 0,
          created_at: "2026-12-15T12:00:00.000Z",
          delivered_at: payload.delivered_at ?? null,
        };
      },
    };

    const settled = await settleOrderPaymentServerSide(
      "ord-tab-1",
      { paymentMethod: "PIX", concludeOrder: true },
      posRepo as PosOrderRepository,
      new Date("2026-12-15T13:00:00.000Z")
    );
    expect(settled.ok).toBe(true);
    if (settled.ok) {
      expect(settled.data.order.status).toBe("CONCLUDED");
      expect(settled.data.order.payment_status).toBe("PAID");
    }
    expect(markedPayload).toMatchObject({
      status: "CONCLUDED",
      payment_status: "PAID",
    });
  });
});
