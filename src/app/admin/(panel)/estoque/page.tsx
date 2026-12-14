import { redirect } from "next/navigation";
import { InventoryManager } from "@/components/admin/inventory-manager";
import { getStaffSession } from "@/lib/auth/server-admin";

export const dynamic = "force-dynamic";

export default async function AdminInventoryPage() {
  const session = await getStaffSession();
  if (!session.allowed) {
    redirect("/admin/login");
  }
  if (session.profile.role !== "ADMIN") {
    redirect("/admin");
  }
  return <InventoryManager />;
}
