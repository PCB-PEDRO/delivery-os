import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkAdminAccess,
  checkStaffAccess,
  isAdminProfile,
  isAttendantAllowedAdminPath,
  isAttendantProfile,
  isStaffProfile,
  parseAttendantAvailabilityPatch,
} from "@/lib/auth/admin-guard";
import { generateQrMatrix, renderQrSvgString } from "@/lib/utils/qrcode";
import type { Profile } from "@/types/database";

let mockAuthUser: { id: string; email?: string } | null = null;
let mockProfile: Profile | null = null;
const mockDbUpdates: Array<{ table: string; payload: unknown; id?: string }> =
  [];
const mockDbInserts: Array<{ table: string; payload: unknown }> = [];

vi.mock("@/lib/supabase/config", () => ({
  hasPublicSupabaseEnv: () => true,
  hasAdminSupabaseEnv: () => true,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({
        data: { user: mockAuthUser },
        error: null,
      }),
    },
  }),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: table === "profiles" ? mockProfile : null,
            error: null,
          }),
        }),
        order: async () => ({
          data: [],
          error: null,
        }),
      }),
      insert: (payload: unknown) => {
        mockDbInserts.push({ table, payload });
        return {
          select: () => ({
            single: async () => ({
              data: { id: "new-id", ...(payload as Record<string, unknown>) },
              error: null,
            }),
          }),
        };
      },
      update: (payload: unknown) => ({
        eq: (_col: string, id: string) => {
          mockDbUpdates.push({ table, payload, id });
          return {
            select: () => ({
              single: async () => ({
                data: { id, ...(payload as Record<string, unknown>) },
                error: null,
              }),
            }),
          };
        },
      }),
      delete: () => ({
        eq: async () => ({ error: null }),
      }),
    }),
  }),
}));

describe("ATTENDANT role guards and route rules", () => {
  it("allows active ADMIN and ATTENDANT in checkStaffAccess and blocks inactive or COURIER", () => {
    expect(checkStaffAccess(null, null)).toEqual({
      allowed: false,
      reason: "UNAUTHENTICATED",
    });

    expect(
      checkStaffAccess("u-1", { role: "ATTENDANT", active: true })
    ).toEqual({
      allowed: true,
      reason: "OK",
    });

    expect(checkStaffAccess("u-2", { role: "ADMIN", active: true })).toEqual({
      allowed: true,
      reason: "OK",
    });

    expect(
      checkStaffAccess("u-3", { role: "ATTENDANT", active: false })
    ).toEqual({
      allowed: false,
      reason: "FORBIDDEN",
    });

    expect(checkStaffAccess("u-4", { role: "COURIER", active: true })).toEqual({
      allowed: false,
      reason: "FORBIDDEN",
    });

    expect(isStaffProfile({ role: "ATTENDANT", active: true })).toBe(true);
    expect(isAttendantProfile({ role: "ATTENDANT", active: true })).toBe(true);
    expect(isAttendantProfile({ role: "ADMIN", active: true })).toBe(false);
  });

  it("blocks active ATTENDANT in checkAdminAccess (ADMIN-only)", () => {
    expect(isAdminProfile({ role: "ATTENDANT", active: true })).toBe(false);
    expect(
      checkAdminAccess("att-1", { role: "ATTENDANT", active: true })
    ).toEqual({
      allowed: false,
      reason: "FORBIDDEN",
    });
  });

  it("enforces allowed operational, menu, and coupons routes for ATTENDANT", () => {
    // Allowed paths
    expect(isAttendantAllowedAdminPath("/admin")).toBe(true);
    expect(isAttendantAllowedAdminPath("/admin/")).toBe(true);
    expect(isAttendantAllowedAdminPath("/admin/login")).toBe(true);
    expect(isAttendantAllowedAdminPath("/admin/pedidos")).toBe(true);
    expect(isAttendantAllowedAdminPath("/admin/caixa")).toBe(true);
    expect(isAttendantAllowedAdminPath("/admin/cardapio")).toBe(true);
    expect(isAttendantAllowedAdminPath("/admin/cupons")).toBe(true);
    expect(isAttendantAllowedAdminPath("/garcom")).toBe(true);
    expect(isAttendantAllowedAdminPath("/admin/caixa/reg-123/cupom")).toBe(
      true
    );
    expect(isAttendantAllowedAdminPath("/admin/pedidos/ord-456/cupom")).toBe(
      true
    );

    // Blocked managerial paths
    expect(isAttendantAllowedAdminPath("/admin/vendas")).toBe(false);
    expect(isAttendantAllowedAdminPath("/admin/equipe")).toBe(false);
    expect(isAttendantAllowedAdminPath("/admin/configuracoes")).toBe(false);
    expect(isAttendantAllowedAdminPath("/admin/personalizacao")).toBe(false);
    expect(isAttendantAllowedAdminPath("/admin/bairros")).toBe(false);
    expect(isAttendantAllowedAdminPath("/admin/ifood")).toBe(false);
    expect(isAttendantAllowedAdminPath("/admin/pedidos/ord-456/editar")).toBe(
      false
    );
    expect(isAttendantAllowedAdminPath("/admin/caixa/reg-123/outro")).toBe(
      false
    );
  });

  it("validates parseAttendantAvailabilityPatch strictly", () => {
    expect(parseAttendantAvailabilityPatch({ available: false })).toEqual({
      ok: true,
      available: false,
    });
    expect(parseAttendantAvailabilityPatch({ active: true })).toEqual({
      ok: true,
      available: true,
    });
    expect(parseAttendantAvailabilityPatch({ is_available: false })).toEqual({
      ok: true,
      available: false,
    });

    const withPrice = parseAttendantAvailabilityPatch({
      available: false,
      price: 10,
    });
    expect(withPrice.ok).toBe(false);
    if (!withPrice.ok) expect(withPrice.status).toBe(403);

    const withBasePrice = parseAttendantAvailabilityPatch({ base_price: 25 });
    expect(withBasePrice.ok).toBe(false);
    if (!withBasePrice.ok) expect(withBasePrice.status).toBe(403);

    const empty = parseAttendantAvailabilityPatch({});
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.status).toBe(400);
  });
});

