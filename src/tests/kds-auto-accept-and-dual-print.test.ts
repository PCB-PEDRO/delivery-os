import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderWithItems } from "@/app/api/admin/orders/route";
import { storeSettingsPatchSchema } from "@/lib/domain/admin-schemas";
import { selectOrdersEligibleForAutoAccept } from "@/lib/domain/kds-realtime";
import {
  buildAcceptedOrderPrintJobs,
  buildOrderPrintEventKey,
  DEFAULT_KITCHEN_AUTO_PRINT_SETTINGS,
  detectKitchenAutoPrintJobs,
  SequentialPrintQueue,
  type KitchenPrintJob,
} from "@/lib/domain/kitchen-print-queue";
import { getAutoPrintReceiptTypesForTransition } from "@/lib/domain/receipt";
import {
  mergeStoreSettings,
  normalizeStoreSettings,
} from "@/lib/domain/store-settings";

const mocks = vi.hoisted(() => ({
  requireStaffApi: vi.fn(),
  queryCanonicalStoreSettingsRow: vi.fn(),
  updateEq: vi.fn(),
  insertSingle: vi.fn(),
}));

vi.mock("@/lib/auth/server-admin", () => ({
  requireStaffApi: mocks.requireStaffApi,
}));

vi.mock("@/lib/supabase/store-settings", () => ({
  queryCanonicalStoreSettingsRow: mocks.queryCanonicalStoreSettingsRow,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      update: (payload: Record<string, unknown>) => ({
        eq: () => ({
          select: () => ({
            single: () => mocks.updateEq(payload),
          }),
        }),
      }),
      insert: (payload: Record<string, unknown>) => ({
        select: () => ({
          single: () => mocks.insertSingle(payload),
        }),
      }),
    }),
  }),
}));

import { PATCH as toggleAutoAcceptHandler } from "@/app/api/admin/kds/auto-accept/route";

function makeOrder(overrides: Partial<OrderWithItems>): OrderWithItems {
  return {
    id: "ord-1",
    display_number: 101,
    origin: "OWN_MENU",
    external_id: null,
    status: "PENDING",
    customer_name: "Cliente Teste",
    customer_phone: "82999990000",
    delivery_type: "DELIVERY",
    table_number: null,
    address_json: null,
    neighborhood_id: null,
    coupon_code: null,
    discount_amount: 0,
    subtotal: 40,
    delivery_fee: 6,
    total: 46,
    payment_method: "PIX",
    payment_status: "PAID",
    paid_at: null,
    payment_notes: null,
    change_for: null,
    courier_id: null,
    courier_fee: 5,
    created_at: "2026-12-22T20:00:00.000Z",
    delivered_at: null,
    items: [
      {
        id: "oi-1",
        order_id: "ord-1",
        product_id: "p-1",
        product_name: "Smash Burger",
        quantity: 1,
        unit_price: 40,
        addons_json: [],
        notes: null,
      },
    ],
    ...overrides,
  };
}

