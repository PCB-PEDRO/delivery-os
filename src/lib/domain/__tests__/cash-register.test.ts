import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  calculateAvailableDrawerCash,
  calculateCashRegisterSummary,
  classifySalesChannel,
  closeCashRegisterService,
  openCashRegisterService,
  recordCashMovementService,
  type CashRegisterRepository,
} from "@/lib/domain/cash-register";
import {
  aggregateSalesDashboard,
  resolveDashboardDateRange,
} from "@/lib/domain/sales-dashboard";
import { isStoreCurrentlyOpen } from "@/lib/domain/store-hours";
import {
  mockAddonGroups,
  mockAddonItems,
  mockNeighborhoods,
  mockProducts,
  mockStoreSettings,
} from "@/lib/mock-data";
import { createOrderServerSide } from "@/lib/orders/create-order";
import { createMockOrderRepository } from "@/lib/orders/mock-order-repository";
import {
  createPosOrderServerSide,
  type PosOrderRepository,
} from "@/lib/orders/pos-order";
import type {
  CashRegister,
  CashRegisterMovement,
  Order,
  OrderItem,
  ProductWithAddons,
} from "@/types/database";

const mockRequireAdminApi = vi.fn();
const mockGetOpenRegister = vi.fn();
const mockListRecentClosed = vi.fn();
const mockGetProfileNamesMap = vi.fn();

vi.mock("@/lib/auth/server-admin", () => ({
  requireAdminApi: () => mockRequireAdminApi(),
  requireStaffApi: () => mockRequireAdminApi(),
}));

vi.mock("@/lib/orders/supabase-cash-register-repository", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/lib/orders/supabase-cash-register-repository")
    >();
  return {
    ...actual,
    SupabaseCashRegisterRepository: vi.fn().mockImplementation(() => ({
      getOpenRegister: () => mockGetOpenRegister(),
      listRecentClosedRegisters: (...args: unknown[]) =>
        mockListRecentClosed(...args),
      getProfileNamesMap: (...args: unknown[]) => mockGetProfileNamesMap(...args),
    })),
  };
});

import { GET as getCashRegisterRoute } from "@/app/api/admin/cash-register/route";

function makeOrder(partial: Partial<Order>): Order {
  return {
    id: partial.id ?? "ord-1",
    display_number: partial.display_number ?? 100,
    origin: partial.origin ?? "OWN_MENU",
    external_id: partial.external_id ?? null,
    status: partial.status ?? "CONCLUDED",
    customer_name: partial.customer_name ?? "Cliente",
    customer_phone: partial.customer_phone ?? "82999112233",
    delivery_type: partial.delivery_type ?? "DELIVERY",
    table_number: partial.table_number ?? null,
    address_json: partial.address_json ?? null,
    neighborhood_id: partial.neighborhood_id ?? null,
    coupon_code: partial.coupon_code ?? null,
    discount_amount: partial.discount_amount ?? 0,
    subtotal: partial.subtotal ?? partial.total ?? 50,
    delivery_fee: partial.delivery_fee ?? 0,
    total: partial.total ?? 50,
    payment_method: partial.payment_method ?? "PIX",
    payment_status: partial.payment_status ?? "PAID",
    paid_at: partial.paid_at ?? null,
    payment_notes: partial.payment_notes ?? null,
    change_for: partial.change_for ?? null,
    courier_id: partial.courier_id ?? null,
    courier_fee: partial.courier_fee ?? null,
    cash_register_id: partial.cash_register_id ?? "cash-1",
    created_at: partial.created_at ?? "2026-11-26T22:00:00.000Z",
    delivered_at: partial.delivered_at ?? null,
  };
}

