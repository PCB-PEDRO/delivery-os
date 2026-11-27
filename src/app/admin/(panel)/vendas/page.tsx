import { redirect } from "next/navigation";
import { SalesDashboard } from "@/components/admin/sales-dashboard";
import { getAdminSession } from "@/lib/auth/server-admin";

export const dynamic = "force-dynamic";

export default async function AdminSalesDashboardPage() {
  const session = await getAdminSession();
  if (!session.allowed) {
    redirect("/admin/login");
  }
  return <SalesDashboard />;
}
