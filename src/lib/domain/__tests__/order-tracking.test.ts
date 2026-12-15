import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  calculateDistanceMeters,
  courierLiveLocationSchema,
  isValidTrackingToken,
  sanitizeOrderTrackingPayload,
  shouldSendLocationUpdate,
} from "@/lib/domain/tracking";

const mockRequireCourierApi = vi.fn();
const mockRequireStaffApi = vi.fn();
const mockRequireAdminApi = vi.fn();
const mockAdminFrom = vi.fn();
const mockGetAdminEnv = vi.fn(() => ({
  url: "https://example.supabase.co",
  serviceRoleKey: "service-role-key",
}));

vi.mock("@/lib/auth/server-courier", () => ({
  requireCourierApi: () => mockRequireCourierApi(),
}));

vi.mock("@/lib/auth/server-admin", () => ({
  requireStaffApi: () => mockRequireStaffApi(),
  requireAdminApi: () => mockRequireAdminApi(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (...args: unknown[]) => mockAdminFrom(...args),
  }),
}));

vi.mock("@/lib/supabase/config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/supabase/config")>();
  return {
    ...actual,
    getAdminSupabaseEnv: () => mockGetAdminEnv(),
  };
});

vi.mock("@/lib/ifood/sync", () => ({
  syncStatusToIfood: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/integrations/99food/service", () => ({
  syncStatusToNinetyNineFood: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/orders/inventory-service", () => ({
  safeRestoreInventoryForCanceledOrder: vi.fn().mockResolvedValue(undefined),
}));

import { GET as getAdminCourierLocationRoute } from "@/app/api/admin/couriers/[id]/location/route";
import { GET as getAdminOrderLocationRoute } from "@/app/api/admin/orders/[id]/location/route";
import { PATCH as patchAdminOrderRoute } from "@/app/api/admin/orders/[id]/route";
import { POST as postCourierLocationRoute } from "@/app/api/courier/location/route";
import { PATCH as patchCourierOrderRoute } from "@/app/api/courier/orders/[id]/route";
import { GET as getTrackOrderRoute } from "@/app/api/orders/track/[token]/route";

describe("tracking domain helpers (Haversine & throttling)", () => {
  it("validates UUID tracking tokens properly", () => {
    expect(isValidTrackingToken("550e8400-e29b-41d4-a716-446655440000")).toBe(
      true
    );
    expect(isValidTrackingToken("not-a-uuid")).toBe(false);
    expect(isValidTrackingToken("123")).toBe(false);
  });

  it("calculates Haversine distance and throttles GPS updates by 9s or 15m", () => {
    const base = { lat: -9.6658, lng: -35.735, timestampMs: 10000 };
    expect(shouldSendLocationUpdate(null, base)).toBe(true);

    // 4s later, same spot -> false
    expect(
      shouldSendLocationUpdate(base, {
        lat: -9.6658,
        lng: -35.735,
        timestampMs: 14000,
      })
    ).toBe(false);

    // 6s later, moved ~5m -> false
    expect(
      shouldSendLocationUpdate(base, {
        lat: -9.66584,
        lng: -35.73501,
        timestampMs: 16000,
      })
    ).toBe(false);

    // 9s later, same spot -> true
    expect(
      shouldSendLocationUpdate(base, {
        lat: -9.6658,
        lng: -35.735,
        timestampMs: 19000,
      })
    ).toBe(true);

    // 2s later, moved >= 15m (~22m north) -> true
    const dist = calculateDistanceMeters(-9.6658, -35.735, -9.6656, -35.735);
    expect(dist).toBeGreaterThanOrEqual(15);
    expect(
      shouldSendLocationUpdate(base, {
        lat: -9.6656,
        lng: -35.735,
        timestampMs: 12000,
      })
    ).toBe(true);
  });

  it("validates courier live location schema bounds", () => {
    expect(
      courierLiveLocationSchema.safeParse({
        lat: -9.6658,
        lng: -35.735,
        accuracy: 12,
        heading: 180,
      }).success
    ).toBe(true);

    expect(
      courierLiveLocationSchema.safeParse({ lat: 95, lng: -35.735 }).success
    ).toBe(false);

    expect(
      courierLiveLocationSchema.safeParse({ lat: -9.66, lng: -200 }).success
    ).toBe(false);
  });
});

