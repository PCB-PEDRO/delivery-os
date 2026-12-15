import { AdminSettingsPageLoader } from "@/components/admin/settings-page-loader";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AdminPersonalizacaoPage() {
  return <AdminSettingsPageLoader />;
}
