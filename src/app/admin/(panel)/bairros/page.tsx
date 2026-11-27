import { redirect } from "next/navigation";
import { NeighborhoodsManager } from "@/components/admin/neighborhoods-manager";
import { getStaffSession } from "@/lib/auth/server-admin";

export const dynamic = "force-dynamic";

export default async function AdminNeighborhoodsPage() {
  const session = await getStaffSession();
  if (!session.allowed) {
    redirect("/admin/login");
  }
  if (session.profile.role !== "ADMIN") {
    redirect("/admin");
  }
  return <NeighborhoodsManager />;
}
