import { NextResponse } from "next/server";
import { requireStaffApi } from "@/lib/auth/server-admin";
import {
  editOrderItemServerSide,
  SupabaseEditOrderItemRepository,
} from "@/lib/orders/edit-order-item";
import { isSafeUuid } from "@/lib/utils/security";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; itemId: string }> }
) {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;

  const { id, itemId } = await context.params;
  if (!isSafeUuid(id) || !isSafeUuid(itemId)) {
    return NextResponse.json(
      { error: "Identificador de pedido ou item inválido." },
      { status: 400 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const result = await editOrderItemServerSide(
    id,
    itemId,
    rawBody,
    new SupabaseEditOrderItemRepository(),
    { editedBy: auth.user.id }
  );

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status }
    );
  }

  return NextResponse.json(result.data, { status: 200 });
}
