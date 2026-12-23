import { describe, expect, it } from "vitest";
import {
  mockAddonGroups,
  mockAddonItems,
  mockNeighborhoods,
  mockProducts,
} from "@/lib/mock-data";
import {
  appendOrderItemsServerSide,
  createPosOrderServerSide,
  settleOrderPaymentServerSide,
  type AppendOrderItemsPersistenceResult,
  type OrderAppendSnapshot,
  type OrderPaymentSnapshot,
  type PersistPosOrderInput,
  type PosOrderRepository,
} from "@/lib/orders/pos-order";
import type { PersistedOrderItem } from "@/lib/orders/types";
import type {
  Neighborhood,
  Order,
  OrderItem,
  OrderPaymentStatus,
  OrderStatus,
  PaymentMethod,
  ProductWithAddons,
} from "@/types/database";

function createMockPosRepository(initial?: {
  cashOpen?: boolean;
  existingOrder?: {
    id: string;
    status: OrderStatus;
    payment_status: OrderPaymentStatus;
    payment_notes?: string | null;
    subtotal?: number;
    discount_amount?: number;
    delivery_fee?: number;
    total?: number;
  };
}): PosOrderRepository & {
  insertedOrders: { id: string; input: PersistPosOrderInput }[];
} {
  let seq = 200;
  let itemSeq = 10;
  const insertedOrders: { id: string; input: PersistPosOrderInput }[] = [];
  const storedOrders = new Map<
    string,
    {
      id: string;
      display_number: number;
      status: OrderStatus;
      payment_method: string;
      payment_status: OrderPaymentStatus;
      paid_at: string | null;
      payment_notes: string | null;
      subtotal: number;
      discount_amount: number;
      delivery_fee: number;
      total: number;
    }
  >();

  if (initial?.existingOrder) {
    storedOrders.set(initial.existingOrder.id, {
      id: initial.existingOrder.id,
      display_number: 201,
      status: initial.existingOrder.status,
      payment_method: "PAY_LATER",
      payment_status: initial.existingOrder.payment_status,
      paid_at: null,
      payment_notes: initial.existingOrder.payment_notes ?? null,
      subtotal: initial.existingOrder.subtotal ?? 29.9,
      discount_amount: initial.existingOrder.discount_amount ?? 0,
      delivery_fee: initial.existingOrder.delivery_fee ?? 0,
      total: initial.existingOrder.total ?? 29.9,
    });
  }

  return {
    insertedOrders,
    async getOpenCashRegisterId() {
      return initial?.cashOpen === false ? null : "cash-open-1";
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
        display_number: seq,
        status: input.status,
        payment_method: input.payment_method,
        payment_status: input.payment_status,
        paid_at: input.paid_at,
        payment_notes: input.payment_notes,
        subtotal: input.subtotal,
        discount_amount: input.discount_amount,
        delivery_fee: input.delivery_fee,
        total: input.total,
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
        cash_register_id?: string;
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
        display_number: current.display_number,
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
        discount_amount: current.discount_amount,
        subtotal: current.subtotal,
        delivery_fee: current.delivery_fee,
        total: current.total,
        payment_method: payload.payment_method,
        payment_status: "PAID",
        paid_at: payload.paid_at,
        payment_notes: payload.payment_notes,
        change_for: null,
        courier_id: null,
        courier_fee: 0,
        cash_register_id: payload.cash_register_id ?? null,
        created_at: "2026-11-26T18:00:00.000Z",
        delivered_at: null,
      };
    },
    async getOrderAppendSnapshot(
      orderId: string
    ): Promise<OrderAppendSnapshot | null> {
      const found = storedOrders.get(orderId);
      if (!found) return null;
      return {
        id: found.id,
        display_number: found.display_number,
        status: found.status,
        payment_status: found.payment_status,
        subtotal: found.subtotal,
        discount_amount: found.discount_amount,
        delivery_fee: found.delivery_fee,
        total: found.total,
      };
    },
    async appendItemsToOrder(
      orderId: string,
      input: {
        items: PersistedOrderItem[];
        nextSubtotal: number;
        nextTotal: number;
        nextStatus: "PREPARING";
      }
    ): Promise<AppendOrderItemsPersistenceResult> {
      const current = storedOrders.get(orderId)!;
      current.subtotal = input.nextSubtotal;
      current.total = input.nextTotal;
      current.status = input.nextStatus;

      const addedItems: OrderItem[] = input.items.map((it) => {
        itemSeq += 1;
        return {
          id: `added-item-${itemSeq}`,
          order_id: orderId,
          product_name: it.product_name,
          quantity: it.quantity,
          unit_price: it.unit_price,
          addons_json: it.addons_json,
          notes: it.notes,
          added_at: "2026-11-26T21:10:00.000Z",
        };
      });

      return {
        order: {
          id: orderId,
          display_number: current.display_number,
          origin: "COUNTER",
          external_id: null,
          status: input.nextStatus,
          customer_name: "Carlos Comanda",
          customer_phone: "",
          delivery_type: "COUNTER",
          table_number: null,
          address_json: null,
          neighborhood_id: null,
          coupon_code: null,
          discount_amount: current.discount_amount,
          subtotal: input.nextSubtotal,
          delivery_fee: current.delivery_fee,
          total: input.nextTotal,
          payment_method: "PAY_LATER",
          payment_status: current.payment_status,
          paid_at: current.paid_at,
          payment_notes: current.payment_notes,
          change_for: null,
          courier_id: null,
          courier_fee: 0,
          created_at: "2026-11-26T18:00:00.000Z",
          delivered_at: null,
        },
        addedItems,
        addedItemIds: addedItems.map((i) => i.id),
      };
    },
  };
}

