import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkCourierAccess, isCourierProfile } from "@/lib/auth/courier-guard";
import {
  buildCourierStatusUpdatePayload,
  calculateCourierEarnings,
  calculateDistanceMeters,
  canCourierTransitionOrder,
  courierLocationSchema,
  getMaceioPeriodRange,
  shouldSendLocationUpdate,
} from "@/lib/domain/courier";

const mockRequireCourierApi = vi.fn();
const mockFetchOrder = vi.fn();
const mockUpdateOrder = vi.fn();

vi.mock("@/lib/auth/server-courier", () => ({
  requireCourierApi: () => mockRequireCourierApi(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => mockFetchOrder(),
        }),
      }),
      update: (payload: Record<string, unknown>) => ({
        eq: () => ({
          eq: () => ({
            select: () => ({
              single: () => mockUpdateOrder(payload),
            }),
          }),
        }),
      }),
    }),
  }),
}));

vi.mock("@/lib/ifood/sync", () => ({
  syncStatusToIfood: vi.fn().mockResolvedValue(null),
}));

import { PATCH as patchCourierOrderRoute } from "@/app/api/courier/orders/[id]/route";

describe("courier authorization guards", () => {
  it("blocks unauthenticated and inactive profiles", () => {
    expect(checkCourierAccess(null, null)).toEqual({
      allowed: false,
      reason: "UNAUTHENTICATED",
    });

    expect(
      checkCourierAccess("c-1", { role: "COURIER", active: false })
    ).toEqual({
      allowed: false,
      reason: "FORBIDDEN",
    });

    expect(isCourierProfile(null)).toBe(false);
  });

  it("allows active COURIER and active ADMIN profiles", () => {
    expect(
      checkCourierAccess("c-1", { role: "COURIER", active: true })
    ).toEqual({ allowed: true, reason: "OK" });

    expect(
      checkCourierAccess("a-1", { role: "ADMIN", active: true })
    ).toEqual({ allowed: true, reason: "OK" });
  });
});

describe("courier order status transitions", () => {
  it("allows PREPARING -> DISPATCHED and DISPATCHED -> CONCLUDED only for assigned courier", () => {
    expect(
      canCourierTransitionOrder({
        orderCourierId: "courier-1",
        actingUserId: "courier-1",
        currentStatus: "PREPARING",
        nextStatus: "DISPATCHED",
      })
    ).toEqual({ allowed: true, httpStatus: 200 });

    expect(
      canCourierTransitionOrder({
        orderCourierId: "courier-1",
        actingUserId: "courier-1",
        currentStatus: "DISPATCHED",
        nextStatus: "CONCLUDED",
      })
    ).toEqual({ allowed: true, httpStatus: 200 });
  });

  it("blocks updating another courier's order or unassigned orders", () => {
    const otherRes = canCourierTransitionOrder({
      orderCourierId: "courier-2",
      actingUserId: "courier-1",
      currentStatus: "PREPARING",
      nextStatus: "DISPATCHED",
    });
    expect(otherRes.allowed).toBe(false);
    expect(otherRes.httpStatus).toBe(403);

    const unassignedRes = canCourierTransitionOrder({
      orderCourierId: null,
      actingUserId: "courier-1",
      currentStatus: "PREPARING",
      nextStatus: "DISPATCHED",
    });
    expect(unassignedRes.allowed).toBe(false);
    expect(unassignedRes.httpStatus).toBe(403);
  });

  it("blocks cancelling or invalid jumps like PREPARING -> CONCLUDED", () => {
    const cancelRes = canCourierTransitionOrder({
      orderCourierId: "courier-1",
      actingUserId: "courier-1",
      currentStatus: "DISPATCHED",
      nextStatus: "CANCELLED",
    });
    expect(cancelRes.allowed).toBe(false);
    expect(cancelRes.httpStatus).toBe(400);

    const skipRes = canCourierTransitionOrder({
      orderCourierId: "courier-1",
      actingUserId: "courier-1",
      currentStatus: "PREPARING",
      nextStatus: "CONCLUDED",
    });
    expect(skipRes.allowed).toBe(false);
    expect(skipRes.httpStatus).toBe(400);
  });
});

