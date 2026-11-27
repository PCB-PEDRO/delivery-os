import { describe, expect, it } from "vitest";
import {
  detectNewOrders,
  findOverduePendingOrders,
  getRealtimeBadgeMeta,
  isOrderPendingOverdue,
  mapSupabaseChannelStatus,
} from "@/lib/domain/kds-realtime";
import {
  buildReceiptUrl,
  getAutoPrintReceiptTypeForTransition,
  parseReceiptType,
} from "@/lib/domain/receipt";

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

    const nextPoll = detectNewOrders(withNew.nextSeenIds, [
      { id: "ord-4", status: "PREPARING", origin: "COUNTER" },
      { id: "ord-3", status: "PENDING", origin: "OWN_MENU" },
      { id: "ord-1", status: "PREPARING", origin: "OWN_MENU" },
    ]);
    expect(nextPoll.newlyArrivedPending).toHaveLength(0);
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
    expect(getAutoPrintReceiptTypeForTransition("PREPARING", "DELIVERY")).toBe(
      "kitchen"
    );
    expect(getAutoPrintReceiptTypeForTransition("PREPARING", "TABLE")).toBe(
      "kitchen"
    );
    expect(getAutoPrintReceiptTypeForTransition("DISPATCHED", "DELIVERY")).toBe(
      "delivery"
    );
    // Delivery receipt is already printed at DISPATCHED, so CONCLUDED skips duplicate
    expect(getAutoPrintReceiptTypeForTransition("CONCLUDED", "DELIVERY")).toBeNull();
    // Local/pickup orders go PREPARING -> CONCLUDED, so print customer receipt on CONCLUDED
    expect(getAutoPrintReceiptTypeForTransition("CONCLUDED", "COUNTER")).toBe(
      "delivery"
    );
    expect(getAutoPrintReceiptTypeForTransition("CONCLUDED", "TABLE")).toBe(
      "delivery"
    );
    expect(getAutoPrintReceiptTypeForTransition("CANCELLED", "DELIVERY")).toBeNull();

    expect(buildReceiptUrl("abc-123", "kitchen", true)).toBe(
      "/admin/pedidos/abc-123/cupom?type=kitchen&autoprint=1"
    );
    expect(buildReceiptUrl("abc-123", "delivery", false)).toBe(
      "/admin/pedidos/abc-123/cupom?type=delivery"
    );
  });
});
