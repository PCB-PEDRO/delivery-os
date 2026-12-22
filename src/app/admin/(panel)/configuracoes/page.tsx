import { AdminSettingsPageLoader } from "@/components/admin/settings-page-loader";
import { StorageMaintenanceSection } from "@/components/admin/storage-maintenance-section";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AdminSettingsPage() {
  return (
    <div className="space-y-6">
      <AdminSettingsPageLoader />
      <StorageMaintenanceSection />
    </div>
  );
}
