import { describe, expect, it } from "vitest";
import {
  calculateOrderTotals,
  createCheckoutFormSchema,
  validateChangeFor,
  validateCoupon,
} from "@/lib/domain/checkout";
import { mockCoupons, mockNeighborhoods } from "@/lib/mock-data";
import {
  buildWhatsAppOrderMessage,
  buildWhatsAppOrderUrl,
} from "@/lib/utils/whatsapp";
import type { CartItem } from "@/types/database";

const sampleItems: CartItem[] = [
  {
    cartItemId: "c1",
    product_id: "prod-smash-classico",
    product_name: "Delis Clássico Smash",
    product_image: "/images/burger-smash.svg",
    base_price: 29.9,
    quantity: 2,
    selected_addons: [
      {
        group_id: "grp-1",
        group_name: "Ponto da Carne",
        item_id: "i1",
        item_name: "Ao Ponto",
        price: 0,
        quantity: 1,
      },
      {
        group_id: "grp-2",
        group_name: "Turbine seu Burger",
        item_id: "i2",
        item_name: "Bacon Crocante Extra",
        price: 5.0,
        quantity: 1,
      },
    ],
    unit_price: 34.9,
    total_price: 69.8,
    notes: "Sem picles",
  },
];

describe("validateCoupon", () => {
  const now = new Date("2026-11-25T20:00:00-03:00");

  it("applies valid percentage coupon case-insensitively", () => {
    const res = validateCoupon("delis10", mockCoupons, 69.8, now);
    expect(res.valid).toBe(true);
    expect(res.discountAmount).toBe(6.98);
  });

  it("applies valid fixed coupon and clamps discount to subtotal", () => {
    const res = validateCoupon("PRIMEIRACOMPRA", mockCoupons, 50, now);
    expect(res.valid).toBe(true);
    expect(res.discountAmount).toBe(12);

    const clamped = validateCoupon(
      "FIXO",
      [
        {
          id: "c-big",
          code: "FIXO",
          discount_type: "FIXED",
          discount_value: 100,
          min_order_value: 10,
          max_uses: null,
          current_uses: 0,
          expires_at: null,
          active: true,
        },
      ],
      30,
      now
    );
    expect(clamped.valid).toBe(true);
    expect(clamped.discountAmount).toBe(30);
  });

  it("rejects expired, inactive, maxed-out, and below-min-order coupons", () => {
    const expired = validateCoupon("EXPIRADO", mockCoupons, 100, now);
    expect(expired.valid).toBe(false);

    const belowMin = validateCoupon("DELIS10", mockCoupons, 20, now);
    expect(belowMin.valid).toBe(false);

    const maxedOut = validateCoupon(
      "LOTADO",
      [
        {
          id: "c-max",
          code: "LOTADO",
          discount_type: "FIXED",
          discount_value: 5,
          min_order_value: 0,
          max_uses: 10,
          current_uses: 10,
          expires_at: null,
          active: true,
        },
      ],
      50,
      now
    );
    expect(maxedOut.valid).toBe(false);

    const inactive = validateCoupon(
      "OFF",
      [
        {
          id: "c-off",
          code: "OFF",
          discount_type: "FIXED",
          discount_value: 5,
          min_order_value: 0,
          max_uses: null,
          current_uses: 0,
          expires_at: null,
          active: false,
        },
      ],
      50,
      now
    );
    expect(inactive.valid).toBe(false);
  });
});

describe("calculateOrderTotals", () => {
  const pontaVerde = mockNeighborhoods[0]; // fee: 5
  const delis10 = mockCoupons[0]; // 10%
  const now = new Date("2026-11-25T20:00:00-03:00");

  it("calculates subtotal, coupon discount, neighborhood delivery fee, and total", () => {
    const totals = calculateOrderTotals({
      items: sampleItems,
      deliveryType: "DELIVERY",
      neighborhood: pontaVerde,
      coupon: delis10,
      freeDeliveryMinValue: 80,
      now,
    });

    expect(totals.subtotal).toBe(69.8);
    expect(totals.discountAmount).toBe(6.98);
    expect(totals.isFreeDelivery).toBe(false);
    expect(totals.deliveryFee).toBe(5);
    expect(totals.freeDeliveryRemaining).toBe(10.2);
    expect(totals.total).toBe(67.82);
  });

  it("sets deliveryFee to 0 for PICKUP", () => {
    const totals = calculateOrderTotals({
      items: sampleItems,
      deliveryType: "PICKUP",
      neighborhood: pontaVerde,
      coupon: null,
      freeDeliveryMinValue: 80,
      now,
    });

    expect(totals.deliveryFee).toBe(0);
    expect(totals.total).toBe(69.8);
  });

  it("grants free delivery when subtotal >= freeDeliveryMinValue", () => {
    const totals = calculateOrderTotals({
      items: [{ total_price: 89.9 }],
      deliveryType: "DELIVERY",
      neighborhood: pontaVerde,
      coupon: null,
      freeDeliveryMinValue: 80,
      now,
    });

    expect(totals.isFreeDelivery).toBe(true);
    expect(totals.deliveryFee).toBe(0);
    expect(totals.freeDeliveryRemaining).toBe(0);
    expect(totals.total).toBe(89.9);
  });
});