describe("sales channel classification", () => {
  it("classifies OWN_MENU + DELIVERY and POS/WhatsApp COUNTER + DELIVERY under OWN_DELIVERY, IFOOD under IFOOD, and COUNTER/TABLE/PICKUP under LOCAL", () => {
    expect(
      classifySalesChannel({ origin: "OWN_MENU", delivery_type: "DELIVERY" })
    ).toBe("OWN_DELIVERY");

    // Critical requirement: Delivery via WhatsApp/PDV (origin: COUNTER, delivery_type: DELIVERY) counts as OWN_DELIVERY, not LOCAL
    expect(
      classifySalesChannel({ origin: "COUNTER", delivery_type: "DELIVERY" })
    ).toBe("OWN_DELIVERY");

    expect(
      classifySalesChannel({ origin: "IFOOD", delivery_type: "DELIVERY" })
    ).toBe("IFOOD");
    expect(
      classifySalesChannel({ origin: "IFOOD", delivery_type: "PICKUP" })
    ).toBe("IFOOD");

    expect(
      classifySalesChannel({ origin: "COUNTER", delivery_type: "COUNTER" })
    ).toBe("LOCAL");
    expect(
      classifySalesChannel({ origin: "COUNTER", delivery_type: "TABLE" })
    ).toBe("LOCAL");
    expect(
      classifySalesChannel({ origin: "OWN_MENU", delivery_type: "PICKUP" })
    ).toBe("LOCAL");
    expect(
      classifySalesChannel({ origin: "COUNTER", delivery_type: "PICKUP" })
    ).toBe("LOCAL");
  });
});

