import crypto from "crypto";
import { describe, expect, it, vi } from "vitest";
import type { IfoodHttpClient } from "@/lib/ifood/client";
import {
  createSimulatedIfoodOrderPayload,
  mapIfoodOrderToInternal,
  mapStatusToIfoodAction,
} from "@/lib/ifood/mapper";
import {
  ingestIfoodOrder,
  pollIfoodEvents,
  syncStatusToIfood,
  type IfoodSyncRepository,
} from "@/lib/ifood/sync";
import type { IfoodOrderDetails } from "@/lib/ifood/types";
import { verifyIfoodWebhookSignature } from "@/lib/ifood/webhook";
import type { OrderStatus } from "@/types/database";

function createInMemoryIfoodRepo(autoAccept = false): IfoodSyncRepository & {
  orders: Array<{
    id: string;
    display_number: number;
    external_id: string;
    status: OrderStatus;
  }>;
} {
  let seq = 500;
  const orders: Array<{
    id: string;
    display_number: number;
    external_id: string;
    status: OrderStatus;
  }> = [];

  return {
    orders,
    async getAutoAcceptFlag() {
      return autoAccept;
    },
    async findOrderByExternalId(externalId: string) {
      return orders.find((o) => o.external_id === externalId) ?? null;
    },
    async insertMappedOrder(mapped) {
      seq += 1;
      const record = {
        id: `ord-${seq}`,
        display_number: seq,
        external_id: mapped.order.external_id,
        status: mapped.order.status,
      };
      orders.push(record);
      return { id: record.id, display_number: record.display_number };
    },
    async updateOrderStatusByExternalId(externalId: string, status: OrderStatus) {
      const target = orders.find((o) => o.external_id === externalId);
      if (target) target.status = status;
    },
  };
}

const sampleIfoodOrder: IfoodOrderDetails = {
  id: "ifood-uuid-999",
  displayId: "4821",
  orderType: "DELIVERY",
  createdAt: "2026-11-26T22:00:00.000Z",
  customer: {
    name: "Fernanda Costa",
    phone: {
      number: "82988112233",
      localizer: "7788",
    },
  },
  delivery: {
    observations: "Casa com portão cinza",
    deliveryAddress: {
      streetName: "Rua Deputado José Lages",
      streetNumber: "150",
      complement: "Casa B",
      neighborhood: "Ponta Verde",
    },
  },
  items: [
    {
      name: "Delis Clássico Smash",
      quantity: 2,
      unitPrice: 29.9,
      observations: "Sem picles",
      options: [
        {
          groupName: "Ponto da Carne",
          name: "Ao Ponto",
          quantity: 1,
          unitPrice: 0,
        },
        {
          groupName: "Turbine seu Burger",
          name: "Bacon Crocante Extra",
          quantity: 1,
          unitPrice: 5.0,
        },
      ],
    },
  ],
  total: {
    subTotal: 69.8,
    deliveryFee: 5.0,
    benefits: 10.0,
    orderAmount: 64.8,
  },
  payments: {
    methods: [
      {
        value: 64.8,
        method: "CASH",
        cash: { changeFor: 100 },
      },
    ],
  },
};

describe("iFood mapper", () => {
  it("normalizes iFood OrderDetails into internal order and items schema", () => {
    const mapped = mapIfoodOrderToInternal(sampleIfoodOrder, "PENDING");

    expect(mapped.order.origin).toBe("IFOOD");
    expect(mapped.order.external_id).toBe("ifood-uuid-999");
    expect(mapped.order.status).toBe("PENDING");
    expect(mapped.order.customer_name).toBe("Fernanda Costa (iFood #4821)");
    expect(mapped.order.customer_phone).toBe("82988112233 (Loc: 7788)");
    expect(mapped.order.delivery_type).toBe("DELIVERY");
    expect(mapped.order.address_json).toEqual({
      street: "Rua Deputado José Lages",
      number: "150",
      complement: "Casa B",
      reference: "Casa com portão cinza",
      neighborhood_name: "Ponta Verde",
    });
    expect(mapped.order.subtotal).toBe(69.8);
    expect(mapped.order.discount_amount).toBe(10);
    expect(mapped.order.delivery_fee).toBe(5);
    expect(mapped.order.total).toBe(64.8);
    expect(mapped.order.payment_method).toBe("CASH");
    expect(mapped.order.change_for).toBe(100);

    expect(mapped.items).toHaveLength(1);
    expect(mapped.items[0].product_name).toBe("Delis Clássico Smash");
    expect(mapped.items[0].quantity).toBe(2);
    expect(mapped.items[0].unit_price).toBe(34.9);
    expect(mapped.items[0].addons_json).toHaveLength(2);
    expect(mapped.items[0].notes).toBe("Sem picles");
  });

  it("maps TAKEOUT to PICKUP and PIX payment", () => {
    const mapped = mapIfoodOrderToInternal(
      {
        ...sampleIfoodOrder,
        orderType: "TAKEOUT",
        payments: { methods: [{ value: 64.8, method: "PIX" }] },
      },
      "PREPARING"
    );

    expect(mapped.order.delivery_type).toBe("PICKUP");
    expect(mapped.order.address_json).toBeNull();
    expect(mapped.order.delivery_fee).toBe(0);
    expect(mapped.order.payment_method).toBe("PIX");
  });

  it("creates valid simulated iFood payloads", () => {
    const sim = createSimulatedIfoodOrderPayload();
    expect(sim.id.startsWith("ifood-sim-")).toBe(true);
    const mapped = mapIfoodOrderToInternal(sim, "PENDING");
    expect(mapped.order.origin).toBe("IFOOD");
    expect(mapped.items.length).toBeGreaterThan(0);
  });
});

