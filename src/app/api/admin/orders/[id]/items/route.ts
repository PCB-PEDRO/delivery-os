import { NextResponse } from "next/server";
import { requireStaffApi } from "@/lib/auth/server-admin";
import {
  appendOrderItemsServerSide,
  SupabasePosOrderRepository,
} from "@/lib/orders/pos-order";
import { isSafeUuid } from "@/lib/utils/security";

export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isSafeUuid(id)) {
    return NextResponse.json(
      { error: "ID de pedido inválido." },
      { status: 400, headers: NO_STORE }
    );
  }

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
    const repo = new SupabasePosOrderRepository();
    const result = await appendOrderItemsServerSide(id, rawBody, repo);

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status, headers: NO_STORE }
      );
    }

    return NextResponse.json(result.data, { status: 201, headers: NO_STORE });
  } catch (err) {
    console.error("[api/admin/orders/[id]/items] POST error:", err);
    return NextResponse.json(
      { error: "Não foi possível adicionar itens ao pedido." },
      { status: 500, headers: NO_STORE }
    );
  }
}
