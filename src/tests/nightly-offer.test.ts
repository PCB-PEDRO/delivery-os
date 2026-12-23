import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  findActiveNightlyOfferProduct,
  isProductNightlyOfferActive,
  resolveProductPricing,
} from "@/lib/domain/nightly-offer";
import { normalizeStoreSettings } from "@/lib/domain/store-settings";
import { createOrderServerSide } from "@/lib/orders/create-order";
import {
  editOrderItemServerSide,
  type EditOrderItemRepository,
} from "@/lib/orders/edit-order-item";
import { createMockOrderRepository } from "@/lib/orders/mock-order-repository";
import {
  appendOrderItemsServerSide,
  createPosOrderServerSide,
  type PosOrderRepository,
} from "@/lib/orders/pos-order";
import type {
  NightlyOfferConfig,
  ProductWithAddons,
} from "@/types/database";

const VALID_PRODUCT_ID = "11111111-1111-4111-8111-111111111111";

const mocks = vi.hoisted(() => ({
  requireAdminApi: vi.fn(),
  queryCanonicalStoreSettingsRow: vi.fn(),
  productMaybeSingle: vi.fn(),
  settingsUpdateSingle: vi.fn(),
  settingsInsertSingle: vi.fn(),
  safeDeleteReplacedStorageObject: vi.fn(),
}));

vi.mock("@/lib/auth/server-admin", () => ({
  requireAdminApi: mocks.requireAdminApi,
}));

vi.mock("@/lib/supabase/store-settings", () => ({
  queryCanonicalStoreSettingsRow: mocks.queryCanonicalStoreSettingsRow,
}));

