import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequireStaffApi = vi.fn();
const mockAdminFrom = vi.fn();
const mockSyncIfood = vi.fn();
const mockSync99Food = vi.fn();
const mockNotifyTracking = vi.fn();

vi.mock("@/lib/auth/server-admin", () => ({
  requireStaffApi: () => mockRequireStaffApi(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (...args: unknown[]) => mockAdminFrom(...args),
  }),
}));

vi.mock("@/lib/ifood/sync", () => ({
  syncStatusToIfood: (...args: unknown[]) => mockSyncIfood(...args),
}));

vi.mock("@/lib/integrations/99food/service", () => ({
  syncStatusToNinetyNineFood: (...args: unknown[]) => mockSync99Food(...args),
}));

vi.mock("@/lib/orders/inventory-service", () => ({
  safeRestoreInventoryForCanceledOrder: vi.fn(),
}));

vi.mock("@/lib/orders/tracking-service", () => ({
  safeNotifyOrderStatusChange: (...args: unknown[]) =>
    mockNotifyTracking(...args),
}));

import { PATCH as patchOrderRoute } from "@/app/api/admin/orders/[id]/route";

const ORDER_ID = "00000000-0000-4000-8000-000000000501";
const COURIER_ID = "00000000-0000-4000-8000-000000000601";

function setupOrderPatchMocks(opts: {
  orderStatus?: string;
  deliveryType?: "DELIVERY" | "PICKUP" | "COUNTER";
  existingCourierId?: string | null;
  featuresJson?: Record<string, unknown> | null;
  activeCourier?: boolean;
}) {
  const {
    orderStatus = "PREPARING",
    deliveryType = "DELIVERY",
    existingCourierId = null,
    featuresJson = { require_courier_on_dispatch: true },
    activeCourier = true,
  } = opts;

  const updateSpy = vi.fn();

  mockAdminFrom.mockImplementation((table: string) => {
    if (table === "orders") {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: {
                id: ORDER_ID,
                status: orderStatus,
                delivery_type: deliveryType,
                courier_id: existingCourierId,
                delivered_at: null,
                origin: "OWN_MENU",
                external_id: null,
                payment_status: "PAID",
              },
              error: null,
            }),
          }),
        }),
        update: (payload: Record<string, unknown>) => {
          updateSpy(payload);
          return {
            eq: () => ({
              eq: () => ({
                select: () => ({
                  single: async () => ({
                    data: {
                      id: ORDER_ID,
                      status: payload.status ?? orderStatus,
                      delivery_type: deliveryType,
                      courier_id:
                        payload.courier_id !== undefined
                          ? payload.courier_id
                          : existingCourierId,
                      origin: "OWN_MENU",
                      external_id: null,
                      tracking_token: "550e8400-e29b-41d4-a716-446655440000",
                    },
                    error: null,
                  }),
                }),
              }),
              select: () => ({
                single: async () => ({
                  data: {
                    id: ORDER_ID,
                    status: orderStatus,
                    delivery_type: deliveryType,
                    courier_id: payload.courier_id ?? existingCourierId,
                    origin: "OWN_MENU",
                    external_id: null,
                    tracking_token: "550e8400-e29b-41d4-a716-446655440000",
                  },
                  error: null,
                }),
              }),
            }),
          };
        },
      };
    }

    if (table === "store_settings") {
      return {
        select: () => ({
          order: () => ({
            order: () => ({
              limit: () => ({
                maybeSingle: async () => ({
                  data:
                    featuresJson !== null
                      ? { features_json: featuresJson }
                      : null,
                  error: null,
                }),
              }),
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
              data: activeCourier
                ? { id: COURIER_ID, role: "COURIER", active: true }
                : null,
              error: null,
            }),
          }),
        }),
      };
    }

    return {};
  });

  return { updateSpy };
}

