"use client";

import * as React from "react";
import { CartBar } from "@/components/store/cart-bar";
import { CartDrawer } from "@/components/store/cart-drawer";
import { CategoryNav } from "@/components/store/category-nav";
import { FeaturedSection } from "@/components/store/featured-section";
import { ProductCard } from "@/components/store/product-card";
import { ProductModal } from "@/components/store/product-modal";
import { PromoBanners } from "@/components/store/promo-banners";
import { StoreHeader } from "@/components/store/store-header";
import { isStoreCurrentlyOpen } from "@/lib/domain/store-hours";
import type {
  Category,
  Coupon,
  Neighborhood,
  ProductWithAddons,
  StoreSettings,
} from "@/types/database";

interface StorefrontClientProps {
  settings: StoreSettings;
  categories: Category[];
  products: ProductWithAddons[];
  neighborhoods: Neighborhood[];
  coupons: Coupon[];
  hasOpenCashRegister?: boolean;
  dataSource?: "supabase" | "mock";
  fallbackReason?: string;
}

export function StorefrontClient({
  settings,
  categories,
  products,
  neighborhoods,
  coupons,
  hasOpenCashRegister = true,
  dataSource = "supabase",
  fallbackReason,
}: StorefrontClientProps) {
  const activeCategories = React.useMemo(
    () =>
      categories
        .filter((c) => c.active)
        .sort((a, b) => a.sort_order - b.sort_order),
    [categories]
  );

  const [activeCategoryId, setActiveCategoryId] = React.useState<string>(
    activeCategories[0]?.id ?? ""
  );
  const [searchQuery, setSearchQuery] = React.useState("");
  const [selectedProduct, setSelectedProduct] =
    React.useState<ProductWithAddons | null>(null);
  const [isProductModalOpen, setIsProductModalOpen] = React.useState(false);
  const [isCartOpen, setIsCartOpen] = React.useState(false);

  const storeStatus = React.useMemo(
    () => isStoreCurrentlyOpen(settings, undefined, { hasOpenCashRegister }),
    [settings, hasOpenCashRegister]
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredProducts = React.useMemo(() => {
    if (!normalizedQuery) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(normalizedQuery) ||
        p.description.toLowerCase().includes(normalizedQuery)
    );
  }, [products, normalizedQuery]);

  React.useEffect(() => {
    if (normalizedQuery || activeCategories.length === 0) return;

    const elements = activeCategories
      .map((cat) => document.getElementById(`category-${cat.id}`))
      .filter((el): el is HTMLElement => el !== null);

    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) {
          const catId = visible[0].target.id.replace("category-", "");
          setActiveCategoryId(catId);
        }
      },
      {
        rootMargin: "-120px 0px -65% 0px",
        threshold: 0.05,
      }
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [activeCategories, normalizedQuery]);

  const handleSelectCategory = (categoryId: string) => {
    setActiveCategoryId(categoryId);
    const section = document.getElementById(`category-${categoryId}`);
    if (section) {
      section.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const handleOpenProduct = (product: ProductWithAddons) => {
    setSelectedProduct(product);
    setIsProductModalOpen(true);
  };

  const layoutMode = settings.theme_json.layout_mode;

  const showDevMockBanner =
    process.env.NODE_ENV === "development" && dataSource === "mock";

  return (
    <div className="min-h-dvh pb-20">
      {showDevMockBanner ? (
        <div
          data-testid="mock-fallback-notice"
          className="border-b border-amber-200 bg-amber-50 px-3 py-1.5 text-center text-[11px] font-medium text-amber-800"
        >
          Modo desenvolvimento (mock):{" "}
          {fallbackReason ?? "usando dados locais de exemplo."}
        </div>
      ) : null}

      <StoreHeader
        settings={settings}
        storeStatus={storeStatus}
        neighborhoods={neighborhoods}
      />

      <PromoBanners
        banners={settings.theme_json.promo_banners}
        show={settings.theme_json.show_promo_banners}
      />

      <CategoryNav
        categories={activeCategories}
        activeCategoryId={activeCategoryId}
        onSelectCategory={handleSelectCategory}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

      {!normalizedQuery ? (
        <FeaturedSection
          products={products}
          show={settings.theme_json.show_featured}
          onSelectProduct={handleOpenProduct}
        />
      ) : null}

      <main className="space-y-5 px-3 pt-4">
        {activeCategories.map((category) => {
          const categoryProducts = filteredProducts.filter(
            (p) => p.category_id === category.id
          );
          if (categoryProducts.length === 0) return null;

          return (
            <section
              key={category.id}
              id={`category-${category.id}`}
              className="scroll-mt-28"
            >
              <div className="mb-2.5 flex items-baseline justify-between">
                <h2 className="text-xl font-semibold leading-7 text-gray-800">
                  {category.name}
                </h2>
                <span className="text-xs font-normal text-gray-400">
                  {categoryProducts.length}{" "}
                  {categoryProducts.length === 1 ? "item" : "itens"}
                </span>
              </div>

              <div
                className={
                  layoutMode === "grid"
                    ? "grid grid-cols-2 gap-2"
                    : "flex flex-col gap-2"
                }
              >
                {categoryProducts.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    layoutMode={layoutMode}
                    onSelect={handleOpenProduct}
                  />
                ))}
              </div>
            </section>
          );
        })}

        {filteredProducts.length === 0 ? (
          <div className="rounded-lg border border-black/[0.06] bg-white p-8 text-center">
            <p className="text-sm font-medium text-gray-700">
              Nenhum produto encontrado
            </p>
            <p className="mt-1 text-xs font-light text-gray-500">
              Tente buscar por outro nome ou limpe o filtro acima.
            </p>
          </div>
        ) : null}
      </main>

      <footer className="mt-8 border-t border-black/10 px-4 py-6 text-center text-xs text-gray-500">
        <p className="font-medium text-gray-700">
          {settings.features_json.footer_message}
        </p>
        <p className="mt-1">{settings.address_text}</p>
      </footer>

      <ProductModal
        product={selectedProduct}
        open={isProductModalOpen}
        onOpenChange={setIsProductModalOpen}
      />

      <CartBar onOpenCart={() => setIsCartOpen(true)} />

      <CartDrawer
        open={isCartOpen}
        onOpenChange={setIsCartOpen}
        settings={settings}
        storeStatus={storeStatus}
        neighborhoods={neighborhoods}
        coupons={coupons}
      />
    </div>
  );
}