describe("cash register summary & lifecycle", () => {
  it("calculates expected_cash (opening + cash sales + supplies - withdrawals), cash_difference (surplus/shortage), channels, and excludes cancelled/open tabs", () => {
    const orders: Order[] = [
      // 1. Own Menu Delivery PIX (R$ 60, taxa 5)
      makeOrder({
        id: "o1",
        origin: "OWN_MENU",
        delivery_type: "DELIVERY",
        payment_method: "PIX",
        payment_status: "PAID",
        delivery_fee: 5,
        total: 60,
      }),
      // 2. POS Delivery Cash (WhatsApp) -> OWN_DELIVERY + CASH (R$ 40)
      makeOrder({
        id: "o2",
        origin: "COUNTER",
        delivery_type: "DELIVERY",
        payment_method: "CASH",
        payment_status: "PAID",
        delivery_fee: 4,
        total: 40,
      }),
      // 3. iFood Card (R$ 80)
      makeOrder({
        id: "o3",
        origin: "IFOOD",
        delivery_type: "DELIVERY",
        payment_method: "CARD_ON_DELIVERY",
        payment_status: "PAID",
        total: 80,
      }),
      // 4. Local Table Cash (R$ 30, discount 5)
      makeOrder({
        id: "o4",
        origin: "COUNTER",
        delivery_type: "TABLE",
        payment_method: "CASH",
        payment_status: "PAID",
        discount_amount: 5,
        total: 30,
      }),
      // 5. Open Tab (PAY_LATER) -> NOT in cash drawer or gross revenue yet
      makeOrder({
        id: "o5",
        origin: "COUNTER",
        delivery_type: "TABLE",
        status: "PREPARING",
        payment_method: "PAY_LATER",
        payment_status: "PAY_LATER",
        total: 45,
      }),
      // 6. Cancelled order -> goes to cancelled only
      makeOrder({
        id: "o6",
        origin: "OWN_MENU",
        delivery_type: "DELIVERY",
        status: "CANCELLED",
        payment_method: "CASH",
        payment_status: "PENDING",
        total: 25,
      }),
    ];

    const movements: CashRegisterMovement[] = [
      {
        id: "m1",
        cash_register_id: "cash-1",
        type: "SUPPLY",
        amount: 50,
        reason: "Reforço troco",
        created_by: "admin-1",
        created_at: "2026-11-26T20:00:00.000Z",
      },
      {
        id: "m2",
        cash_register_id: "cash-1",
        type: "WITHDRAWAL",
        amount: 20,
        reason: "Gelo",
        created_by: "admin-1",
        created_at: "2026-11-26T21:00:00.000Z",
      },
    ];

    // Expected cash = 100 (opening) + (40 + 30) cash sales + 50 supply - 20 withdrawal = 200
    // Counted 212 => surplus +12
    const surplus = calculateCashRegisterSummary({
      openingBalance: 100,
      orders,
      movements,
      countedCash: 212,
    });

    expect(surplus.completed_orders_count).toBe(4);
    expect(surplus.gross_revenue).toBe(210);
    expect(surplus.average_ticket).toBe(52.5);
    expect(surplus.total_delivery_fees).toBe(9);
    expect(surplus.total_discounts).toBe(5);
    expect(surplus.channels.own_delivery).toEqual({ count: 2, total: 100 });
    expect(surplus.channels.ifood).toEqual({ count: 1, total: 80 });
    expect(surplus.channels.local).toEqual({ count: 1, total: 30 });
    expect(surplus.cancelled).toEqual({ count: 1, total: 25 });
    expect(surplus.open_tabs).toEqual({ count: 1, total: 45 });
    expect(surplus.drawer.expected_cash).toBe(200);
    expect(surplus.drawer.cash_difference).toBe(12);

    // Counted 195 => shortage -5
    const shortage = calculateCashRegisterSummary({
      openingBalance: 100,
      orders,
      movements,
      countedCash: 195,
    });
    expect(shortage.drawer.cash_difference).toBe(-5);
  });

  it("blocks opening a second cash register while one is already OPEN and closes cleanly", async () => {
    let currentOpen: CashRegister | null = null;
    const movements: CashRegisterMovement[] = [];
    const repo: CashRegisterRepository = {
      async getOpenRegister() {
        return currentOpen;
      },
      async createOpenRegister(input) {
        currentOpen = {
          id: "cash-1",
          status: "OPEN",
          opened_by: input.opened_by,
          opened_at: "2026-11-26T18:00:00.000Z",
          opening_balance: input.opening_balance,
          closed_by: null,
          closed_at: null,
          expected_cash: null,
          counted_cash: null,
          cash_difference: null,
          summary_json: null,
          notes: input.notes,
        };
        return currentOpen;
      },
      async insertMovement(input) {
        const mov: CashRegisterMovement = {
          id: `mov-${movements.length + 1}`,
          ...input,
          created_at: "2026-11-26T19:00:00.000Z",
        };
        movements.push(mov);
        return mov;
      },
      async getRegisterOrders() {
        return [
          makeOrder({
            id: "o1",
            payment_method: "CASH",
            payment_status: "PAID",
            total: 50,
          }),
        ];
      },
      async getRegisterMovements() {
        return movements;
      },
      async closeRegister(_id, payload) {
        const closed: CashRegister = {
          ...currentOpen!,
          status: "CLOSED",
          closed_by: payload.closed_by,
          closed_at: payload.closed_at,
          expected_cash: payload.expected_cash,
          counted_cash: payload.counted_cash,
          cash_difference: payload.cash_difference,
          summary_json: payload.summary_json,
          notes: payload.notes,
        };
        currentOpen = null;
        return closed;
      },
    };

    const firstOpen = await openCashRegisterService(
      { openingBalance: 100, notes: "Turno noite" },
      "admin-1",
      repo
    );
    expect(firstOpen.ok).toBe(true);

    const duplicateOpen = await openCashRegisterService(
      { openingBalance: 50 },
      "admin-2",
      repo
    );
    expect(duplicateOpen.ok).toBe(false);
    if (!duplicateOpen.ok) {
      expect(duplicateOpen.status).toBe(409);
    }

    const closed = await closeCashRegisterService(
      { countedCash: 150 },
      "admin-1",
      repo,
      new Date("2026-11-26T23:59:00.000Z")
    );
    expect(closed.ok).toBe(true);
    if (closed.ok) {
      expect(closed.data.register.status).toBe("CLOSED");
      expect(closed.data.register.expected_cash).toBe(150);
      expect(closed.data.register.cash_difference).toBe(0);
    }
  });

  it("blocks closing cash register (409) when active orders or CONCLUDED + PAY_LATER tabs exist, and allows once all are CONCLUDED+PAID or CANCELLED", async () => {
    let ordersScenario: Order[] = [];

    const openRegister: CashRegister = {
      id: "cash-1",
      status: "OPEN",
      opened_by: "admin-1",
      opened_at: "2026-12-15T12:00:00.000Z",
      opening_balance: 100,
      closed_by: null,
      closed_at: null,
      expected_cash: null,
      counted_cash: null,
      cash_difference: null,
      summary_json: null,
      notes: null,
    };

    let closeCalled = false;
    const repo: CashRegisterRepository = {
      async getOpenRegister() {
        return openRegister;
      },
      async createOpenRegister() {
        throw new Error("unused");
      },
      async insertMovement() {
        throw new Error("unused");
      },
      async getRegisterOrders() {
        return ordersScenario;
      },
      async getBlockingOrders() {
        return ordersScenario;
      },
      async getRegisterMovements() {
        return [];
      },
      async closeRegister(_id, payload) {
        closeCalled = true;
        return {
          ...openRegister,
          status: "CLOSED",
          closed_by: payload.closed_by,
          closed_at: payload.closed_at,
          expected_cash: payload.expected_cash,
          counted_cash: payload.counted_cash,
          cash_difference: payload.cash_difference,
          summary_json: payload.summary_json,
          notes: payload.notes,
        };
      },
    };

    // 1) Active orders (PENDING / PREPARING / DISPATCHED) -> blocked 409
    ordersScenario = [
      makeOrder({
        id: "o-pending",
        display_number: 101,
        status: "PENDING",
        payment_status: "PENDING",
      }),
      makeOrder({
        id: "o-prep",
        display_number: 102,
        status: "PREPARING",
        payment_status: "PAID",
      }),
      makeOrder({
        id: "o-disp",
        display_number: 103,
        status: "DISPATCHED",
        payment_status: "PENDING",
      }),
    ];

    const blockedActive = await closeCashRegisterService(
      { countedCash: 100 },
      "admin-1",
      repo
    );
    expect(blockedActive.ok).toBe(false);
    expect(closeCalled).toBe(false);
    if (!blockedActive.ok) {
      expect(blockedActive.status).toBe(409);
      expect(blockedActive.blockingOrders?.map((b) => b.displayNumber)).toEqual([
        101, 102, 103,
      ]);
    }

    // 2) CONCLUDED kitchen order still PAY_LATER (unpaid tab) -> blocked 409
    ordersScenario = [
      makeOrder({
        id: "o-paid",
        display_number: 104,
        status: "CONCLUDED",
        payment_status: "PAID",
        payment_method: "CASH",
        total: 40,
      }),
      makeOrder({
        id: "o-tab",
        display_number: 105,
        status: "CONCLUDED",
        payment_status: "PAY_LATER",
        payment_method: "PAY_LATER",
        total: 55,
      }),
    ];

    const blockedTab = await closeCashRegisterService(
      { countedCash: 140 },
      "admin-1",
      repo
    );
    expect(blockedTab.ok).toBe(false);
    expect(closeCalled).toBe(false);
    if (!blockedTab.ok) {
      expect(blockedTab.status).toBe(409);
      expect(blockedTab.blockingOrders?.map((b) => b.displayNumber)).toEqual([
        105,
      ]);
    }

    // 3) All orders CONCLUDED + PAID (or iFood CONCLUDED / CANCELLED) -> allowed 200
    ordersScenario = [
      makeOrder({
        id: "o-paid",
        display_number: 104,
        status: "CONCLUDED",
        payment_status: "PAID",
        payment_method: "CASH",
        total: 40,
      }),
      makeOrder({
        id: "o-tab-settled",
        display_number: 105,
        status: "CONCLUDED",
        payment_status: "PAID",
        payment_method: "PIX",
        total: 55,
      }),
      makeOrder({
        id: "o-ifood",
        display_number: 106,
        origin: "IFOOD",
        status: "CONCLUDED",
        payment_status: "PENDING",
        payment_method: "PIX",
        total: 70,
      }),
      makeOrder({
        id: "o-cancelled",
        display_number: 107,
        status: "CANCELLED",
        payment_status: "PAY_LATER",
        payment_method: "PAY_LATER",
        total: 30,
      }),
    ];

    const okClose = await closeCashRegisterService(
      { countedCash: 140 },
      "admin-1",
      repo
    );
    expect(okClose.ok).toBe(true);
    expect(closeCalled).toBe(true);
    if (okClose.ok) {
      expect(okClose.data.register.status).toBe("CLOSED");
      expect(okClose.data.register.expected_cash).toBe(140);
    }
  });

  it("supports arbitrary decimal cents on open/movements/close and enforces withdrawal limit <= available drawer cash", async () => {
    let currentOpen: CashRegister | null = {
      id: "cash-dec-1",
      status: "OPEN",
      opened_by: "admin-1",
      opened_at: "2026-12-15T12:00:00.000Z",
      opening_balance: 50.13,
      closed_by: null,
      closed_at: null,
      expected_cash: null,
      counted_cash: null,
      cash_difference: null,
      summary_json: null,
      notes: null,
    };

    const orders: Order[] = [
      makeOrder({
        id: "o-cash-1",
        payment_method: "CASH",
        payment_status: "PAID",
        total: 30.25,
      }),
      makeOrder({
        id: "o-pix-1",
        payment_method: "PIX",
        payment_status: "PAID",
        total: 100, // PIX must NOT increase drawer cash available for withdrawal
      }),
    ];
    const movements: CashRegisterMovement[] = [];
    let insertCalls = 0;

    const repo: CashRegisterRepository = {
      async getOpenRegister() {
        return currentOpen;
      },
      async createOpenRegister(input) {
        currentOpen = {
          id: "cash-dec-new",
          status: "OPEN",
          opened_by: input.opened_by,
          opened_at: "2026-12-15T12:00:00.000Z",
          opening_balance: input.opening_balance,
          closed_by: null,
          closed_at: null,
          expected_cash: null,
          counted_cash: null,
          cash_difference: null,
          summary_json: null,
          notes: input.notes,
        };
        return currentOpen;
      },
      async insertMovement(input) {
        insertCalls += 1;
        const mov: CashRegisterMovement = {
          id: `mov-${movements.length + 1}`,
          ...input,
          created_at: "2026-12-15T13:00:00.000Z",
        };
        movements.push(mov);
        return mov;
      },
      async getRegisterOrders() {
        return orders;
      },
      async getBlockingOrders() {
        return orders;
      },
      async getRegisterMovements() {
        return movements;
      },
      async closeRegister(_id, payload) {
        return {
          ...currentOpen!,
          status: "CLOSED",
          closed_by: payload.closed_by,
          closed_at: payload.closed_at,
          expected_cash: payload.expected_cash,
          counted_cash: payload.counted_cash,
          cash_difference: payload.cash_difference,
          summary_json: payload.summary_json,
          notes: payload.notes,
        };
      },
    };

    // 1. Add SUPPLY with broken cents: 2.37 -> available cash = 50.13 + 30.25 + 2.37 = 82.75
    const supplyRes = await recordCashMovementService(
      { type: "SUPPLY", amount: 2.37, reason: "Moedas troco" },
      "admin-1",
      repo
    );
    expect(supplyRes.ok).toBe(true);
    if (supplyRes.ok) {
      expect(supplyRes.data.movement.amount).toBe(2.37);
    }

    expect(
      calculateAvailableDrawerCash({
        openingBalance: currentOpen.opening_balance,
        orders,
        movements,
      })
    ).toBe(82.75);

    // 2. Attempt WITHDRAWAL exceeding available cash (82.76 > 82.75) -> blocked 400
    const beforeCalls = insertCalls;
    const overWithdraw = await recordCashMovementService(
      { type: "WITHDRAWAL", amount: 82.76, reason: "Fornecedor" },
      "admin-1",
      repo
    );
    expect(overWithdraw.ok).toBe(false);
    if (!overWithdraw.ok) {
      expect(overWithdraw.status).toBe(400);
      expect(overWithdraw.error).toContain("Valor excede o saldo disponível em caixa");
      expect(overWithdraw.error).toContain("82,75");
    }
    expect(insertCalls).toBe(beforeCalls);

    // 3. Withdraw broken cents 15.99 <= 82.75 -> allowed 201 (remaining = 66.76)
    const validWithdraw = await recordCashMovementService(
      { type: "WITHDRAWAL", amount: 15.99, reason: "Compra de gelo" },
      "admin-1",
      repo
    );
    expect(validWithdraw.ok).toBe(true);
    if (validWithdraw.ok) {
      expect(validWithdraw.data.movement.amount).toBe(15.99);
    }

    // 4. Withdraw exact remaining balance 66.76 -> allowed 201 (remaining = 0.00)
    const exactWithdraw = await recordCashMovementService(
      { type: "WITHDRAWAL", amount: 66.76, reason: "Fechamento parcial" },
      "admin-1",
      repo
    );
    expect(exactWithdraw.ok).toBe(true);

    // 5. Withdraw 0.01 when balance is 0.00 -> blocked 400
    const zeroBalanceWithdraw = await recordCashMovementService(
      { type: "WITHDRAWAL", amount: 0.01, reason: "Qualquer" },
      "admin-1",
      repo
    );
    expect(zeroBalanceWithdraw.ok).toBe(false);
    if (!zeroBalanceWithdraw.ok) {
      expect(zeroBalanceWithdraw.status).toBe(400);
    }

    // 6. Close with broken cents (0.05 counted vs 0.00 expected)
    const closeRes = await closeCashRegisterService(
      { countedCash: 0.05 },
      "admin-1",
      repo
    );
    expect(closeRes.ok).toBe(true);
    if (closeRes.ok) {
      expect(closeRes.data.register.counted_cash).toBe(0.05);
      expect(closeRes.data.register.cash_difference).toBe(0.05);
    }
  });
});