describe("API handler enforcement for ATTENDANT vs ADMIN", () => {
  beforeEach(() => {
    mockDbUpdates.length = 0;
    mockDbInserts.length = 0;
    mockAuthUser = {
      id: "00000000-0000-4000-8000-000000000777",
      email: "atendente@delis.com.br",
    };
    mockProfile = {
      id: "00000000-0000-4000-8000-000000000777",
      full_name: "Atendente Turno",
      phone: "82999990000",
      role: "ATTENDANT",
      active: true,
    };
  });

  it("allows ATTENDANT on requireStaffApi, GET /api/admin/me, GET coupons and GET menu endpoints", async () => {
    const { requireStaffApi } = await import("@/lib/auth/server-admin");
    const staffResult = await requireStaffApi();
    expect(staffResult.ok).toBe(true);
    if (staffResult.ok) {
      expect(staffResult.profile.role).toBe("ATTENDANT");
    }

    const { GET: getMe } = await import("@/app/api/admin/me/route");
    const meRes = await getMe();
    expect(meRes.status).toBe(200);

    const { GET: getCoupons } = await import("@/app/api/admin/coupons/route");
    const couponsRes = await getCoupons();
    expect(couponsRes.status).toBe(200);

    const { GET: getMenu } = await import("@/app/api/admin/menu/route");
    expect((await getMenu()).status).toBe(200);

    const { GET: getCategories } = await import(
      "@/app/api/admin/categories/route"
    );
    expect((await getCategories()).status).toBe(200);

    const { GET: getProducts } = await import(
      "@/app/api/admin/products/route"
    );
    expect((await getProducts()).status).toBe(200);

    const { GET: getAddonGroups } = await import(
      "@/app/api/admin/addon-groups/route"
    );
    expect((await getAddonGroups()).status).toBe(200);

    const { GET: getAddonItems } = await import(
      "@/app/api/admin/addon-items/route"
    );
    expect((await getAddonItems()).status).toBe(200);
  });

  it("returns HTTP 403 when ATTENDANT attempts to create, edit or delete coupons", async () => {
    const { POST: postCoupon } = await import("@/app/api/admin/coupons/route");
    const postRes = await postCoupon(
      new Request("http://localhost:3000/api/admin/coupons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: "TESTE10",
          discount_type: "PERCENTAGE",
          discount_value: 10,
        }),
      })
    );
    expect(postRes.status).toBe(403);

    const { PATCH: patchCoupon, DELETE: deleteCoupon } = await import(
      "@/app/api/admin/coupons/[id]/route"
    );
    const patchRes = await patchCoupon(
      new Request("http://localhost:3000/api/admin/coupons/coup-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: false }),
      }),
      { params: Promise.resolve({ id: "coup-1" }) }
    );
    expect(patchRes.status).toBe(403);

    const delRes = await deleteCoupon(
      new Request("http://localhost:3000/api/admin/coupons/coup-1", {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: "coup-1" }) }
    );
    expect(delRes.status).toBe(403);
  });

  it("allows ATTENDANT to pause/reactivate products and addon items, but returns 403 for price/name edits", async () => {
    const { PATCH: patchProduct } = await import(
      "@/app/api/admin/products/[id]/route"
    );

    const okPause = await patchProduct(
      new Request("http://localhost:3000/api/admin/products/prod-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: false }),
      }),
      { params: Promise.resolve({ id: "prod-1" }) }
    );
    expect(okPause.status).toBe(200);
    expect(mockDbUpdates[0]).toEqual({
      table: "products",
      id: "prod-1",
      payload: { available: false },
    });

    const rejectPrice = await patchProduct(
      new Request("http://localhost:3000/api/admin/products/prod-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ base_price: 1.0 }),
      }),
      { params: Promise.resolve({ id: "prod-1" }) }
    );
    expect(rejectPrice.status).toBe(403);

    const rejectNameAndAvail = await patchProduct(
      new Request("http://localhost:3000/api/admin/products/prod-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ available: true, name: "Outro Nome" }),
      }),
      { params: Promise.resolve({ id: "prod-1" }) }
    );
    expect(rejectNameAndAvail.status).toBe(403);

    const { PATCH: patchAddonItem } = await import(
      "@/app/api/admin/addon-items/[id]/route"
    );
    const okAddonPause = await patchAddonItem(
      new Request("http://localhost:3000/api/admin/addon-items/item-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ available: false }),
      }),
      { params: Promise.resolve({ id: "item-1" }) }
    );
    expect(okAddonPause.status).toBe(200);

    const rejectAddonPrice = await patchAddonItem(
      new Request("http://localhost:3000/api/admin/addon-items/item-1", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ price: 0 }),
      }),
      { params: Promise.resolve({ id: "item-1" }) }
    );
    expect(rejectAddonPrice.status).toBe(403);
    expect(mockDbUpdates).toHaveLength(3);
    expect(mockDbUpdates.map((u) => u.table)).toEqual([
      "products",
      "addon_items",
      "addon_items",
    ]);
  });

  it("allows ATTENDANT to create addon groups and addon items, but returns 403 on DELETE and admin-only routes", async () => {
    const { POST: postAddonGroup } = await import(
      "@/app/api/admin/addon-groups/route"
    );
    const grpRes = await postAddonGroup(
      new Request("http://localhost:3000/api/admin/addon-groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          product_id: "00000000-0000-4000-8000-000000000301",
          name: "Extras",
          min_select: 0,
          max_select: 3,
          sort_order: 1,
        }),
      })
    );
    expect(grpRes.status).toBe(201);

    const { POST: postAddonItem } = await import(
      "@/app/api/admin/addon-items/route"
    );
    const itemRes = await postAddonItem(
      new Request("http://localhost:3000/api/admin/addon-items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          group_id: "00000000-0000-4000-8000-000000000401",
          name: "Bacon Extra",
          price: 5.5,
          available: true,
        }),
      })
    );
    expect(itemRes.status).toBe(201);
    expect(mockDbInserts).toHaveLength(2);

    // Forbidden admin-only operations
    const { POST: postCategory } = await import(
      "@/app/api/admin/categories/route"
    );
    expect(
      (
        await postCategory(
          new Request("http://localhost:3000/api/admin/categories", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: "Nova" }),
          })
        )
      ).status
    ).toBe(403);

    const { POST: postProduct } = await import(
      "@/app/api/admin/products/route"
    );
    expect(
      (
        await postProduct(
          new Request("http://localhost:3000/api/admin/products", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: "Teste" }),
          })
        )
      ).status
    ).toBe(403);

    const { DELETE: deleteProduct } = await import(
      "@/app/api/admin/products/[id]/route"
    );
    expect(
      (
        await deleteProduct(
          new Request("http://localhost:3000/api/admin/products/prod-1", {
            method: "DELETE",
          }),
          { params: Promise.resolve({ id: "prod-1" }) }
        )
      ).status
    ).toBe(403);

    const { DELETE: deleteCategory } = await import(
      "@/app/api/admin/categories/[id]/route"
    );
    expect(
      (
        await deleteCategory(
          new Request("http://localhost:3000/api/admin/categories/cat-1", {
            method: "DELETE",
          }),
          { params: Promise.resolve({ id: "cat-1" }) }
        )
      ).status
    ).toBe(403);

    const { PATCH: patchAddonGroup, DELETE: deleteAddonGroup } = await import(
      "@/app/api/admin/addon-groups/[id]/route"
    );
    expect(
      (
        await patchAddonGroup(
          new Request("http://localhost:3000/api/admin/addon-groups/grp-1", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: "Hack" }),
          }),
          { params: Promise.resolve({ id: "grp-1" }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await deleteAddonGroup(
          new Request("http://localhost:3000/api/admin/addon-groups/grp-1", {
            method: "DELETE",
          }),
          { params: Promise.resolve({ id: "grp-1" }) }
        )
      ).status
    ).toBe(403);

    const { DELETE: deleteAddonItem } = await import(
      "@/app/api/admin/addon-items/[id]/route"
    );
    expect(
      (
        await deleteAddonItem(
          new Request("http://localhost:3000/api/admin/addon-items/item-1", {
            method: "DELETE",
          }),
          { params: Promise.resolve({ id: "item-1" }) }
        )
      ).status
    ).toBe(403);

    const { GET: getDashboard } = await import(
      "@/app/api/admin/dashboard/route"
    );
    expect(
      (
        await getDashboard(
          new Request("http://localhost:3000/api/admin/dashboard")
        )
      ).status
    ).toBe(403);

    const { GET: getTeam } = await import("@/app/api/admin/team/route");
    expect((await getTeam()).status).toBe(403);
  });

  it("enforces requireStaffApi() on POST /api/admin/orders/[id]/items (blocks COURIER 403) and generates valid QR Code matrices", async () => {
    mockProfile = {
      id: "00000000-0000-4000-8000-000000000888",
      full_name: "Motoboy Teste",
      phone: "82999990001",
      role: "COURIER",
      active: true,
    };

    const { POST: appendItemsRoute } = await import(
      "@/app/api/admin/orders/[id]/items/route"
    );
    const courierRes = await appendItemsRoute(
      new Request("http://localhost:3000/api/admin/orders/ord-1/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: [] }),
      }),
      { params: Promise.resolve({ id: "ord-1" }) }
    );
    expect(courierRes.status).toBe(403);

    const qrMatrix = generateQrMatrix("https://delis.com.br/cardapio");
    expect(qrMatrix.length).toBeGreaterThanOrEqual(21);
    expect(qrMatrix[0].length).toBe(qrMatrix.length);
    // Top-left 7x7 finder pattern outer ring is dark, inner 5x5 border has light modules
    expect(qrMatrix[0][0]).toBe(true);
    expect(qrMatrix[1][1]).toBe(false);
    expect(qrMatrix[3][3]).toBe(true);

    const svg = renderQrSvgString("https://delis.com.br/cardapio");
    expect(svg.startsWith("<svg ")).toBe(true);
    expect(svg.includes("</svg>")).toBe(true);
  });
});