describe("GPS coordinate validation & throttling", () => {
  it("validates latitude/longitude bounds via Zod", () => {
    expect(
      courierLocationSchema.safeParse({ lat: -9.6658, lng: -35.735 }).success
    ).toBe(true);

    expect(
      courierLocationSchema.safeParse({ lat: 95, lng: -35.735 }).success
    ).toBe(false);

    expect(
      courierLocationSchema.safeParse({ lat: -9.66, lng: 200 }).success
    ).toBe(false);
  });

  it("throttles frequent GPS updates unless interval or distance threshold exceeded", () => {
    const first = { lat: -9.6658, lng: -35.735, timestampMs: 10000 };
    expect(shouldSendLocationUpdate(null, first)).toBe(true);

    // 3s later at same spot -> blocked by minFloorMs
    expect(
      shouldSendLocationUpdate(first, {
        lat: -9.6658,
        lng: -35.735,
        timestampMs: 13000,
      })
    ).toBe(false);

    // 7s later only 5m away -> blocked (< 15s and < 25m)
    expect(
      shouldSendLocationUpdate(first, {
        lat: -9.66582,
        lng: -35.73502,
        timestampMs: 17000,
      })
    ).toBe(false);

    // 16s later at same spot -> allowed (>= 15s)
    expect(
      shouldSendLocationUpdate(first, {
        lat: -9.6658,
        lng: -35.735,
        timestampMs: 26000,
      })
    ).toBe(true);

    // 7s later moved ~110m -> allowed (>= 25m)
    expect(calculateDistanceMeters(-9.6658, -35.735, -9.6648, -35.735)).toBeGreaterThan(
      90
    );
    expect(
      shouldSendLocationUpdate(first, {
        lat: -9.6648,
        lng: -35.735,
        timestampMs: 17000,
      })
    ).toBe(true);
  });
});

describe("courier earnings calculation (America/Maceio)", () => {
  // Reference: Thursday 2026-11-26 20:00 Maceio = 2026-11-26T23:00:00.000Z
  const now = new Date("2026-11-26T23:00:00.000Z");

  const sampleOrders = [
    {
      id: "o1",
      display_number: 101,
      courier_id: "c1",
      status: "CONCLUDED" as const,
      courier_fee: 5.5,
      customer_name: "Maria",
      address_json: {
        street: "Rua A",
        number: "10",
        neighborhood_name: "Ponta Verde",
      },
      // Today Maceio (26/11 19:00)
      delivered_at: "2026-11-26T22:00:00.000Z",
      created_at: "2026-11-26T21:30:00.000Z",
    },
    {
      id: "o2",
      display_number: 102,
      courier_id: "c1",
      status: "CONCLUDED" as const,
      courier_fee: 7.0,
      customer_name: "João",
      address_json: {
        street: "Rua B",
        number: "20",
        neighborhood_name: "Jatiúca",
      },
      // Still 26/11 in Maceio (23:30 Maceio = 27/11 02:30 UTC)
      delivered_at: "2026-11-27T02:30:00.000Z",
      created_at: "2026-11-27T02:00:00.000Z",
    },
    {
      id: "o3",
      display_number: 103,
      courier_id: "c1",
      status: "CONCLUDED" as const,
      courier_fee: 8.0,
      customer_name: "Pedro",
      address_json: {
        street: "Rua C",
        number: "30",
        neighborhood_name: "Farol",
      },
      // Tuesday 2026-11-24 19:00 Maceio (same week, not today)
      delivered_at: "2026-11-24T22:00:00.000Z",
      created_at: "2026-11-24T21:30:00.000Z",
    },
    {
      id: "o4",
      display_number: 104,
      courier_id: "c1",
      status: "CONCLUDED" as const,
      courier_fee: 10.0,
      customer_name: "Ana",
      address_json: {
        street: "Rua D",
        number: "40",
        neighborhood_name: "Mangabeiras",
      },
      // Earlier in November (not this week, same month)
      delivered_at: "2026-11-05T22:00:00.000Z",
      created_at: "2026-11-05T21:30:00.000Z",
    },
    {
      id: "o5",
      display_number: 105,
      courier_id: "c1",
      status: "DISPATCHED" as const,
      courier_fee: 99.0,
      customer_name: "Ignorar",
      address_json: null,
      delivered_at: null,
      created_at: "2026-11-26T22:00:00.000Z",
    },
    {
      id: "o6",
      display_number: 106,
      courier_id: "other-courier",
      status: "CONCLUDED" as const,
      courier_fee: 50.0,
      customer_name: "Outro",
      address_json: null,
      delivered_at: "2026-11-26T22:00:00.000Z",
      created_at: "2026-11-26T21:30:00.000Z",
    },
  ];

  it("computes Maceio period ranges cleanly", () => {
    const today = getMaceioPeriodRange("today", now);
    expect(today.startIso).toBe("2026-11-26T03:00:00.000Z");

    const week = getMaceioPeriodRange("week", now);
    // Monday 2026-11-23 00:00 Maceio = 03:00 UTC
    expect(week.startIso).toBe("2026-11-23T03:00:00.000Z");

    const month = getMaceioPeriodRange("month", now);
    expect(month.startIso).toBe("2026-11-01T03:00:00.000Z");
  });

  it("sums courier_fee for today, week, and month excluding non-concluded and other couriers", () => {
    const today = calculateCourierEarnings(sampleOrders, "c1", "today", now);
    expect(today.completedCount).toBe(2);
    expect(today.totalEarnings).toBe(12.5);

    const week = calculateCourierEarnings(sampleOrders, "c1", "week", now);
    expect(week.completedCount).toBe(3);
    expect(week.totalEarnings).toBe(20.5);

    const month = calculateCourierEarnings(sampleOrders, "c1", "month", now);
    expect(month.completedCount).toBe(4);
    expect(month.totalEarnings).toBe(30.5);
  });
});

