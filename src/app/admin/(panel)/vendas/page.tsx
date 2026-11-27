import { redirect } from "next/navigation";
import { SalesDashboard } from "@/components/admin/sales-dashboard";
import { getStaffSession } from "@/lib/auth/server-admin";

export const dynamic = "force-dynamic";

export default async function AdminSalesDashboardPage() {
  const session = await getStaffSession();
  if (!session.allowed) {
    redirect("/admin/login");
  }
  if (session.profile.role !== "ADMIN") {
    redirect("/admin");
  }
  return <SalesDashboard />;
}
