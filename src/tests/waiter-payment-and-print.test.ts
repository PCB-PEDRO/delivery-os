import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OrderWithItems } from "@/app/api/admin/orders/route";
import {
  DEFAULT_KITCHEN_AUTO_PRINT_SETTINGS,
  detectKitchenAutoPrintJobs,
} from "@/lib/domain/kitchen-print-queue";
import { buildRemotePrintQueueJobs } from "@/lib/domain/remote-print-jobs";
import { DEFAULT_STORE_SETTINGS } from "@/lib/domain/store-settings";
import {
  settleOrderPaymentServerSide,
  type PosOrderRepository,
} from "@/lib/orders/pos-order";
import type { Order, PrintJob, PrintJobReceiptType } from "@/types/database";

const VALID_ORDER_ID = "00000000-0000-4000-8000-000000000501";
const VALID_PRINT_JOB_ID = "00000000-0000-4000-8000-000000000901";

const mocks = vi.hoisted(() => ({
  requireStaffApi: vi.fn(),
  requireAdminApi: vi.fn(),
  createAdminClient: vi.fn(),
  getOpenCashRegisterStatusServer: vi.fn(),
}));

vi.mock("@/lib/auth/server-admin", () => ({
  requireStaffApi: mocks.requireStaffApi,
  requireAdminApi: mocks.requireAdminApi,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: mocks.createAdminClient,
}));

vi.mock("@/lib/orders/supabase-cash-register-repository", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/lib/orders/supabase-cash-register-repository")
    >();
  return {
    ...actual,
    getOpenCashRegisterStatusServer: mocks.getOpenCashRegisterStatusServer,
  };
});

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => React.createElement("a", { href, ...props }, children),
}));

import { POST as openCashRoute } from "@/app/api/admin/cash-register/open/route";
import { POST as closeCashRoute } from "@/app/api/admin/cash-register/close/route";
import { POST as movementCashRoute } from "@/app/api/admin/cash-register/movement/route";
import { PATCH as paymentRoute } from "@/app/api/admin/orders/[id]/payment/route";
import { PATCH as settingsRoute } from "@/app/api/admin/settings/route";
import { ThermalReceipt } from "@/components/admin/thermal-receipt";

function makeBaseOrder(overrides: Partial<Order> = {}): Order {
  return {
    id: VALID_ORDER_ID,
    display_number: 412,
    origin: "COUNTER",
    external_id: null,
    status: "PREPARING",
    customer_name: "Mesa 05",
    customer_phone: "",
    delivery_type: "COUNTER",
    table_number: "05",
    address_json: null,
    neighborhood_id: null,
    coupon_code: null,
    discount_amount: 0,
    subtotal: 32,
    delivery_fee: 0,
    total: 32,
    payment_method: "PAY_LATER",
    payment_status: "PAY_LATER",
    paid_at: null,
    payment_notes: null,
    change_for: null,
    courier_id: null,
    courier_fee: 0,
    cash_register_id: "cash-open-1",
    created_by: "attendant-1",
    created_at: "2026-12-22T22:00:00.000Z",
    delivered_at: null,
    ...overrides,
  };
}

function makeOrderWithItems(overrides: Partial<Order> = {}): OrderWithItems {
  return {
    ...makeBaseOrder(overrides),
    items: [
      {
        id: "oi-412-1",
        order_id: overrides.id ?? VALID_ORDER_ID,
        product_id: "prod-1",
        product_name: "Passaporte Carne",
        quantity: 2,
        unit_price: 16,
        addons_json: [],
        notes: null,
      },
    ],
  };
}

