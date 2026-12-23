import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  detectNewOrders,
  detectWaiterReadyAlerts,
  findOverduePendingOrders,
  getRealtimeBadgeMeta,
  isOrderPendingOverdue,
  mapSupabaseChannelStatus,
  selectOrdersEligibleForAutoAccept,
  type WaiterReadyTrackerState,
} from "@/lib/domain/kds-realtime";
import {
  formatOrderOrigin,
  formatOrderType,
} from "@/lib/domain/order-status";
import {
  buildReceiptUrl,
  formatReceiptPaymentMethod,
  getAutoPrintReceiptTypeForTransition,
  getAutoPrintReceiptTypesForTransition,
  parseReceiptItemIds,
  parseReceiptType,
} from "@/lib/domain/receipt";
import { DEFAULT_STORE_SETTINGS } from "@/lib/domain/store-settings";
import type { Order } from "@/types/database";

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

import { ThermalReceipt } from "@/components/admin/thermal-receipt";

describe("kds-realtime helpers", () => {
  it("maps Supabase channel statuses to KDS connection state and badge labels", () => {
    expect(mapSupabaseChannelStatus("SUBSCRIBED")).toBe("SUBSCRIBED");
    expect(mapSupabaseChannelStatus("TIMED_OUT")).toBe("RECONNECTING");
    expect(mapSupabaseChannelStatus("CHANNEL_ERROR")).toBe("RECONNECTING");
    expect(mapSupabaseChannelStatus("CLOSED")).toBe("RECONNECTING");
    expect(mapSupabaseChannelStatus("JOINING")).toBe("CONNECTING");

    expect(getRealtimeBadgeMeta("SUBSCRIBED")).toEqual({
      label: "Ao vivo",
      tone: "live",
    });
    expect(getRealtimeBadgeMeta("RECONNECTING")).toEqual({
      label: "Reconectando...",
      tone: "reconnecting",
    });
    expect(getRealtimeBadgeMeta("CONNECTING")).toEqual({
      label: "Conectando...",
      tone: "connecting",
    });
  });

  it("alerts only once for genuinely new PENDING orders and suppresses duplicates on polling", () => {
    const initial = detectNewOrders(null, [
      { id: "ord-1", status: "PENDING", origin: "OWN_MENU" },
      { id: "ord-2", status: "PREPARING", origin: "COUNTER" },
    ]);
    expect(initial.isInitialLoad).toBe(true);
    expect(initial.newlyArrivedPending).toHaveLength(0);
    expect(initial.nextSeenIds.has("ord-1")).toBe(true);
    expect(initial.nextSeenIds.has("ord-2")).toBe(true);

    const samePoll = detectNewOrders(initial.nextSeenIds, [
      { id: "ord-1", status: "PENDING", origin: "OWN_MENU" },
      { id: "ord-2", status: "PREPARING", origin: "COUNTER" },
    ]);
    expect(samePoll.isInitialLoad).toBe(false);
    expect(samePoll.newlyArrivedPending).toHaveLength(0);

    const withNew = detectNewOrders(samePoll.nextSeenIds, [
      { id: "ord-4", status: "PREPARING", origin: "COUNTER" },
      { id: "ord-3", status: "PENDING", origin: "OWN_MENU" },
      { id: "ord-1", status: "PENDING", origin: "OWN_MENU" },
    ]);
    expect(withNew.newlyArrivedPending.map((o) => o.id)).toEqual(["ord-3"]);
    expect(withNew.newlyArrivedPreparing.map((o) => o.id)).toEqual(["ord-4"]);

    const nextPoll = detectNewOrders(withNew.nextSeenIds, [
      { id: "ord-4", status: "PREPARING", origin: "COUNTER" },
      { id: "ord-3", status: "PENDING", origin: "OWN_MENU" },
      { id: "ord-1", status: "PREPARING", origin: "OWN_MENU" },
    ]);
    expect(nextPoll.newlyArrivedPending).toHaveLength(0);
    expect(nextPoll.newlyArrivedPreparing).toHaveLength(0);
  });

  it("detects local/pickup orders transitioning to CONCLUDED or recently finalized within 5m for waiter alerts", () => {
    const nowMs = new Date("2026-11-27T15:00:00.000Z").getTime();

    const oldConcluded = {
      id: "ord-old",
      status: "CONCLUDED" as const,
      delivery_type: "COUNTER" as const,
      delivered_at: "2026-11-27T14:40:00.000Z", // 20m ago -> should NOT alert
      created_at: "2026-11-27T14:30:00.000Z",
    };
    const recentConcluded = {
      id: "ord-recent",
      status: "CONCLUDED" as const,
      delivery_type: "COUNTER" as const,
      delivered_at: "2026-11-27T14:58:00.000Z", // 2m ago -> alerts once
      created_at: "2026-11-27T14:50:00.000Z",
    };
    const preparingLocal = {
      id: "ord-prep",
      status: "PREPARING" as const,
      delivery_type: "COUNTER" as const,
      delivered_at: null,
      created_at: "2026-11-27T14:55:00.000Z",
    };
    const deliveryPrep = {
      id: "ord-deliv",
      status: "PREPARING" as const,
      delivery_type: "DELIVERY" as const,
      delivered_at: null,
      created_at: "2026-11-27T14:55:00.000Z",
    };

    const step1 = detectWaiterReadyAlerts(
      null,
      [oldConcluded, recentConcluded, preparingLocal, deliveryPrep],
      nowMs
    );
    expect(step1.newlyAlertedOrders.map((a) => a.order.id)).toEqual([
      "ord-recent",
    ]);

    const tracker1: WaiterReadyTrackerState = {
      statusById: step1.nextStatusById,
      alertedKeys: step1.nextAlertedKeys,
    };

    // Kitchen clicks "Pronto" -> PREPARING transitions directly to CONCLUDED
    // Delivery also concludes -> must NOT trigger waiter ready alert
    const step2 = detectWaiterReadyAlerts(
      tracker1,
      [
        oldConcluded,
        recentConcluded,
        {
          ...preparingLocal,
          status: "CONCLUDED" as const,
          delivered_at: "2026-11-27T15:00:05.000Z",
        },
        {
          ...deliveryPrep,
          status: "CONCLUDED" as const,
          delivered_at: "2026-11-27T15:00:05.000Z",
        },
      ],
      nowMs + 5000
    );
    expect(step2.newlyAlertedOrders.map((a) => a.order.id)).toEqual([
      "ord-prep",
    ]);

    // Subsequent poll must not duplicate alert
    const step3 = detectWaiterReadyAlerts(
      { statusById: step2.nextStatusById, alertedKeys: step2.nextAlertedKeys },
      [
        oldConcluded,
        recentConcluded,
        {
          ...preparingLocal,
          status: "CONCLUDED" as const,
          delivered_at: "2026-11-27T15:00:05.000Z",
        },
      ],
      nowMs + 15000
    );
    expect(step3.newlyAlertedOrders).toHaveLength(0);
  });

  it("flags only PENDING orders >= 5 minutes old for urgent escalation", () => {
    const nowMs = new Date("2026-11-26T23:05:00.000Z").getTime();

    const underFive = {
      id: "ord-under",
      status: "PENDING" as const,
      created_at: "2026-11-26T23:00:01.000Z", // 4m59s ago
    };
    const exactFive = {
      id: "ord-exact",
      status: "PENDING" as const,
      created_at: "2026-11-26T23:00:00.000Z", // 5m00s ago
    };
    const alreadyPreparing = {
      id: "ord-prep",
      status: "PREPARING" as const,
      created_at: "2026-11-26T22:50:00.000Z", // 15m ago, already accepted
    };

    expect(isOrderPendingOverdue(underFive, nowMs)).toBe(false);
    expect(isOrderPendingOverdue(exactFive, nowMs)).toBe(true);
    expect(isOrderPendingOverdue(alreadyPreparing, nowMs)).toBe(false);

    const overdue = findOverduePendingOrders(
      [underFive, exactFive, alreadyPreparing],
      nowMs
    );
    expect(overdue.map((o) => o.id)).toEqual(["ord-exact"]);
  });
});

