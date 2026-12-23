import { NextResponse } from "next/server";
import { parseAdminJson } from "@/lib/auth/admin-crud";
import { requireStaffApi } from "@/lib/auth/server-admin";
import {
  createPrintJobSchema,
  REMOTE_PRINT_JOB_DEDUP_WINDOW_MS,
  REMOTE_PRINT_JOB_RETENTION_MS,
} from "@/lib/domain/remote-print-jobs";
import { isMissingTableError } from "@/lib/orders/supabase-order-repository";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSafeUuid } from "@/lib/utils/security";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

async function runOpportunisticCleanup(
  admin: ReturnType<typeof createAdminClient>,
  nowMs: number
) {
  try {
    const retentionCutoffIso = new Date(
      nowMs - REMOTE_PRINT_JOB_RETENTION_MS
    ).toISOString();
    const finishedCutoffIso = new Date(nowMs - 5 * 60 * 1000).toISOString();

    await Promise.allSettled([
      admin.from("print_jobs").delete().lt("created_at", retentionCutoffIso),
      admin
        .from("print_jobs")
        .delete()
        .in("status", ["PRINTED", "FAILED"])
        .lt("created_at", finishedCutoffIso),
    ]);
  } catch {
    // Non-blocking opportunistic cleanup
  }
}

export async function POST(request: Request) {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;

  const json = await parseAdminJson(request);
  if (!json.ok) return json.response;

  const parsed = createPrintJobSchema.safeParse(json.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Dados inválidos." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const { orderId, receiptType } = parsed.data;
  if (!isSafeUuid(orderId)) {
    return NextResponse.json(
      { error: "ID de pedido inválido." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const admin = createAdminClient();
  const { data: order, error: orderError } = await admin
    .from("orders")
    .select("id, display_number")
    .eq("id", orderId)
    .maybeSingle();

  if (orderError) {
    console.error("[POST /api/admin/print-jobs] order lookup error:", orderError);
    return NextResponse.json(
      { error: "Erro ao verificar o pedido." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  if (!order) {
    return NextResponse.json(
      { error: "Pedido não encontrado." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const nowMs = Date.now();
  const dedupCutoffIso = new Date(
    nowMs - REMOTE_PRINT_JOB_DEDUP_WINDOW_MS
  ).toISOString();

  // Anti-spam / double-tap guard: reuse PENDING job created within the last 5 seconds
  const { data: existingJob, error: existingError } = await admin
    .from("print_jobs")
    .select("*")
    .eq("order_id", orderId)
    .eq("receipt_type", receiptType)
    .eq("status", "PENDING")
    .gte("created_at", dedupCutoffIso)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existingError && isMissingTableError(existingError)) {
    return NextResponse.json(
      {
        error:
          "Fila de impressão remota ainda não configurada no banco. Execute a migration 0016_remote_print_jobs.sql.",
      },
      { status: 503, headers: NO_STORE_HEADERS }
    );
  }

  if (!existingError && existingJob) {
    return NextResponse.json(
      {
        printJob: {
          ...existingJob,
          order_display_number: Number(order.display_number),
        },
        deduplicated: true,
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  const { data: created, error: insertError } = await admin
    .from("print_jobs")
    .insert({
      order_id: orderId,
      receipt_type: receiptType,
      status: "PENDING",
      requested_by: auth.user.id,
    })
    .select("*")
    .single();

  if (insertError) {
    if (isMissingTableError(insertError)) {
      return NextResponse.json(
        {
          error:
            "Fila de impressão remota ainda não configurada no banco. Execute a migration 0016_remote_print_jobs.sql.",
        },
        { status: 503, headers: NO_STORE_HEADERS }
      );
    }
    console.error("[POST /api/admin/print-jobs] insert error:", insertError);
    return NextResponse.json(
      { error: "Erro ao solicitar impressão." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  void runOpportunisticCleanup(admin, nowMs);

  return NextResponse.json(
    {
      printJob: {
        ...created,
        order_display_number: Number(order.display_number),
      },
      deduplicated: false,
    },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}
