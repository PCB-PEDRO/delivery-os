import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  findActiveNightlyOfferProduct,
  getNightlyOfferProductIds,
  isProductNightlyOfferActive,
  resolveNightlyOfferGroupDisplay,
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

const PROD_CARNE_ID = "11111111-1111-4111-8111-111111111111";
const PROD_FRANGO_ID = "22222222-2222-4222-8222-222222222222";
const PROD_MISTO_ID = "33333333-3333-4333-8333-333333333333";
const PROD_OTHER_ID = "44444444-4444-4444-8444-444444444444";

const mocks = vi.hoisted(() => ({
  requireAdminApi: vi.fn(),
  queryCanonicalStoreSettingsRow: vi.fn(),
  productsInResult: vi.fn(),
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
            in: () => mocks.productsInResult(),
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
  const id = overrides.id ?? PROD_CARNE_ID;
  return {
    id,
    category_id: "cat-1",
    name: "Passaporte de Carne",
    description: "Pão seda, carne moída e queijo",
    base_price: 20,
    image_url: "https://example.supabase.co/storage/v1/object/public/menu-images/products/orig.webp",
    is_featured: false,
    allow_fractional: false,
    fractional_pricing_rule: null,
    available: true,
    in_stock: true,
    addon_groups: [
      {
        id: `grp-${id}`,
        product_id: id,
        name: "Extras",
        min_select: 0,
        max_select: 2,
        sort_order: 1,
        pricing_rule: "SUM",
        items: [
          {
            id: `add-${id}`,
            group_id: `grp-${id}`,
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

describe("nightly-offer domain helpers (single & multi-product)", () => {
  it("normalizes legacy product_id and multi product_ids without duplicates", () => {
    expect(getNightlyOfferProductIds(null)).toEqual([]);
    expect(
      getNightlyOfferProductIds({ product_id: PROD_CARNE_ID })
    ).toEqual([PROD_CARNE_ID]);
    expect(
      getNightlyOfferProductIds({
        product_id: PROD_CARNE_ID,
        product_ids: [PROD_FRANGO_ID, PROD_CARNE_ID, PROD_MISTO_ID, PROD_FRANGO_ID],
      })
    ).toEqual([PROD_FRANGO_ID, PROD_CARNE_ID, PROD_MISTO_ID]);
  });

  it("calculates effective price, discount %, savings, and promo image with fallback", () => {
    const product = makeProduct({ base_price: 34.9 });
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

  it("marks all participating products active and resolves group display for 1 vs 3 products", () => {
    const carne = makeProduct({ id: PROD_CARNE_ID, name: "Passaporte de Carne", base_price: 20 });
    const frango = makeProduct({ id: PROD_FRANGO_ID, name: "Passaporte de Frango", base_price: 20 });
    const misto = makeProduct({ id: PROD_MISTO_ID, name: "Passaporte Misto", base_price: 25 });
    const other = makeProduct({ id: PROD_OTHER_ID, name: "Outro Item", base_price: 30 });

    const singleOffer: NightlyOfferConfig = {
      enabled: true,
      product_id: carne.id,
      product_ids: [carne.id],
      promo_price: 15,
      promo_image_url: null,
      badge_text: "Oferta da Noite",
    };
    const singleGroup = resolveNightlyOfferGroupDisplay([carne, frango, misto], singleOffer);
    expect(singleGroup?.isMultiProduct).toBe(false);
    expect(singleGroup?.title).toBe("Passaporte de Carne");
    expect(singleGroup?.discountPercentMax).toBe(25);

    const multiUniformOffer: NightlyOfferConfig = {
      enabled: true,
      product_id: carne.id,
      product_ids: [carne.id, frango.id],
      title: "Passaporte",
      description: "Carne ou Frango",
      promo_price: 15,
      promo_image_url: "https://cdn.example/passaporte.webp",
      badge_text: "Oferta da Noite",
    };
    expect(isProductNightlyOfferActive(carne, multiUniformOffer)).toBe(true);
    expect(isProductNightlyOfferActive(frango, multiUniformOffer)).toBe(true);
    expect(isProductNightlyOfferActive(other, multiUniformOffer)).toBe(false);

    const uniformGroup = resolveNightlyOfferGroupDisplay(
      [carne, frango, other],
      multiUniformOffer
    );
    expect(uniformGroup?.isMultiProduct).toBe(true);
    expect(uniformGroup?.title).toBe("Passaporte");
    expect(uniformGroup?.description).toBe("Carne ou Frango");
    expect(uniformGroup?.hasUniformOriginalPrice).toBe(true);
    expect(uniformGroup?.discountPercentMin).toBe(25);
    expect(uniformGroup?.discountPercentMax).toBe(25);

    const multiVaryingOffer: NightlyOfferConfig = {
      enabled: true,
      product_id: carne.id,
      product_ids: [carne.id, frango.id, misto.id],
      promo_price: 15,
      promo_image_url: null,
      badge_text: "Oferta da Noite",
    };
    const varyingGroup = resolveNightlyOfferGroupDisplay(
      [carne, frango, misto, other],
      multiVaryingOffer
    );
    expect(varyingGroup?.isMultiProduct).toBe(true);
    expect(varyingGroup?.eligibleProducts).toHaveLength(3);
    expect(varyingGroup?.hasUniformOriginalPrice).toBe(false);
    expect(varyingGroup?.originalPriceMin).toBe(20);
    expect(varyingGroup?.originalPriceMax).toBe(25);
    expect(varyingGroup?.discountPercentMin).toBe(25);
    expect(varyingGroup?.discountPercentMax).toBe(40);
    expect(varyingGroup?.maxSavingsAmount).toBe(10);
  });

  it("falls back to original price when disabled, invalid price, unavailable, or out of stock", () => {
    const product = makeProduct({ base_price: 34.9 });
    const activeBase: NightlyOfferConfig = {
      enabled: true,
      product_id: product.id,
      promo_price: 26.9,
      promo_image_url: "https://cdn.example/promo.webp",
      badge_text: "Oferta da Noite",
    };

    expect(isProductNightlyOfferActive(product, { ...activeBase, enabled: false })).toBe(false);
    expect(isProductNightlyOfferActive(product, { ...activeBase, promo_price: 34.9 })).toBe(false);
    expect(isProductNightlyOfferActive(makeProduct({ available: false }), activeBase)).toBe(false);
    expect(isProductNightlyOfferActive(makeProduct({ in_stock: false }), activeBase)).toBe(false);
    expect(isProductNightlyOfferActive(makeProduct({ base_price: 0 }), { ...activeBase, promo_price: 10 })).toBe(false);

    const disabledPricing = resolveProductPricing(product, { ...activeBase, enabled: false });
    expect(disabledPricing.isNightlyOffer).toBe(false);
    expect(disabledPricing.effectiveBasePrice).toBe(34.9);
    expect(findActiveNightlyOfferProduct([product], { ...activeBase, enabled: false })).toBeNull();
  });
});

describe("PATCH /api/admin/nightly-offer (multi-product)", () => {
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

  it("rejects 400 when promo_price >= price of ANY selected product", async () => {
    mocks.requireAdminApi.mockResolvedValue({
      ok: true,
      user: { id: "admin-1" },
      profile: { role: "ADMIN", active: true },
    });
    mocks.queryCanonicalStoreSettingsRow.mockResolvedValue({
      data: { id: "store-1", name: "Delis", features_json: {} },
      error: null,
    });
    mocks.productsInResult.mockResolvedValueOnce({
      data: [
        { id: PROD_CARNE_ID, name: "Passaporte Carne", base_price: 20, image_url: "", available: true },
        { id: PROD_FRANGO_ID, name: "Passaporte Frango", base_price: 18, image_url: "", available: true },
        { id: PROD_MISTO_ID, name: "Passaporte Misto", base_price: 24, image_url: "", available: true },
      ],
      error: null,
    });

    const badRes = await nightlyOfferPatch(
      new Request("http://localhost/api/admin/nightly-offer", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: true,
          product_ids: [PROD_CARNE_ID, PROD_FRANGO_ID, PROD_MISTO_ID],
          promo_price: 18.5, // higher than Frango (18.00)
        }),
      })
    );
    expect(badRes.status).toBe(400);
    const badBody = (await badRes.json()) as { error: string };
    expect(badBody.error).toContain("Passaporte Frango");
  });

  it("saves 3 products in product_ids (200) and disables cleanly", async () => {
    mocks.requireAdminApi.mockResolvedValue({
      ok: true,
      user: { id: "admin-1" },
      profile: { role: "ADMIN", active: true },
    });
    mocks.queryCanonicalStoreSettingsRow.mockResolvedValueOnce({
      data: { id: "store-1", name: "Delis", features_json: { enable_delivery: true } },
      error: null,
    });
    mocks.productsInResult.mockResolvedValueOnce({
      data: [
        { id: PROD_CARNE_ID, name: "Passaporte Carne", base_price: 20, image_url: "", available: true },
        { id: PROD_FRANGO_ID, name: "Passaporte Frango", base_price: 19, image_url: "", available: true },
        { id: PROD_MISTO_ID, name: "Passaporte Misto", base_price: 23, image_url: "", available: true },
      ],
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
          product_ids: [PROD_CARNE_ID, PROD_FRANGO_ID, PROD_MISTO_ID],
          title: "Passaporte",
          description: "Escolha entre Carne, Frango ou Misto",
          promo_price: 15,
          promo_image_url: "https://example.supabase.co/storage/v1/object/public/menu-images/products/promo.webp",
          badge_text: "Oferta da Noite",
        }),
      })
    );
    expect(saveRes.status).toBe(200);
    const saveBody = (await saveRes.json()) as { nightlyOffer: NightlyOfferConfig };
    expect(saveBody.nightlyOffer).toEqual({
      enabled: true,
      product_id: PROD_CARNE_ID,
      product_ids: [PROD_CARNE_ID, PROD_FRANGO_ID, PROD_MISTO_ID],
      title: "Passaporte",
      description: "Escolha entre Carne, Frango ou Misto",
      promo_price: 15,
      promo_image_url:
        "https://example.supabase.co/storage/v1/object/public/menu-images/products/promo.webp",
      badge_text: "Oferta da Noite",
    });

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
    expect(disableBody.nightlyOffer.product_ids).toEqual([]);
    expect(mocks.safeDeleteReplacedStorageObject).toHaveBeenCalledTimes(1);
  });
});

describe("Server-side pricing with multi-product Nightly Offer", () => {
  it("charges promo_price + addons for any of the 3 selected options while preserving real product_id and name", async () => {
    const carne = makeProduct({ id: PROD_CARNE_ID, name: "Passaporte Carne", base_price: 20 });
    const frango = makeProduct({ id: PROD_FRANGO_ID, name: "Passaporte Frango", base_price: 19 });
    const misto = makeProduct({ id: PROD_MISTO_ID, name: "Passaporte Misto", base_price: 23 });
    const catalog = [carne, frango, misto];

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
          product_id: carne.id,
          product_ids: [carne.id, frango.id, misto.id],
          title: "Passaporte",
          promo_price: 15,
          promo_image_url: null,
          badge_text: "Oferta da Noite",
        },
      },
    });

    const capturedOrders: Array<{ items: Array<{ product_id?: string | null; product_name: string }> }> = [];
    const baseRepo = createMockOrderRepository();
    const repo = {
      ...baseRepo,
      getStoreSettings: async () => settingsWithOffer,
      getCashRegisterStatus: async () => ({
        isOpen: true,
        openCashRegisterId: "cash-1",
      }),
      getProductsWithAddonsByIds: async (ids: string[]) =>
        catalog.filter((p) => ids.includes(p.id)),
      insertOrder: async (input: Parameters<typeof baseRepo.insertOrder>[0]) => {
        capturedOrders.push({ items: input.items });
        return baseRepo.insertOrder(input);
      },
    };

    for (const option of catalog) {
      const res = await createOrderServerSide(
        {
          customerName: "João Silva",
          customerPhone: "82999991111",
          deliveryType: "PICKUP",
          paymentMethod: "PIX",
          items: [
            {
              productId: option.id,
              quantity: 2,
              selectedAddonItemIds: [`add-${option.id}`], // +R$ 5,00
            },
          ],
        },
        repo
      );
      expect(res.ok).toBe(true);
      if (res.ok) {
        // (15 + 5) * 2 = 40
        expect(res.data.subtotal).toBe(40);
        expect(res.data.total).toBe(40);
      }
    }

    expect(capturedOrders.map((o) => o.items[0].product_id)).toEqual([
      PROD_CARNE_ID,
      PROD_FRANGO_ID,
      PROD_MISTO_ID,
    ]);
    expect(capturedOrders.map((o) => o.items[0].product_name)).toEqual([
      "Passaporte Carne",
      "Passaporte Frango",
      "Passaporte Misto",
    ]);
  });

  it("applies promo_price in POS and append items while editOrderItem preserves original base price", async () => {
    const frango = makeProduct({ id: PROD_FRANGO_ID, name: "Passaporte Frango", base_price: 22 });

    const posRepo: PosOrderRepository = {
      getOpenCashRegisterId: async () => "cash-1",
      getNightlyOffer: async () => ({
        enabled: true,
        product_id: PROD_CARNE_ID,
        product_ids: [PROD_CARNE_ID, PROD_FRANGO_ID],
        promo_price: 15,
        promo_image_url: null,
        badge_text: "Oferta da Noite",
      }),
      getProductsWithAddonsByIds: async () => [frango],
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
        subtotal: 20,
        discount_amount: 0,
        delivery_fee: 0,
        total: 20,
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
            productId: frango.id,
            quantity: 1,
            selectedAddonItemIds: [`add-${frango.id}`], // 15 + 5 = 20
          },
        ],
      },
      posRepo
    );
    expect(posRes.ok).toBe(true);
    if (posRes.ok) {
      expect(posRes.data.subtotal).toBe(20);
      expect(posRes.data.total).toBe(20);
    }

    const appendRes = await appendOrderItemsServerSide(
      "ord-pos-1",
      {
        items: [{ productId: frango.id, quantity: 1, selectedAddonItemIds: [] }],
      },
      posRepo
    );
    expect(appendRes.ok).toBe(true);
    if (appendRes.ok) {
      expect(appendRes.data.addedSubtotal).toBe(15);
      expect(appendRes.data.order.subtotal).toBe(35);
    }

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
          subtotal: 20,
          delivery_fee: 0,
          total: 20,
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
            product_id: frango.id,
            product_name: frango.name,
            quantity: 1,
            unit_price: 20, // 15 promo base + 5 addon
            addons_json: [
              {
                group_id: `grp-${frango.id}`,
                group_name: "Extras",
                item_id: `add-${frango.id}`,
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
      getProductWithAddonsById: async () => frango,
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
            product_id: frango.id,
            product_name: frango.name,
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
    expect(updatedUnitPrice).toBe(15);
  });
});