describe("storefront open/closed rule tied to cash register", () => {
  const nowOpen = new Date("2026-11-25T23:00:00.000Z");

  it("marks store as closed when no cash register is OPEN and rejects storefront orders", async () => {
    const statusWithoutCash = isStoreCurrentlyOpen(
      { ...mockStoreSettings, is_open: true, manual_override: "FORCE_OPEN" },
      nowOpen,
      { hasOpenCashRegister: false }
    );
    expect(statusWithoutCash).toEqual({
      isOpen: false,
      reason: "CASH_REGISTER_CLOSED",
    });

    const repo = createMockOrderRepository({
      openCashRegisterId: null,
    });

    const orderAttempt = await createOrderServerSide(
      {
        customerName: "João Cliente",
        customerPhone: "(82) 99911-2233",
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
      repo,
      nowOpen
    );

    expect(orderAttempt.ok).toBe(false);
    if (!orderAttempt.ok) {
      expect(orderAttempt.status).toBe(409);
    }
    expect(repo.insertedOrders).toHaveLength(0);

    // Fail-closed: throwing getCashRegisterStatus also blocks storefront order
    repo.getCashRegisterStatus = async () => {
      throw new Error("DB offline");
    };
    const failClosedOrder = await createOrderServerSide(
      {
        customerName: "João Cliente",
        customerPhone: "(82) 99911-2233",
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
      repo,
      nowOpen
    );
    expect(failClosedOrder.ok).toBe(false);
    if (!failClosedOrder.ok) {
      expect(failClosedOrder.status).toBe(409);
    }
  });

  it("blocks POS/Balcão orders with HTTP 409 when cash register is closed or check fails", async () => {
    const buildPosRepo = (
      getOpenFn: () => Promise<string | null>
    ): PosOrderRepository => ({
      getOpenCashRegisterId: getOpenFn,
      async getProductsWithAddonsByIds(
        ids: string[]
      ): Promise<ProductWithAddons[]> {
        return mockProducts
          .filter((p) => ids.includes(p.id))
          .map((product) => ({
            ...product,
            addon_groups: mockAddonGroups
              .filter((g) => g.product_id === product.id)
              .map((g) => ({
                ...g,
                items: mockAddonItems.filter((i) => i.group_id === g.id),
              })),
          }));
      },
      async getNeighborhoodById(id: string) {
        return mockNeighborhoods.find((n) => n.id === id) ?? null;
      },
      async insertPosOrder() {
        throw new Error("Should not insert when cash register is closed");
      },
      async getOrderPaymentSnapshot() {
        return null;
      },
      async markOrderPaid() {
        throw new Error("unused");
      },
    });

    const closedPosRes = await createPosOrderServerSide(
      {
        deliveryType: "COUNTER",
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
      buildPosRepo(async () => null),
      nowOpen
    );

    expect(closedPosRes.ok).toBe(false);
    if (!closedPosRes.ok) {
      expect(closedPosRes.status).toBe(409);
      expect(closedPosRes.error).toBe("Abra o caixa antes de lançar pedidos.");
    }

    const throwingPosRes = await createPosOrderServerSide(
      {
        deliveryType: "COUNTER",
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
      buildPosRepo(async () => {
        throw new Error("connection timeout");
      }),
      nowOpen
    );
    expect(throwingPosRes.ok).toBe(false);
    if (!throwingPosRes.ok) {
      expect(throwingPosRes.status).toBe(409);
    }
  });
});

describe("GET /api/admin/cash-register", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns HTTP 200 with openCashRegister: null and history when no cash register is open", async () => {
    mockRequireAdminApi.mockResolvedValue({
      ok: true,
      user: { id: "admin-1" },
    });
    mockGetOpenRegister.mockResolvedValue(null);
    mockListRecentClosed.mockResolvedValue([]);
    mockGetProfileNamesMap.mockResolvedValue({});

    const res = await getCashRegisterRoute();
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      openCashRegister: CashRegister | null;
      openRegister: CashRegister | null;
      history: CashRegister[];
    };
    expect(body.openCashRegister).toBeNull();
    expect(body.openRegister).toBeNull();
    expect(body.history).toEqual([]);
  });

  it("blocks unauthorized access when requireAdminApi denies", async () => {
    mockRequireAdminApi.mockResolvedValue({
      ok: false,
      response: NextResponse.json({ error: "Não autorizado" }, { status: 401 }),
    });

    const res = await getCashRegisterRoute();
    expect(res.status).toBe(401);
  });
});

