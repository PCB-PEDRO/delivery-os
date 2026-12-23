import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_KITCHEN_AUTO_PRINT_SETTINGS,
  parseKitchenAutoPrintSettings,
  SequentialPrintQueue,
  type KitchenPrintJob,
} from "@/lib/domain/kitchen-print-queue";
import {
  buildRemotePrintEventKey,
  buildRemotePrintQueueJobs,
  isRemotePrintJobFresh,
  REMOTE_PRINT_JOB_MAX_AGE_MS,
} from "@/lib/domain/remote-print-jobs";
import type { PrintJob } from "@/types/database";

const VALID_ORDER_ID = "11111111-1111-4111-8111-111111111111";
const VALID_JOB_ID = "22222222-2222-4222-8222-222222222222";

const mocks = vi.hoisted(() => ({
  requireStaffApi: vi.fn(),
  orderLookup: vi.fn(),
  dedupLookup: vi.fn(),
  jobInsert: vi.fn(),
  jobClaimUpdate: vi.fn(),
  jobExistingLookup: vi.fn(),
  jobFailUpdate: vi.fn(),
}));

vi.mock("@/lib/auth/server-admin", () => ({
  requireStaffApi: mocks.requireStaffApi,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === "orders") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => mocks.orderLookup(),
            }),
          }),
        };
      }
      if (table === "print_jobs") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  gte: () => ({
                    order: () => ({
                      limit: () => ({
                        maybeSingle: () => mocks.dedupLookup(),
                      }),
                    }),
                  }),
                }),
              }),
              maybeSingle: () => mocks.jobExistingLookup(),
            }),
          }),
          insert: (payload: Record<string, unknown>) => ({
            select: () => ({
              single: () => mocks.jobInsert(payload),
            }),
          }),
          update: (payload: Record<string, unknown>) => ({
            eq: () => {
              if (payload.status === "PRINTED") {
                return {
                  eq: () => ({
                    select: () => ({
                      maybeSingle: () => mocks.jobClaimUpdate(payload),
                    }),
                  }),
                };
              }
              return {
                select: () => ({
                  maybeSingle: () => mocks.jobFailUpdate(payload),
                }),
              };
            },
          }),
          delete: () => ({
            lt: async () => ({ error: null }),
            in: () => ({
              lt: async () => ({ error: null }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
  }),
}));

import { PATCH as patchPrintJob } from "@/app/api/admin/print-jobs/[id]/route";
import { POST as postPrintJob } from "@/app/api/admin/print-jobs/route";

