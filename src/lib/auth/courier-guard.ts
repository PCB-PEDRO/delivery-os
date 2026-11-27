import type { Profile } from "@/types/database";

export type CourierAccessReason = "OK" | "UNAUTHENTICATED" | "FORBIDDEN";

export interface CourierAccessResult {
  allowed: boolean;
  reason: CourierAccessReason;
}

export function isCourierProfile(
  profile: Pick<Profile, "role" | "active"> | null | undefined
): boolean {
  return Boolean(
    profile &&
      profile.active === true &&
      (profile.role === "COURIER" || profile.role === "ADMIN")
  );
}

export function checkCourierAccess(
  userId: string | null | undefined,
  profile: Pick<Profile, "role" | "active"> | null | undefined
): CourierAccessResult {
  if (!userId) {
    return { allowed: false, reason: "UNAUTHENTICATED" };
  }
  if (!isCourierProfile(profile)) {
    return { allowed: false, reason: "FORBIDDEN" };
  }
  return { allowed: true, reason: "OK" };
}
