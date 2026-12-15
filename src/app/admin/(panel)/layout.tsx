import { redirect } from "next/navigation";
import { AdminSidebar } from "@/components/admin/admin-sidebar";
import { getStaffSession } from "@/lib/auth/server-admin";
import { getPublicStoreSettings } from "@/lib/supabase/store-settings";

export const dynamic = "force-dynamic";

export default async function AdminPanelLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const session = await getStaffSession();
  if (!session.allowed) {
    const query =
      session.reason === "CONFIG"
        ? "?error=config"
        : session.reason === "FORBIDDEN"
        ? "?error=unauthorized"
        : "";
    redirect(`/admin/login${query}`);
  }

  const settings = await getPublicStoreSettings();

  return (
    <div className="flex min-h-dvh flex-col bg-[#F4F5F7] text-gray-900 lg:flex-row">
      <AdminSidebar
        storeName={settings.name}
        storeLogoUrl={settings.logo_url}
        adminName={session.profile.full_name}
        userRole={session.profile.role}
      />
      <main className="min-w-0 flex-1 overflow-x-hidden p-4 sm:p-6">
        {children}
      </main>
    </div>
  );
}
