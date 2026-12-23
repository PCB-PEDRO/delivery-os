import type { OrderWithItems } from "@/app/api/admin/orders/route";
import { buildReceiptUrl, type ReceiptType } from "@/lib/domain/receipt";
import type { OrderItem, OrderStatus } from "@/types/database";

export const KITCHEN_AUTO_PRINT_SETTINGS_KEY = "kds_auto_print_kitchen";
export const KITCHEN_PRINTED_EVENTS_KEY = "kds_printed_kitchen_events_v1";
export const PRINTED_EVENT_TTL_MS = 24 * 60 * 60 * 1000;

export interface KitchenAutoPrintSettings {
  enabled: boolean;
  printNewWaiterOrders: boolean;
  printAdditions: boolean;
  printEdits: boolean;
  printMarketplaceAutoAccepted: boolean;
  printRemoteWaiterRequests: boolean;
}

export const DEFAULT_KITCHEN_AUTO_PRINT_SETTINGS: KitchenAutoPrintSettings = {
  enabled: false,
  printNewWaiterOrders: true,
  printAdditions: true,
  printEdits: true,
  printMarketplaceAutoAccepted: true,
  printRemoteWaiterRequests: true,
};

export function parseKitchenAutoPrintSettings(
  raw: string | null
): KitchenAutoPrintSettings {
  if (!raw) return { ...DEFAULT_KITCHEN_AUTO_PRINT_SETTINGS };
  try {
    const parsed = JSON.parse(raw) as Partial<KitchenAutoPrintSettings>;
    if (!parsed || typeof parsed !== "object") {
      return { ...DEFAULT_KITCHEN_AUTO_PRINT_SETTINGS };
    }
    return {
      enabled: Boolean(parsed.enabled),
      printNewWaiterOrders:
        parsed.printNewWaiterOrders !== undefined
          ? Boolean(parsed.printNewWaiterOrders)
          : DEFAULT_KITCHEN_AUTO_PRINT_SETTINGS.printNewWaiterOrders,
      printAdditions:
        parsed.printAdditions !== undefined
          ? Boolean(parsed.printAdditions)
          : DEFAULT_KITCHEN_AUTO_PRINT_SETTINGS.printAdditions,
      printEdits:
        parsed.printEdits !== undefined
          ? Boolean(parsed.printEdits)
          : DEFAULT_KITCHEN_AUTO_PRINT_SETTINGS.printEdits,
      printMarketplaceAutoAccepted:
        parsed.printMarketplaceAutoAccepted !== undefined
          ? Boolean(parsed.printMarketplaceAutoAccepted)
          : DEFAULT_KITCHEN_AUTO_PRINT_SETTINGS.printMarketplaceAutoAccepted,
      printRemoteWaiterRequests:
        parsed.printRemoteWaiterRequests !== undefined
          ? Boolean(parsed.printRemoteWaiterRequests)
          : DEFAULT_KITCHEN_AUTO_PRINT_SETTINGS.printRemoteWaiterRequests,
    };
  } catch {
    return { ...DEFAULT_KITCHEN_AUTO_PRINT_SETTINGS };
  }
}

export function prunePrintedEventsMap(
  events: Record<string, number>,
  nowMs: number = Date.now(),
  ttlMs: number = PRINTED_EVENT_TTL_MS
): Record<string, number> {
  const next: Record<string, number> = {};
  for (const [key, ts] of Object.entries(events)) {
    if (
      typeof ts === "number" &&
      !Number.isNaN(ts) &&
      nowMs - ts <= ttlMs &&
      nowMs - ts >= -60_000
    ) {
      next[key] = ts;
    }
  }
  return next;
}

export function parsePrintedEventsMap(
  raw: string | null,
  nowMs: number = Date.now()
): Record<string, number> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, number>;
    if (!parsed || typeof parsed !== "object") return {};
    return prunePrintedEventsMap(parsed, nowMs);
  } catch {
    return {};
  }
}

export function buildOrderItemFingerprint(
  item: Pick<OrderItem, "quantity" | "notes" | "addons_json" | "updated_at">
): string {
  const addonsSig = [...(item.addons_json ?? [])]
    .map(
      (a) =>
        `${a.group_id}:${a.item_id}:${Math.max(1, Number(a.quantity) || 1)}`
    )
    .sort()
    .join(",");

  return `${item.quantity}::${addonsSig}::${(item.notes ?? "").trim()}::${item.updated_at ?? ""}`;
}

export interface KitchenOrderSnapshotEntry {
  status: OrderStatus;
  paymentNotes: string;
  itemIds: Set<string>;
  itemFingerprints: Map<string, string>;
}

export interface KitchenPrintSnapshot {
  orders: Map<string, KitchenOrderSnapshotEntry>;
}

