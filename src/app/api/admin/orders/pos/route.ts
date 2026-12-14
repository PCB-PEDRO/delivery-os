import { NextResponse } from "next/server";
import { requireStaffApi } from "@/lib/auth/server-admin";
import {
  createPosOrderServerSide,
  SupabasePosOrderRepository,
} from "@/lib/orders/pos-order";

export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

export async function POST(request: Request) {
  const auth = await requireStaffApi();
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
    const repo = new SupabasePosOrderRepository();
    const result = await createPosOrderServerSide(rawBody, repo, new Date(), {
      createdBy: auth.user.id,
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status, headers: NO_STORE }
      );
    }

    return NextResponse.json(result.data, { status: 201, headers: NO_STORE });
  } catch (err) {
    console.error("[api/admin/orders/pos] POST error:", err);
    return NextResponse.json(
      { error: "Não foi possível lançar o pedido de balcão." },
      { status: 500, headers: NO_STORE }
    );
  }
}
