"use client";

import * as React from "react";
import Link from "next/link";
import { Bike, ChevronRight, Instagram, MessageCircle } from "lucide-react";
import { CartBar } from "@/components/store/cart-bar";
import { CartDrawer } from "@/components/store/cart-drawer";
import { CategoryNav } from "@/components/store/category-nav";
import { DesktopCartSidebar } from "@/components/store/desktop-cart-sidebar";
import { FeaturedSection } from "@/components/store/featured-section";
import { NightlyOfferBanner } from "@/components/store/nightly-offer-banner";
import { ProductCard } from "@/components/store/product-card";
import { ProductModal } from "@/components/store/product-modal";
import { PromoBanners } from "@/components/store/promo-banners";
import { StoreHeader } from "@/components/store/store-header";
import type { ResolvedNightlyOfferGroup } from "@/lib/domain/nightly-offer";
import {
  formatInstagramDisplayLabel,
  normalizeInstagramInput,
} from "@/lib/domain/store-settings";
import { isStoreCurrentlyOpen } from "@/lib/domain/store-hours";
import {
  isTerminalOrderStatus,
  type PublicOrderTrackingData,
} from "@/lib/domain/tracking";
import {
  clearActiveOrderTracking,
  readActiveOrderTracking,
} from "@/lib/store/active-order-storage";
import { useCartStore } from "@/lib/store/cart-store";
import { buildWhatsAppContactUrl } from "@/lib/utils/whatsapp";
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
  const [selectedOfferGroup, setSelectedOfferGroup] =
    React.useState<ResolvedNightlyOfferGroup<ProductWithAddons> | null>(null);
  const [isProductModalOpen, setIsProductModalOpen] = React.useState(false);
  const [isCartOpen, setIsCartOpen] = React.useState(false);
  const [activeTrackedOrder, setActiveTrackedOrder] = React.useState<{
    trackingToken: string;
    orderNumber: number;
  } | null>(null);

  const cartItemsCount = useCartStore((state) => state.items.length);
  const cartHasHydrated = useCartStore((state) => state._hasHydrated);

  const checkSavedActiveOrder = React.useCallback(async () => {
    const saved = readActiveOrderTracking();
    if (!saved) {
      setActiveTrackedOrder(null);
      return;
    }

    setActiveTrackedOrder({
      trackingToken: saved.trackingToken,
      orderNumber: saved.orderNumber,
    });

    try {
      const res = await fetch(`/api/orders/track/${saved.trackingToken}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        if (res.status === 400 || res.status === 404) {
          clearActiveOrderTracking();
          setActiveTrackedOrder(null);
        }
        return;
      }
      const data = (await res.json()) as PublicOrderTrackingData;
      if (isTerminalOrderStatus(data.status)) {
        clearActiveOrderTracking();
        setActiveTrackedOrder(null);
      } else {
        setActiveTrackedOrder({
          trackingToken: saved.trackingToken,
          orderNumber: data.orderNumber,
        });
      }
    } catch {
      // Keep cached banner on transient offline errors
    }
  }, []);

  React.useEffect(() => {
    void checkSavedActiveOrder();
    const handleFocus = () => {
      void checkSavedActiveOrder();
    };
    window.addEventListener("focus", handleFocus);
    return () => window.removeEventListener("focus", handleFocus);
  }, [checkSavedActiveOrder]);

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
    setSelectedOfferGroup(null);
    setSelectedProduct(product);
    setIsProductModalOpen(true);
  };

  const handleOpenOfferGroup = (
    group: ResolvedNightlyOfferGroup<ProductWithAddons>
  ) => {
    setSelectedOfferGroup(group);
    setSelectedProduct(group.primaryProduct);
    setIsProductModalOpen(true);
  };

  const layoutMode = settings.theme_json.layout_mode;
  const whatsappContactUrl = buildWhatsAppContactUrl(
    settings.whatsapp,
    `Olá! Vim pelo cardápio digital de ${settings.name}.`
  );
  const instagramResult = normalizeInstagramInput(settings.instagram_url);
  const instagramUrl =
    instagramResult.ok && instagramResult.value ? instagramResult.value : null;

  const showDevMockBanner =
    process.env.NODE_ENV === "development" && dataSource === "mock";

  return (
    <div className="min-h-dvh overflow-x-clip pb-20 lg:mx-auto lg:max-w-7xl lg:px-6 lg:pb-12">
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

      <div className="lg:mt-6 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0">
          <PromoBanners
            banners={settings.theme_json.promo_banners}
            show={settings.theme_json.show_promo_banners}
          />

          {!normalizedQuery ? (
            <NightlyOfferBanner
              products={products}
              nightlyOffer={settings.features_json.nightly_offer}
              onSelectProduct={handleOpenProduct}
              onSelectOfferGroup={handleOpenOfferGroup}
            />
          ) : null}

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
              nightlyOffer={settings.features_json.nightly_offer}
              onSelectProduct={handleOpenProduct}
            />
          ) : null}

          <main className="space-y-5 px-3 pt-4 lg:px-0 lg:pt-5">
            {activeCategories.map((category) => {
              const categoryProducts = filteredProducts.filter(
                (p) => p.category_id === category.id
              );
              if (categoryProducts.length === 0) return null;

              return (
                <section
                  key={category.id}
                  id={`category-${category.id}`}
                  className="scroll-mt-28 lg:scroll-mt-32"
                >
                  <div className="mb-2.5 flex items-baseline justify-between">
                    <h2 className="text-xl font-semibold leading-7 text-[var(--brand-text)]">
                      {category.name}
                    </h2>
                    <span
                      style={{
                        backgroundColor: "var(--brand-secondary)",
                        color: "var(--brand-secondary-foreground)",
                      }}
                      className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                    >
                      {categoryProducts.length}{" "}
                      {categoryProducts.length === 1 ? "item" : "itens"}
                    </span>
                  </div>

                  <div
                    className={
                      layoutMode === "grid"
                        ? "grid grid-cols-2 gap-2 lg:gap-3.5"
                        : "flex flex-col gap-2 lg:gap-3"
                    }
                  >
                    {categoryProducts.map((product) => (
                      <ProductCard
                        key={product.id}
                        product={product}
                        layoutMode={layoutMode}
                        nightlyOffer={settings.features_json.nightly_offer}
                        onSelect={handleOpenProduct}
                      />
                    ))}
                  </div>
                </section>
              );
            })}

            {filteredProducts.length === 0 ? (
              <div
                style={{
                  backgroundColor: "var(--brand-surface)",
                  borderColor: "var(--brand-border)",
                  color: "var(--brand-text)",
                }}
                className="rounded-lg border p-8 text-center"
              >
                <p className="text-sm font-medium">
                  Nenhum produto encontrado
                </p>
                <p className="mt-1 text-xs font-light opacity-75">
                  Tente buscar por outro nome ou limpe o filtro acima.
                </p>
              </div>
            ) : null}
          </main>
        </div>

        <DesktopCartSidebar
          settings={settings}
          storeStatus={storeStatus}
          activeTrackedOrder={activeTrackedOrder}
          onOpenCheckout={() => setIsCartOpen(true)}
        />
      </div>

      {settings.features_json.footer_message ||
      settings.address_text ||
      whatsappContactUrl ||
      instagramUrl ? (
        <footer
          style={{ borderColor: "var(--brand-border)" }}
          className="mt-8 border-t px-4 py-6 text-center text-xs"
        >
          {settings.features_json.footer_message ? (
            <p className="font-medium text-[var(--brand-text)]">
              {settings.features_json.footer_message}
            </p>
          ) : null}
          {settings.address_text ? (
            <p className="mt-1 opacity-75">{settings.address_text}</p>
          ) : null}
          {whatsappContactUrl || instagramUrl ? (
            <div className="mt-3 flex flex-wrap items-center justify-center gap-3">
              {whatsappContactUrl ? (
                <a
                  href={whatsappContactUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold hover:underline"
                  style={{ color: "var(--brand-text)" }}
                >
                  <MessageCircle
                    className="h-3.5 w-3.5"
                    style={{ color: "var(--brand-primary)" }}
                  />
                  Falar no WhatsApp
                </a>
              ) : null}
              {instagramUrl ? (
                <a
                  href={instagramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold hover:underline"
                  style={{ color: "var(--brand-text)" }}
                >
                  <Instagram
                    className="h-3.5 w-3.5"
                    style={{ color: "var(--brand-secondary)" }}
                  />
                  {formatInstagramDisplayLabel(instagramUrl)}
                </a>
              ) : null}
            </div>
          ) : null}
        </footer>
      ) : null}

      <ProductModal
        product={selectedProduct}
        open={isProductModalOpen}
        onOpenChange={(open) => {
          setIsProductModalOpen(open);
          if (!open) setSelectedOfferGroup(null);
        }}
        nightlyOffer={settings.features_json.nightly_offer}
        offerOptions={
          selectedOfferGroup?.isMultiProduct
            ? selectedOfferGroup.eligibleProducts
            : null
        }
        offerGroupTitle={selectedOfferGroup?.title ?? null}
        offerGroupDescription={selectedOfferGroup?.description ?? null}
        offerGroupImageUrl={selectedOfferGroup?.displayImageUrl ?? null}
      />

      {activeTrackedOrder ? (
        <div
          className={`fixed inset-x-0 z-30 mx-auto w-full max-w-[430px] px-3 transition-all lg:hidden ${
            cartHasHydrated && cartItemsCount > 0 ? "bottom-16" : "bottom-3"
          }`}
        >
          <Link
            href={`/pedido/${activeTrackedOrder.trackingToken}`}
            data-testid="active-order-floating-link"
            style={{
              backgroundColor: "var(--brand-secondary)",
              color: "var(--brand-secondary-foreground)",
            }}
            className="flex min-h-[44px] items-center justify-between gap-2 rounded-xl border border-black/10 px-3.5 py-2 text-xs font-semibold shadow-lg transition hover:opacity-95"
          >
            <span className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--brand-primary)] text-[var(--brand-primary-foreground)]">
                <Bike className="h-3.5 w-3.5" />
              </span>
              Acompanhar pedido #{activeTrackedOrder.orderNumber}
            </span>
            <ChevronRight className="h-4 w-4 text-gray-300" />
          </Link>
        </div>
      ) : null}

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