export type KitchenPrintJobKind =
  | "NEW_ORDER"
  | "ADDITION"
  | "EDIT"
  | "MARKETPLACE"
  | "REMOTE_REPRINT";

export interface KitchenPrintJob {
  eventKey: string;
  kind: KitchenPrintJobKind;
  orderId: string;
  displayNumber: number;
  url: string;
  toastMessage: string;
  remotePrintJobId?: string;
}

function buildSnapshotFromOrders(
  orders: OrderWithItems[]
): KitchenPrintSnapshot {
  const map = new Map<string, KitchenOrderSnapshotEntry>();
  for (const order of orders) {
    const itemIds = new Set<string>();
    const itemFingerprints = new Map<string, string>();
    for (const item of order.items ?? []) {
      itemIds.add(item.id);
      itemFingerprints.set(item.id, buildOrderItemFingerprint(item));
    }
    map.set(order.id, {
      status: order.status,
      paymentNotes: (order.payment_notes ?? "").trim(),
      itemIds,
      itemFingerprints,
    });
  }
  return { orders: map };
}

function hashDigest(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 33) ^ input.charCodeAt(i);
  }
  return (hash >>> 0).toString(36);
}

export function buildOrderPrintEventKey(
  orderId: string,
  receiptType: "kitchen" | "customer" = "kitchen"
): string {
  return `order:${orderId}:${receiptType}`;
}

export function buildAcceptedOrderPrintJobs(
  order: { id: string; display_number: number },
  receiptTypes: ReceiptType[],
  printedEvents: Record<string, number> = {},
  kind: KitchenPrintJobKind = "NEW_ORDER",
  customFirstToast?: string
): KitchenPrintJob[] {
  const jobs: KitchenPrintJob[] = [];

  for (let i = 0; i < receiptTypes.length; i += 1) {
    const type = receiptTypes[i];
    const eventKey = buildOrderPrintEventKey(
      order.id,
      type === "kitchen" ? "kitchen" : "customer"
    );
    if (printedEvents[eventKey]) {
      continue;
    }

    const defaultToast =
      type === "kitchen"
        ? `Imprimindo cozinha — Pedido #${order.display_number}`
        : `Imprimindo via do cliente — Pedido #${order.display_number}`;

    jobs.push({
      eventKey,
      kind,
      orderId: order.id,
      displayNumber: order.display_number,
      url: buildReceiptUrl(order.id, type, false),
      toastMessage: i === 0 && customFirstToast ? customFirstToast : defaultToast,
    });
  }

  return jobs;
}

export function buildAdditionPrintEventKey(
  orderId: string,
  addedItemIds: string[]
): string {
  return `addition:${orderId}:${[...addedItemIds].sort().join(",")}`;
}