describe("iFood idempotency, auto-accept & polling", () => {
  it("prevents duplicate order persistence via external_id", async () => {
    const repo = createInMemoryIfoodRepo(false);

    const first = await ingestIfoodOrder(sampleIfoodOrder, repo);
    const second = await ingestIfoodOrder(sampleIfoodOrder, repo);

    expect(first.action).toBe("created");
    expect(first.status).toBe("PENDING");
    expect(second.action).toBe("duplicate");
    expect(second.orderId).toBe(first.orderId);
    expect(repo.orders).toHaveLength(1);
  });

  it("confirms automatically in iFood and saves as PREPARING when auto_accept_ifood is true", async () => {
    const repo = createInMemoryIfoodRepo(true);
    const confirmOrder = vi.fn().mockResolvedValue(undefined);

    const res = await ingestIfoodOrder(sampleIfoodOrder, repo, { confirmOrder });

    expect(confirmOrder).toHaveBeenCalledWith("ifood-uuid-999");
    expect(res.action).toBe("created");
    expect(res.status).toBe("PREPARING");
    expect(res.autoAccepted).toBe(true);
  });

  it("polls PLC/CAN events and sends acknowledgment only for succeeded events", async () => {
    const repo = createInMemoryIfoodRepo(false);
    const mockClient: IfoodHttpClient = {
      pollEvents: vi.fn().mockResolvedValue([
        { id: "evt-1", code: "PLC", orderId: "ifood-uuid-999" },
        { id: "evt-2", code: "PLC", orderId: "ifood-missing" },
        { id: "evt-3", code: "CAN", orderId: "ifood-uuid-999" },
      ]),
      getOrderDetails: vi.fn().mockImplementation(async (orderId: string) => {
        if (orderId === "ifood-missing") {
          throw new Error("Order not found");
        }
        return sampleIfoodOrder;
      }),
      acknowledgeEvents: vi.fn().mockResolvedValue(undefined),
      confirmOrder: vi.fn().mockResolvedValue(undefined),
      dispatchOrder: vi.fn().mockResolvedValue(undefined),
      readyToPickup: vi.fn().mockResolvedValue(undefined),
      requestCancellation: vi.fn().mockResolvedValue(undefined),
    };

    const summary = await pollIfoodEvents(mockClient, repo);

    expect(summary.eventsReceived).toBe(3);
    expect(summary.createdCount).toBe(1);
    expect(summary.acknowledgedCount).toBe(2);
    expect(summary.errors).toHaveLength(1);
    expect(mockClient.acknowledgeEvents).toHaveBeenCalledWith([
      "evt-1",
      "evt-3",
    ]);
    expect(repo.orders[0].status).toBe("CANCELLED");
  });
});

describe("iFood webhook HMAC-SHA256 verification", () => {
  const secret = "super-secret-key";
  const body = JSON.stringify({ id: "evt-1", code: "PLC", orderId: "ord-1" });
  const validHex = crypto
    .createHmac("sha256", secret)
    .update(body, "utf8")
    .digest("hex");

  it("accepts valid raw hex and sha256= prefixed signatures", () => {
    expect(verifyIfoodWebhookSignature(body, validHex, secret)).toBe(true);
    expect(
      verifyIfoodWebhookSignature(body, `sha256=${validHex}`, secret)
    ).toBe(true);
  });

  it("rejects tampered payloads, wrong secrets, or missing headers", () => {
    expect(verifyIfoodWebhookSignature(`${body} `, validHex, secret)).toBe(
      false
    );
    expect(verifyIfoodWebhookSignature(body, validHex, "wrong-secret")).toBe(
      false
    );
    expect(verifyIfoodWebhookSignature(body, null, secret)).toBe(false);
    expect(verifyIfoodWebhookSignature(body, "not-hex", secret)).toBe(false);
  });
});

describe("iFood status synchronization", () => {
  it("maps internal statuses to iFood Merchant v2 actions", () => {
    expect(mapStatusToIfoodAction("PREPARING", "DELIVERY")).toBe("confirm");
    expect(mapStatusToIfoodAction("DISPATCHED", "DELIVERY")).toBe("dispatch");
    expect(mapStatusToIfoodAction("CONCLUDED", "DELIVERY")).toBeNull();
    expect(mapStatusToIfoodAction("CONCLUDED", "PICKUP")).toBe("readyToPickup");
    expect(mapStatusToIfoodAction("CANCELLED", "DELIVERY")).toBe(
      "requestCancellation"
    );
  });

  it("calls matching iFood endpoint and handles remote failure gracefully", async () => {
    const client = {
      confirmOrder: vi.fn().mockResolvedValue(undefined),
      dispatchOrder: vi.fn().mockRejectedValue(new Error("iFood 503")),
      readyToPickup: vi.fn().mockResolvedValue(undefined),
      requestCancellation: vi.fn().mockResolvedValue(undefined),
    };

    const ownMenuRes = await syncStatusToIfood(
      { origin: "OWN_MENU", external_id: null, delivery_type: "DELIVERY" },
      "PREPARING",
      client
    );
    expect(ownMenuRes.skipped).toBe(true);
    expect(client.confirmOrder).not.toHaveBeenCalled();

    const confirmRes = await syncStatusToIfood(
      { origin: "IFOOD", external_id: "ord-if-1", delivery_type: "DELIVERY" },
      "PREPARING",
      client
    );
    expect(confirmRes).toEqual({
      synced: true,
      skipped: false,
      action: "confirm",
    });

    const failRes = await syncStatusToIfood(
      { origin: "IFOOD", external_id: "ord-if-1", delivery_type: "DELIVERY" },
      "DISPATCHED",
      client
    );
    expect(failRes.synced).toBe(false);
    expect(failRes.action).toBe("dispatch");
    expect(failRes.error).toContain("iFood 503");
  });
});
