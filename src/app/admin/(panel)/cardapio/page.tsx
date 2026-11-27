import { redirect } from "next/navigation";
import { MenuManager } from "@/components/admin/menu-manager";
import { getStaffSession } from "@/lib/auth/server-admin";

export const dynamic = "force-dynamic";

export default async function AdminMenuPage() {
  const session = await getStaffSession();
  if (!session.allowed) {
    redirect("/admin/login");
  }
  if (session.profile.role !== "ADMIN") {
    redirect("/admin");
  }
  return <MenuManager />;
}
