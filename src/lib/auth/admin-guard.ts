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
    normalized === "/admin/caixa"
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