export function detectKitchenAutoPrintJobs(
  prevSnapshot: KitchenPrintSnapshot | null,
  incomingOrders: OrderWithItems[],
  settings: KitchenAutoPrintSettings,
  printedEvents: Record<string, number>,
  nowMs: number = Date.now()
): {
  nextSnapshot: KitchenPrintSnapshot;
  jobs: KitchenPrintJob[];
  prunedPrintedEvents: Record<string, number>;
} {
  const prunedPrintedEvents = prunePrintedEventsMap(printedEvents, nowMs);
  const nextSnapshot = buildSnapshotFromOrders(incomingOrders);

  if (prevSnapshot === null || !settings.enabled) {
    return { nextSnapshot, jobs: [], prunedPrintedEvents };
  }

  const jobs: KitchenPrintJob[] = [];

  for (const order of incomingOrders) {
    const prevOrder = prevSnapshot.orders.get(order.id);
    const isMarketplace =
      order.origin === "IFOOD" || order.origin === "99FOOD";
    const isCounterOrWaiter = order.origin === "COUNTER";

    // 1. New order arriving in PREPARING (or PENDING -> PREPARING)
    const transitionedIntoPreparing =
      order.status === "PREPARING" &&
      (!prevOrder || prevOrder.status === "PENDING");

    if (transitionedIntoPreparing) {
      const isLocalCounterOrTab =
        isCounterOrWaiter &&
        (order.payment_status === "PAY_LATER" ||
          order.delivery_type === "COUNTER" ||
          order.delivery_type === "TABLE" ||
          order.delivery_type === "DINE_IN");

      if (isLocalCounterOrTab) {
        if (settings.printNewWaiterOrders) {
          jobs.push(
            ...buildAcceptedOrderPrintJobs(
              order,
              ["kitchen"],
              prunedPrintedEvents,
              "NEW_ORDER"
            )
          );
        }
      } else if (isCounterOrWaiter) {
        // Paid COUNTER order for DELIVERY or PICKUP
        if (settings.printNewWaiterOrders) {
          jobs.push(
            ...buildAcceptedOrderPrintJobs(
              order,
              ["kitchen", "delivery"],
              prunedPrintedEvents,
              "NEW_ORDER"
            )
          );
        }
      } else if (isMarketplace) {
        // Marketplace order (iFood / 99Food) auto-accepted or accepted elsewhere
        if (settings.printMarketplaceAutoAccepted) {
          jobs.push(
            ...buildAcceptedOrderPrintJobs(
              order,
              ["kitchen", "delivery"],
              prunedPrintedEvents,
              "MARKETPLACE"
            )
          );
        }
      } else if (settings.printMarketplaceAutoAccepted || settings.enabled) {
        // Storefront (OWN_MENU) accepted on another device
        jobs.push(
          ...buildAcceptedOrderPrintJobs(
            order,
            ["kitchen", "delivery"],
            prunedPrintedEvents,
            "NEW_ORDER"
          )
        );
      }
      continue;
    }

    if (!prevOrder || order.status !== "PREPARING") {
      continue;
    }

    // 2. Newly appended items in an existing PREPARING order
    const addedItemIds = (order.items ?? [])
      .filter((item) => !prevOrder.itemIds.has(item.id))
      .map((item) => item.id);

    if (addedItemIds.length > 0 && settings.printAdditions) {
      const eventKey = buildAdditionPrintEventKey(order.id, addedItemIds);
      if (!prunedPrintedEvents[eventKey]) {
        jobs.push({
          eventKey,
          kind: "ADDITION",
          orderId: order.id,
          displayNumber: order.display_number,
          url: buildReceiptUrl(
            order.id,
            "kitchen",
            false,
            addedItemIds,
            "addition"
          ),
          toastMessage: `Imprimindo ACRÉSCIMO — #${order.display_number}`,
        });
      }
    }

    // 3. Edited items or general notes on an existing PREPARING order
    const editedItemIds: string[] = [];
    const changedSignatures: string[] = [];

    for (const item of order.items ?? []) {
      if (!prevOrder.itemIds.has(item.id)) continue;
      const prevFp = prevOrder.itemFingerprints.get(item.id);
      const nextFp = buildOrderItemFingerprint(item);
      if (prevFp !== undefined && prevFp !== nextFp) {
        editedItemIds.push(item.id);
        changedSignatures.push(`${item.id}=${nextFp}`);
      }
    }

    const nextOrderNotes = (order.payment_notes ?? "").trim();
    const orderNotesChanged = nextOrderNotes !== prevOrder.paymentNotes;

    if ((editedItemIds.length > 0 || orderNotesChanged) && settings.printEdits) {
      const digest = hashDigest(
        `${changedSignatures.join("|")}::notes=${nextOrderNotes}`
      );
      const eventKey = `edit:${order.id}:${digest}`;
      if (!prunedPrintedEvents[eventKey]) {
        jobs.push({
          eventKey,
          kind: "EDIT",
          orderId: order.id,
          displayNumber: order.display_number,
          url: buildReceiptUrl(
            order.id,
            "kitchen",
            false,
            editedItemIds.length > 0 ? editedItemIds : undefined,
            "edit"
          ),
          toastMessage: `Imprimindo ALTERAÇÃO — #${order.display_number}`,
        });
      }
    }
  }

  return { nextSnapshot, jobs, prunedPrintedEvents };
}

export class SequentialPrintQueue<T extends { eventKey: string }> {
  private queue: T[] = [];
  private inFlightKey: string | null = null;
  private processing = false;
  private readonly executor: (job: T) => Promise<void>;
  private readonly onJobStart?: (job: T) => void;
  private readonly onJobError?: (job: T, error: unknown) => void;

  constructor(
    executor: (job: T) => Promise<void>,
    hooks?: {
      onJobStart?: (job: T) => void;
      onJobError?: (job: T, error: unknown) => void;
    }
  ) {
    this.executor = executor;
    this.onJobStart = hooks?.onJobStart;
    this.onJobError = hooks?.onJobError;
  }

  enqueue(jobs: T | T[]): number {
    const list = Array.isArray(jobs) ? jobs : [jobs];
    let added = 0;
    for (const job of list) {
      if (
        this.inFlightKey === job.eventKey ||
        this.queue.some((q) => q.eventKey === job.eventKey)
      ) {
        continue;
      }
      this.queue.push(job);
      added += 1;
    }
    void this.drain();
    return added;
  }

  get pendingCount(): number {
    return this.queue.length + (this.inFlightKey ? 1 : 0);
  }

  private async drain(): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    try {
      while (this.queue.length > 0) {
        const next = this.queue.shift()!;
        this.inFlightKey = next.eventKey;
        try {
          this.onJobStart?.(next);
          await this.executor(next);
        } catch (err) {
          this.onJobError?.(next, err);
        } finally {
          this.inFlightKey = null;
        }
      }
    } finally {
      this.processing = false;
    }
  }
}
