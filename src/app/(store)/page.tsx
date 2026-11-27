import { StorefrontClient } from "@/components/store/storefront-client";
import { getStorefrontData } from "@/lib/supabase/storefront";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function StorePage() {
  const {
    settings,
    categories,
    products,
    neighborhoods,
    coupons,
    hasOpenCashRegister,
    dataSource,
    fallbackReason,
  } = await getStorefrontData();

  return (
    <StorefrontClient
      settings={settings}
      categories={categories}
      products={products}
      neighborhoods={neighborhoods}
      coupons={coupons}
      hasOpenCashRegister={hasOpenCashRegister}
      dataSource={dataSource}
      fallbackReason={fallbackReason}
    />
  );
}
