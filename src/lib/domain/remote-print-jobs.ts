import { z } from "zod";
import type { KitchenPrintJob } from "@/lib/domain/kitchen-print-queue";
import { buildReceiptUrl, type ReceiptType } from "@/lib/domain/receipt";
import type { PrintJob, PrintJobReceiptType } from "@/types/database";

export const REMOTE_PRINT_JOB_MAX_AGE_MS = 5 * 60 * 1000;
export const REMOTE_PRINT_JOB_DEDUP_WINDOW_MS = 5 * 1000;
export const REMOTE_PRINT_JOB_RETENTION_MS = 48 * 60 * 60 * 1000;

export const createPrintJobSchema = z.object({
  orderId: z.string().trim().min(1, "ID do pedido obrigatório."),
  receiptType: z.enum(["kitchen", "customer", "both"]),
});

export const updatePrintJobSchema = z.object({
  status: z.enum(["PRINTED", "FAILED"]),
});

export function isRemotePrintJobFresh(
  job: Pick<PrintJob, "status" | "created_at">,
  nowMs: number = Date.now(),
  maxAgeMs: number = REMOTE_PRINT_JOB_MAX_AGE_MS
): boolean {
  if (job.status !== "PENDING") return false;
  const createdMs = new Date(job.created_at).getTime();
  if (Number.isNaN(createdMs)) return false;
  const ageMs = nowMs - createdMs;
  // Allow up to 60s of clock skew ahead
  return ageMs <= maxAgeMs && ageMs >= -60_000;
}

export function buildRemotePrintEventKey(
  jobId: string,
  slip: "kitchen" | "customer"
): string {
  return `print_job:${jobId}:${slip}`;
}

export function mapRemoteReceiptTypeToSlips(
  receiptType: PrintJobReceiptType
): Array<{ receiptType: ReceiptType; slip: "kitchen" | "customer"; label: string }> {
  if (receiptType === "kitchen") {
    return [{ receiptType: "kitchen", slip: "kitchen", label: "cozinha" }];
  }
  if (receiptType === "customer") {
    return [{ receiptType: "delivery", slip: "customer", label: "cliente/conta" }];
  }
  return [
    { receiptType: "kitchen", slip: "kitchen", label: "cozinha" },
    { receiptType: "delivery", slip: "customer", label: "cliente/conta" },
  ];
}

/**
 * Converts a remote PrintJob into sequential KDS print queue items.
 * Uses job-scoped dedup keys (`print_job:<id>:<slip>`) so reprinting an order
 * that was previously printed on acceptance is never blocked.
 */
export function buildRemotePrintQueueJobs(
  job: Pick<
    PrintJob,
    "id" | "order_id" | "receipt_type" | "status" | "created_at" | "order_display_number"
  >,
  printedEvents: Record<string, number> = {},
  nowMs: number = Date.now()
): KitchenPrintJob[] {
  if (!isRemotePrintJobFresh(job, nowMs)) {
    return [];
  }

  const displayNumber = Number(job.order_display_number ?? 0);
  const labelSuffix =
    displayNumber > 0 ? `Pedido #${displayNumber}` : "pedido";
  const slips = mapRemoteReceiptTypeToSlips(job.receipt_type);
  const queueJobs: KitchenPrintJob[] = [];

  for (const entry of slips) {
    const eventKey = buildRemotePrintEventKey(job.id, entry.slip);
    if (printedEvents[eventKey]) {
      continue;
    }

    queueJobs.push({
      eventKey,
      kind: "REMOTE_REPRINT",
      orderId: job.order_id,
      displayNumber,
      url: buildReceiptUrl(job.order_id, entry.receiptType, false),
      toastMessage: `Reimpressão garçom (${entry.label}) — ${labelSuffix}`,
      remotePrintJobId: job.id,
    });
  }

  return queueJobs;
}