describe("POST /api/admin/print-jobs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks anonymous requests with 401 and rejects invalid UUIDs with 400", async () => {
    mocks.requireStaffApi.mockResolvedValueOnce({
      ok: false,
      response: NextResponse.json({ error: "Não autenticado." }, { status: 401 }),
    });
    const unauthRes = await postPrintJob(
      new Request("http://localhost/api/admin/print-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: VALID_ORDER_ID, receiptType: "customer" }),
      })
    );
    expect(unauthRes.status).toBe(401);

    mocks.requireStaffApi.mockResolvedValueOnce({
      ok: true,
      user: { id: "u-waiter" },
      profile: { role: "ATTENDANT", active: true },
    });
    const badUuidRes = await postPrintJob(
      new Request("http://localhost/api/admin/print-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: "not-a-uuid", receiptType: "customer" }),
      })
    );
    expect(badUuidRes.status).toBe(400);
  });

  it("accepts ATTENDANT and ADMIN (201) and deduplicates repeated requests within 5 seconds", async () => {
    for (const role of ["ATTENDANT", "ADMIN"] as const) {
      mocks.requireStaffApi.mockResolvedValueOnce({
        ok: true,
        user: { id: `u-${role}` },
        profile: { role, active: true },
      });
      mocks.orderLookup.mockResolvedValueOnce({
        data: { id: VALID_ORDER_ID, display_number: 42 },
        error: null,
      });
      mocks.dedupLookup.mockResolvedValueOnce({ data: null, error: null });
      mocks.jobInsert.mockImplementationOnce(async (payload: Record<string, unknown>) => ({
        data: {
          id: VALID_JOB_ID,
          ...payload,
          created_at: new Date().toISOString(),
          printed_at: null,
        },
        error: null,
      }));

      const res = await postPrintJob(
        new Request("http://localhost/api/admin/print-jobs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderId: VALID_ORDER_ID, receiptType: "both" }),
        })
      );
      expect(res.status).toBe(201);
      const body = (await res.json()) as {
        printJob: PrintJob;
        deduplicated: boolean;
      };
      expect(body.deduplicated).toBe(false);
      expect(body.printJob.receipt_type).toBe("both");
      expect(body.printJob.order_display_number).toBe(42);
    }

    // Duplicate tap inside 5s returns existing job without inserting again
    mocks.requireStaffApi.mockResolvedValueOnce({
      ok: true,
      user: { id: "u-ATTENDANT" },
      profile: { role: "ATTENDANT", active: true },
    });
    mocks.orderLookup.mockResolvedValueOnce({
      data: { id: VALID_ORDER_ID, display_number: 42 },
      error: null,
    });
    mocks.dedupLookup.mockResolvedValueOnce({
      data: {
        id: VALID_JOB_ID,
        order_id: VALID_ORDER_ID,
        receipt_type: "both",
        status: "PENDING",
        requested_by: "u-ATTENDANT",
        created_at: new Date().toISOString(),
        printed_at: null,
      },
      error: null,
    });

    const dedupRes = await postPrintJob(
      new Request("http://localhost/api/admin/print-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: VALID_ORDER_ID, receiptType: "both" }),
      })
    );
    expect(dedupRes.status).toBe(200);
    const dedupBody = (await dedupRes.json()) as { deduplicated: boolean };
    expect(dedupBody.deduplicated).toBe(true);
    expect(mocks.jobInsert).toHaveBeenCalledTimes(2);
  });

  it("returns 404 when the target order does not exist", async () => {
    mocks.requireStaffApi.mockResolvedValueOnce({
      ok: true,
      user: { id: "u-admin" },
      profile: { role: "ADMIN", active: true },
    });
    mocks.orderLookup.mockResolvedValueOnce({ data: null, error: null });

    const res = await postPrintJob(
      new Request("http://localhost/api/admin/print-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: VALID_ORDER_ID, receiptType: "kitchen" }),
      })
    );
    expect(res.status).toBe(404);
  });
});

describe("PATCH /api/admin/print-jobs/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("atomically transitions PENDING -> PRINTED and returns 409 on a concurrent second claim", async () => {
    mocks.requireStaffApi.mockResolvedValue({
      ok: true,
      user: { id: "u-kds" },
      profile: { role: "ADMIN", active: true },
    });

    // First claim succeeds
    mocks.jobClaimUpdate.mockResolvedValueOnce({
      data: {
        id: VALID_JOB_ID,
        order_id: VALID_ORDER_ID,
        receipt_type: "customer",
        status: "PRINTED",
        printed_at: new Date().toISOString(),
      },
      error: null,
    });
    const first = await patchPrintJob(
      new Request(`http://localhost/api/admin/print-jobs/${VALID_JOB_ID}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "PRINTED" }),
      }),
      { params: Promise.resolve({ id: VALID_JOB_ID }) }
    );
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as { claimed: boolean };
    expect(firstBody.claimed).toBe(true);

    // Second concurrent claim sees 0 rows updated, finds PRINTED row -> 409
    mocks.jobClaimUpdate.mockResolvedValueOnce({ data: null, error: null });
    mocks.jobExistingLookup.mockResolvedValueOnce({
      data: {
        id: VALID_JOB_ID,
        order_id: VALID_ORDER_ID,
        receipt_type: "customer",
        status: "PRINTED",
      },
      error: null,
    });
    const second = await patchPrintJob(
      new Request(`http://localhost/api/admin/print-jobs/${VALID_JOB_ID}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "PRINTED" }),
      }),
      { params: Promise.resolve({ id: VALID_JOB_ID }) }
    );
    expect(second.status).toBe(409);
    const secondBody = (await second.json()) as { alreadyProcessed: boolean };
    expect(secondBody.alreadyProcessed).toBe(true);
  });
});