describe("GET /api/orders/track/[token] sanitization & courier visibility", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAdminEnv.mockReturnValue({
      url: "https://example.supabase.co",
      serviceRoleKey: "service-role-key",
    });
  });

  it("rejects malformed token with 400 and nonexistent token with 404", async () => {
    const badRes = await getTrackOrderRoute(
      new Request("http://localhost:3000/api/orders/track/invalid-token"),
      { params: Promise.resolve({ token: "invalid-token" }) }
    );
    expect(badRes.status).toBe(400);

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "orders") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        };
      }
      return {};
    });

    const notFoundRes = await getTrackOrderRoute(
      new Request(
        "http://localhost:3000/api/orders/track/550e8400-e29b-41d4-a716-446655440099"
      ),
      {
        params: Promise.resolve({
          token: "550e8400-e29b-41d4-a716-446655440099",
        }),
      }
    );
    expect(notFoundRes.status).toBe(404);
  });

  it("never leaks sensitive fields and exposes courier + location ONLY when DISPATCHED + DELIVERY", async () => {
    const validToken = "550e8400-e29b-41d4-a716-446655440000";

    const setupDb = (
      status: string,
      deliveryType = "DELIVERY",
      courierId: string | null = "cour-1"
    ) => {
      mockAdminFrom.mockImplementation((table: string) => {
        if (table === "orders") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: "ord-1",
                    display_number: 1042,
                    status,
                    delivery_type: deliveryType,
                    subtotal: 45,
                    delivery_fee: deliveryType === "DELIVERY" ? 6 : 0,
                    discount_amount: 5,
                    total: deliveryType === "DELIVERY" ? 46 : 40,
                    payment_method: "PIX",
                    courier_id: courierId,
                    created_at: "2026-12-14T20:00:00.000Z",
                    delivered_at:
                      status === "CONCLUDED"
                        ? "2026-12-14T20:30:00.000Z"
                        : null,
                    tracking_token: validToken,
                    customer_name: "Segredo Cliente",
                    customer_phone: "82999998888",
                    address_json: {
                      street: "Rua Privada",
                      number: "999",
                      neighborhood_name: "Ponta Verde",
                    },
                    payment_notes: "Nota interna",
                    courier_fee: 4,
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "order_items") {
          return {
            select: () => ({
              eq: async () => ({
                data: [
                  {
                    product_name: "Delis Smash",
                    quantity: 2,
                    unit_price: 22.5,
                    addons_json: [
                      {
                        item_name: "Bacon",
                        quantity: 1,
                        price: 4,
                      },
                    ],
                    notes: "Nota secreta cozinha",
                  },
                ],
                error: null,
              }),
            }),
          };
        }
        if (table === "store_settings") {
          return {
            select: () => ({
              limit: () => ({
                maybeSingle: async () => ({
                  data: {
                    name: "Delis Burger",
                    logo_url: "/logo.png",
                    whatsapp: "(82) 99988-7766",
                    theme_json: {
                      primary_color: "#ecb90b",
                      secondary_color: "#1f2937",
                      background_color: "#f4f5f7",
                    },
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "profiles") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { full_name: "Carlos Eduardo Silva" },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "order_live_locations") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    lat: -9.6658,
                    lng: -35.735,
                    accuracy: 10,
                    heading: 90,
                    updated_at: "2026-12-14T20:15:00.000Z",
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        return {};
      });
    };

    // DISPATCHED + DELIVERY => exposes courier firstName + live location, no PII
    setupDb("DISPATCHED", "DELIVERY");
    const dispatchedRes = await getTrackOrderRoute(
      new Request(`http://localhost:3000/api/orders/track/${validToken}`),
      { params: Promise.resolve({ token: validToken }) }
    );
    expect(dispatchedRes.status).toBe(200);
    const dispatchedBody = await dispatchedRes.json();

    expect(dispatchedBody.orderNumber).toBe(1042);
    expect(dispatchedBody.status).toBe("DISPATCHED");
    expect(dispatchedBody.courier).toEqual({
      firstName: "Carlos",
      location: {
        lat: -9.6658,
        lng: -35.735,
        accuracy: 10,
        heading: 90,
        updatedAt: "2026-12-14T20:15:00.000Z",
      },
    });

    // Strict PII check
    const rawJson = JSON.stringify(dispatchedBody);
    expect(rawJson).not.toContain("Segredo Cliente");
    expect(rawJson).not.toContain("82999998888");
    expect(rawJson).not.toContain("Rua Privada");
    expect(rawJson).not.toContain("Nota interna");
    expect(rawJson).not.toContain("Nota secreta cozinha");
    expect(dispatchedBody.courier_id).toBeUndefined();
    expect(dispatchedBody.courier_fee).toBeUndefined();

    // Non-DISPATCHED statuses MUST return courier: null
    for (const status of [
      "PENDING",
      "PREPARING",
      "CONCLUDED",
      "CANCELLED",
    ] as const) {
      setupDb(status, "DELIVERY");
      const res = await getTrackOrderRoute(
        new Request(`http://localhost:3000/api/orders/track/${validToken}`),
        { params: Promise.resolve({ token: validToken }) }
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.courier).toBeNull();
    }

    // DISPATCHED + DELIVERY without assigned courier (courier_id: null) => 200 with courier: null
    setupDb("DISPATCHED", "DELIVERY", null);
    const noCourierRes = await getTrackOrderRoute(
      new Request(`http://localhost:3000/api/orders/track/${validToken}`),
      { params: Promise.resolve({ token: validToken }) }
    );
    expect(noCourierRes.status).toBe(200);
    const noCourierBody = await noCourierRes.json();
    expect(noCourierBody.status).toBe("DISPATCHED");
    expect(noCourierBody.courier).toBeNull();

    // Pure sanitizer check for PICKUP even if status is DISPATCHED
    const sanitizedPickup = sanitizeOrderTrackingPayload({
      order: {
        display_number: 55,
        status: "DISPATCHED",
        delivery_type: "PICKUP",
        subtotal: 20,
        delivery_fee: 0,
        discount_amount: 0,
        total: 20,
        payment_method: "PIX",
        created_at: "2026-12-14T20:00:00.000Z",
        delivered_at: null,
      },
      items: [],
      store: {
        name: "Delis",
        logo_url: "/logo.png",
        whatsapp: "82999887766",
        theme_json: {
          primary_color: "#ecb90b",
          secondary_color: "#1f2937",
          background_color: "#f4f5f7",
          text_color: "#1f2937",
          header_style: "light",
          layout_mode: "list",
          show_featured: true,
          show_promo_banners: true,
          promo_banners: [],
        },
      },
      courierFullName: "Carlos Silva",
      liveLocation: {
        lat: -9.66,
        lng: -35.73,
        updated_at: "2026-12-14T20:10:00.000Z",
      },
    });
    expect(sanitizedPickup.courier).toBeNull();
  });
});

describe("POST /api/courier/location and live location privacy cleanup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 202 }))
    );
  });

  it("rejects unauthenticated/forbidden requests and invalid coordinates", async () => {
    mockRequireCourierApi.mockResolvedValue({
      ok: false,
      response: NextResponse.json({ error: "Não autenticado" }, { status: 401 }),
    });

    const unauthRes = await postCourierLocationRoute(
      new Request("http://localhost:3000/api/courier/location", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lat: -9.6658, lng: -35.735 }),
      })
    );
    expect(unauthRes.status).toBe(401);

    mockRequireCourierApi.mockResolvedValue({
      ok: true,
      user: { id: "courier-1" },
    });

    const invalidCoordsRes = await postCourierLocationRoute(
      new Request("http://localhost:3000/api/courier/location", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lat: 95, lng: -200 }),
      })
    );
    expect(invalidCoordsRes.status).toBe(400);
  });

  it("rejects unlinked orderId with 403 and upserts order_live_locations for all DISPATCHED deliveries", async () => {
    mockRequireCourierApi.mockResolvedValue({
      ok: true,
      user: { id: "courier-1" },
    });

    const mockLiveUpsert = vi.fn().mockResolvedValue({ error: null });

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "orders") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: async () => ({
                  data: [
                    { id: "ord-1", tracking_token: "tok-1" },
                    { id: "ord-2", tracking_token: "tok-2" },
                  ],
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "courier_locations") {
        return {
          upsert: () => ({
            select: () => ({
              single: async () => ({
                data: { courier_id: "courier-1", lat: -9.66, lng: -35.73 },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "order_live_locations") {
        return {
          upsert: mockLiveUpsert,
        };
      }
      return {};
    });

    // Unlinked orderId -> 403
    const wrongOrderRes = await postCourierLocationRoute(
      new Request("http://localhost:3000/api/courier/location", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lat: -9.6658,
          lng: -35.735,
          orderId: "ord-other",
        }),
      })
    );
    expect(wrongOrderRes.status).toBe(403);
    expect(mockLiveUpsert).not.toHaveBeenCalled();

    // Valid active deliveries -> upserts both orders
    const okRes = await postCourierLocationRoute(
      new Request("http://localhost:3000/api/courier/location", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lat: -9.6658,
          lng: -35.735,
          accuracy: 8,
          heading: 120,
        }),
      })
    );
    expect(okRes.status).toBe(200);
    const body = await okRes.json();
    expect(body.updatedOrdersCount).toBe(2);
    expect(mockLiveUpsert).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          order_id: "ord-1",
          courier_id: "courier-1",
          lat: -9.6658,
          lng: -35.735,
        }),
        expect.objectContaining({
          order_id: "ord-2",
          courier_id: "courier-1",
          lat: -9.6658,
          lng: -35.735,
        }),
      ],
      { onConflict: "order_id" }
    );
  });

  it("clears order_live_locations when order transitions to CONCLUDED or CANCELLED", async () => {
    const deleteEqMock = vi.fn().mockResolvedValue({ error: null });

    // 1) Courier marks delivery CONCLUDED
    mockRequireCourierApi.mockResolvedValue({
      ok: true,
      user: { id: "courier-1" },
    });

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "orders") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: "ord-1",
                  status: "DISPATCHED",
                  courier_id: "courier-1",
                  delivered_at: null,
                  payment_status: "PENDING",
                  payment_method: "CASH",
                },
                error: null,
              }),
            }),
          }),
          update: () => ({
            eq: () => ({
              eq: () => ({
                select: () => ({
                  single: async () => ({
                    data: {
                      id: "ord-1",
                      origin: "OWN_MENU",
                      external_id: null,
                      delivery_type: "DELIVERY",
                      status: "CONCLUDED",
                      tracking_token: "tok-1",
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "order_live_locations") {
        return {
          delete: () => ({
            eq: deleteEqMock,
          }),
        };
      }
      return {};
    });

    const courierConcludeRes = await patchCourierOrderRoute(
      new Request("http://localhost:3000/api/courier/orders/ord-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "CONCLUDED" }),
      }),
      { params: Promise.resolve({ id: "ord-1" }) }
    );
    expect(courierConcludeRes.status).toBe(200);
    expect(deleteEqMock).toHaveBeenCalledWith("order_id", "ord-1");

    // 2) Staff/Admin cancels order -> also clears order_live_locations
    const cancelOrderUuid = "550e8400-e29b-41d4-a716-446655440999";
    deleteEqMock.mockClear();
    mockRequireStaffApi.mockResolvedValue({
      ok: true,
      user: { id: "admin-1" },
    });

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "orders") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: cancelOrderUuid,
                  status: "DISPATCHED",
                  delivery_type: "DELIVERY",
                  courier_id: "courier-1",
                  delivered_at: null,
                  origin: "OWN_MENU",
                  external_id: null,
                },
                error: null,
              }),
            }),
          }),
          update: () => ({
            eq: () => ({
              eq: () => ({
                select: () => ({
                  single: async () => ({
                    data: {
                      id: cancelOrderUuid,
                      origin: "OWN_MENU",
                      external_id: null,
                      delivery_type: "DELIVERY",
                      status: "CANCELLED",
                      tracking_token: "tok-2",
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "order_live_locations") {
        return {
          delete: () => ({
            eq: deleteEqMock,
          }),
        };
      }
      return {};
    });

    const adminCancelRes = await patchAdminOrderRoute(
      new Request(
        `http://localhost:3000/api/admin/orders/${cancelOrderUuid}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "CANCELLED" }),
        }
      ),
      { params: Promise.resolve({ id: cancelOrderUuid }) }
    );
    expect(adminCancelRes.status).toBe(200);
    expect(deleteEqMock).toHaveBeenCalledWith("order_id", cancelOrderUuid);
  });
});

describe("GET /api/admin/orders/[id]/location and GET /api/admin/couriers/[id]/location", () => {
  const orderUuid = "550e8400-e29b-41d4-a716-446655440100";
  const courierUuid = "550e8400-e29b-41d4-a716-446655440200";
  const trackUuid = "550e8400-e29b-41d4-a716-446655440300";

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated (401) and malformed UUID (400) on order location endpoint", async () => {
    mockRequireStaffApi.mockResolvedValue({
      ok: false,
      response: NextResponse.json({ error: "Não autenticado" }, { status: 401 }),
    });

    const unauthRes = await getAdminOrderLocationRoute(
      new Request(`http://localhost:3000/api/admin/orders/${orderUuid}/location`),
      { params: Promise.resolve({ id: orderUuid }) }
    );
    expect(unauthRes.status).toBe(401);

    mockRequireStaffApi.mockResolvedValue({
      ok: true,
      user: { id: "staff-1" },
      profile: { role: "ATTENDANT" },
    });

    const badIdRes = await getAdminOrderLocationRoute(
      new Request("http://localhost:3000/api/admin/orders/invalid-id/location"),
      { params: Promise.resolve({ id: "invalid-id" }) }
    );
    expect(badIdRes.status).toBe(400);
  });

  it("allows ADMIN and ATTENDANT on GET /api/admin/orders/[id]/location and clears location when CONCLUDED/CANCELLED", async () => {
    const setupOrderLocationDb = (status: string) => {
      mockAdminFrom.mockImplementation((table: string) => {
        if (table === "orders") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: orderUuid,
                    display_number: 2055,
                    status,
                    delivery_type: "DELIVERY",
                    courier_id: courierUuid,
                    tracking_token: trackUuid,
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "profiles") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: courierUuid, full_name: "Marcos Motoboy" },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "order_live_locations") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    lat: -9.6611,
                    lng: -35.7222,
                    accuracy: 15,
                    heading: 45,
                    updated_at: "2026-12-14T21:00:00.000Z",
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        return {};
      });
    };

    // ATTENDANT with DISPATCHED -> 200 with coordinates
    mockRequireStaffApi.mockResolvedValue({
      ok: true,
      user: { id: "att-1" },
      profile: { role: "ATTENDANT" },
    });
    setupOrderLocationDb("DISPATCHED");

    const attendantRes = await getAdminOrderLocationRoute(
      new Request(`http://localhost:3000/api/admin/orders/${orderUuid}/location`),
      { params: Promise.resolve({ id: orderUuid }) }
    );
    expect(attendantRes.status).toBe(200);
    const attendantBody = await attendantRes.json();
    expect(attendantBody.orderNumber).toBe(2055);
    expect(attendantBody.courier).toEqual({
      id: courierUuid,
      name: "Marcos Motoboy",
    });
    expect(attendantBody.location).toEqual({
      lat: -9.6611,
      lng: -35.7222,
      accuracy: 15,
      heading: 45,
      updatedAt: "2026-12-14T21:00:00.000Z",
    });

    // ADMIN with CONCLUDED & CANCELLED -> 200 with location: null
    mockRequireStaffApi.mockResolvedValue({
      ok: true,
      user: { id: "adm-1" },
      profile: { role: "ADMIN" },
    });

    for (const status of ["CONCLUDED", "CANCELLED"] as const) {
      setupOrderLocationDb(status);
      const res = await getAdminOrderLocationRoute(
        new Request(
          `http://localhost:3000/api/admin/orders/${orderUuid}/location`
        ),
        { params: Promise.resolve({ id: orderUuid }) }
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.status).toBe(status);
      expect(body.location).toBeNull();
    }
  });

  it("blocks ATTENDANT with 403 on GET /api/admin/couriers/[id]/location and returns active location for ADMIN", async () => {
    // ATTENDANT -> requireAdminApi denies with 403
    mockRequireAdminApi.mockResolvedValue({
      ok: false,
      response: NextResponse.json(
        { error: "Acesso restrito a administradores ativos." },
        { status: 403 }
      ),
    });

    const forbiddenRes = await getAdminCourierLocationRoute(
      new Request(
        `http://localhost:3000/api/admin/couriers/${courierUuid}/location`
      ),
      { params: Promise.resolve({ id: courierUuid }) }
    );
    expect(forbiddenRes.status).toBe(403);

    // ADMIN -> 200 with active orders and most recent location
    mockRequireAdminApi.mockResolvedValue({
      ok: true,
      user: { id: "adm-1" },
      profile: { role: "ADMIN" },
    });

    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: courierUuid,
                  full_name: "Marcos Motoboy",
                  role: "COURIER",
                  active: true,
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "orders") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  order: async () => ({
                    data: [
                      {
                        id: orderUuid,
                        display_number: 2055,
                        status: "DISPATCHED",
                        tracking_token: trackUuid,
                      },
                    ],
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "order_live_locations") {
        return {
          select: () => ({
            in: () => ({
              order: () => ({
                limit: () => ({
                  maybeSingle: async () => ({
                    data: {
                      lat: -9.6633,
                      lng: -35.7299,
                      accuracy: 12,
                      heading: 180,
                      updated_at: "2026-12-14T21:05:00.000Z",
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        };
      }
      return {};
    });

    const okRes = await getAdminCourierLocationRoute(
      new Request(
        `http://localhost:3000/api/admin/couriers/${courierUuid}/location`
      ),
      { params: Promise.resolve({ id: courierUuid }) }
    );
    expect(okRes.status).toBe(200);
    const body = await okRes.json();
    expect(body.courier).toEqual({
      id: courierUuid,
      name: "Marcos Motoboy",
    });
    expect(body.activeOrders).toEqual([
      {
        orderId: orderUuid,
        orderNumber: 2055,
        status: "DISPATCHED",
        trackingToken: trackUuid,
      },
    ]);
    expect(body.location).toEqual({
      lat: -9.6633,
      lng: -35.7299,
      accuracy: 12,
      heading: 180,
      updatedAt: "2026-12-14T21:05:00.000Z",
    });
  });
});