describe("require_courier_on_dispatch enforcement in PATCH /api/admin/orders/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireStaffApi.mockResolvedValue({
      ok: true,
      user: { id: "staff-1" },
      profile: { id: "staff-1", role: "ADMIN", active: true },
    });
    mockSyncIfood.mockResolvedValue(null);
    mockSync99Food.mockResolvedValue(null);
    mockNotifyTracking.mockResolvedValue(undefined);
  });

  it("blocks (400) dispatching DELIVERY without courier_id when require_courier_on_dispatch is true or missing", async () => {
    for (const featuresJson of [
      { require_courier_on_dispatch: true },
      {},
      null,
    ]) {
      const { updateSpy } = setupOrderPatchMocks({
        deliveryType: "DELIVERY",
        existingCourierId: null,
        featuresJson,
      });

      const res = await patchOrderRoute(
        new Request(`http://localhost:3000/api/admin/orders/${ORDER_ID}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "DISPATCHED" }),
        }),
        { params: Promise.resolve({ id: ORDER_ID }) }
      );

      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: string };
      expect(body.error).toBe(
        "Selecione um entregador antes de despachar este pedido."
      );
      expect(updateSpy).not.toHaveBeenCalled();
    }
  });

  it("allows (200) dispatching DELIVERY when courier_id is supplied in payload or already assigned", async () => {
    const first = setupOrderPatchMocks({
      deliveryType: "DELIVERY",
      existingCourierId: null,
      featuresJson: { require_courier_on_dispatch: true },
    });

    const resWithPayload = await patchOrderRoute(
      new Request(`http://localhost:3000/api/admin/orders/${ORDER_ID}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: "DISPATCHED",
          courier_id: COURIER_ID,
        }),
      }),
      { params: Promise.resolve({ id: ORDER_ID }) }
    );
    expect(resWithPayload.status).toBe(200);
    expect(first.updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ status: "DISPATCHED", courier_id: COURIER_ID })
    );

    const second = setupOrderPatchMocks({
      deliveryType: "DELIVERY",
      existingCourierId: COURIER_ID,
      featuresJson: { require_courier_on_dispatch: true },
    });

    const resPreAssigned = await patchOrderRoute(
      new Request(`http://localhost:3000/api/admin/orders/${ORDER_ID}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "DISPATCHED" }),
      }),
      { params: Promise.resolve({ id: ORDER_ID }) }
    );
    expect(resPreAssigned.status).toBe(200);
    expect(second.updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ status: "DISPATCHED" })
    );
  });

  it("allows (200) dispatching DELIVERY without courier_id when require_courier_on_dispatch is false", async () => {
    const { updateSpy } = setupOrderPatchMocks({
      deliveryType: "DELIVERY",
      existingCourierId: null,
      featuresJson: { require_courier_on_dispatch: false },
    });

    const res = await patchOrderRoute(
      new Request(`http://localhost:3000/api/admin/orders/${ORDER_ID}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "DISPATCHED" }),
      }),
      { params: Promise.resolve({ id: ORDER_ID }) }
    );

    expect(res.status).toBe(200);
    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ status: "DISPATCHED" })
    );
  });

  it("never requires a courier for PICKUP or COUNTER orders regardless of flag", async () => {
    for (const deliveryType of ["PICKUP", "COUNTER"] as const) {
      setupOrderPatchMocks({
        deliveryType,
        existingCourierId: null,
        featuresJson: { require_courier_on_dispatch: true },
      });

      const res = await patchOrderRoute(
        new Request(`http://localhost:3000/api/admin/orders/${ORDER_ID}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "CONCLUDED" }),
        }),
        { params: Promise.resolve({ id: ORDER_ID }) }
      );
      expect(res.status).toBe(200);
    }

    mockRequireStaffApi.mockResolvedValue({
      ok: false,
      response: NextResponse.json({ error: "Não autenticado." }, { status: 401 }),
    });
    const unauthRes = await patchOrderRoute(
      new Request(`http://localhost:3000/api/admin/orders/${ORDER_ID}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "DISPATCHED" }),
      }),
      { params: Promise.resolve({ id: ORDER_ID }) }
    );
    expect(unauthRes.status).toBe(401);
  });
});
