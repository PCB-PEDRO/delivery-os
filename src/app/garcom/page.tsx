import { redirect } from "next/navigation";
import { WaiterApp } from "@/components/waiter/waiter-app";
import { getStaffSession } from "@/lib/auth/server-admin";
import { getPublicStoreSettings } from "@/lib/supabase/store-settings";

export const dynamic = "force-dynamic";

export default async function WaiterPage() {
  const session = await getStaffSession();
  if (!session.allowed) {
    redirect("/admin/login?next=/garcom");
  }

  const settings = await getPublicStoreSettings();

  return (
    <WaiterApp
      storeName={settings.name}
      storeLogoUrl={settings.logo_url}
      operatorName={session.profile.full_name}
      enableWaiterReadyAlert={
        settings.features_json.enable_waiter_ready_alert
      }
    />
  );
}
