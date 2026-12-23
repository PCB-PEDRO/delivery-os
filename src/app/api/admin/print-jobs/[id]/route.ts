import { NextResponse } from "next/server";
import { parseAdminJson } from "@/lib/auth/admin-crud";
import { requireStaffApi } from "@/lib/auth/server-admin";
import { updatePrintJobSchema } from "@/lib/domain/remote-print-jobs";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSafeUuid } from "@/lib/utils/security";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isSafeUuid(id)) {
    return NextResponse.json(
      { error: "ID de solicitação de impressão inválido." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const json = await parseAdminJson(request);
  if (!json.ok) return json.response;

  const parsed = updatePrintJobSchema.safeParse(json.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Status inválido. Use PRINTED ou FAILED." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const admin = createAdminClient();
  const nextStatus = parsed.data.status;

  if (nextStatus === "PRINTED") {
    const nowIso = new Date().toISOString();
    const { data: claimed, error: claimError } = await admin
      .from("print_jobs")
      .update({
        status: "PRINTED",
        printed_at: nowIso,
      })
      .eq("id", id)
      .eq("status", "PENDING")
      .select("*")
      .maybeSingle();

    if (claimError) {
      console.error("[PATCH /api/admin/print-jobs/[id]] claim error:", claimError);
      return NextResponse.json(
        { error: "Erro ao atualizar status da impressão." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    if (claimed) {
      return NextResponse.json(
        { printJob: claimed, claimed: true },
        { status: 200, headers: NO_STORE_HEADERS }
      );
    }

    // Either does not exist or was already processed by another screen
    const { data: existing } = await admin
      .from("print_jobs")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (!existing) {
      return NextResponse.json(
        { error: "Solicitação de impressão não encontrada." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(
      {
        error: "Solicitação de impressão já processada.",
        alreadyProcessed: true,
        printJob: existing,
      },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  }

  // FAILED can be recorded even if the job was just claimed as PRINTED and iframe subsequently failed
  const { data: updated, error: updateError } = await admin
    .from("print_jobs")
    .update({ status: "FAILED" })
    .eq("id", id)
    .select("*")
    .maybeSingle();

  if (updateError) {
    console.error("[PATCH /api/admin/print-jobs/[id]] fail update error:", updateError);
    return NextResponse.json(
      { error: "Erro ao registrar falha de impressão." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  if (!updated) {
    return NextResponse.json(
      { error: "Solicitação de impressão não encontrada." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    { printJob: updated },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
