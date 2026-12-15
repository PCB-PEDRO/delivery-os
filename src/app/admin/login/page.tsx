import { Suspense } from "react";
import { AdminLoginForm } from "@/components/admin/login-form";
import { getPublicStoreSettings } from "@/lib/supabase/store-settings";

export const dynamic = "force-dynamic";

export default async function AdminLoginPage() {
  const settings = await getPublicStoreSettings();

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[#F4F5F7] px-4 py-10">
      <Suspense
        fallback={<div className="text-sm text-gray-500">Carregando...</div>}
      >
        <AdminLoginForm
          storeName={settings.name}
          storeLogoUrl={settings.logo_url}
        />
      </Suspense>
    </div>
  );
}