describe("courier delivery confirmation payload & API protection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("marks PENDING payment_status as PAID when courier confirms delivery", () => {
    const fixedNow = new Date("2026-11-27T01:00:00.000Z");

    expect(
      buildCourierStatusUpdatePayload(
        { payment_status: "PENDING", payment_method: "CASH" },
        "DISPATCHED",
        fixedNow
      )
    ).toEqual({ status: "DISPATCHED" });

    expect(
      buildCourierStatusUpdatePayload(
        { payment_status: "PENDING", payment_method: "CARD_ON_DELIVERY" },
        "CONCLUDED",
        fixedNow
      )
    ).toEqual({
      status: "CONCLUDED",
      delivered_at: "2026-11-27T01:00:00.000Z",
      payment_status: "PAID",
      paid_at: "2026-11-27T01:00:00.000Z",
    });

    expect(
      buildCourierStatusUpdatePayload(
        { payment_status: "PAID", payment_method: "PIX" },
        "CONCLUDED",
        fixedNow
      )
    ).toEqual({
      status: "CONCLUDED",
      delivered_at: "2026-11-27T01:00:00.000Z",
    });
  });

  it("allows assigned courier to confirm delivery and blocks non-owner couriers with 403", async () => {
    mockRequireCourierApi.mockResolvedValue({
      ok: true,
      user: { id: "courier-1" },
    });

    // Owned by courier-1, DISPATCHED -> CONCLUDED
    mockFetchOrder.mockResolvedValue({
      data: {
        id: "ord-1",
        status: "DISPATCHED",
        courier_id: "courier-1",
        delivered_at: null,
        payment_status: "PENDING",
        payment_method: "CASH",
      },
      error: null,
    });
    mockUpdateOrder.mockImplementation((payload: Record<string, unknown>) => ({
      data: {
        id: "ord-1",
        origin: "OWN_MENU",
        external_id: null,
        delivery_type: "DELIVERY",
        ...payload,
      },
      error: null,
    }));

    const okRes = await patchCourierOrderRoute(
      new Request("http://localhost:3000/api/courier/orders/ord-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "CONCLUDED" }),
      }),
      { params: Promise.resolve({ id: "ord-1" }) }
    );
    expect(okRes.status).toBe(200);
    expect(mockUpdateOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "CONCLUDED",
        payment_status: "PAID",
      })
    );

    // Owned by another courier -> 403 forbidden
    vi.clearAllMocks();
    mockRequireCourierApi.mockResolvedValue({
      ok: true,
      user: { id: "courier-1" },
    });
    mockFetchOrder.mockResolvedValue({
      data: {
        id: "ord-2",
        status: "DISPATCHED",
        courier_id: "courier-99",
        delivered_at: null,
        payment_status: "PENDING",
        payment_method: "CASH",
      },
      error: null,
    });

    const forbiddenRes = await patchCourierOrderRoute(
      new Request("http://localhost:3000/api/courier/orders/ord-2", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "CONCLUDED" }),
      }),
      { params: Promise.resolve({ id: "ord-2" }) }
    );
    expect(forbiddenRes.status).toBe(403);
    expect(mockUpdateOrder).not.toHaveBeenCalled();

    // Unauthenticated -> 401
    mockRequireCourierApi.mockResolvedValue({
      ok: false,
      response: NextResponse.json({ error: "Não autenticado" }, { status: 401 }),
    });
    const unauthRes = await patchCourierOrderRoute(
      new Request("http://localhost:3000/api/courier/orders/ord-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "CONCLUDED" }),
      }),
      { params: Promise.resolve({ id: "ord-1" }) }
    );
    expect(unauthRes.status).toBe(401);
  });
});
