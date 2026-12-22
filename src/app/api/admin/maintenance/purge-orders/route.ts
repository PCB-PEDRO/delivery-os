import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/server-admin";
import {
  purgeOldOrdersService,
  SupabaseMaintenanceRepository,
} from "@/lib/orders/maintenance-service";

export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

export async function POST(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Payload JSON inválido." },
      { status: 400, headers: NO_STORE }
    );
  }

  try {
    const repo = new SupabaseMaintenanceRepository();
    const result = await purgeOldOrdersService(rawBody, repo);
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status, headers: NO_STORE }
      );
    }

    return NextResponse.json(result.data, { status: 200, headers: NO_STORE });
  } catch (err) {
    console.error("[POST /api/admin/maintenance/purge-orders] error:", err);
    return NextResponse.json(
      { error: "Erro ao arquivar pedidos antigos." },
      { status: 500, headers: NO_STORE }
    );
  }
}