vi.mock("@/lib/supabase/storage-cleanup", () => ({
  safeDeleteReplacedStorageObject: mocks.safeDeleteReplacedStorageObject,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === "products") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => mocks.productMaybeSingle(),
            }),
          }),
        };
      }
      if (table === "store_settings") {
        return {
          update: (payload: Record<string, unknown>) => ({
            eq: () => ({
              select: () => ({
                single: () => mocks.settingsUpdateSingle(payload),
              }),
            }),
          }),
          insert: (payload: Record<string, unknown>) => ({
            select: () => ({
              single: () => mocks.settingsInsertSingle(payload),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
  }),
}));

import { PATCH as nightlyOfferPatch } from "@/app/api/admin/nightly-offer/route";

function makeProduct(overrides: Partial<ProductWithAddons> = {}): ProductWithAddons {
  return {
    id: VALID_PRODUCT_ID,
    category_id: "cat-1",
    name: "X-Bacon Artesanal",
    description: "Blend 150g, bacon crocante e cheddar",
    base_price: 34.9,
    image_url: "https://example.supabase.co/storage/v1/object/public/menu-images/products/orig.webp",
    is_featured: false,
    allow_fractional: false,
    fractional_pricing_rule: null,
    available: true,
    in_stock: true,
    addon_groups: [
      {
        id: "grp-1",
        product_id: VALID_PRODUCT_ID,
        name: "Extras",
        min_select: 0,
        max_select: 2,
        sort_order: 1,
        pricing_rule: "SUM",
        items: [
          {
            id: "add-1",
            group_id: "grp-1",
            name: "Bacon Extra",
            price: 5,
            available: true,
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe("nightly-offer domain helpers", () => {
  it("calculates effective price, discount %, savings, and promo image with fallback", () => {
    const product = makeProduct();
    const offerWithPromoImage: NightlyOfferConfig = {
      enabled: true,
      product_id: product.id,
      promo_price: 26.9,
      promo_image_url: "https://example.supabase.co/storage/v1/object/public/menu-images/products/promo.webp",
      badge_text: "Só Hoje",
    };

    expect(isProductNightlyOfferActive(product, offerWithPromoImage)).toBe(true);
    const resolved = resolveProductPricing(product, offerWithPromoImage);
    expect(resolved.isNightlyOffer).toBe(true);
    expect(resolved.originalBasePrice).toBe(34.9);
    expect(resolved.effectiveBasePrice).toBe(26.9);
    expect(resolved.savingsAmount).toBe(8);
    expect(resolved.discountPercent).toBe(23);
    expect(resolved.displayImageUrl).toBe(offerWithPromoImage.promo_image_url);
    expect(resolved.badgeText).toBe("Só Hoje");

    const offerWithoutImage: NightlyOfferConfig = {
      ...offerWithPromoImage,
      promo_image_url: null,
      badge_text: "",
    };
    const fallbackResolved = resolveProductPricing(product, offerWithoutImage);
    expect(fallbackResolved.displayImageUrl).toBe(product.image_url);
    expect(fallbackResolved.badgeText).toBe("Oferta da Noite");
  });

  it("falls back to original price when disabled, invalid price, unavailable, or out of stock", () => {
    const product = makeProduct();
    const activeBase: NightlyOfferConfig = {
      enabled: true,
      product_id: product.id,
      promo_price: 26.9,
      promo_image_url: "https://cdn.example/promo.webp",
      badge_text: "Oferta da Noite",
    };

    expect(isProductNightlyOfferActive(product, { ...activeBase, enabled: false })).toBe(false);
    expect(isProductNightlyOfferActive(product, { ...activeBase, promo_price: 34.9 })).toBe(false);
    expect(isProductNightlyOfferActive(product, { ...activeBase, promo_price: 40 })).toBe(false);
    expect(isProductNightlyOfferActive(makeProduct({ available: false }), activeBase)).toBe(false);
    expect(isProductNightlyOfferActive(makeProduct({ in_stock: false }), activeBase)).toBe(false);
    expect(isProductNightlyOfferActive(makeProduct({ base_price: 0 }), { ...activeBase, promo_price: 10 })).toBe(false);

    const disabledPricing = resolveProductPricing(product, { ...activeBase, enabled: false });
    expect(disabledPricing.isNightlyOffer).toBe(false);
    expect(disabledPricing.effectiveBasePrice).toBe(34.9);
    expect(disabledPricing.displayImageUrl).toBe(product.image_url);
    expect(findActiveNightlyOfferProduct([product], { ...activeBase, enabled: false })).toBeNull();
  });
});

describe("PATCH /api/admin/nightly-offer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects anonymous (401) and ATTENDANT (403)", async () => {
    mocks.requireAdminApi.mockResolvedValueOnce({
      ok: false,
      response: NextResponse.json({ error: "Não autenticado." }, { status: 401 }),
    });
    const unauthRes = await nightlyOfferPatch(
      new Request("http://localhost/api/admin/nightly-offer", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      })
    );
    expect(unauthRes.status).toBe(401);

    mocks.requireAdminApi.mockResolvedValueOnce({
      ok: false,
      response: NextResponse.json({ error: "Acesso negado." }, { status: 403 }),
    });
    const forbiddenRes = await nightlyOfferPatch(
      new Request("http://localhost/api/admin/nightly-offer", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      })
    );
    expect(forbiddenRes.status).toBe(403);
  });

  it("rejects promo_price >= base_price and products with base_price 0", async () => {
    mocks.requireAdminApi.mockResolvedValue({
      ok: true,
      user: { id: "admin-1" },
      profile: { role: "ADMIN", active: true },
    });
    mocks.queryCanonicalStoreSettingsRow.mockResolvedValue({
      data: { id: "store-1", name: "Delis", features_json: {} },
      error: null,
    });

    mocks.productMaybeSingle.mockResolvedValueOnce({
      data: { id: VALID_PRODUCT_ID, name: "Burger", base_price: 30, image_url: "", available: true },
      error: null,
    });
    const equalRes = await nightlyOfferPatch(
      new Request("http://localhost/api/admin/nightly-offer", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: true,
          product_id: VALID_PRODUCT_ID,
          promo_price: 30,
        }),
      })
    );
    expect(equalRes.status).toBe(400);

    mocks.productMaybeSingle.mockResolvedValueOnce({
      data: { id: VALID_PRODUCT_ID, name: "Pizza Grande", base_price: 0, image_url: "", available: true },
      error: null,
    });
    const zeroBaseRes = await nightlyOfferPatch(
      new Request("http://localhost/api/admin/nightly-offer", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: true,
          product_id: VALID_PRODUCT_ID,
          promo_price: 39.9,
        }),
      })
    );
    expect(zeroBaseRes.status).toBe(400);
  });

  it("saves a valid nightly offer and disables cleanly without mutating the product", async () => {
    mocks.requireAdminApi.mockResolvedValue({
      ok: true,
      user: { id: "admin-1" },
      profile: { role: "ADMIN", active: true },
    });
    mocks.queryCanonicalStoreSettingsRow.mockResolvedValueOnce({
      data: { id: "store-1", name: "Delis", features_json: { enable_delivery: true } },
      error: null,
    });
    mocks.productMaybeSingle.mockResolvedValueOnce({
      data: { id: VALID_PRODUCT_ID, name: "Burger", base_price: 34.9, image_url: "", available: true },
      error: null,
    });
    mocks.settingsUpdateSingle.mockImplementationOnce(async (payload: Record<string, unknown>) => ({
      data: { features_json: payload.features_json },
      error: null,
    }));

    const saveRes = await nightlyOfferPatch(
      new Request("http://localhost/api/admin/nightly-offer", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: true,
          product_id: VALID_PRODUCT_ID,
          promo_price: 26.9,
          promo_image_url: "https://example.supabase.co/storage/v1/object/public/menu-images/products/promo.webp",
          badge_text: "Oferta da Noite",
        }),
      })
    );
    expect(saveRes.status).toBe(200);
    const saveBody = (await saveRes.json()) as { nightlyOffer: NightlyOfferConfig };
    expect(saveBody.nightlyOffer).toEqual({
      enabled: true,
      product_id: VALID_PRODUCT_ID,
      promo_price: 26.9,
      promo_image_url:
        "https://example.supabase.co/storage/v1/object/public/menu-images/products/promo.webp",
      badge_text: "Oferta da Noite",
    });

    // Disable cleans up old promo image reference check safely
    mocks.queryCanonicalStoreSettingsRow.mockResolvedValueOnce({
      data: {
        id: "store-1",
        name: "Delis",
        features_json: { nightly_offer: saveBody.nightlyOffer },
      },
      error: null,
    });
    mocks.settingsUpdateSingle.mockImplementationOnce(async (payload: Record<string, unknown>) => ({
      data: { features_json: payload.features_json },
      error: null,
    }));

    const disableRes = await nightlyOfferPatch(
      new Request("http://localhost/api/admin/nightly-offer", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      })
    );
    expect(disableRes.status).toBe(200);
    const disableBody = (await disableRes.json()) as { nightlyOffer: NightlyOfferConfig };
    expect(disableBody.nightlyOffer.enabled).toBe(false);
    expect(mocks.safeDeleteReplacedStorageObject).toHaveBeenCalledTimes(1);
  });
});

