import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/server-admin";
import {
  exportOrdersCsvService,
  SupabaseMaintenanceRepository,
} from "@/lib/orders/maintenance-service";

export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

export async function GET(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const from = url.searchParams.get("from") ?? undefined;
  const to = url.searchParams.get("to") ?? undefined;

  try {
    const repo = new SupabaseMaintenanceRepository();
    const result = await exportOrdersCsvService({ from, to }, repo);
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status, headers: NO_STORE }
      );
    }

    return new NextResponse(result.csv, {
      status: 200,
      headers: {
        ...NO_STORE,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${result.filename}"`,
      },
    });
  } catch (err) {
    console.error("[GET /api/admin/maintenance/export-csv] error:", err);
    return NextResponse.json(
      { error: "Erro ao exportar histórico em CSV." },
      { status: 500, headers: NO_STORE }
    );
  }
}
