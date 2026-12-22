import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/server-admin";
import {
  consolidateMonthlySummariesService,
  SupabaseMaintenanceRepository,
} from "@/lib/orders/maintenance-service";

export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

export async function POST() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const repo = new SupabaseMaintenanceRepository();
    const result = await consolidateMonthlySummariesService(repo);
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status, headers: NO_STORE }
      );
    }
    return NextResponse.json(
      {
        summaries: result.summaries,
        updatedMonths: result.updatedMonths,
      },
      { status: 200, headers: NO_STORE }
    );
  } catch (err) {
    console.error("[POST /api/admin/maintenance/consolidate] error:", err);
    return NextResponse.json(
      { error: "Erro ao consolidar resumos mensais." },
      { status: 500, headers: NO_STORE }
    );
  }
}
