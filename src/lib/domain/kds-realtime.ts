import type { Order, OrderStatus } from "@/types/database";

export type RealtimeConnectionState =
  | "CONNECTING"
  | "SUBSCRIBED"
  | "RECONNECTING";

export const URGENT_PENDING_THRESHOLD_MS = 5 * 60 * 1000;
export const WAITER_READY_ALERT_WINDOW_MS = 5 * 60 * 1000;

export function mapSupabaseChannelStatus(
  status: string
): RealtimeConnectionState {
  if (status === "SUBSCRIBED") {
    return "SUBSCRIBED";
  }
  if (
    status === "TIMED_OUT" ||
    status === "CHANNEL_ERROR" ||
    status === "CLOSED"
  ) {
    return "RECONNECTING";
  }
  return "CONNECTING";
}

export function getRealtimeBadgeMeta(state: RealtimeConnectionState): {
  label: string;
  tone: "live" | "reconnecting" | "connecting";
} {
  switch (state) {
    case "SUBSCRIBED":
      return { label: "Ao vivo", tone: "live" };
    case "RECONNECTING":
      return { label: "Reconectando...", tone: "reconnecting" };
    case "CONNECTING":
      return { label: "Conectando...", tone: "connecting" };
  }
}

export function detectNewOrders<
  T extends Pick<Order, "id" | "status" | "origin">,
>(
  seenOrderIds: Set<string> | null,
  incomingOrders: T[]
): {
  nextSeenIds: Set<string>;
  newlyArrivedPending: T[];
  newlyArrivedPreparing: T[];
  isInitialLoad: boolean;
} {
  const nextSeenIds = new Set(seenOrderIds ?? []);

  if (seenOrderIds === null) {
    for (const order of incomingOrders) {
      nextSeenIds.add(order.id);
    }
    return {
      nextSeenIds,
      newlyArrivedPending: [],
      newlyArrivedPreparing: [],
      isInitialLoad: true,
    };
  }

  const newlyArrivedPending: T[] = [];
  const newlyArrivedPreparing: T[] = [];
  for (const order of incomingOrders) {
    if (!seenOrderIds.has(order.id)) {
      if (order.status === "PENDING") {
        newlyArrivedPending.push(order);
      } else if (order.status === "PREPARING") {
        newlyArrivedPreparing.push(order);
      }
      nextSeenIds.add(order.id);
    }
  }

  return {
    nextSeenIds,
    newlyArrivedPending,
    newlyArrivedPreparing,
    isInitialLoad: false,
  };
}

export function detectNewlyReadyOrders<
  T extends Pick<Order, "id" | "status">,
>(
  seenReadyIds: Set<string> | null,
  incomingOrders: T[]
): {
  nextReadyIds: Set<string>;
  newlyReadyOrders: T[];
  isInitialLoad: boolean;
} {
  const currentReady = incomingOrders.filter((o) => o.status === "READY");
  const nextReadyIds = new Set(currentReady.map((o) => o.id));

  if (seenReadyIds === null) {
    return {
      nextReadyIds,
      newlyReadyOrders: [],
      isInitialLoad: true,
    };
  }

  const newlyReadyOrders = currentReady.filter((o) => !seenReadyIds.has(o.id));
  return {
    nextReadyIds,
    newlyReadyOrders,
    isInitialLoad: false,
  };
}

export interface WaiterReadyTrackerState {
  statusById: Map<string, OrderStatus>;
  alertedKeys: Set<string>;
}

export function detectWaiterReadyAlerts<
  T extends Pick<
    Order,
    "id" | "status" | "delivery_type" | "delivered_at" | "created_at"
  >,
>(
  prevState: WaiterReadyTrackerState | null,
  incomingOrders: T[],
  nowMs: number = Date.now(),
  recentWindowMs: number = WAITER_READY_ALERT_WINDOW_MS
): {
  nextStatusById: Map<string, OrderStatus>;
  nextAlertedKeys: Set<string>;
  newlyAlertedOrders: Array<{ alertKey: string; order: T }>;
} {
  const nextStatusById = new Map<string, OrderStatus>();
  const nextAlertedKeys = new Set(prevState?.alertedKeys ?? []);
  const newlyAlertedOrders: Array<{ alertKey: string; order: T }> = [];

  for (const order of incomingOrders) {
    nextStatusById.set(order.id, order.status);

    if (order.delivery_type === "DELIVERY") {
      continue;
    }

    if (order.status !== "CONCLUDED" && order.status !== "READY") {
      continue;
    }

    const alertKey = `${order.id}:${order.delivered_at ?? order.status}`;
    if (nextAlertedKeys.has(alertKey)) {
      continue;
    }

    const prevStatus = prevState?.statusById.get(order.id);
    const transitionedToDoneNow =
      prevStatus !== undefined &&
      prevStatus !== "CONCLUDED" &&
      prevStatus !== "READY";

    let isRecentlyReady = order.status === "READY";
    if (!isRecentlyReady && order.delivered_at) {
      const deliveredMs = new Date(order.delivered_at).getTime();
      if (!Number.isNaN(deliveredMs)) {
        const elapsed = nowMs - deliveredMs;
        if (elapsed >= -60_000 && elapsed <= recentWindowMs) {
          isRecentlyReady = true;
        }
      }
    }

    if (transitionedToDoneNow || isRecentlyReady) {
      nextAlertedKeys.add(alertKey);
      newlyAlertedOrders.push({ alertKey, order });
    }
  }

  return {
    nextStatusById,
    nextAlertedKeys,
    newlyAlertedOrders,
  };
}

export function isOrderPendingOverdue(
  order: Pick<Order, "status" | "created_at">,
  nowMs: number = Date.now(),
  thresholdMs: number = URGENT_PENDING_THRESHOLD_MS
): boolean {
  if (order.status !== "PENDING") return false;
  const createdMs = new Date(order.created_at).getTime();
  if (Number.isNaN(createdMs)) return false;
  return nowMs - createdMs >= thresholdMs;
}

export function findOverduePendingOrders<
  T extends Pick<Order, "id" | "status" | "created_at">,
>(
  orders: T[],
  nowMs: number = Date.now(),
  thresholdMs: number = URGENT_PENDING_THRESHOLD_MS
): T[] {
  return orders.filter((order) =>
    isOrderPendingOverdue(order, nowMs, thresholdMs)
  );
}

/**
 * Selects newly arrived PENDING orders across all channels (Site, iFood, 99Food, etc.)
 * that are eligible for KDS auto-accept. Never auto-accepts pre-existing orders on
 * initial load or orders already being accepted concurrently.
 */
export function selectOrdersEligibleForAutoAccept<
  T extends Pick<Order, "id" | "status" | "origin">,
>(params: {
  enabled: boolean;
  isInitialLoad: boolean;
  newlyArrivedPending: T[];
  inFlightOrderIds: ReadonlySet<string>;
}): T[] {
  if (!params.enabled || params.isInitialLoad) {
    return [];
  }

  const seen = new Set<string>();
  const eligible: T[] = [];

  for (const order of params.newlyArrivedPending) {
    if (order.status !== "PENDING") continue;
    if (params.inFlightOrderIds.has(order.id)) continue;
    if (seen.has(order.id)) continue;
    seen.add(order.id);
    eligible.push(order);
  }

  return eligible;
}
