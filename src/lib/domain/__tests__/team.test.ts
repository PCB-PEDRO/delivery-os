import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createTeamMemberSchema,
  updateTeamMemberSchema,
  validateTeamSelfModification,
} from "@/lib/domain/team";

const { mockRequireAdminApi } = vi.hoisted(() => ({
  mockRequireAdminApi: vi.fn(),
}));

vi.mock("@/lib/auth/server-admin", () => ({
  requireAdminApi: mockRequireAdminApi,
}));

import { GET as getTeam, POST as postTeam } from "@/app/api/admin/team/route";
import { PATCH as patchTeamMember } from "@/app/api/admin/team/[id]/route";

describe("team Zod schemas", () => {
  it("validates createTeamMemberSchema and normalizes email", () => {
    const valid = createTeamMemberSchema.safeParse({
      full_name: "Lucas Oliveira",
      email: "  LUCAS@Delis.com.br ",
      password: "secret123",
      phone: "82999887766",
      role: "COURIER",
    });

    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.email).toBe("lucas@delis.com.br");
      expect(valid.data.role).toBe("COURIER");
    }

    const validAttendant = createTeamMemberSchema.safeParse({
      full_name: "Ana Atendente",
      email: "ana@delis.com.br",
      password: "secret123",
      role: "ATTENDANT",
    });
    expect(validAttendant.success).toBe(true);
    if (validAttendant.success) {
      expect(validAttendant.data.role).toBe("ATTENDANT");
    }

    const shortPw = createTeamMemberSchema.safeParse({
      full_name: "Lucas",
      email: "lucas@delis.com.br",
      password: "123",
      role: "COURIER",
    });
    expect(shortPw.success).toBe(false);

    const badRole = createTeamMemberSchema.safeParse({
      full_name: "Lucas",
      email: "lucas@delis.com.br",
      password: "secret123",
      role: "OWNER",
    });
    expect(badRole.success).toBe(false);
  });

  it("handles optional password reset cleanly in updateTeamMemberSchema", () => {
    const emptyPw = updateTeamMemberSchema.safeParse({
      full_name: "Novo Nome",
      password: "   ",
    });
    expect(emptyPw.success).toBe(true);
    if (emptyPw.success) {
      expect(emptyPw.data.password).toBeUndefined();
    }

    const shortNewPw = updateTeamMemberSchema.safeParse({
      password: "123",
    });
    expect(shortNewPw.success).toBe(false);
  });
});

describe("admin self-modification protection", () => {
  it("blocks logged-in admin from deactivating or demoting their own account", () => {
    const deactivateSelf = validateTeamSelfModification({
      actingAdminId: "admin-1",
      targetUserId: "admin-1",
      nextActive: false,
      nextRole: "ADMIN",
    });
    expect(deactivateSelf.valid).toBe(false);

    const demoteSelf = validateTeamSelfModification({
      actingAdminId: "admin-1",
      targetUserId: "admin-1",
      nextActive: true,
      nextRole: "COURIER",
    });
    expect(demoteSelf.valid).toBe(false);
  });

  it("allows admin to edit their own name/phone and modify other members", () => {
    expect(
      validateTeamSelfModification({
        actingAdminId: "admin-1",
        targetUserId: "admin-1",
        nextActive: true,
        nextRole: "ADMIN",
      }).valid
    ).toBe(true);

    expect(
      validateTeamSelfModification({
        actingAdminId: "admin-1",
        targetUserId: "courier-2",
        nextActive: false,
        nextRole: "COURIER",
      }).valid
    ).toBe(true);
  });
});

describe("/api/admin/team route authorization protection", () => {
  beforeEach(() => {
    mockRequireAdminApi.mockReset();
  });

  it("blocks unauthenticated or non-admin requests with 401/403", async () => {
    mockRequireAdminApi.mockResolvedValue({
      ok: false,
      response: NextResponse.json(
        { error: "Acesso restrito a administradores ativos." },
        { status: 403 }
      ),
    });

    const getRes = await getTeam();
    expect(getRes.status).toBe(403);

    const postRes = await postTeam(
      new Request("http://localhost:3000/api/admin/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: "Teste",
          email: "teste@delis.com",
          password: "password123",
          role: "COURIER",
        }),
      })
    );
    expect(postRes.status).toBe(403);

    const patchRes = await patchTeamMember(
      new Request("http://localhost:3000/api/admin/team/user-2", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: false }),
      }),
      { params: Promise.resolve({ id: "user-2" }) }
    );
    expect(patchRes.status).toBe(403);
  });
});
