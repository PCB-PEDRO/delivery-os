import { KdsBoard } from "@/components/admin/kds-board";
import { getPublicStoreSettings } from "@/lib/supabase/store-settings";

export const dynamic = "force-dynamic";

export default async function AdminDashboardPage() {
  const settings = await getPublicStoreSettings();

  return (
    <KdsBoard
      requireCourierOnDispatch={
        settings.features_json.require_courier_on_dispatch
      }
      enableWaiterReadyAlert={
        settings.features_json.enable_waiter_ready_alert
      }
      initialAutoAcceptOrders={settings.features_json.auto_accept_orders}
    />
  );
}
