import { StoreThemeProvider } from "@/components/store/theme-provider";
import { getStorefrontData } from "@/lib/supabase/storefront";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function StoreLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { settings } = await getStorefrontData();

  return (
    <StoreThemeProvider theme={settings.theme_json}>
      <div className="mx-auto min-h-dvh w-full max-w-[430px] bg-[var(--brand-bg)] shadow-sm lg:max-w-none lg:shadow-none">
        {children}
      </div>
    </StoreThemeProvider>
  );
}
