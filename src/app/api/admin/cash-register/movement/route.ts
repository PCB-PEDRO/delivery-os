import { NextResponse } from "next/server";
import { requireStaffApi } from "@/lib/auth/server-admin";
import { recordCashMovementService } from "@/lib/domain/cash-register";
import { SupabaseCashRegisterRepository } from "@/lib/orders/supabase-cash-register-repository";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = await requireStaffApi();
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
    const repo = new SupabaseCashRegisterRepository();
    const result = await recordCashMovementService(rawBody, auth.user.id, repo);

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json(result.data, { status: 201 });
  } catch (err) {
    console.error("[api/admin/cash-register/movement] POST error:", err);
    return NextResponse.json(
      { error: "Erro ao registrar movimentação." },
      { status: 500 }
    );
  }
}