function createMockSettleRepo(options?: {
  status?: Order["status"];
  deliveryType?: Order["delivery_type"];
  total?: number;
  paymentStatus?: Order["payment_status"];
}) {
  const markedCalls: Array<Record<string, unknown>> = [];
  const printJobs: Array<{
    id: string;
    orderId: string;
    receiptType: PrintJobReceiptType;
    requestedBy?: string | null;
  }> = [];

  const repo: Pick<
    PosOrderRepository,
    | "getOpenCashRegisterId"
    | "getOrderPaymentSnapshot"
    | "markOrderPaid"
    | "enqueuePrintJob"
  > = {
    getOpenCashRegisterId: async () => "cash-open-1",
    getOrderPaymentSnapshot: async () => ({
      id: VALID_ORDER_ID,
      display_number: 412,
      status: options?.status ?? "PREPARING",
      delivery_type: options?.deliveryType ?? "COUNTER",
      total: options?.total ?? 32,
      payment_status: options?.paymentStatus ?? "PAY_LATER",
      payment_notes: null,
    }),
    markOrderPaid: async (id, payload) => {
      markedCalls.push({ id, ...payload });
      return makeBaseOrder({
        id,
        status: payload.status ?? options?.status ?? "PREPARING",
        delivery_type: options?.deliveryType ?? "COUNTER",
        total: options?.total ?? 32,
        payment_method: payload.payment_method,
        payment_status: "PAID",
        paid_at: payload.paid_at,
        payment_notes: payload.payment_notes,
        change_for: payload.change_for ?? null,
        cash_register_id: payload.cash_register_id ?? "cash-open-1",
        delivered_at: payload.delivered_at ?? null,
      });
    },
    enqueuePrintJob: async (input) => {
      const created = { id: VALID_PRINT_JOB_ID, ...input };
      printJobs.push(created);
      return { id: created.id };
    },
  };

  return { repo: repo as PosOrderRepository, markedCalls, printJobs };
}