describe("Dual 80mm receipt printing on accept & zero print on dispatch", () => {
  it("returns [kitchen, delivery] on PREPARING and empty array on DISPATCHED/READY/CONCLUDED", () => {
    expect(getAutoPrintReceiptTypesForTransition("PREPARING", "DELIVERY")).toEqual([
      "kitchen",
      "delivery",
    ]);
    expect(getAutoPrintReceiptTypesForTransition("PREPARING", "PICKUP")).toEqual([
      "kitchen",
      "delivery",
    ]);
    expect(getAutoPrintReceiptTypesForTransition("DISPATCHED", "DELIVERY")).toEqual([]);
    expect(getAutoPrintReceiptTypesForTransition("READY", "COUNTER")).toEqual([]);
    expect(getAutoPrintReceiptTypesForTransition("CONCLUDED", "DELIVERY")).toEqual([]);
    expect(getAutoPrintReceiptTypesForTransition("CANCELLED", "DELIVERY")).toEqual([]);
  });

  it("enqueues Kitchen and Customer slips sequentially with distinct dedup keys without self-blocking", async () => {
    const order = makeOrder({ id: "ord-dual", display_number: 77 });
    const receiptTypes = getAutoPrintReceiptTypesForTransition("PREPARING", order.delivery_type);
    const jobs = buildAcceptedOrderPrintJobs(
      order,
      receiptTypes,
      {},
      "NEW_ORDER",
      "Pedido #77 aceito e enviado para impressão (Cozinha + Cliente)"
    );

    expect(jobs).toHaveLength(2);
    expect(jobs[0].eventKey).toBe(buildOrderPrintEventKey("ord-dual", "kitchen"));
    expect(jobs[0].eventKey).toBe("order:ord-dual:kitchen");
    expect(jobs[0].url).toContain("type=kitchen");
    expect(jobs[1].eventKey).toBe(buildOrderPrintEventKey("ord-dual", "customer"));
    expect(jobs[1].eventKey).toBe("order:ord-dual:customer");
    expect(jobs[1].url).toContain("type=delivery");

    // Repeated call with recorded keys produces 0 jobs (24h dedup)
    const printed: Record<string, number> = {
      [jobs[0].eventKey]: Date.now(),
      [jobs[1].eventKey]: Date.now(),
    };
    expect(buildAcceptedOrderPrintJobs(order, receiptTypes, printed)).toHaveLength(0);

    // Partial dedup: if kitchen already printed, only customer slip is emitted
    const onlyCustomer = buildAcceptedOrderPrintJobs(order, receiptTypes, {
      [jobs[0].eventKey]: Date.now(),
    });
    expect(onlyCustomer).toHaveLength(1);
    expect(onlyCustomer[0].eventKey).toBe("order:ord-dual:customer");

    // SequentialPrintQueue runs kitchen strictly before customer
    const trace: string[] = [];
    const queue = new SequentialPrintQueue<KitchenPrintJob>(async (job) => {
      trace.push(`start:${job.eventKey}`);
      await new Promise((r) => setTimeout(r, 10));
      trace.push(`end:${job.eventKey}`);
    });

    expect(queue.enqueue([...jobs, jobs[0]])).toBe(2);
    await new Promise((r) => setTimeout(r, 60));
    expect(trace).toEqual([
      "start:order:ord-dual:kitchen",
      "end:order:ord-dual:kitchen",
      "start:order:ord-dual:customer",
      "end:order:ord-dual:customer",
    ]);
  });

  it("prints only kitchen slip for local waiter/tab orders, and kitchen + customer for marketplace auto-accepted orders", () => {
    const now = new Date("2026-12-22T20:05:00.000Z").getTime();
    const settings = {
      ...DEFAULT_KITCHEN_AUTO_PRINT_SETTINGS,
      enabled: true,
      printNewWaiterOrders: true,
      printMarketplaceAutoAccepted: true,
    };

    const existing = makeOrder({ id: "ord-base", status: "PREPARING" });
    const init = detectKitchenAutoPrintJobs(null, [existing], settings, {}, now);
    expect(init.jobs).toHaveLength(0);

    const waiterTabOrder = makeOrder({
      id: "ord-waiter",
      display_number: 201,
      origin: "COUNTER",
      delivery_type: "COUNTER",
      payment_status: "PAY_LATER",
      status: "PREPARING",
    });
    const ifoodAutoOrder = makeOrder({
      id: "ord-ifood",
      display_number: 202,
      origin: "IFOOD",
      delivery_type: "DELIVERY",
      status: "PREPARING",
    });
    const food99AutoOrder = makeOrder({
      id: "ord-99",
      display_number: 203,
      origin: "99FOOD",
      delivery_type: "DELIVERY",
      status: "PREPARING",
    });

    const detected = detectKitchenAutoPrintJobs(
      init.nextSnapshot,
      [waiterTabOrder, ifoodAutoOrder, food99AutoOrder, existing],
      settings,
      {},
      now + 1000
    );

    const keys = detected.jobs.map((j) => j.eventKey);
    expect(keys).toEqual([
      "order:ord-waiter:kitchen",
      "order:ord-ifood:kitchen",
      "order:ord-ifood:customer",
      "order:ord-99:kitchen",
      "order:ord-99:customer",
    ]);
  });
});

