import { describe, expect, it } from "vitest";
import {
  calculateAddonGroupPrice,
  calculateItemPrice,
  calculateProductUnitPrice,
  formatSelectedAddonLabel,
  getProductDisplayPrice,
  shouldShowIndividualAddonPrice,
  toggleSplitAddonOption,
} from "@/lib/domain/addons";
import {
  addonGroupPatchSchema,
  addonGroupSchema,
  addonItemPatchSchema,
} from "@/lib/domain/admin-schemas";
import {
  applyAddonGroupToProductsService,
  type AddonGroupReplicationRepository,
} from "@/lib/domain/addon-group-replication";
import { createOrderServerSide } from "@/lib/orders/create-order";
import {
  editOrderItemServerSide,
  type EditOrderItemRepository,
} from "@/lib/orders/edit-order-item";
import { createMockOrderRepository } from "@/lib/orders/mock-order-repository";
import type {
  AddonGroup,
  AddonGroupWithItems,
  AddonItem,
  Order,
  OrderItem,
  ProductWithAddons,
  SelectedAddon,
} from "@/types/database";

const PIZZA_ID = "aaaa1111-1111-4111-8111-111111111111";
const FLAVOR_GROUP_ID = "bbbb1111-1111-4111-8111-111111111111";
const CRUST_GROUP_ID = "cccc1111-1111-4111-8111-111111111111";
const FLAVOR_CALABRESA_ID = "dddd1111-1111-4111-8111-111111111111";
const FLAVOR_MUSSARELA_ID = "dddd2222-2222-4222-8222-222222222222";
const FLAVOR_CAMARAO_ID = "dddd3333-3333-4333-8333-333333333333";
const CRUST_CHEDDAR_ID = "eeee1111-1111-4111-8111-111111111111";

function buildPizzaProduct(
  flavorRule: "AVERAGE" | "HIGHEST" = "AVERAGE"
): ProductWithAddons {
  return {
    id: PIZZA_ID,
    category_id: "cat-pizzas",
    name: "Pizza Grande (8 fatias)",
    description: "Escolha até 2 sabores.",
    base_price: 0,
    image_url: "",
    is_featured: true,
    allow_fractional: false,
    fractional_pricing_rule: null,
    available: true,
    addon_groups: [
      {
        id: FLAVOR_GROUP_ID,
        product_id: PIZZA_ID,
        name: "Sabores",
        min_select: 1,
        max_select: 3,
        sort_order: 1,
        pricing_rule: flavorRule,
        items: [
          {
            id: FLAVOR_CALABRESA_ID,
            group_id: FLAVOR_GROUP_ID,
            name: "Calabresa",
            description: "Molho de tomate, mussarela, calabresa e cebola",
            price: 48,
            available: true,
            is_featured: true,
          },
          {
            id: FLAVOR_MUSSARELA_ID,
            group_id: FLAVOR_GROUP_ID,
            name: "Mussarela",
            description: "Molho de tomate, mussarela e orégano",
            price: 60,
            available: true,
            is_featured: false,
          },
          {
            id: FLAVOR_CAMARAO_ID,
            group_id: FLAVOR_GROUP_ID,
            name: "Camarão",
            description: "Molho, mussarela e camarão refogado",
            price: 68,
            available: true,
            is_featured: false,
          },
        ],
      },
      {
        id: CRUST_GROUP_ID,
        product_id: PIZZA_ID,
        name: "Borda",
        min_select: 0,
        max_select: 1,
        sort_order: 2,
        pricing_rule: "SUM",
        items: [
          {
            id: CRUST_CHEDDAR_ID,
            group_id: CRUST_GROUP_ID,
            name: "Borda Cheddar",
            price: 10,
            available: true,
          },
        ],
      },
    ],
  };
}

