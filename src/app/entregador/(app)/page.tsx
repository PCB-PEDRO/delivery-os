import { redirect } from "next/navigation";
import { CourierDashboard } from "@/components/courier/courier-dashboard";
import { getCourierSession } from "@/lib/auth/server-courier";

export const dynamic = "force-dynamic";

export default async function CourierHomePage() {
  const session = await getCourierSession();
  if (!session.allowed) {
    redirect("/entregador/login");
  }

  return <CourierDashboard courierId={session.user.id} />;
}
