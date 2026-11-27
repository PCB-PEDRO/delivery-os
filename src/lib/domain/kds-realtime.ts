import type { Order } from "@/types/database";

export type RealtimeConnectionState =
  | "CONNECTING"
  | "SUBSCRIBED"
  | "RECONNECTING";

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
      isInitialLoad: true,
    };
  }

  const newlyArrivedPending: T[] = [];
  for (const order of incomingOrders) {
    if (!seenOrderIds.has(order.id)) {
      if (order.status === "PENDING") {
        newlyArrivedPending.push(order);
      }
      nextSeenIds.add(order.id);
    }
  }

  return {
    nextSeenIds,
    newlyArrivedPending,
    isInitialLoad: false,
  };
}
