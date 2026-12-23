import { NextResponse } from "next/server";
import { requireStaffApi } from "@/lib/auth/server-admin";
import { REMOTE_PRINT_JOB_MAX_AGE_MS } from "@/lib/domain/remote-print-jobs";
import { isMissingTableError } from "@/lib/orders/supabase-order-repository";
import { createAdminClient } from "@/lib/supabase/admin";
import type { PrintJob } from "@/types/database";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

export async function GET() {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  const minCreatedIso = new Date(
    Date.now() - REMOTE_PRINT_JOB_MAX_AGE_MS
  ).toISOString();

  const { data: jobs, error } = await admin
    .from("print_jobs")
    .select("*")
    .eq("status", "PENDING")
    .gte("created_at", minCreatedIso)
    .order("created_at", { ascending: true })
    .limit(50);

  if (error) {
    if (isMissingTableError(error)) {
      return NextResponse.json(
        { printJobs: [] },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }
    console.error("[GET /api/admin/print-jobs/pending] error:", error);
    return NextResponse.json(
      { error: "Erro ao consultar fila de impressão." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const rawJobs = (jobs ?? []) as PrintJob[];
  if (rawJobs.length === 0) {
    return NextResponse.json(
      { printJobs: [] },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  const orderIds = Array.from(new Set(rawJobs.map((j) => j.order_id)));
  const { data: orders } = await admin
    .from("orders")
    .select("id, display_number")
    .in("id", orderIds);

  const displayById = new Map<string, number>();
  for (const ord of orders ?? []) {
    displayById.set(String(ord.id), Number(ord.display_number));
  }

  const enriched: PrintJob[] = rawJobs.map((job) => ({
    ...job,
    order_display_number: displayById.get(job.order_id) ?? null,
  }));

  return NextResponse.json(
    { printJobs: enriched },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
