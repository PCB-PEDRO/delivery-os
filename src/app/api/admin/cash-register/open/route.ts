import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/server-admin";
import { openCashRegisterService } from "@/lib/domain/cash-register";
import { SupabaseCashRegisterRepository } from "@/lib/orders/supabase-cash-register-repository";

export const dynamic = "force-dynamic";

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
    const repo = new SupabaseCashRegisterRepository();
    const result = await openCashRegisterService(rawBody, auth.user.id, repo);

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json(result.data, { status: 201 });
  } catch (err: unknown) {
    const code =
      err && typeof err === "object" && "code" in err ? String(err.code) : "";
    if (code === "23505") {
      return NextResponse.json(
        { error: "Já existe um caixa aberto no momento." },
        { status: 409 }
      );
    }
    console.error("[api/admin/cash-register/open] POST error:", err);
    return NextResponse.json(
      { error: "Erro ao abrir caixa." },
      { status: 500 }
    );
  }
}
