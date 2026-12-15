import { notFound, redirect } from "next/navigation";
import { CashClosingReceipt } from "@/components/admin/cash-closing-receipt";
import { getStaffSession } from "@/lib/auth/server-admin";
import { calculateCashRegisterSummary } from "@/lib/domain/cash-register";
import { SupabaseCashRegisterRepository } from "@/lib/orders/supabase-cash-register-repository";
import { getPublicStoreSettings } from "@/lib/supabase/store-settings";

export const dynamic = "force-dynamic";

export default async function CashRegisterClosingReceiptPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ autoprint?: string }>;
}) {
  const session = await getStaffSession();
  if (!session.allowed) {
    redirect("/admin/login");
  }

  const { id } = await params;
  const { autoprint } = await searchParams;
  const repo = new SupabaseCashRegisterRepository();

  const [register, storeSettings] = await Promise.all([
    repo.getRegisterById(id),
    getPublicStoreSettings(),
  ]);

  if (!register) {
    notFound();
  }

  let summary = register.summary_json;
  if (!summary) {
    const [orders, movements] = await Promise.all([
      repo.getRegisterOrders(register.id),
      repo.getRegisterMovements(register.id),
    ]);
    summary = calculateCashRegisterSummary({
      openingBalance: register.opening_balance,
      orders,
      movements,
      countedCash: register.counted_cash,
    });
  }

  const namesMap = await repo.getProfileNamesMap([
    register.opened_by,
    register.closed_by,
  ]);

  return (
    <CashClosingReceipt
      register={register}
      summary={summary}
      settings={storeSettings}
      openedByName={
        (register.opened_by && namesMap[register.opened_by]) || "Admin"
      }
      closedByName={
        (register.closed_by && namesMap[register.closed_by]) ||
        (register.opened_by && namesMap[register.opened_by]) ||
        "Admin"
      }
      autoPrint={autoprint === "1"}
    />
  );
}
