import { redirect } from "next/navigation";
import { WaiterApp } from "@/components/waiter/waiter-app";
import { getStaffSession } from "@/lib/auth/server-admin";
import { getStorefrontData } from "@/lib/supabase/storefront";

export const dynamic = "force-dynamic";

export default async function WaiterPage() {
  const session = await getStaffSession();
  if (!session.allowed) {
    redirect("/admin/login?next=/garcom");
  }

  const { settings } = await getStorefrontData();

  return (
    <WaiterApp
      storeName={settings.name}
      operatorName={session.profile.full_name}
    />
  );
}
