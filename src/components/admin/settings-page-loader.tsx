import { redirect } from "next/navigation";
import { SettingsManager } from "@/components/admin/settings-manager";
import { getStaffSession } from "@/lib/auth/server-admin";
import { getIfoodConfigStatus } from "@/lib/ifood/config";
import { getNinetyNineFoodConfigStatus } from "@/lib/integrations/99food/config";
import { fetchStoreSettingsFromDb } from "@/lib/supabase/store-settings";

export async function AdminSettingsPageLoader() {
  const session = await getStaffSession();
  if (!session.allowed) {
    redirect("/admin/login");
  }
  if (session.profile.role !== "ADMIN") {
    redirect("/admin");
  }

  const [storeResult, ifoodConfig, ninetyNineFoodConfig] = await Promise.all([
    fetchStoreSettingsFromDb(),
    Promise.resolve(getIfoodConfigStatus()),
    Promise.resolve(getNinetyNineFoodConfigStatus()),
  ]);

  return (
    <SettingsManager
      initialSettings={storeResult.settings}
      initialIfoodConfig={ifoodConfig}
      initialNinetyNineFoodConfig={ninetyNineFoodConfig}
      initialError={
        storeResult.error
          ? `Não foi possível carregar dados salvos (${storeResult.error}).`
          : null
      }
    />
  );
}