describe("Remote print job KDS queue helpers", () => {
  it("enqueues both kitchen and customer slips using job-scoped keys (allowing reprint of previously printed orders)", async () => {
    const nowMs = Date.now();
    const job: PrintJob = {
      id: VALID_JOB_ID,
      order_id: VALID_ORDER_ID,
      receipt_type: "both",
      status: "PENDING",
      requested_by: "u-waiter",
      created_at: new Date(nowMs - 5000).toISOString(),
      printed_at: null,
      order_display_number: 88,
    };

    // Even if order acceptance slips were already printed, remote reprint still queues both
    const alreadyPrintedAcceptance = {
      [`order:${VALID_ORDER_ID}:kitchen`]: nowMs - 60_000,
      [`order:${VALID_ORDER_ID}:customer`]: nowMs - 59_000,
    };

    const jobs = buildRemotePrintQueueJobs(job, alreadyPrintedAcceptance, nowMs);
    expect(jobs).toHaveLength(2);
    expect(jobs[0].eventKey).toBe(buildRemotePrintEventKey(VALID_JOB_ID, "kitchen"));
    expect(jobs[0].url).toContain("type=kitchen");
    expect(jobs[0].remotePrintJobId).toBe(VALID_JOB_ID);
    expect(jobs[1].eventKey).toBe(buildRemotePrintEventKey(VALID_JOB_ID, "customer"));
    expect(jobs[1].url).toContain("type=delivery");
    expect(jobs[1].remotePrintJobId).toBe(VALID_JOB_ID);

    // Executing through SequentialPrintQueue runs strictly kitchen -> customer
    const trace: string[] = [];
    const queue = new SequentialPrintQueue<KitchenPrintJob>(async (item) => {
      trace.push(`start:${item.eventKey}`);
      await new Promise((r) => setTimeout(r, 10));
      trace.push(`end:${item.eventKey}`);
    });
    expect(queue.enqueue(jobs)).toBe(2);
    await new Promise((r) => setTimeout(r, 60));
    expect(trace).toEqual([
      `start:print_job:${VALID_JOB_ID}:kitchen`,
      `end:print_job:${VALID_JOB_ID}:kitchen`,
      `start:print_job:${VALID_JOB_ID}:customer`,
      `end:print_job:${VALID_JOB_ID}:customer`,
    ]);
  });

  it("ignores jobs older than 5 minutes and defaults printRemoteWaiterRequests to true", () => {
    const nowMs = Date.now();
    const staleJob: PrintJob = {
      id: VALID_JOB_ID,
      order_id: VALID_ORDER_ID,
      receipt_type: "customer",
      status: "PENDING",
      requested_by: "u-waiter",
      created_at: new Date(nowMs - REMOTE_PRINT_JOB_MAX_AGE_MS - 1000).toISOString(),
      printed_at: null,
      order_display_number: 99,
    };

    expect(isRemotePrintJobFresh(staleJob, nowMs)).toBe(false);
    expect(buildRemotePrintQueueJobs(staleJob, {}, nowMs)).toEqual([]);
    expect(DEFAULT_KITCHEN_AUTO_PRINT_SETTINGS.printRemoteWaiterRequests).toBe(true);
    expect(parseKitchenAutoPrintSettings(JSON.stringify({ enabled: true })).printRemoteWaiterRequests).toBe(true);
  });
});
