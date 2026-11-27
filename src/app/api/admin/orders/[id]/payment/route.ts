import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/server-admin";
import {
  settleOrderPaymentServerSide,
  SupabasePosOrderRepository,
} from "@/lib/orders/pos-order";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Payload JSON inválido." },
      { status: 400 }
    );
  }

  try {
    const repo = new SupabasePosOrderRepository();
    const result = await settleOrderPaymentServerSide(id, rawBody, repo);

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json(result.data, { status: 200 });
  } catch (err) {
    console.error("[api/admin/orders/[id]/payment] PATCH error:", err);
    return NextResponse.json(
      { error: "Erro ao registrar recebimento do pedido." },
      { status: 500 }
    );
  }
}
