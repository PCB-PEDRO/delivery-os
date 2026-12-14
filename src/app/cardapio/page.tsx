import { PublicQrMenu } from "@/components/store/public-qr-menu";
import { StoreThemeProvider } from "@/components/store/theme-provider";
import { getStorefrontData } from "@/lib/supabase/storefront";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function PublicQrCardapioPage() {
  const { settings, categories, products, hasOpenCashRegister } =
    await getStorefrontData();

  return (
    <StoreThemeProvider theme={settings.theme_json}>
      <PublicQrMenu
        settings={settings}
        categories={categories}
        products={products}
        hasOpenCashRegister={hasOpenCashRegister}
      />
    </StoreThemeProvider>
  );
}