describe("Pizza & split-flavor pricing engine", () => {
  it("calculates AVERAGE group price for 1, 2 and 3 flavors with 2-decimal rounding", () => {
    expect(
      calculateAddonGroupPrice({ pricing_rule: "AVERAGE" }, [
        { price: 48, quantity: 1 },
      ])
    ).toBe(48);

    expect(
      calculateAddonGroupPrice({ pricing_rule: "AVERAGE" }, [
        { price: 48, quantity: 1 },
        { price: 60, quantity: 1 },
      ])
    ).toBe(54);

    // (40 + 40 + 41) / 3 = 40.3333... -> 40.33
    expect(
      calculateAddonGroupPrice({ pricing_rule: "AVERAGE" }, [
        { price: 40, quantity: 1 },
        { price: 40, quantity: 1 },
        { price: 41, quantity: 1 },
      ])
    ).toBe(40.33);
  });

  it("calculates HIGHEST group price for multiple flavors", () => {
    expect(
      calculateAddonGroupPrice({ pricing_rule: "HIGHEST" }, [
        { price: 48, quantity: 1 },
        { price: 60, quantity: 1 },
      ])
    ).toBe(60);
  });

  it("combines basePrice=0 + AVERAGE group (54.00) + SUM group (10.00) = 64.00", () => {
    const unit = calculateProductUnitPrice(0, [
      {
        group: { pricing_rule: "AVERAGE" },
        selectedItems: [
          { price: 48, quantity: 1 },
          { price: 60, quantity: 1 },
        ],
      },
      {
        group: { pricing_rule: "SUM" },
        selectedItems: [{ price: 10, quantity: 1 }],
      },
    ]);
    expect(unit).toBe(64);
  });

  it("returns 'A partir de R$ 48,00' via getProductDisplayPrice when base_price is 0", () => {
    const pizza = buildPizzaProduct("AVERAGE");
    expect(getProductDisplayPrice(pizza)).toEqual({
      price: 48,
      isStartingFrom: true,
    });

    const regularProduct: ProductWithAddons = {
      ...pizza,
      base_price: 29.9,
      addon_groups: [
        {
          id: "g-opt",
          product_id: PIZZA_ID,
          name: "Extras",
          min_select: 0,
          max_select: 2,
          sort_order: 1,
          pricing_rule: "SUM",
          items: [
            {
              id: "opt-1",
              group_id: "g-opt",
              name: "Bacon",
              price: 5,
              available: true,
            },
          ],
        },
      ],
    };
    expect(getProductDisplayPrice(regularProduct)).toEqual({
      price: 29.9,
      isStartingFrom: false,
    });
  });

  it("formats fractional labels (1/2, 1/3, single) and preserves SUM repeated labels (2x)", () => {
    const twoFlavors: SelectedAddon[] = [
      {
        group_id: FLAVOR_GROUP_ID,
        group_name: "Sabores",
        item_id: FLAVOR_CALABRESA_ID,
        item_name: "Calabresa",
        price: 48,
        quantity: 1,
        pricing_rule: "AVERAGE",
      },
      {
        group_id: FLAVOR_GROUP_ID,
        group_name: "Sabores",
        item_id: FLAVOR_MUSSARELA_ID,
        item_name: "Mussarela",
        price: 60,
        quantity: 1,
        pricing_rule: "AVERAGE",
      },
    ];
    expect(formatSelectedAddonLabel(twoFlavors[0]!, twoFlavors)).toBe(
      "1/2 Calabresa"
    );
    expect(formatSelectedAddonLabel(twoFlavors[1]!, twoFlavors)).toBe(
      "1/2 Mussarela"
    );
    expect(shouldShowIndividualAddonPrice(twoFlavors[0]!)).toBe(false);

    const threeFlavors: SelectedAddon[] = [
      ...twoFlavors,
      {
        group_id: FLAVOR_GROUP_ID,
        group_name: "Sabores",
        item_id: FLAVOR_CAMARAO_ID,
        item_name: "Camarão",
        price: 41,
        quantity: 1,
        pricing_rule: "AVERAGE",
      },
    ];
    expect(formatSelectedAddonLabel(threeFlavors[2]!, threeFlavors)).toBe(
      "1/3 Camarão"
    );

    const singleFlavor = [twoFlavors[0]!];
    expect(formatSelectedAddonLabel(singleFlavor[0]!, singleFlavor)).toBe(
      "Calabresa"
    );

    const repeatedComboDrink: SelectedAddon = {
      group_id: "grp-drinks",
      group_name: "Refrigerantes",
      item_id: "add-coca",
      item_name: "Coca-Cola Lata",
      price: 6,
      quantity: 2,
      pricing_rule: "SUM",
    };
    expect(formatSelectedAddonLabel(repeatedComboDrink, [repeatedComboDrink])).toBe(
      "2x Coca-Cola Lata"
    );
    expect(shouldShowIndividualAddonPrice(repeatedComboDrink)).toBe(true);
  });

  it("toggles split addon options as checkboxes respecting max_select", () => {
    const group: AddonGroupWithItems = {
      ...buildPizzaProduct("AVERAGE").addon_groups[0]!,
      max_select: 2,
    };
    const [calabresa, mussarela, camarao] = group.items;

    let sel = toggleSplitAddonOption({}, group, calabresa!);
    expect(sel[group.id]).toEqual({ [FLAVOR_CALABRESA_ID]: 1 });

    sel = toggleSplitAddonOption(sel, group, mussarela!);
    expect(sel[group.id]).toEqual({
      [FLAVOR_CALABRESA_ID]: 1,
      [FLAVOR_MUSSARELA_ID]: 1,
    });

    // Cannot exceed max_select=2
    sel = toggleSplitAddonOption(sel, group, camarao!);
    expect(sel[group.id]?.[FLAVOR_CAMARAO_ID]).toBeUndefined();

    // Toggling checked option removes it
    sel = toggleSplitAddonOption(sel, group, calabresa!);
    expect(sel[group.id]).toEqual({ [FLAVOR_MUSSARELA_ID]: 1 });
  });
});