describe("Independent waiter payment settlement", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects anonymous (401) and COURIER (403) callers on PATCH /api/admin/orders/[id]/payment", async () => {
    mocks.requireStaffApi.mockResolvedValueOnce({
      ok: false,
      response: NextResponse.json({ error: "Não autenticado." }, { status: 401 }),
    });
    const unauthRes = await paymentRoute(
      new Request(`http://localhost/api/admin/orders/${VALID_ORDER_ID}/payment`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentMethod: "PIX" }),
      }),
      { params: Promise.resolve({ id: VALID_ORDER_ID }) }
    );
    expect(unauthRes.status).toBe(401);

    mocks.requireStaffApi.mockResolvedValueOnce({
      ok: false,
      response: NextResponse.json({ error: "Acesso restrito." }, { status: 403 }),
    });
    const courierRes = await paymentRoute(
      new Request(`http://localhost/api/admin/orders/${VALID_ORDER_ID}/payment`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentMethod: "PIX" }),
      }),
      { params: Promise.resolve({ id: VALID_ORDER_ID }) }
    );
    expect(courierRes.status).toBe(403);
  });

  it("allows ATTENDANT to settle payment via API, calculates cash change, preserves PREPARING, and auto-enqueues customer print_job", async () => {
    let insertedPrintJob: Record<string, unknown> | null = null;
    let updatedOrderPayload: Record<string, unknown> | null = null;

    mocks.requireStaffApi.mockResolvedValueOnce({
      ok: true,
      user: { id: "attendant-1" },
      profile: { role: "ATTENDANT", active: true },
    });
    mocks.getOpenCashRegisterStatusServer.mockResolvedValueOnce({
      isOpen: true,
      openCashRegisterId: "cash-open-1",
    });

    mocks.createAdminClient.mockReturnValue({
      from: (table: string) => {
        if (table === "orders") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: VALID_ORDER_ID,
                    display_number: 412,
                    status: "PREPARING",
                    delivery_type: "COUNTER",
                    total: 32,
                    payment_status: "PAY_LATER",
                    payment_notes: null,
                  },
                  error: null,
                }),
              }),
            }),
            update: (payload: Record<string, unknown>) => {
              updatedOrderPayload = payload;
              return {
                eq: () => ({
                  select: () => ({
                    single: async () => ({
                      data: makeBaseOrder({
                        status: "PREPARING",
                        payment_method: "CASH",
                        payment_status: "PAID",
                        change_for: 50,
                        cash_register_id: "cash-open-1",
                      }),
                      error: null,
                    }),
                  }),
                }),
              };
            },
          };
        }

        if (table === "print_jobs") {
          return {
            insert: (payload: Record<string, unknown>) => {
              insertedPrintJob = payload;
              return {
                select: () => ({
                  single: async () => ({
                    data: { id: VALID_PRINT_JOB_ID },
                    error: null,
                  }),
                }),
              };
            },
          };
        }

        throw new Error(`Unexpected table: ${table}`);
      },
    });

    const res = await paymentRoute(
      new Request(`http://localhost/api/admin/orders/${VALID_ORDER_ID}/payment`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paymentMethod: "CASH",
          changeFor: 50,
          autoPrintReceipt: true,
        }),
      }),
      { params: Promise.resolve({ id: VALID_ORDER_ID }) }
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      order: Order;
      changeAmount: number;
      printJobId: string | null;
      printQueued: boolean;
    };

    expect(body.order.payment_status).toBe("PAID");
    expect(body.order.status).toBe("PREPARING");
    expect(body.changeAmount).toBe(18);
    expect(body.printQueued).toBe(true);
    expect(body.printJobId).toBe(VALID_PRINT_JOB_ID);
    expect(updatedOrderPayload).toMatchObject({
      payment_method: "CASH",
      payment_status: "PAID",
      change_for: 50,
      cash_register_id: "cash-open-1",
    });
    expect(updatedOrderPayload).not.toHaveProperty("status");
    expect(insertedPrintJob).toEqual({
      order_id: VALID_ORDER_ID,
      receipt_type: "customer",
      status: "PENDING",
      requested_by: "attendant-1",
    });
  });

  it("handles cash validation, concludeOrder rules (PREPARING vs READY), and optional autoPrintReceipt", async () => {
    const fixedNow = new Date("2026-12-22T23:00:00.000Z");

    // 1. Rejects cash received < total
    const lowCash = createMockSettleRepo({ total: 32, status: "PREPARING" });
    const lowRes = await settleOrderPaymentServerSide(
      VALID_ORDER_ID,
      { paymentMethod: "CASH", changeFor: 20, autoPrintReceipt: true },
      lowCash.repo,
      fixedNow
    );
    expect(lowRes.ok).toBe(false);
    if (!lowRes.ok) expect(lowRes.status).toBe(400);
    expect(lowCash.printJobs).toHaveLength(0);

    // 2. PREPARING without concludeOrder stays PREPARING; autoPrintReceipt=false skips print_job
    const keepKitchen = createMockSettleRepo({ total: 32, status: "PREPARING" });
    const keepRes = await settleOrderPaymentServerSide(
      VALID_ORDER_ID,
      { paymentMethod: "PIX", autoPrintReceipt: false },
      keepKitchen.repo,
      fixedNow
    );
    expect(keepRes.ok).toBe(true);
    if (keepRes.ok) {
      expect(keepRes.data.order.status).toBe("PREPARING");
      expect(keepRes.data.printQueued).toBe(false);
    }
    expect(keepKitchen.printJobs).toHaveLength(0);

    // 3. PREPARING with concludeOrder: true -> CONCLUDED atomically
    const concludeNow = createMockSettleRepo({ total: 32, status: "PREPARING" });
    const concludeRes = await settleOrderPaymentServerSide(
      VALID_ORDER_ID,
      { paymentMethod: "CARD_ON_DELIVERY", concludeOrder: true, autoPrintReceipt: true },
      concludeNow.repo,
      fixedNow,
      { requestedBy: "attendant-1" }
    );
    expect(concludeRes.ok).toBe(true);
    if (concludeRes.ok) {
      expect(concludeRes.data.order.status).toBe("CONCLUDED");
      expect(concludeRes.data.order.delivered_at).toBe(fixedNow.toISOString());
      expect(concludeRes.data.printQueued).toBe(true);
    }
    expect(concludeNow.printJobs).toHaveLength(1);
    expect(concludeNow.printJobs[0].receiptType).toBe("customer");

    // 4. READY concludes by default when concludeOrder omitted
    const readyRepo = createMockSettleRepo({ total: 32, status: "READY" });
    const readyRes = await settleOrderPaymentServerSide(
      VALID_ORDER_ID,
      { paymentMethod: "PIX" },
      readyRepo.repo,
      fixedNow
    );
    expect(readyRes.ok).toBe(true);
    if (readyRes.ok) {
      expect(readyRes.data.order.status).toBe("CONCLUDED");
    }
  });

  it("blocks ATTENDANT with 403 on cash register open/close/movement and settings routes", async () => {
    const forbiddenResponse = () => ({
      ok: false as const,
      response: NextResponse.json(
        { error: "Acesso restrito a administradores." },
        { status: 403 }
      ),
    });

    mocks.requireAdminApi
      .mockResolvedValueOnce(forbiddenResponse())
      .mockResolvedValueOnce(forbiddenResponse())
      .mockResolvedValueOnce(forbiddenResponse())
      .mockResolvedValueOnce(forbiddenResponse());

    expect(
      (
        await openCashRoute(
          new Request("http://localhost/api/admin/cash-register/open", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ openingBalance: 100 }),
          })
        )
      ).status
    ).toBe(403);

    expect(
      (
        await closeCashRoute(
          new Request("http://localhost/api/admin/cash-register/close", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ countedCash: 100 }),
          })
        )
      ).status
    ).toBe(403);

    expect(
      (
        await movementCashRoute(
          new Request("http://localhost/api/admin/cash-register/movement", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              type: "WITHDRAWAL",
              amount: 20,
              reason: "Teste",
            }),
          })
        )
      ).status
    ).toBe(403);

    expect(
      (
        await settingsRoute(
          new Request("http://localhost/api/admin/settings", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: "Hack" }),
          })
        )
      ).status
    ).toBe(403);
  });

  it("deduplicates KDS prints across new waiter order + subsequent payment print_job, and renders clean Mesa receipt without (Pago)", () => {
    const now = new Date("2026-12-22T23:00:00.000Z").getTime();
    const settings = {
      ...DEFAULT_KITCHEN_AUTO_PRINT_SETTINGS,
      enabled: true,
      printNewWaiterOrders: true,
      printRemoteWaiterRequests: true,
    };

    const existing = makeOrderWithItems({ id: "ord-prev", display_number: 411 });
    const init = detectKitchenAutoPrintJobs(null, [existing], settings, {}, now);

    // 1. New waiter order arrives in PREPARING (PAY_LATER) -> prints Kitchen + Customer once
    const newWaiterOrder = makeOrderWithItems({
      id: VALID_ORDER_ID,
      display_number: 412,
      status: "PREPARING",
      payment_status: "PAY_LATER",
    });
    const createdDetect = detectKitchenAutoPrintJobs(
      init.nextSnapshot,
      [newWaiterOrder, existing],
      settings,
      {},
      now + 1000
    );
    expect(createdDetect.jobs.map((j) => j.eventKey)).toEqual([
      `order:${VALID_ORDER_ID}:kitchen`,
      `order:${VALID_ORDER_ID}:customer`,
    ]);

    const printedEvents: Record<string, number> = {
      [`order:${VALID_ORDER_ID}:kitchen`]: now + 1000,
      [`order:${VALID_ORDER_ID}:customer`]: now + 1000,
    };

    // 2. Order is later settled in /garcom (remains PREPARING) -> order listener emits 0 jobs
    const paidWaiterOrder = makeOrderWithItems({
      id: VALID_ORDER_ID,
      display_number: 412,
      status: "PREPARING",
      payment_method: "CASH",
      payment_status: "PAID",
      change_for: 50,
    });
    const afterPayDetect = detectKitchenAutoPrintJobs(
      createdDetect.nextSnapshot,
      [paidWaiterOrder, existing],
      settings,
      printedEvents,
      now + 5000
    );
    expect(afterPayDetect.jobs).toHaveLength(0);

    // 3. Auto-created print_job (customer) emits exactly 1 receipt job
    const remoteJob: PrintJob = {
      id: VALID_PRINT_JOB_ID,
      order_id: VALID_ORDER_ID,
      receipt_type: "customer",
      status: "PENDING",
      requested_by: "attendant-1",
      created_at: new Date(now + 5000).toISOString(),
      printed_at: null,
      order_display_number: 412,
    };
    const remoteQueueJobs = buildRemotePrintQueueJobs(
      remoteJob,
      printedEvents,
      now + 5500
    );
    expect(remoteQueueJobs).toHaveLength(1);
    expect(remoteQueueJobs[0].eventKey).toBe(
      `print_job:${VALID_PRINT_JOB_ID}:customer`
    );
    expect(remoteQueueJobs[0].url).toContain("type=delivery");

    // 4. Thermal receipt renders clean Mesa + Dinheiro + Troco without "(Pago)" or "Balcão"
    const html = renderToStaticMarkup(
      React.createElement(ThermalReceipt, {
        order: paidWaiterOrder,
        items: paidWaiterOrder.items,
        settings: DEFAULT_STORE_SETTINGS,
        autoPrint: false,
        receiptType: "delivery",
      })
    );
    expect(html).toContain("TIPO: MESA 05");
    expect(html).toContain("Dinheiro");
    expect(html).toContain("Troco para:");
    expect(html).toContain("50,00");
    expect(html).not.toMatch(/\(pago\)/i);
    expect(html).not.toMatch(/balc[aã]o/i);
  });
});
