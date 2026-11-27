import { redirect } from "next/navigation";
import { TeamManager } from "@/components/admin/team-manager";
import { getStaffSession } from "@/lib/auth/server-admin";

export const dynamic = "force-dynamic";

export default async function AdminTeamPage() {
  const session = await getStaffSession();
  if (!session.allowed) {
    redirect("/admin/login");
  }
  if (session.profile.role !== "ADMIN") {
    redirect("/admin");
  }
  return <TeamManager />;
}
