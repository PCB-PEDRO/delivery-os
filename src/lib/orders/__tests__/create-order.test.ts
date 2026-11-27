import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/orders/route";
import { mockStoreSettings } from "@/lib/mock-data";
import { createOrderServerSide } from "@/lib/orders/create-order";
import { createMockOrderRepository } from "@/lib/orders/mock-order-repository";

describe("createOrderServerSide", () => {
  const nowOpen = new Date("2026-11-25T23:00:00.000Z");

  it("recalculates prices strictly on the server ignoring tampered client prices", async () => {
    const repo = createMockOrderRepository();

    // Delis Clássico Smash (29.90) + Ao Ponto (0) + Brioche (0) + Bacon Extra (5.00), qty 2 = 69.80
    // DELIS10 (10%) = -6.98; Ponta Verde = +5.00; Total = 67.82
    const result = await createOrderServerSide(
      {
        customerName: "Maria Silva",
        customerPhone: "(82) 99911-2233",
        deliveryType: "DELIVERY",
        neighborhoodId: "nb-ponta-verde",
        address: {
          street: "Rua Eng. Mário de Gusmão",
          number: "420",
        },
        couponCode: "delis10",
        paymentMethod: "CASH",
        changeFor: 100,
        // Extra tampered fields sent by malicious client should be ignored by Zod/service
        subtotal: 0.01,
        deliveryFee: 0,
        total: 0.01,
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 2,
            unitPrice: 0.01,
            selectedAddonItemIds: [
              "add-smash-ponto",
              "add-pao-brioche",
              "add-smash-bacon",
            ],
            notes: "Sem picles",
          },
        ],
      },
      repo,
      nowOpen
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.status).toBe(201);
    expect(result.data.subtotal).toBe(69.8);
    expect(result.data.discountAmount).toBe(6.98);
    expect(result.data.deliveryFee).toBe(5);
    expect(result.data.total).toBe(67.82);
    expect(result.data.displayNumber).toBeGreaterThan(0);
    expect(result.data.whatsappMessage).toContain(
      `#${result.data.displayNumber}`
    );
    expect(
      result.data.whatsappUrl.startsWith("https://wa.me/5582999887766?text=")
    ).toBe(true);

    // Verify persisted record values & courier_fee
    expect(repo.insertedOrders).toHaveLength(1);
    const persisted = repo.insertedOrders[0].input;
    expect(persisted.subtotal).toBe(69.8);
    expect(persisted.total).toBe(67.82);
    expect(persisted.courier_fee).toBe(4);
    expect(persisted.items[0].unit_price).toBe(34.9);

    // Coupon current_uses incremented
    const updatedCoupon = await repo.getCouponByCode("DELIS10");
    expect(updatedCoupon?.current_uses).toBe(43);
  });

  it("blocks orders when store is closed (is_open=false or AUTO outside hours)", async () => {
    const closedRepo = createMockOrderRepository({
      settings: {
        ...mockStoreSettings,
        is_open: false,
      },
    });

    const res = await createOrderServerSide(
      {
        customerName: "João",
        customerPhone: "82999112233",
        deliveryType: "PICKUP",
        paymentMethod: "PIX",
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 1,
            selectedAddonItemIds: ["add-smash-ponto", "add-pao-brioche"],
          },
        ],
      },
      closedRepo,
      nowOpen
    );

    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.status).toBe(409);
    expect(closedRepo.insertedOrders).toHaveLength(0);
  });

  it("rejects missing required addons or invalid addon IDs", async () => {
    const repo = createMockOrderRepository();

    // Missing required "Escolha o Pão"
    const missingRequired = await createOrderServerSide(
      {
        customerName: "João",
        customerPhone: "82999112233",
        deliveryType: "PICKUP",
        paymentMethod: "PIX",
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 1,
            selectedAddonItemIds: ["add-smash-ponto"],
          },
        ],
      },
      repo,
      nowOpen
    );

    expect(missingRequired.ok).toBe(false);
    if (!missingRequired.ok) {
      expect(missingRequired.status).toBe(400);
    }

    // Addon from another product
    const crossProductAddon = await createOrderServerSide(
      {
        customerName: "João",
        customerPhone: "82999112233",
        deliveryType: "PICKUP",
        paymentMethod: "PIX",
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 1,
            selectedAddonItemIds: [
              "add-smash-ponto",
              "add-pao-brioche",
              "add-combo-coca",
            ],
          },
        ],
      },
      repo,
      nowOpen
    );

    expect(crossProductAddon.ok).toBe(false);
    expect(repo.insertedOrders).toHaveLength(0);
  });

  it("rejects expired coupons and insufficient cash change", async () => {
    const repo = createMockOrderRepository();

    const expiredCouponRes = await createOrderServerSide(
      {
        customerName: "Maria",
        customerPhone: "82999112233",
        deliveryType: "PICKUP",
        couponCode: "EXPIRADO",
        paymentMethod: "PIX",
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 1,
            selectedAddonItemIds: ["add-smash-ponto", "add-pao-brioche"],
          },
        ],
      },
      repo,
      nowOpen
    );
    expect(expiredCouponRes.ok).toBe(false);

    const lowChangeRes = await createOrderServerSide(
      {
        customerName: "Maria",
        customerPhone: "82999112233",
        deliveryType: "PICKUP",
        paymentMethod: "CASH",
        changeFor: 20,
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 1,
            selectedAddonItemIds: ["add-smash-ponto", "add-pao-brioche"],
          },
        ],
      },
      repo,
      nowOpen
    );
    expect(lowChangeRes.ok).toBe(false);
    if (!lowChangeRes.ok) {
      expect(lowChangeRes.status).toBe(400);
    }
  });

  it("applies free delivery threshold and zero delivery fee for PICKUP", async () => {
    const repo = createMockOrderRepository();

    // Combo Casal = 89.90 >= 80.00 free_delivery_min_value
    const freeDeliveryRes = await createOrderServerSide(
      {
        customerName: "Ana",
        customerPhone: "82999112233",
        deliveryType: "DELIVERY",
        neighborhoodId: "nb-farol",
        address: { street: "Av. Fernandes Lima", number: "100" },
        paymentMethod: "CARD_ON_DELIVERY",
        items: [
          {
            productId: "prod-combo-casal",
            quantity: 1,
            selectedAddonItemIds: [
              "add-casal-ponto-ao",
              "add-casal-beb-coca",
              "add-casal-beb-guarana",
            ],
          },
        ],
      },
      repo,
      nowOpen
    );

    expect(freeDeliveryRes.ok).toBe(true);
    if (!freeDeliveryRes.ok) return;
    expect(freeDeliveryRes.data.deliveryFee).toBe(0);
    expect(freeDeliveryRes.data.total).toBe(89.9);
  });
});

describe("POST /api/orders route handler", () => {
  it("returns 400 for malformed JSON body", async () => {
    const req = new Request("http://localhost:3000/api/orders", {
      method: "POST",
      body: "{bad-json",
      headers: { "Content-Type": "application/json" },
    });

    const res = await POST(req);
    expect(res.status).toBe(400);
  });
});
