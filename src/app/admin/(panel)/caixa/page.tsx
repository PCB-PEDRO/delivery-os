import { redirect } from "next/navigation";
import { CashRegisterManager } from "@/components/admin/cash-register-manager";
import { getAdminSession } from "@/lib/auth/server-admin";

export const dynamic = "force-dynamic";

export default async function AdminCashRegisterPage() {
  const session = await getAdminSession();
  if (!session.allowed) {
    redirect("/admin/login");
  }
  return <CashRegisterManager />;
}
