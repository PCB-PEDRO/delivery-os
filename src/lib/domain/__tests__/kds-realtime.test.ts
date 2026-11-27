import { describe, expect, it } from "vitest";
import {
  detectNewOrders,
  getRealtimeBadgeMeta,
  mapSupabaseChannelStatus,
} from "@/lib/domain/kds-realtime";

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
    // 1. Initial load never triggers sound alert
    const initial = detectNewOrders(null, [
      { id: "ord-1", status: "PENDING", origin: "OWN_MENU" },
      { id: "ord-2", status: "PREPARING", origin: "COUNTER" },
    ]);
    expect(initial.isInitialLoad).toBe(true);
    expect(initial.newlyArrivedPending).toHaveLength(0);
    expect(initial.nextSeenIds.has("ord-1")).toBe(true);
    expect(initial.nextSeenIds.has("ord-2")).toBe(true);

    // 2. Repeated 10s poll with the same orders triggers zero sound alerts
    const samePoll = detectNewOrders(initial.nextSeenIds, [
      { id: "ord-1", status: "PENDING", origin: "OWN_MENU" },
      { id: "ord-2", status: "PREPARING", origin: "COUNTER" },
    ]);
    expect(samePoll.isInitialLoad).toBe(false);
    expect(samePoll.newlyArrivedPending).toHaveLength(0);

    // 3. New PENDING order from storefront triggers alert once, new COUNTER PREPARING order does not trigger pending alarm
    const withNew = detectNewOrders(samePoll.nextSeenIds, [
      { id: "ord-4", status: "PREPARING", origin: "COUNTER" },
      { id: "ord-3", status: "PENDING", origin: "OWN_MENU" },
      { id: "ord-1", status: "PENDING", origin: "OWN_MENU" },
    ]);
    expect(withNew.newlyArrivedPending.map((o) => o.id)).toEqual(["ord-3"]);
    expect(withNew.nextSeenIds.has("ord-3")).toBe(true);
    expect(withNew.nextSeenIds.has("ord-4")).toBe(true);

    // 4. Subsequent poll with ord-3 still PENDING does not re-trigger chime
    const nextPoll = detectNewOrders(withNew.nextSeenIds, [
      { id: "ord-4", status: "PREPARING", origin: "COUNTER" },
      { id: "ord-3", status: "PENDING", origin: "OWN_MENU" },
      { id: "ord-1", status: "PREPARING", origin: "OWN_MENU" },
    ]);
    expect(nextPoll.newlyArrivedPending).toHaveLength(0);
  });
});
