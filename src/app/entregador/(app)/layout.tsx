import { redirect } from "next/navigation";
import { CourierShell } from "@/components/courier/courier-shell";
import { getCourierSession } from "@/lib/auth/server-courier";
import { getStorefrontData } from "@/lib/supabase/storefront";

export const dynamic = "force-dynamic";

export default async function CourierAppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const session = await getCourierSession();
  if (!session.allowed) {
    const query =
      session.reason === "CONFIG"
        ? "?error=config"
        : session.reason === "FORBIDDEN"
        ? "?error=unauthorized"
        : "";
    redirect(`/entregador/login${query}`);
  }

  const { settings } = await getStorefrontData();

  return (
    <CourierShell
      storeName={settings.name}
      courierName={session.profile.full_name}
    >
      {children}
    </CourierShell>
  );
}
