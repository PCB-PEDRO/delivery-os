import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/server-admin";
import {
  createPosOrderServerSide,
  SupabasePosOrderRepository,
} from "@/lib/orders/pos-order";

export async function POST(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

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
    const result = await createPosOrderServerSide(rawBody, repo);

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json(result.data, { status: 201 });
  } catch (err) {
    console.error("[api/admin/orders/pos] POST error:", err);
    return NextResponse.json(
      { error: "Não foi possível lançar o pedido de balcão." },
      { status: 500 }
    );
  }
}
