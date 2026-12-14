import { redirect } from "next/navigation";
import { TeamManager } from "@/components/admin/team-manager";
import { getStaffSession } from "@/lib/auth/server-admin";

export const dynamic = "force-dynamic";

export default async function AdminCouriersPage() {
  const session = await getStaffSession();
  if (!session.allowed) {
    redirect("/admin/login");
  }
  if (session.profile.role !== "ADMIN") {
    redirect("/admin");
  }

  return (
    <TeamManager
      initialRoleFilter="COURIER"
      title="Entregadores"
      subtitle="Gerencie entregadores e acompanhe a localização ao vivo durante as rotas."
    />
  );
}
