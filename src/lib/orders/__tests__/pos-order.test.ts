import { describe, expect, it } from "vitest";
import {
  mockAddonGroups,
  mockAddonItems,
  mockNeighborhoods,
  mockProducts,
} from "@/lib/mock-data";
import {
  createPosOrderServerSide,
  settleOrderPaymentServerSide,
  type OrderPaymentSnapshot,
  type PersistPosOrderInput,
  type PosOrderRepository,
} from "@/lib/orders/pos-order";
import type {
  Neighborhood,
  Order,
  OrderPaymentStatus,
  OrderStatus,
  PaymentMethod,
  ProductWithAddons,
} from "@/types/database";

function createMockPosRepository(initial?: {
  existingOrder?: {
    id: string;
    status: OrderStatus;
    payment_status: OrderPaymentStatus;
    payment_notes?: string | null;
  };
}): PosOrderRepository & {
  insertedOrders: { id: string; input: PersistPosOrderInput }[];
} {
  let seq = 200;
  const insertedOrders: { id: string; input: PersistPosOrderInput }[] = [];
  const storedOrders = new Map<
    string,
    {
      id: string;
      status: OrderStatus;
      payment_method: string;
      payment_status: OrderPaymentStatus;
      paid_at: string | null;
      payment_notes: string | null;
    }
  >();

  if (initial?.existingOrder) {
    storedOrders.set(initial.existingOrder.id, {
      id: initial.existingOrder.id,
      status: initial.existingOrder.status,
      payment_method: "PAY_LATER",
      payment_status: initial.existingOrder.payment_status,
      paid_at: null,
      payment_notes: initial.existingOrder.payment_notes ?? null,
    });
  }

  return {
    insertedOrders,
    async getOpenCashRegisterId() {
      return "cash-open-1";
    },
    async getProductsWithAddonsByIds(
      ids: string[]
    ): Promise<ProductWithAddons[]> {
      return mockProducts
        .filter((p) => ids.includes(p.id))
        .map((product) => ({
          ...product,
          addon_groups: mockAddonGroups
            .filter((g) => g.product_id === product.id)
            .sort((a, b) => a.sort_order - b.sort_order)
            .map((g) => ({
              ...g,
              items: mockAddonItems.filter((item) => item.group_id === g.id),
            })),
        }));
    },
    async getNeighborhoodById(id: string): Promise<Neighborhood | null> {
      return mockNeighborhoods.find((n) => n.id === id) ?? null;
    },
    async insertPosOrder(input: PersistPosOrderInput) {
      seq += 1;
      const orderId = `pos-order-${seq}`;
      insertedOrders.push({ id: orderId, input });
      storedOrders.set(orderId, {
        id: orderId,
        status: input.status,
        payment_method: input.payment_method,
        payment_status: input.payment_status,
        paid_at: input.paid_at,
        payment_notes: input.payment_notes,
      });
      return { orderId, displayNumber: seq };
    },
    async getOrderPaymentSnapshot(
      orderId: string
    ): Promise<OrderPaymentSnapshot | null> {
      const found = storedOrders.get(orderId);
      if (!found) return null;
      return {
        id: found.id,
        status: found.status,
        payment_status: found.payment_status,
        payment_notes: found.payment_notes,
      };
    },
    async markOrderPaid(
      orderId: string,
      payload: {
        payment_method: PaymentMethod;
        payment_status: "PAID";
        paid_at: string;
        payment_notes: string | null;
      }
    ): Promise<Order> {
      const current = storedOrders.get(orderId)!;
      const updated = {
        ...current,
        payment_method: payload.payment_method,
        payment_status: payload.payment_status,
        paid_at: payload.paid_at,
        payment_notes: payload.payment_notes,
      };
      storedOrders.set(orderId, updated);
      return {
        id: orderId,
        display_number: 201,
        origin: "COUNTER",
        external_id: null,
        status: current.status,
        customer_name: "Carlos Comanda",
        customer_phone: "",
        delivery_type: "COUNTER",
        table_number: null,
        address_json: null,
        neighborhood_id: null,
        coupon_code: null,
        discount_amount: 0,
        subtotal: 34.9,
        delivery_fee: 0,
        total: 34.9,
        payment_method: payload.payment_method,
        payment_status: "PAID",
        paid_at: payload.paid_at,
        payment_notes: payload.payment_notes,
        change_for: null,
        courier_id: null,
        courier_fee: 0,
        created_at: "2026-11-26T18:00:00.000Z",
        delivered_at: null,
      };
    },
  };
}