describe("Auto-accept selection & store_settings persistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("selects only new PENDING orders across all channels while avoiding concurrent duplicate accepts", () => {
    const orders = [
      makeOrder({ id: "s1", origin: "OWN_MENU", status: "PENDING" }),
      makeOrder({ id: "i1", origin: "IFOOD", status: "PENDING" }),
      makeOrder({ id: "f1", origin: "99FOOD", status: "PENDING" }),
      makeOrder({ id: "c1", origin: "OWN_MENU", status: "CONCLUDED" }),
      makeOrder({ id: "p1", origin: "OWN_MENU", status: "PREPARING" }),
    ];

    const eligible = selectOrdersEligibleForAutoAccept({
      enabled: true,
      isInitialLoad: false,
      newlyArrivedPending: orders,
      inFlightOrderIds: new Set(["i1"]),
    });

    expect(eligible.map((o) => o.id)).toEqual(["s1", "f1"]);
  });

  it("persists auto_accept_orders in features_json defaulting to false", () => {
    const defaults = normalizeStoreSettings({ name: "Loja" });
    expect(defaults.features_json.auto_accept_orders).toBe(false);

    const patchCheck = storeSettingsPatchSchema.safeParse({
      features_json: { auto_accept_orders: true },
    });
    expect(patchCheck.success).toBe(true);

    const merged = mergeStoreSettings(defaults, {
      features_json: { auto_accept_orders: true },
    });
    expect(merged.features_json.auto_accept_orders).toBe(true);
    expect(merged.features_json.require_courier_on_dispatch).toBe(true);
  });

  it("PATCH /api/admin/kds/auto-accept enforces staff auth, validates payload, and persists toggle", async () => {
    // 1. Unauthorized / Courier blocked by requireStaffApi
    mocks.requireStaffApi.mockResolvedValueOnce({
      ok: false,
      response: NextResponse.json({ error: "Acesso restrito." }, { status: 403 }),
    });
    const forbiddenRes = await toggleAutoAcceptHandler(
      new Request("http://localhost/api/admin/kds/auto-accept", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: true }),
      })
    );
    expect(forbiddenRes.status).toBe(403);

    // 2. Invalid payload rejected with 400
    mocks.requireStaffApi.mockResolvedValueOnce({
      ok: true,
      user: { id: "u-attendant" },
      profile: { role: "ATTENDANT", active: true },
    });
    const badRes = await toggleAutoAcceptHandler(
      new Request("http://localhost/api/admin/kds/auto-accept", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: "yes" }),
      })
    );
    expect(badRes.status).toBe(400);

    // 3. Valid ATTENDANT toggle persists to features_json.auto_accept_orders
    mocks.requireStaffApi.mockResolvedValueOnce({
      ok: true,
      user: { id: "u-attendant" },
      profile: { role: "ATTENDANT", active: true },
    });
    mocks.queryCanonicalStoreSettingsRow.mockResolvedValueOnce({
      data: {
        id: "store-1",
        name: "Delis",
        features_json: {
          enable_delivery: true,
          enable_pickup: true,
          require_courier_on_dispatch: true,
          auto_accept_orders: false,
        },
      },
      error: null,
    });
    mocks.updateEq.mockImplementationOnce(async (payload: Record<string, unknown>) => ({
      data: { features_json: payload.features_json },
      error: null,
    }));

    const okRes = await toggleAutoAcceptHandler(
      new Request("http://localhost/api/admin/kds/auto-accept", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: true }),
      })
    );
    expect(okRes.status).toBe(200);
    const json = (await okRes.json()) as { autoAcceptOrders: boolean };
    expect(json.autoAcceptOrders).toBe(true);
    expect(mocks.updateEq).toHaveBeenCalledTimes(1);
    const savedPayload = mocks.updateEq.mock.calls[0][0] as {
      features_json: { auto_accept_orders: boolean; require_courier_on_dispatch: boolean };
    };
    expect(savedPayload.features_json.auto_accept_orders).toBe(true);
    expect(savedPayload.features_json.require_courier_on_dispatch).toBe(true);
  });
});
