"use client";

import {
  ACTIVE_ORDER_STORAGE_KEY,
  isActiveOrderExpired,
  type StoredActiveOrderTracking,
} from "@/lib/domain/tracking";

export function saveActiveOrderTracking(
  order: StoredActiveOrderTracking
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      ACTIVE_ORDER_STORAGE_KEY,
      JSON.stringify(order)
    );
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export function readActiveOrderTracking(): StoredActiveOrderTracking | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ACTIVE_ORDER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredActiveOrderTracking>;
    if (
      !parsed ||
      typeof parsed.trackingToken !== "string" ||
      typeof parsed.orderNumber !== "number" ||
      typeof parsed.createdAt !== "string"
    ) {
      window.localStorage.removeItem(ACTIVE_ORDER_STORAGE_KEY);
      return null;
    }

    if (isActiveOrderExpired(parsed.createdAt)) {
      window.localStorage.removeItem(ACTIVE_ORDER_STORAGE_KEY);
      return null;
    }

    return {
      trackingToken: parsed.trackingToken,
      orderNumber: parsed.orderNumber,
      createdAt: parsed.createdAt,
    };
  } catch {
    return null;
  }
}

export function clearActiveOrderTracking(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(ACTIVE_ORDER_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