describe("createPosOrderServerSide", () => {
  const fixedNow = new Date("2026-11-26T21:00:00.000Z");

  it("requires customerName when paymentStatus is PAY_LATER and succeeds once provided", async () => {
    const repo = createMockPosRepository();

    const missingName = await createPosOrderServerSide(
      {
        deliveryType: "COUNTER",
        customerName: "",
        paymentMethod: "PAY_LATER",
        paymentStatus: "PAY_LATER",
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 1,
            selectedAddonItemIds: ["add-smash-ponto", "add-pao-brioche"],
          },
        ],
      },
      repo,
      fixedNow
    );

    expect(missingName.ok).toBe(false);
    if (!missingName.ok) {
      expect(missingName.status).toBe(400);
      expect(missingName.error).toContain("nome do cliente");
    }

    const validPayLater = await createPosOrderServerSide(
      {
        deliveryType: "COUNTER",
        customerName: "Carlos Souza",
        paymentMethod: "PAY_LATER",
        paymentStatus: "PAY_LATER",
        paymentNotes: "Paga sexta-feira",
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 1,
            selectedAddonItemIds: ["add-smash-ponto", "add-pao-brioche"],
          },
        ],
      },
      repo,
      fixedNow
    );

    expect(validPayLater.ok).toBe(true);
    if (!validPayLater.ok) return;

    expect(validPayLater.status).toBe(201);
    expect(validPayLater.data.paymentStatus).toBe("PAY_LATER");
    expect(validPayLater.data.paymentMethod).toBe("PAY_LATER");

    const saved = repo.insertedOrders[0].input;
    expect(saved.origin).toBe("COUNTER");
    expect(saved.status).toBe("PREPARING");
    expect(saved.payment_status).toBe("PAY_LATER");
    expect(saved.paid_at).toBeNull();
    expect(saved.customer_phone).toBe("");
    expect(saved.payment_notes).toBe("Paga sexta-feira");
  });

  it("recalculates prices server-side ignoring tampered client values and works regardless of store open/closed hours", async () => {
    const repo = createMockPosRepository();

    // Delis Clássico Smash (29.90) + Bacon Extra (5.00), qty 2 = 69.80; manualDiscount = 10 -> 59.80
    const res = await createPosOrderServerSide(
      {
        deliveryType: "TABLE",
        tableNumber: "07",
        manualDiscount: 10,
        paymentMethod: "PIX",
        paymentStatus: "PAID",
        // tampered client fields should be completely ignored
        subtotal: 1,
        total: 1,
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 2,
            unitPrice: 0.5,
            selectedAddonItemIds: [
              "add-smash-ponto",
              "add-pao-brioche",
              "add-smash-bacon",
            ],
          },
        ],
      },
      repo,
      fixedNow
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.data.subtotal).toBe(69.8);
    expect(res.data.discountAmount).toBe(10);
    expect(res.data.deliveryFee).toBe(0);
    expect(res.data.total).toBe(59.8);
    expect(res.data.paymentStatus).toBe("PAID");

    const saved = repo.insertedOrders[0].input;
    expect(saved.delivery_type).toBe("TABLE");
    expect(saved.table_number).toBe("07");
    expect(saved.customer_name).toBe("Mesa 07");
    expect(saved.coupon_code).toBe("MANUAL");
    expect(saved.paid_at).toBe(fixedNow.toISOString());
    expect(saved.items[0].unit_price).toBe(34.9);
  });

  it("requires tableNumber for TABLE, enforces required addons, and clamps manualDiscount to subtotal", async () => {
    const repo = createMockPosRepository();

    const missingTable = await createPosOrderServerSide(
      {
        deliveryType: "TABLE",
        paymentMethod: "CASH",
        paymentStatus: "PAID",
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 1,
            selectedAddonItemIds: ["add-smash-ponto", "add-pao-brioche"],
          },
        ],
      },
      repo,
      fixedNow
    );
    expect(missingTable.ok).toBe(false);

    const payLaterDelivery = await createPosOrderServerSide(
      {
        deliveryType: "DELIVERY",
        neighborhoodId: "nb-ponta-verde",
        address: { street: "Rua Teste", number: "123" },
        customerName: "Cliente Delivery",
        paymentMethod: "PAY_LATER",
        paymentStatus: "PAY_LATER",
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 1,
            selectedAddonItemIds: ["add-smash-ponto", "add-pao-brioche"],
          },
        ],
      },
      repo,
      fixedNow
    );
    expect(payLaterDelivery.ok).toBe(false);
    if (!payLaterDelivery.ok) {
      expect(payLaterDelivery.status).toBe(400);
      expect(payLaterDelivery.error).toContain("consumo no local");
    }

    const payLaterPickup = await createPosOrderServerSide(
      {
        deliveryType: "PICKUP",
        customerName: "Cliente Retirada",
        paymentMethod: "PAY_LATER",
        paymentStatus: "PAY_LATER",
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 1,
            selectedAddonItemIds: ["add-smash-ponto", "add-pao-brioche"],
          },
        ],
      },
      repo,
      fixedNow
    );
    expect(payLaterPickup.ok).toBe(false);
    if (!payLaterPickup.ok) {
      expect(payLaterPickup.status).toBe(400);
      expect(payLaterPickup.error).toContain("consumo no local");
    }

    const payLaterTable = await createPosOrderServerSide(
      {
        deliveryType: "TABLE",
        tableNumber: "09",
        customerName: "Mesa 9",
        paymentMethod: "PAY_LATER",
        paymentStatus: "PAY_LATER",
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 1,
            selectedAddonItemIds: ["add-smash-ponto", "add-pao-brioche"],
          },
        ],
      },
      repo,
      fixedNow
    );
    expect(payLaterTable.ok).toBe(true);

    const missingAddon = await createPosOrderServerSide(
      {
        deliveryType: "COUNTER",
        paymentMethod: "PIX",
        paymentStatus: "PAID",
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 1,
            selectedAddonItemIds: ["add-smash-ponto"],
          },
        ],
      },
      repo,
      fixedNow
    );
    expect(missingAddon.ok).toBe(false);

    const overDiscount = await createPosOrderServerSide(
      {
        deliveryType: "COUNTER",
        manualDiscount: 999,
        paymentMethod: "PIX",
        paymentStatus: "PAID",
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 1,
            selectedAddonItemIds: ["add-smash-ponto", "add-pao-brioche"],
          },
        ],
      },
      repo,
      fixedNow
    );
    expect(overDiscount.ok).toBe(true);
    if (overDiscount.ok) {
      expect(overDiscount.data.discountAmount).toBe(29.9);
      expect(overDiscount.data.total).toBe(0);
    }
  });
});