describe("Server-side order creation & editing with AVERAGE + SUM groups", () => {
  it("computes 64.00 in createOrderServerSide (base 0 + AVERAGE 54.00 + SUM 10.00)", async () => {
    const pizza = buildPizzaProduct("AVERAGE");
    const repo = createMockOrderRepository({ products: [pizza] });

    const res = await createOrderServerSide(
      {
        customerName: "Ana Pizza",
        customerPhone: "(82) 99999-1111",
        deliveryType: "PICKUP",
        paymentMethod: "PIX",
        items: [
          {
            productId: PIZZA_ID,
            quantity: 1,
            selectedAddonItemIds: [
              FLAVOR_CALABRESA_ID,
              FLAVOR_MUSSARELA_ID,
              CRUST_CHEDDAR_ID,
            ],
          },
        ],
      },
      repo
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.subtotal).toBe(64);
    expect(res.data.total).toBe(64);
  });

  it("recalculates properly in editOrderItemServerSide when switching pizza flavors", async () => {
    const pizza = buildPizzaProduct("AVERAGE");
    const order: Order = {
      id: "order-pizza-1",
      display_number: 77,
      origin: "COUNTER",
      external_id: null,
      status: "PREPARING",
      customer_name: "Carlos",
      customer_phone: "82999990000",
      delivery_type: "COUNTER",
      address_json: null,
      neighborhood_id: null,
      coupon_code: null,
      discount_amount: 0,
      subtotal: 64,
      delivery_fee: 0,
      total: 64,
      payment_method: "PIX",
      payment_status: "PENDING",
      change_for: null,
      courier_id: null,
      courier_fee: null,
      created_at: new Date().toISOString(),
      delivered_at: null,
    };
    const item: OrderItem = {
      id: "item-pizza-1",
      order_id: order.id,
      product_id: PIZZA_ID,
      product_name: pizza.name,
      quantity: 1,
      unit_price: 64,
      addons_json: [
        {
          group_id: FLAVOR_GROUP_ID,
          group_name: "Sabores",
          item_id: FLAVOR_CALABRESA_ID,
          item_name: "Calabresa",
          price: 48,
          quantity: 1,
          pricing_rule: "AVERAGE",
        },
        {
          group_id: FLAVOR_GROUP_ID,
          group_name: "Sabores",
          item_id: FLAVOR_MUSSARELA_ID,
          item_name: "Mussarela",
          price: 60,
          quantity: 1,
          pricing_rule: "AVERAGE",
        },
        {
          group_id: CRUST_GROUP_ID,
          group_name: "Borda",
          item_id: CRUST_CHEDDAR_ID,
          item_name: "Borda Cheddar",
          price: 10,
          quantity: 1,
          pricing_rule: "SUM",
        },
      ],
      notes: null,
    };

    const repo: EditOrderItemRepository = {
      async getOrderWithItems() {
        return { order: { ...order }, items: [{ ...item }] };
      },
      async getProductWithAddonsById() {
        return pizza;
      },
      async getCouponByCode() {
        return null;
      },
      async updateOrderItemAndOrderTotals(input) {
        return {
          order: {
            ...order,
            subtotal: input.subtotal,
            discount_amount: input.discountAmount,
            total: input.total,
            payment_notes: input.paymentNotes,
          },
          item: {
            ...item,
            unit_price: input.unitPrice,
            addons_json: input.addonsJson,
            notes: input.notes,
          },
        };
      },
      async adjustInventoryForEditedItem() {},
    };

    // Change to Calabresa (48) + Camarão (68) => average 58.00 + borda 10.00 = 68.00
    const editRes = await editOrderItemServerSide(
      order.id,
      item.id,
      {
        selectedAddonItemIds: [
          FLAVOR_CALABRESA_ID,
          FLAVOR_CAMARAO_ID,
          CRUST_CHEDDAR_ID,
        ],
      },
      repo
    );

    expect(editRes.ok).toBe(true);
    if (!editRes.ok) return;
    expect(editRes.data.item.unit_price).toBe(68);
    expect(editRes.data.order.total).toBe(68);
    expect(editRes.data.priceDelta).toBe(4);
  });

  it("keeps patch schemas free of defaults so partial updates never reset pricing_rule or is_featured", () => {
    const groupPatch = addonGroupPatchSchema.safeParse({ min_select: 2 });
    expect(groupPatch.success).toBe(true);
    if (groupPatch.success) {
      expect(groupPatch.data.pricing_rule).toBeUndefined();
    }

    const createGroup = addonGroupSchema.safeParse({
      product_id: PIZZA_ID,
      name: "Sabores",
      min_select: 1,
      max_select: 2,
    });
    expect(createGroup.success).toBe(true);
    if (createGroup.success) {
      expect(createGroup.data.pricing_rule).toBe("SUM");
    }

    const itemPatch = addonItemPatchSchema.safeParse({ available: false });
    expect(itemPatch.success).toBe(true);
    if (itemPatch.success) {
      expect(itemPatch.data.is_featured).toBeUndefined();
      expect(itemPatch.data.description).toBeUndefined();
    }
  });

  it("preserves pricing_rule, description and is_featured when cloning addon groups", async () => {
    const srcGroup: AddonGroup = {
      id: FLAVOR_GROUP_ID,
      product_id: PIZZA_ID,
      name: "Sabores",
      min_select: 1,
      max_select: 2,
      sort_order: 1,
      pricing_rule: "AVERAGE",
    };
    const srcItems: AddonItem[] = [
      {
        id: FLAVOR_CALABRESA_ID,
        group_id: FLAVOR_GROUP_ID,
        name: "Calabresa",
        description: "Molho, mussarela e calabresa",
        price: 48,
        available: true,
        is_featured: true,
      },
    ];
    const clonedSnapshots: Array<{
      pricingRule?: string;
      description?: string | null;
      isFeatured?: boolean;
    }> = [];

    const targetId = "ffff1111-1111-4111-8111-111111111111";
    const repo: AddonGroupReplicationRepository = {
      async getSourceGroupSnapshot() {
        return { group: srcGroup, items: srcItems, recipes: [] };
      },
      async getExistingProductIds(ids) {
        return ids;
      },
      async getTargetProductGroups() {
        return [];
      },
      async deleteAddonGroups() {},
      async cloneGroupToProduct({ snapshot }) {
        clonedSnapshots.push({
          pricingRule: snapshot.group.pricing_rule,
          description: snapshot.items[0]?.description,
          isFeatured: snapshot.items[0]?.is_featured,
        });
        return "cloned-1";
      },
    };

    const res = await applyAddonGroupToProductsService(
      FLAVOR_GROUP_ID,
      { targetProductIds: [targetId] },
      repo
    );
    expect(res.ok).toBe(true);
    expect(clonedSnapshots).toEqual([
      {
        pricingRule: "AVERAGE",
        description: "Molho, mussarela e calabresa",
        isFeatured: true,
      },
    ]);
  });

  it("keeps calculateItemPrice backward-compatible with legacy calls without addonGroups", () => {
    expect(
      calculateItemPrice({
        basePrice: 25,
        selectedAddons: [{ price: 5, quantity: 2 }],
        quantity: 2,
      })
    ).toEqual({ unitPrice: 35, totalPrice: 70 });
  });
});
