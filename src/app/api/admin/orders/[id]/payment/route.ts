import { NextResponse } from "next/server";
import { requireStaffApi } from "@/lib/auth/server-admin";
import {
  settleOrderPaymentServerSide,
  SupabasePosOrderRepository,
} from "@/lib/orders/pos-order";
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
      { error: "ID de pedido inválido." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Payload JSON inválido." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  try {
    const repo = new SupabasePosOrderRepository();
    const result = await settleOrderPaymentServerSide(id, rawBody, repo, new Date(), {
      requestedBy: auth.user.id,
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status, headers: NO_STORE_HEADERS }
      );
    }

    return NextResponse.json(result.data, {
      status: 200,
      headers: NO_STORE_HEADERS,
    });
  } catch (err) {
    console.error("[api/admin/orders/[id]/payment] PATCH error:", err);
    return NextResponse.json(
      { error: "Erro ao registrar recebimento do pedido." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
