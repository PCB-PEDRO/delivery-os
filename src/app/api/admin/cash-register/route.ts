import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/server-admin";
import { calculateCashRegisterSummary } from "@/lib/domain/cash-register";
import {
  isMissingCashRegisterTableError,
  SupabaseCashRegisterRepository,
} from "@/lib/orders/supabase-cash-register-repository";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const repo = new SupabaseCashRegisterRepository();

  try {
    const [openRegister, recentClosed] = await Promise.all([
      repo.getOpenRegister(),
      repo.listRecentClosedRegisters(15),
    ]);

    let liveSummary = null;
    let movements = [] as Awaited<
      ReturnType<typeof repo.getRegisterMovements>
    >;

    if (openRegister) {
      const [orders, regMovements] = await Promise.all([
        repo.getRegisterOrders(openRegister.id),
        repo.getRegisterMovements(openRegister.id),
      ]);
      movements = regMovements;
      liveSummary = calculateCashRegisterSummary({
        openingBalance: openRegister.opening_balance,
        orders,
        movements: regMovements,
      });
    }

    const operatorIds: (string | null | undefined)[] = [
      openRegister?.opened_by,
      ...movements.map((m) => m.created_by),
      ...recentClosed.flatMap((c) => [c.opened_by, c.closed_by]),
    ];
    const operatorNames = await repo.getProfileNamesMap(operatorIds);

    return NextResponse.json(
      {
        openRegister,
        liveSummary,
        movements,
        recentClosed,
        operatorNames,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    if (isMissingCashRegisterTableError(err)) {
      return NextResponse.json(
        {
          migrationMissing: true,
          openRegister: null,
          liveSummary: null,
          movements: [],
          recentClosed: [],
          operatorNames: {},
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }
    console.error("[api/admin/cash-register] GET error:", err);
    return NextResponse.json(
      { error: "Erro ao carregar dados do caixa." },
      { status: 500 }
    );
  }
}