describe("settleOrderPaymentServerSide", () => {
  const fixedNow = new Date("2026-11-26T22:15:00.000Z");

  it("marks PAY_LATER order as PAID with chosen payment method and paid_at", async () => {
    const repo = createMockPosRepository({
      existingOrder: {
        id: "order-comanda-1",
        status: "CONCLUDED",
        payment_status: "PAY_LATER",
        payment_notes: "Mesa 03",
      },
    });

    const settled = await settleOrderPaymentServerSide(
      "order-comanda-1",
      {
        paymentMethod: "CARD_ON_DELIVERY",
        paymentNotes: "Pago no débito",
      },
      repo,
      fixedNow
    );

    expect(settled.ok).toBe(true);
    if (!settled.ok) return;

    expect(settled.data.order.payment_status).toBe("PAID");
    expect(settled.data.order.payment_method).toBe("CARD_ON_DELIVERY");
    expect(settled.data.order.paid_at).toBe(fixedNow.toISOString());
    expect(settled.data.order.payment_notes).toBe("Pago no débito");

    // Trying to settle again returns 400
    const repeat = await settleOrderPaymentServerSide(
      "order-comanda-1",
      { paymentMethod: "PIX" },
      repo,
      fixedNow
    );
    expect(repeat.ok).toBe(false);
    if (!repeat.ok) {
      expect(repeat.status).toBe(400);
    }
  });

  it("returns 404 for unknown order and 400 for cancelled order", async () => {
    const repo = createMockPosRepository({
      existingOrder: {
        id: "order-cancelled",
        status: "CANCELLED",
        payment_status: "PAY_LATER",
      },
    });

    const notFound = await settleOrderPaymentServerSide(
      "missing-id",
      { paymentMethod: "PIX" },
      repo,
      fixedNow
    );
    expect(notFound.ok).toBe(false);
    if (!notFound.ok) expect(notFound.status).toBe(404);

    const cancelled = await settleOrderPaymentServerSide(
      "order-cancelled",
      { paymentMethod: "PIX" },
      repo,
      fixedNow
    );
    expect(cancelled.ok).toBe(false);
    if (!cancelled.ok) expect(cancelled.status).toBe(400);
  });
});