describe("Server-side pricing with Nightly Offer", () => {
  it("applies promo_price + addons in createOrderServerSide and reverts when disabled", async () => {
    const product = makeProduct();
    const baseRepo = createMockOrderRepository();
    const settingsWithOffer = normalizeStoreSettings({
      name: "Delis",
      is_open: true,
      manual_override: "FORCE_OPEN",
      features_json: {
        enable_delivery: false,
        enable_pickup: true,
        payment_methods: ["PIX"],
        nightly_offer: {
          enabled: true,
          product_id: product.id,
          promo_price: 25,
          promo_image_url: null,
          badge_text: "Oferta da Noite",
        },
      },
    });

    const withOfferRepo = {
      ...baseRepo,
      getStoreSettings: async () => settingsWithOffer,
      getCashRegisterStatus: async () => ({
        isOpen: true,
        openCashRegisterId: "cash-1",
      }),
      getProductsWithAddonsByIds: async () => [product],
    };

    const promoOrder = await createOrderServerSide(
      {
        customerName: "João Silva",
        customerPhone: "82999991111",
        deliveryType: "PICKUP",
        paymentMethod: "PIX",
        items: [
          {
            productId: product.id,
            quantity: 2,
            selectedAddonItemIds: ["add-1"], // +R$ 5,00
          },
        ],
      },
      withOfferRepo
    );
    expect(promoOrder.ok).toBe(true);
    if (promoOrder.ok) {
      // (25 + 5) * 2 = 60
      expect(promoOrder.data.subtotal).toBe(60);
      expect(promoOrder.data.total).toBe(60);
    }

    const withoutOfferRepo = {
      ...withOfferRepo,
      getStoreSettings: async () =>
        normalizeStoreSettings({
          ...settingsWithOffer,
          features_json: {
            ...settingsWithOffer.features_json,
            nightly_offer: {
              ...settingsWithOffer.features_json.nightly_offer!,
              enabled: false,
            },
          },
        }),
    };

    const regularOrder = await createOrderServerSide(
      {
        customerName: "João Silva",
        customerPhone: "82999991111",
        deliveryType: "PICKUP",
        paymentMethod: "PIX",
        items: [
          {
            productId: product.id,
            quantity: 2,
            selectedAddonItemIds: ["add-1"],
          },
        ],
      },
      withoutOfferRepo
    );
    expect(regularOrder.ok).toBe(true);
    if (regularOrder.ok) {
      // (34.90 + 5) * 2 = 79.80
      expect(regularOrder.data.subtotal).toBe(79.8);
      expect(regularOrder.data.total).toBe(79.8);
    }
  });

  it("applies promo_price in POS order and append items, while editOrderItem preserves original order base price", async () => {
    const product = makeProduct();
    let offerEnabled = true;

    const posRepo: PosOrderRepository = {
      getOpenCashRegisterId: async () => "cash-1",
      getNightlyOffer: async () => ({
        enabled: offerEnabled,
        product_id: product.id,
        promo_price: 24.9,
        promo_image_url: null,
        badge_text: "Oferta da Noite",
      }),
      getProductsWithAddonsByIds: async () => [product],
      getNeighborhoodById: async () => null,
      insertPosOrder: async () => ({
        orderId: "ord-pos-1",
        displayNumber: 55,
      }),
      getOrderPaymentSnapshot: async () => null,
      markOrderPaid: async () => {
        throw new Error("unused");
      },
      getOrderAppendSnapshot: async () => ({
        id: "ord-pos-1",
        display_number: 55,
        status: "PREPARING",
        payment_status: "PAY_LATER",
        subtotal: 29.9,
        discount_amount: 0,
        delivery_fee: 0,
        total: 29.9,
      }),
      appendItemsToOrder: async (_orderId, input) => ({
        order: {
          id: "ord-pos-1",
          display_number: 55,
          origin: "COUNTER",
          external_id: null,
          status: input.nextStatus,
          customer_name: "Balcão",
          customer_phone: "",
          delivery_type: "COUNTER",
          address_json: null,
          neighborhood_id: null,
          coupon_code: null,
          discount_amount: 0,
          subtotal: input.nextSubtotal,
          delivery_fee: 0,
          total: input.nextTotal,
          payment_method: "PAY_LATER",
          payment_status: "PAY_LATER",
          change_for: null,
          courier_id: null,
          courier_fee: 0,
          created_at: new Date().toISOString(),
          delivered_at: null,
        },
        addedItems: [],
        addedItemIds: ["new-item-1"],
      }),
    };

    const posRes = await createPosOrderServerSide(
      {
        deliveryType: "COUNTER",
        customerName: "Mesa Balcão",
        paymentMethod: "PAY_LATER",
        paymentStatus: "PAY_LATER",
        items: [
          {
            productId: product.id,
            quantity: 1,
            selectedAddonItemIds: ["add-1"], // 24.90 + 5.00 = 29.90
          },
        ],
      },
      posRepo
    );
    expect(posRes.ok).toBe(true);
    if (posRes.ok) {
      expect(posRes.data.subtotal).toBe(29.9);
      expect(posRes.data.total).toBe(29.9);
    }

    const appendRes = await appendOrderItemsServerSide(
      "ord-pos-1",
      {
        items: [
          {
            productId: product.id,
            quantity: 1,
            selectedAddonItemIds: [], // 24.90
          },
        ],
      },
      posRepo
    );
    expect(appendRes.ok).toBe(true);
    if (appendRes.ok) {
      expect(appendRes.data.addedSubtotal).toBe(24.9);
      expect(appendRes.data.order.subtotal).toBe(54.8);
    }

    // Now disable offer and edit note/addons on the ALREADY OPEN order item (base was 24.90)
    offerEnabled = false;
    let updatedUnitPrice = 0;
    const editRepo: EditOrderItemRepository = {
      getOrderWithItems: async () => ({
        order: {
          id: "ord-pos-1",
          display_number: 55,
          origin: "COUNTER",
          external_id: null,
          status: "PREPARING",
          customer_name: "Mesa Balcão",
          customer_phone: "",
          delivery_type: "COUNTER",
          address_json: null,
          neighborhood_id: null,
          coupon_code: null,
          discount_amount: 0,
          subtotal: 29.9,
          delivery_fee: 0,
          total: 29.9,
          payment_method: "PAY_LATER",
          payment_status: "PAY_LATER",
          change_for: null,
          courier_id: null,
          courier_fee: 0,
          created_at: new Date().toISOString(),
          delivered_at: null,
        },
        items: [
          {
            id: "oi-1",
            order_id: "ord-pos-1",
            product_id: product.id,
            product_name: product.name,
            quantity: 1,
            unit_price: 29.9, // 24.90 promo base + 5.00 addon
            addons_json: [
              {
                group_id: "grp-1",
                group_name: "Extras",
                item_id: "add-1",
                item_name: "Bacon Extra",
                price: 5,
                quantity: 1,
                pricing_rule: "SUM",
              },
            ],
            notes: null,
          },
        ],
      }),
      getProductWithAddonsById: async () => product,
      getCouponByCode: async () => null,
      updateOrderItemAndOrderTotals: async (input) => {
        updatedUnitPrice = input.unitPrice;
        return {
          order: {
            id: "ord-pos-1",
            display_number: 55,
            origin: "COUNTER",
            external_id: null,
            status: "PREPARING",
            customer_name: "Mesa Balcão",
            customer_phone: "",
            delivery_type: "COUNTER",
            address_json: null,
            neighborhood_id: null,
            coupon_code: null,
            discount_amount: 0,
            subtotal: input.subtotal,
            delivery_fee: 0,
            total: input.total,
            payment_method: "PAY_LATER",
            payment_status: "PAY_LATER",
            change_for: null,
            courier_id: null,
            courier_fee: 0,
            created_at: new Date().toISOString(),
            delivered_at: null,
          },
          item: {
            id: "oi-1",
            order_id: "ord-pos-1",
            product_id: product.id,
            product_name: product.name,
            quantity: 1,
            unit_price: input.unitPrice,
            addons_json: input.addonsJson,
            notes: input.notes,
          },
        };
      },
      adjustInventoryForEditedItem: async () => {},
    };

    const editRes = await editOrderItemServerSide(
      "ord-pos-1",
      "oi-1",
      { selectedAddonItemIds: [], notes: "Sem bacon" },
      editRepo
    );
    expect(editRes.ok).toBe(true);
    // Must stay at preserved promo base 24.90 (NOT jump back to 34.90!)
    expect(updatedUnitPrice).toBe(24.9);
  });
});