describe("validateChangeFor & checkout form schema", () => {
  it("validates cash change against order total", () => {
    expect(validateChangeFor("CASH", 100, 67.82).valid).toBe(true);
    expect(validateChangeFor("CASH", 67.82, 67.82).valid).toBe(true);
    expect(validateChangeFor("CASH", null, 67.82).valid).toBe(true);
    expect(validateChangeFor("CASH", 50, 67.82).valid).toBe(false);
    expect(validateChangeFor("PIX", 10, 67.82).valid).toBe(true);
  });

  it("validates delivery address and cash change via Zod schema", () => {
    const deliverySchema = createCheckoutFormSchema({
      deliveryType: "DELIVERY",
      total: 67.82,
      allowedPaymentMethods: ["PIX", "CARD_ON_DELIVERY", "CASH"],
    });

    const invalidDelivery = deliverySchema.safeParse({
      customerName: "Maria Silva",
      customerPhone: "82999112233",
      neighborhoodId: "nb-ponta-verde",
      street: "",
      number: "",
      paymentMethod: "CASH",
      changeFor: "50",
    });
    expect(invalidDelivery.success).toBe(false);

    const validDelivery = deliverySchema.safeParse({
      customerName: "Maria Silva",
      customerPhone: "(82) 99911-2233",
      neighborhoodId: "nb-ponta-verde",
      street: "Rua Eng. Mário de Gusmão",
      number: "420",
      paymentMethod: "CASH",
      changeFor: "100",
    });
    expect(validDelivery.success).toBe(true);

    const pickupSchema = createCheckoutFormSchema({
      deliveryType: "PICKUP",
      total: 62.82,
      allowedPaymentMethods: ["PIX", "CARD_ON_DELIVERY", "CASH"],
    });

    const validPickup = pickupSchema.safeParse({
      customerName: "João Pedro",
      customerPhone: "82988776655",
      paymentMethod: "PIX",
    });
    expect(validPickup.success).toBe(true);
  });
});

describe("WhatsApp order message & link builder", () => {
  it("formats message and wa.me URL with encoded text", () => {
    const message = buildWhatsAppOrderMessage({
      storeName: "Delis Burger & Grill",
      customerName: "Maria Silva",
      customerPhone: "82999112233",
      deliveryType: "DELIVERY",
      address: {
        street: "Rua Eng. Mário de Gusmão",
        number: "420",
        neighborhood_name: "Ponta Verde",
      },
      items: sampleItems,
      subtotal: 69.8,
      couponCode: "DELIS10",
      discountAmount: 6.98,
      deliveryFee: 5,
      total: 67.82,
      paymentMethod: "CASH",
      changeFor: 100,
    });

    expect(message).toContain("Delis Burger & Grill");
    expect(message).toContain("2x Delis Clássico Smash");
    expect(message).toContain("DELIS10");
    expect(message).toContain("Troco para:");

    const url = buildWhatsAppOrderUrl("5582999887766", message);
    expect(url.startsWith("https://wa.me/5582999887766?text=")).toBe(true);
  });

  it("formats PICKUP mode as Retirada na loja (never Balcão or Retirada na mesa)", () => {
    const pickupMessage = buildWhatsAppOrderMessage({
      storeName: "Delis Burger & Grill",
      customerName: "João Pedro",
      customerPhone: "82988776655",
      deliveryType: "PICKUP",
      address: null,
      items: sampleItems,
      subtotal: 69.8,
      couponCode: null,
      discountAmount: 0,
      deliveryFee: 0,
      total: 69.8,
      paymentMethod: "PIX",
      changeFor: null,
    });

    expect(pickupMessage).toContain("Retirada na loja");
    expect(pickupMessage).not.toMatch(/balc[aã]o/i);
    expect(pickupMessage).not.toMatch(/retirada na mesa/i);
  });
});