describe("sales dashboard aggregation", () => {
  it("excludes cancelled orders, resolves Maceio day boundaries, aggregates channels, and computes Top 10 products", () => {
    // 2026-11-26 22:00 Maceio (UTC-3) = 2026-11-27 01:00 UTC (must belong to 2026-11-26!)
    const nowLateMaceio = new Date("2026-11-27T01:00:00.000Z");
    const range = resolveDashboardDateRange("today", null, null, nowLateMaceio);
    expect(range.startDate).toBe("2026-11-26");
    expect(range.endDate).toBe("2026-11-26");
    expect(range.dayKeys).toEqual(["2026-11-26"]);

    const orders: Order[] = [
      makeOrder({
        id: "d1",
        origin: "COUNTER",
        delivery_type: "DELIVERY",
        payment_method: "PIX",
        total: 100,
        delivery_fee: 6,
        created_at: "2026-11-27T01:00:00.000Z", // Maceio 2026-11-26 22:00
      }),
      makeOrder({
        id: "d2",
        origin: "IFOOD",
        delivery_type: "DELIVERY",
        payment_method: "CARD_ON_DELIVERY",
        total: 60,
        created_at: "2026-11-26T22:00:00.000Z", // Maceio 2026-11-26 19:00
      }),
      makeOrder({
        id: "d3",
        origin: "OWN_MENU",
        delivery_type: "DELIVERY",
        status: "CANCELLED",
        payment_method: "PIX",
        total: 200,
        created_at: "2026-11-26T23:00:00.000Z",
      }),
    ];

    const items: Pick<
      OrderItem,
      "order_id" | "product_name" | "quantity" | "unit_price"
    >[] = [
      { order_id: "d1", product_name: "Smash Duplo", quantity: 3, unit_price: 30 },
      { order_id: "d2", product_name: "Combo Casal", quantity: 1, unit_price: 60 },
      { order_id: "d3", product_name: "Cancelado Burger", quantity: 10, unit_price: 20 },
    ];

    const dashboard = aggregateSalesDashboard({ range, orders, items });
    expect(dashboard.kpis.totalRevenue).toBe(160);
    expect(dashboard.kpis.completedOrdersCount).toBe(2);
    expect(dashboard.kpis.averageTicket).toBe(80);
    expect(dashboard.kpis.cancelledCount).toBe(1);
    expect(dashboard.kpis.cancelledTotal).toBe(200);
    expect(dashboard.channels.own_delivery).toEqual({ count: 1, total: 100 });
    expect(dashboard.channels.ifood).toEqual({ count: 1, total: 60 });
    expect(dashboard.topProducts.map((p) => p.productName)).toEqual([
      "Smash Duplo",
      "Combo Casal",
    ]);
    expect(dashboard.dailySeries[0]).toEqual({
      dateKey: "2026-11-26",
      label: "26/11",
      ordersCount: 2,
      revenue: 160,
    });
  });
});
