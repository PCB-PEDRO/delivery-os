import type { Profile } from "@/types/database";

export type AdminAccessReason = "OK" | "UNAUTHENTICATED" | "FORBIDDEN";

export interface AdminAccessResult {
  allowed: boolean;
  reason: AdminAccessReason;
}

export function isAdminProfile(
  profile: Pick<Profile, "role" | "active"> | null | undefined
): boolean {
  return Boolean(profile && profile.active === true && profile.role === "ADMIN");
}

export function isAttendantProfile(
  profile: Pick<Profile, "role" | "active"> | null | undefined
): boolean {
  return Boolean(
    profile && profile.active === true && profile.role === "ATTENDANT"
  );
}

export function isStaffProfile(
  profile: Pick<Profile, "role" | "active"> | null | undefined
): boolean {
  return Boolean(
    profile &&
      profile.active === true &&
      (profile.role === "ADMIN" || profile.role === "ATTENDANT")
  );
}

export function checkAdminAccess(
  userId: string | null | undefined,
  profile: Pick<Profile, "role" | "active"> | null | undefined
): AdminAccessResult {
  if (!userId) {
    return { allowed: false, reason: "UNAUTHENTICATED" };
  }
  if (!isAdminProfile(profile)) {
    return { allowed: false, reason: "FORBIDDEN" };
  }
  return { allowed: true, reason: "OK" };
}

export function checkStaffAccess(
  userId: string | null | undefined,
  profile: Pick<Profile, "role" | "active"> | null | undefined
): AdminAccessResult {
  if (!userId) {
    return { allowed: false, reason: "UNAUTHENTICATED" };
  }
  if (!isStaffProfile(profile)) {
    return { allowed: false, reason: "FORBIDDEN" };
  }
  return { allowed: true, reason: "OK" };
}

export function isAttendantAllowedAdminPath(pathname: string): boolean {
  const normalized = pathname.replace(/\/+$/, "") || "/";

  if (
    normalized === "/admin" ||
    normalized === "/admin/login" ||
    normalized === "/admin/pedidos" ||
    normalized === "/admin/caixa" ||
    normalized === "/admin/cardapio" ||
    normalized === "/admin/cupons" ||
    normalized === "/garcom"
  ) {
    return true;
  }

  if (
    /^\/admin\/pedidos\/[^/]+\/cupom$/.test(normalized) ||
    /^\/admin\/caixa\/[^/]+\/cupom$/.test(normalized)
  ) {
    return true;
  }

  return false;
}

const AVAILABILITY_KEYS = new Set(["available", "active", "is_available"]);

export function parseAttendantAvailabilityPatch(rawBody: unknown):
  | { ok: true; available: boolean }
  | { ok: false; status: 400 | 403; error: string } {
  if (
    typeof rawBody !== "object" ||
    rawBody === null ||
    Array.isArray(rawBody)
  ) {
    return {
      ok: false,
      status: 400,
      error: "Informe apenas o status de disponibilidade (boolean).",
    };
  }

  const record = rawBody as Record<string, unknown>;
  const keys = Object.keys(record);

  if (keys.length === 0) {
    return {
      ok: false,
      status: 400,
      error: "Informe apenas o status de disponibilidade (boolean).",
    };
  }

  for (const key of keys) {
    if (!AVAILABILITY_KEYS.has(key)) {
      return {
        ok: false,
        status: 403,
        error:
          "Atendentes só podem pausar ou reativar a disponibilidade do item.",
      };
    }
  }

  let resolved: boolean | null = null;
  for (const key of keys) {
    const val = record[key];
    if (typeof val !== "boolean") {
      return {
        ok: false,
        status: 400,
        error: "Informe apenas o status de disponibilidade (boolean).",
      };
    }
    if (resolved !== null && resolved !== val) {
      return {
        ok: false,
        status: 400,
        error: "Informe apenas o status de disponibilidade (boolean).",
      };
    }
    resolved = val;
  }

  return { ok: true, available: resolved as boolean };
}
