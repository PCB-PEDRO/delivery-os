import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/server-admin";
import {
  cleanupStaleLocationsService,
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
    const result = await cleanupStaleLocationsService(repo);
    return NextResponse.json(result, { status: 200, headers: NO_STORE });
  } catch (err) {
    console.error("[POST /api/admin/maintenance/cleanup-gps] error:", err);
    return NextResponse.json(
      { error: "Erro ao limpar logs antigos de GPS." },
      { status: 500, headers: NO_STORE }
    );
  }
}
