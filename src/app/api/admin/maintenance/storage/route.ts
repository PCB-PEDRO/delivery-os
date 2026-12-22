import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/server-admin";
import {
  getStorageOverviewService,
  SupabaseMaintenanceRepository,
} from "@/lib/orders/maintenance-service";

export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const repo = new SupabaseMaintenanceRepository();
    const overview = await getStorageOverviewService(repo);
    return NextResponse.json(overview, { status: 200, headers: NO_STORE });
  } catch (err) {
    console.error("[GET /api/admin/maintenance/storage] error:", err);
    return NextResponse.json(
      { error: "Erro ao consultar dados de armazenamento." },
      { status: 500, headers: NO_STORE }
    );
  }
}
