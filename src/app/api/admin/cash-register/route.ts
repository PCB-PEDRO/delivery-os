import { NextResponse } from "next/server";
import { requireStaffApi } from "@/lib/auth/server-admin";
import {
  calculateCashRegisterSummary,
  findBlockingOrdersForCashClose,
  type BlockingOrderForCashClose,
} from "@/lib/domain/cash-register";
import {
  formatDatabaseError,
  isMissingCashRegisterTableError,
  SupabaseCashRegisterRepository,
} from "@/lib/orders/supabase-cash-register-repository";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

export async function GET() {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;

  const repo = new SupabaseCashRegisterRepository();

  try {
    const [openRegister, recentClosed] = await Promise.all([
      repo.getOpenRegister(),
      repo.listRecentClosedRegisters(15),
    ]);

    let liveSummary = null;
    let movements: Awaited<ReturnType<typeof repo.getRegisterMovements>> = [];
    let blockingOrders: BlockingOrderForCashClose[] = [];

    if (openRegister) {
      const [orders, regMovements, globalCandidates] = await Promise.all([
        repo.getRegisterOrders(openRegister.id),
        repo.getRegisterMovements(openRegister.id),
        repo.getBlockingOrders(),
      ]);
      movements = regMovements;
      liveSummary = calculateCashRegisterSummary({
        openingBalance: openRegister.opening_balance,
        orders,
        movements: regMovements,
      });

      const combined = new Map(orders.map((o) => [o.id, o]));
      for (const ord of globalCandidates) {
        combined.set(ord.id, ord);
      }
      blockingOrders = findBlockingOrdersForCashClose(
        Array.from(combined.values())
      );
    }

    const operatorIds: (string | null | undefined)[] = [
      openRegister?.opened_by,
      ...movements.map((m) => m.created_by),
      ...recentClosed.flatMap((c) => [c.opened_by, c.closed_by]),
    ];
    const operatorNames = await repo.getProfileNamesMap(operatorIds);

    return NextResponse.json(
      {
        openCashRegister: openRegister,
        openRegister,
        liveSummary,
        blockingOrders,
        movements,
        history: recentClosed,
        recentClosed,
        operatorNames,
      },
      { headers: NO_STORE_HEADERS }
    );
  } catch (err) {
    console.error("[api/admin/cash-register] GET error:", err);

    if (isMissingCashRegisterTableError(err)) {
      return NextResponse.json(
        {
          migrationMissing: true,
          openCashRegister: null,
          openRegister: null,
          liveSummary: null,
          movements: [],
          history: [],
          recentClosed: [],
          operatorNames: {},
        },
        { headers: NO_STORE_HEADERS }
      );
    }

    const detail = formatDatabaseError(err);
    return NextResponse.json(
      {
        error: `Erro ao carregar dados do caixa: ${detail}`,
        detail,
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