describe("2-stage thermal receipt helpers", () => {
  it("parses receipt type safely defaulting to delivery", () => {
    expect(parseReceiptType("kitchen")).toBe("kitchen");
    expect(parseReceiptType("delivery")).toBe("delivery");
    expect(parseReceiptType(undefined)).toBe("delivery");
    expect(parseReceiptType("invalid")).toBe("delivery");
  });

  it("selects the right auto-print receipt stage per KDS transition", () => {
    // Accepting (PREPARING) prints BOTH kitchen and customer/delivery receipts in sequence
    expect(getAutoPrintReceiptTypesForTransition("PREPARING", "DELIVERY")).toEqual([
      "kitchen",
      "delivery",
    ]);
    expect(getAutoPrintReceiptTypesForTransition("PREPARING", "TABLE")).toEqual([
      "kitchen",
      "delivery",
    ]);
    expect(getAutoPrintReceiptTypeForTransition("PREPARING", "DELIVERY")).toBe(
      "kitchen"
    );

    // Dispatching (DISPATCHED), READY, CONCLUDED and CANCELLED never auto-print
    expect(getAutoPrintReceiptTypesForTransition("DISPATCHED", "DELIVERY")).toEqual([]);
    expect(getAutoPrintReceiptTypeForTransition("DISPATCHED", "DELIVERY")).toBeNull();
    expect(getAutoPrintReceiptTypesForTransition("CONCLUDED", "DELIVERY")).toEqual([]);
    expect(getAutoPrintReceiptTypesForTransition("CONCLUDED", "COUNTER")).toEqual([]);
    expect(getAutoPrintReceiptTypesForTransition("CONCLUDED", "TABLE")).toEqual([]);
    expect(getAutoPrintReceiptTypesForTransition("READY", "COUNTER")).toEqual([]);
    expect(getAutoPrintReceiptTypesForTransition("CANCELLED", "DELIVERY")).toEqual([]);

    expect(buildReceiptUrl("abc-123", "kitchen", true)).toBe(
      "/admin/pedidos/abc-123/cupom?type=kitchen&autoprint=1"
    );
    expect(
      buildReceiptUrl("abc-123", "kitchen", true, ["item-1", "item-2"])
    ).toBe(
      "/admin/pedidos/abc-123/cupom?type=kitchen&autoprint=1&itemIds=item-1%2Citem-2"
    );
    expect(
      buildReceiptUrl("abc-123", "kitchen", false, ["item-1"], "edit")
    ).toBe(
      "/admin/pedidos/abc-123/cupom?type=kitchen&itemIds=item-1&mode=edit"
    );
    expect(parseReceiptItemIds("item-1, item-2 , ")).toEqual([
      "item-1",
      "item-2",
    ]);
    expect(buildReceiptUrl("abc-123", "delivery", false)).toBe(
      "/admin/pedidos/abc-123/cupom?type=delivery"
    );
  });

  it("selects newly arrived PENDING orders for auto-accept while blocking initial load and duplicates", () => {
    const siteOrder = { id: "o-site", status: "PENDING" as const, origin: "OWN_MENU" as const };
    const ifoodOrder = { id: "o-ifood", status: "PENDING" as const, origin: "IFOOD" as const };
    const food99Order = { id: "o-99", status: "PENDING" as const, origin: "99FOOD" as const };
    const preparingOrder = { id: "o-prep", status: "PREPARING" as const, origin: "OWN_MENU" as const };

    expect(
      selectOrdersEligibleForAutoAccept({
        enabled: false,
        isInitialLoad: false,
        newlyArrivedPending: [siteOrder, ifoodOrder],
        inFlightOrderIds: new Set(),
      })
    ).toEqual([]);

    expect(
      selectOrdersEligibleForAutoAccept({
        enabled: true,
        isInitialLoad: true,
        newlyArrivedPending: [siteOrder, ifoodOrder],
        inFlightOrderIds: new Set(),
      })
    ).toEqual([]);

    expect(
      selectOrdersEligibleForAutoAccept({
        enabled: true,
        isInitialLoad: false,
        newlyArrivedPending: [siteOrder, ifoodOrder, food99Order, preparingOrder, siteOrder],
        inFlightOrderIds: new Set(["o-ifood"]),
      }).map((o) => o.id)
    ).toEqual(["o-site", "o-99"]);
  });

  it("renders clean payment method label without (PAGO)/(Pago) suffix on thermal receipt while preserving cash change", () => {
    expect(formatReceiptPaymentMethod("PIX")).toBe("PIX");
    expect(formatReceiptPaymentMethod("CARD_ON_DELIVERY")).toBe("Cartão");
    expect(formatReceiptPaymentMethod("CASH")).toBe("Dinheiro");
    expect(formatReceiptPaymentMethod("PAY_LATER")).toBe(
      "Comanda Aberta (Pagar ao final)"
    );

    const baseOrder: Order = {
      id: "ord-receipt-1",
      display_number: 501,
      origin: "OWN_MENU",
      external_id: null,
      status: "PREPARING",
      customer_name: "Maria Silva",
      customer_phone: "82999990000",
      delivery_type: "DELIVERY",
      address_json: {
        street: "Rua Teste",
        number: "100",
        neighborhood_name: "Centro",
      },
      neighborhood_id: null,
      coupon_code: null,
      discount_amount: 0,
      subtotal: 40,
      delivery_fee: 6,
      total: 46,
      payment_method: "PIX",
      payment_status: "PAID",
      change_for: null,
      courier_id: null,
      courier_fee: 5,
      created_at: "2026-12-22T20:00:00.000Z",
      delivered_at: null,
    };

    const pixHtml = renderToStaticMarkup(
      React.createElement(ThermalReceipt, {
        order: baseOrder,
        items: [],
        settings: DEFAULT_STORE_SETTINGS,
        autoPrint: false,
        receiptType: "delivery",
      })
    );
    expect(pixHtml).toContain("PIX");
    expect(pixHtml).not.toMatch(/\(pago\)/i);

    const cashHtml = renderToStaticMarkup(
      React.createElement(ThermalReceipt, {
        order: {
          ...baseOrder,
          payment_method: "CASH",
          payment_status: "PAID",
          change_for: 100,
        },
        items: [],
        settings: DEFAULT_STORE_SETTINGS,
        autoPrint: false,
        receiptType: "delivery",
      })
    );
    expect(cashHtml).toContain("Dinheiro");
    expect(cashHtml).toContain("Troco para:");
    expect(cashHtml).toContain("100,00");
    expect(cashHtml).not.toMatch(/\(pago\)/i);
  });

  it("displays COUNTER as Mesa across domain helpers and thermal receipt without redundancy", () => {
    expect(formatOrderType("COUNTER")).toBe("Mesa");
    expect(formatOrderType("COUNTER", "05")).toBe("Mesa 05");
    expect(formatOrderType("COUNTER", "Mesa 05")).toBe("Mesa 05");
    expect(formatOrderType("PICKUP")).toBe("Retirada");
    expect(formatOrderType("DELIVERY")).toBe("Delivery");

    expect(formatOrderOrigin("COUNTER")).toBe("Mesa");
    expect(formatOrderOrigin("OWN_MENU")).toBe("Próprio");
    expect(formatOrderOrigin("IFOOD")).toBe("iFood");
    expect(formatOrderOrigin("99FOOD")).toBe("99Food");

    const counterOrder: Order = {
      id: "ord-counter-1",
      display_number: 601,
      origin: "COUNTER",
      external_id: null,
      status: "PREPARING",
      customer_name: "Cliente Mesa",
      customer_phone: "",
      delivery_type: "COUNTER",
      table_number: null,
      address_json: null,
      neighborhood_id: null,
      coupon_code: null,
      discount_amount: 0,
      subtotal: 32,
      delivery_fee: 0,
      total: 32,
      payment_method: "PIX",
      payment_status: "PAID",
      change_for: null,
      courier_id: null,
      courier_fee: 0,
      created_at: "2026-12-22T20:00:00.000Z",
      delivered_at: null,
    };

    const deliveryHtml = renderToStaticMarkup(
      React.createElement(ThermalReceipt, {
        order: counterOrder,
        items: [],
        settings: DEFAULT_STORE_SETTINGS,
        autoPrint: false,
        receiptType: "delivery",
      })
    );
    expect(deliveryHtml).toContain("*** PEDIDO MESA ***");
    expect(deliveryHtml).toContain("TIPO: MESA");
    expect(deliveryHtml).not.toContain("MESA • MESA");
    expect(deliveryHtml).not.toMatch(/balc[aã]o/i);

    const kitchenHtml = renderToStaticMarkup(
      React.createElement(ThermalReceipt, {
        order: counterOrder,
        items: [],
        settings: DEFAULT_STORE_SETTINGS,
        autoPrint: false,
        receiptType: "kitchen",
      })
    );
    expect(kitchenHtml).toContain("MESA");
    expect(kitchenHtml).not.toContain("MESA • MESA");
    expect(kitchenHtml).not.toMatch(/balc[aã]o/i);

    const namedTableOrder: Order = {
      ...counterOrder,
      table_number: "Mesa 05",
    };
    const namedDeliveryHtml = renderToStaticMarkup(
      React.createElement(ThermalReceipt, {
        order: namedTableOrder,
        items: [],
        settings: DEFAULT_STORE_SETTINGS,
        autoPrint: false,
        receiptType: "delivery",
      })
    );
    expect(namedDeliveryHtml).toContain("*** MESA 05 ***");
    expect(namedDeliveryHtml).toContain("TIPO: MESA 05");
    expect(namedDeliveryHtml).not.toMatch(/MESA\s*-\s*Mesa\s*05/i);
    expect(namedDeliveryHtml).not.toMatch(/MESA\s+MESA\s+05/i);
    expect(namedDeliveryHtml).not.toMatch(/balc[aã]o/i);

    const namedKitchenHtml = renderToStaticMarkup(
      React.createElement(ThermalReceipt, {
        order: namedTableOrder,
        items: [],
        settings: DEFAULT_STORE_SETTINGS,
        autoPrint: false,
        receiptType: "kitchen",
      })
    );
    expect(namedKitchenHtml).toContain("MESA 05");
    expect(namedKitchenHtml).not.toMatch(/MESA\s*-\s*Mesa\s*05/i);
    expect(namedKitchenHtml).not.toMatch(/MESA\s+MESA\s+05/i);
    expect(namedKitchenHtml).not.toMatch(/balc[aã]o/i);

    // Internal contract stays COUNTER
    expect(counterOrder.origin).toBe("COUNTER");
    expect(counterOrder.delivery_type).toBe("COUNTER");
    expect(namedTableOrder.origin).toBe("COUNTER");
    expect(namedTableOrder.delivery_type).toBe("COUNTER");
  });
});
