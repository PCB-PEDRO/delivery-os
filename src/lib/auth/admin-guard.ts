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
