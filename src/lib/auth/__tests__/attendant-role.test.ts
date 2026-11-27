import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkAdminAccess,
  checkStaffAccess,
  isAdminProfile,
  isAttendantAllowedAdminPath,
  isAttendantProfile,
  isStaffProfile,
} from "@/lib/auth/admin-guard";
import type { Profile } from "@/types/database";

let mockAuthUser: { id: string; email?: string } | null = null;
let mockProfile: Profile | null = null;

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
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: mockProfile,
            error: null,
          }),
        }),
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

  it("enforces operational-only admin routes for ATTENDANT", () => {
    // Allowed operational paths
    expect(isAttendantAllowedAdminPath("/admin")).toBe(true);
    expect(isAttendantAllowedAdminPath("/admin/")).toBe(true);
    expect(isAttendantAllowedAdminPath("/admin/login")).toBe(true);
    expect(isAttendantAllowedAdminPath("/admin/pedidos")).toBe(true);
    expect(isAttendantAllowedAdminPath("/admin/caixa")).toBe(true);
    expect(isAttendantAllowedAdminPath("/admin/caixa/reg-123/cupom")).toBe(
      true
    );
    expect(isAttendantAllowedAdminPath("/admin/pedidos/ord-456/cupom")).toBe(
      true
    );

    // Blocked managerial paths
    expect(isAttendantAllowedAdminPath("/admin/vendas")).toBe(false);
    expect(isAttendantAllowedAdminPath("/admin/cardapio")).toBe(false);
    expect(isAttendantAllowedAdminPath("/admin/equipe")).toBe(false);
    expect(isAttendantAllowedAdminPath("/admin/configuracoes")).toBe(false);
    expect(isAttendantAllowedAdminPath("/admin/personalizacao")).toBe(false);
    expect(isAttendantAllowedAdminPath("/admin/cupons")).toBe(false);
    expect(isAttendantAllowedAdminPath("/admin/bairros")).toBe(false);
    expect(isAttendantAllowedAdminPath("/admin/ifood")).toBe(false);
    expect(isAttendantAllowedAdminPath("/admin/pedidos/ord-456/editar")).toBe(
      false
    );
    expect(isAttendantAllowedAdminPath("/admin/caixa/reg-123/outro")).toBe(
      false
    );
  });
});

describe("API handler enforcement for ATTENDANT vs ADMIN", () => {
  beforeEach(() => {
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

  it("allows ATTENDANT on requireStaffApi and GET /api/admin/me", async () => {
    const { requireStaffApi } = await import("@/lib/auth/server-admin");
    const staffResult = await requireStaffApi();
    expect(staffResult.ok).toBe(true);
    if (staffResult.ok) {
      expect(staffResult.profile.role).toBe("ATTENDANT");
    }

    const { GET: getMe } = await import("@/app/api/admin/me/route");
    const res = await getMe();
    expect(res.status).toBe(200);
    const json = (await res.json()) as { profile?: Profile };
    expect(json.profile?.role).toBe("ATTENDANT");
  });

  it("returns HTTP 403 for ATTENDANT on ADMIN-only routes (dashboard, team, products)", async () => {
    const { requireAdminApi } = await import("@/lib/auth/server-admin");
    const adminResult = await requireAdminApi();
    expect(adminResult.ok).toBe(false);
    if (!adminResult.ok) {
      expect(adminResult.response.status).toBe(403);
    }

    const { GET: getDashboard } = await import(
      "@/app/api/admin/dashboard/route"
    );
    const dashRes = await getDashboard(
      new Request("http://localhost:3000/api/admin/dashboard")
    );
    expect(dashRes.status).toBe(403);

    const { GET: getTeam } = await import("@/app/api/admin/team/route");
    const teamRes = await getTeam();
    expect(teamRes.status).toBe(403);

    const { POST: postProduct } = await import(
      "@/app/api/admin/products/route"
    );
    const prodRes = await postProduct(
      new Request("http://localhost:3000/api/admin/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Teste" }),
      })
    );
    expect(prodRes.status).toBe(403);
  });
});