describe("createPosOrderServerSide", () => {
  const fixedNow = new Date("2026-11-26T21:00:00.000Z");

  it("requires customerName when paymentStatus is PAY_LATER, persists createdBy, and enters directly as PREPARING", async () => {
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
      fixedNow,
      { createdBy: "waiter-1" }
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
        paymentNotes: "Comanda da mesa",
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 1,
            selectedAddonItemIds: ["add-smash-ponto", "add-pao-brioche"],
          },
        ],
      },
      repo,
      fixedNow,
      { createdBy: "waiter-1" }
    );

    expect(validPayLater.ok).toBe(true);
    if (!validPayLater.ok) return;

    expect(validPayLater.status).toBe(201);
    expect(validPayLater.data.paymentStatus).toBe("PAY_LATER");
    expect(validPayLater.data.paymentMethod).toBe("PAY_LATER");

    const saved = repo.insertedOrders[0].input;
    expect(saved.origin).toBe("COUNTER");
    expect(saved.status).toBe("PREPARING");
    expect(saved.created_by).toBe("waiter-1");
    expect(saved.payment_status).toBe("PAY_LATER");
    expect(saved.paid_at).toBeNull();
    expect(saved.table_number).toBeNull();
    expect(saved.payment_notes).toBe("Comanda da mesa");
  });

  it("rejects deliveryType TABLE in new POS/waiter orders", async () => {
    const repo = createMockPosRepository();

    const tableRes = await createPosOrderServerSide(
      {
        deliveryType: "TABLE",
        tableNumber: "07",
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

    expect(tableRes.ok).toBe(false);
    if (!tableRes.ok) {
      expect(tableRes.status).toBe(400);
    }
    expect(repo.insertedOrders).toHaveLength(0);
  });

  it("recalculates prices server-side ignoring tampered client values", async () => {
    const repo = createMockPosRepository();

    // Delis Clássico Smash (29.90) + Bacon Extra (5.00), qty 2 = 69.80; manualDiscount = 10 -> 59.80
    const res = await createPosOrderServerSide(
      {
        deliveryType: "COUNTER",
        customerName: "João Mesa",
        manualDiscount: 10,
        paymentMethod: "PIX",
        paymentStatus: "PAID",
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
    expect(repo.insertedOrders[0].input.items[0].unit_price).toBe(34.9);
  });

  it("restricts PAY_LATER strictly to COUNTER, enforces required addons, and clamps manualDiscount", async () => {
    const repo = createMockPosRepository();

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
    }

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
    const savedUnnamed = repo.insertedOrders[repo.insertedOrders.length - 1].input;
    expect(savedUnnamed.origin).toBe("COUNTER");
    expect(savedUnnamed.delivery_type).toBe("COUNTER");
    expect(savedUnnamed.customer_name).toBe("Mesa");
    expect(overDiscount.ok).toBe(true);
    if (overDiscount.ok) {
      expect(overDiscount.data.discountAmount).toBe(29.9);
      expect(overDiscount.data.total).toBe(0);
    }
  });
});

describe("appendOrderItemsServerSide", () => {
  it("appends items to CONCLUDED + PAY_LATER open tab orders, recalculates totals server-side, and returns status PREPARING", async () => {
    const repo = createMockPosRepository({
      existingOrder: {
        id: "ord-ready-1",
        status: "CONCLUDED",
        payment_status: "PAY_LATER",
        subtotal: 29.9,
        discount_amount: 5,
        delivery_fee: 0,
        total: 24.9,
      },
    });

    const result = await appendOrderItemsServerSide(
      "ord-ready-1",
      {
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 1,
            unitPrice: 0.01, // tampered price must be ignored
            selectedAddonItemIds: [
              "add-smash-ponto",
              "add-pao-brioche",
              "add-smash-bacon",
            ],
            notes: "Sem cebola",
          },
        ],
      },
      repo
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.status).toBe(201);
    expect(result.data.addedSubtotal).toBe(34.9);
    expect(result.data.order.subtotal).toBe(64.8);
    expect(result.data.order.total).toBe(59.8); // 64.80 - 5.00 discount
    expect(result.data.order.status).toBe("PREPARING");
    expect(result.data.addedItemIds).toHaveLength(1);
    expect(result.data.addedItems[0].notes).toBe("Sem cebola");
  });

  it("rejects cancelled orders (400), paid concluded orders (400), and closed cash register (409)", async () => {
    const closedRepo = createMockPosRepository({
      cashOpen: false,
      existingOrder: {
        id: "ord-1",
        status: "PREPARING",
        payment_status: "PAY_LATER",
      },
    });
    const closedRes = await appendOrderItemsServerSide(
      "ord-1",
      {
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 1,
            selectedAddonItemIds: ["add-smash-ponto", "add-pao-brioche"],
          },
        ],
      },
      closedRepo
    );
    expect(closedRes.ok).toBe(false);
    if (!closedRes.ok) expect(closedRes.status).toBe(409);

    const cancelledRepo = createMockPosRepository({
      existingOrder: {
        id: "ord-cancelled",
        status: "CANCELLED",
        payment_status: "PAY_LATER",
      },
    });
    const cancelRes = await appendOrderItemsServerSide(
      "ord-cancelled",
      {
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 1,
            selectedAddonItemIds: ["add-smash-ponto", "add-pao-brioche"],
          },
        ],
      },
      cancelledRepo
    );
    expect(cancelRes.ok).toBe(false);
    if (!cancelRes.ok) expect(cancelRes.status).toBe(400);

    const concludedPaidRepo = createMockPosRepository({
      existingOrder: {
        id: "ord-done-paid",
        status: "CONCLUDED",
        payment_status: "PAID",
      },
    });
    const doneRes = await appendOrderItemsServerSide(
      "ord-done-paid",
      {
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 1,
            selectedAddonItemIds: ["add-smash-ponto", "add-pao-brioche"],
          },
        ],
      },
      concludedPaidRepo
    );
    expect(doneRes.ok).toBe(false);
    if (!doneRes.ok) expect(doneRes.status).toBe(400);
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
        payment_notes: "Balcão",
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

  it("blocks settling open tab (409) when cash register is closed and links cash_register_id when open", async () => {
    const closedRepo = createMockPosRepository({
      cashOpen: false,
      existingOrder: {
        id: "order-tab-closed-cash",
        status: "CONCLUDED",
        payment_status: "PAY_LATER",
      },
    });

    const blocked = await settleOrderPaymentServerSide(
      "order-tab-closed-cash",
      { paymentMethod: "CASH" },
      closedRepo,
      fixedNow
    );
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.status).toBe(409);
    }

    const openRepo = createMockPosRepository({
      cashOpen: true,
      existingOrder: {
        id: "order-tab-open-cash",
        status: "CONCLUDED",
        payment_status: "PAY_LATER",
      },
    });

    const settled = await settleOrderPaymentServerSide(
      "order-tab-open-cash",
      { paymentMethod: "CASH" },
      openRepo,
      fixedNow
    );
    expect(settled.ok).toBe(true);
    if (settled.ok) {
      expect(settled.data.order.cash_register_id).toBe("cash-open-1");
      expect(settled.data.order.payment_status).toBe("PAID");
    }
  });
});
