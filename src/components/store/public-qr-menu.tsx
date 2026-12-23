"use client";

import * as React from "react";
import Image from "next/image";
import {
  ChevronRight,
  Flame,
  Instagram,
  MapPin,
  MessageCircle,
  Search,
  X,
} from "lucide-react";
import { NightlyOfferBanner } from "@/components/store/nightly-offer-banner";
import { PromoBanners } from "@/components/store/promo-banners";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { BottomSheetModal } from "@/components/ui/modal-sheet";
import {
  getProductDisplayPrice,
  isSplitPricingGroup,
  normalizeAddonGroupPricingRule,
} from "@/lib/domain/addons";
import {
  resolveProductPricing,
  type ResolvedNightlyOfferGroup,
} from "@/lib/domain/nightly-offer";
import {
  formatInstagramDisplayLabel,
  normalizeInstagramInput,
} from "@/lib/domain/store-settings";
import { isStoreCurrentlyOpen } from "@/lib/domain/store-hours";
import { formatBRL } from "@/lib/utils/currency";
import { buildWhatsAppContactUrl } from "@/lib/utils/whatsapp";
import type { Category, ProductWithAddons, StoreSettings } from "@/types/database";

interface PublicQrMenuProps {
  settings: StoreSettings;
  categories: Category[];
  products: ProductWithAddons[];
  hasOpenCashRegister?: boolean;
}

export function PublicQrMenu({
  settings,
  categories,
  products,
  hasOpenCashRegister = true,
}: PublicQrMenuProps) {
  const [search, setSearch] = React.useState("");
  const [activeCategoryId, setActiveCategoryId] = React.useState<string>("ALL");
  const [inspectProduct, setInspectProduct] =
    React.useState<ProductWithAddons | null>(null);
  const [inspectOfferGroup, setInspectOfferGroup] =
    React.useState<ResolvedNightlyOfferGroup<ProductWithAddons> | null>(null);
  const [groupSearches, setGroupSearches] = React.useState<Record<string, string>>({});
  const [openSearchGroupIds, setOpenSearchGroupIds] = React.useState<Record<string, boolean>>({});

  React.useEffect(() => {
    setGroupSearches({});
    setOpenSearchGroupIds({});
  }, [inspectProduct?.id]);

  const openStatus = React.useMemo(
    () => isStoreCurrentlyOpen(settings, new Date(), { hasOpenCashRegister }),
    [settings, hasOpenCashRegister]
  );

  const activeCategoryIds = React.useMemo(
    () => new Set(categories.map((c) => c.id)),
    [categories]
  );

  const filteredProducts = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (!p.available || !activeCategoryIds.has(p.category_id)) return false;
      const matchesCat =
        activeCategoryId === "ALL" || p.category_id === activeCategoryId;
      const matchesQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q);
      return matchesCat && matchesQuery;
    });
  }, [products, activeCategoryIds, activeCategoryId, search]);

  const sections = React.useMemo(() => {
    const targetCats =
      activeCategoryId === "ALL"
        ? categories
        : categories.filter((c) => c.id === activeCategoryId);

    return targetCats
      .map((cat) => ({
        category: cat,
        items: filteredProducts.filter((p) => p.category_id === cat.id),
      }))
      .filter((s) => s.items.length > 0);
  }, [categories, activeCategoryId, filteredProducts]);

  const isDarkHeader = settings.theme_json.header_style === "dark";
  const layoutMode = settings.theme_json.layout_mode;
  const instagramResult = normalizeInstagramInput(settings.instagram_url);
  const instagramUrl =
    instagramResult.ok && instagramResult.value ? instagramResult.value : null;
  const instagramLabel = instagramUrl
    ? formatInstagramDisplayLabel(instagramUrl)
    : "Instagram";
  const whatsappUrl = buildWhatsAppContactUrl(
    settings.whatsapp,
    `Olá! Estou vendo o cardápio digital de ${settings.name}.`
  );

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col pb-12 lg:max-w-6xl lg:px-6">
      {/* Header */}
      <header
        style={
          isDarkHeader
            ? undefined
            : {
                backgroundColor: "var(--brand-surface)",
                borderColor: "var(--brand-border)",
                color: "var(--brand-text)",
              }
        }
        className={`relative border-b lg:overflow-hidden lg:rounded-b-2xl lg:border-x lg:shadow-xs ${
          isDarkHeader ? "border-white/10 bg-zinc-950 text-white" : ""
        }`}
      >
        <div
          className="h-1.5 w-full"
          style={{ backgroundColor: "var(--brand-primary)" }}
        />

        {settings.banner_url ? (
          <div className="relative h-28 w-full overflow-hidden sm:h-36 lg:h-48">
            <Image
              src={settings.banner_url}
              alt={settings.name}
              fill
              className="object-cover"
              priority
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/25 to-transparent" />
          </div>
        ) : null}

        <div className="flex items-start gap-3 px-4 py-4 lg:items-center lg:gap-5 lg:px-6 lg:py-5">
          {settings.logo_url ? (
            <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-black/10 bg-white shadow-xs lg:h-16 lg:w-16">
              <Image
                src={settings.logo_url}
                alt={settings.name}
                fill
                className="object-cover"
              />
            </div>
          ) : null}

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="text-lg font-bold tracking-tight sm:text-xl lg:text-2xl">
                {settings.name}
              </h1>
              <Badge variant={openStatus.isOpen ? "success" : "neutral"}>
                {openStatus.isOpen ? "Aberto agora" : "Fechado no momento"}
              </Badge>
            </div>
            {settings.description ? (
              <p className="mt-1 text-xs opacity-80 lg:text-sm">
                {settings.description}
              </p>
            ) : null}

            {/* Clean Meta & Social Links Row (icon + text, zero bubbles) */}
            {settings.address_text || whatsappUrl || instagramUrl ? (
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-medium lg:text-xs">
                {settings.address_text ? (
                  <span className="inline-flex items-center gap-1 opacity-75">
                    <MapPin
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: "var(--brand-primary)" }}
                    />
                    <span className="truncate">{settings.address_text}</span>
                  </span>
                ) : null}

                {whatsappUrl ? (
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="qr-whatsapp-link"
                    className="inline-flex items-center gap-1.5 hover:underline"
                  >
                    <MessageCircle
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: "var(--brand-primary)" }}
                    />
                    <span>WhatsApp</span>
                  </a>
                ) : null}

                {instagramUrl ? (
                  <a
                    href={instagramUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="qr-instagram-link"
                    className="inline-flex items-center gap-1.5 hover:underline"
                  >
                    <Instagram
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: "var(--brand-secondary)" }}
                    />
                    <span>{instagramLabel}</span>
                  </a>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <div className="lg:mt-4">
        <PromoBanners
          banners={settings.theme_json.promo_banners}
          show={settings.theme_json.show_promo_banners}
        />
        {!search.trim() ? (
          <NightlyOfferBanner
            products={products}
            nightlyOffer={settings.features_json.nightly_offer}
            onSelectProduct={setInspectProduct}
            onSelectOfferGroup={setInspectOfferGroup}
          />
        ) : null}
      </div>

      {/* Search + Sticky Categories */}
      <div
        style={{
          backgroundColor: "var(--brand-surface)",
          borderColor: "var(--brand-border)",
          color: "var(--brand-text)",
        }}
        className="sticky top-0 z-20 border-b px-4 py-3 backdrop-blur-sm lg:top-3 lg:mt-4 lg:flex lg:items-center lg:justify-between lg:gap-4 lg:rounded-xl lg:border lg:shadow-xs"
      >
        <div className="relative lg:w-72 lg:shrink-0">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 opacity-50" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar no cardápio..."
            className="h-10 pl-9 pr-8 text-sm"
          />
          {search ? (
            <button
              type="button"
              onClick={() => setSearch("")}
              aria-label="Limpar busca"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 opacity-60 hover:opacity-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        <div className="mt-2.5 flex gap-1.5 overflow-x-auto pb-1 lg:mt-0 lg:flex-1 lg:pb-0">
          <button
            type="button"
            onClick={() => setActiveCategoryId("ALL")}
            style={
              activeCategoryId === "ALL"
                ? {
                    backgroundColor: "var(--brand-primary)",
                    color: "var(--brand-primary-foreground)",
                  }
                : {
                    backgroundColor: "var(--brand-surface-muted)",
                    color: "var(--brand-text)",
                  }
            }
            className="shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition hover:opacity-90 cursor-pointer"
          >
            Todos
          </button>
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategoryId(cat.id)}
              style={
                activeCategoryId === cat.id
                  ? {
                      backgroundColor: "var(--brand-primary)",
                      color: "var(--brand-primary-foreground)",
                    }
                  : {
                      backgroundColor: "var(--brand-surface-muted)",
                      color: "var(--brand-text)",
                    }
              }
              className="shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition hover:opacity-90 cursor-pointer"
            >
              {cat.name}
            </button>
          ))}
        </div>
      </div>

      {/* Menu Sections */}
      <main className="flex-1 space-y-6 px-4 pt-5 lg:px-0">
        {sections.length === 0 ? (
          <div
            style={{
              backgroundColor: "var(--brand-surface)",
              borderColor: "var(--brand-border)",
              color: "var(--brand-text)",
            }}
            className="rounded-xl border p-8 text-center text-sm opacity-75"
          >
            Nenhum item encontrado no cardápio.
          </div>
        ) : (
          sections.map(({ category, items }) => (
            <section key={category.id} className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[var(--brand-text)] lg:text-lg">
                  {category.name}
                </h2>
                <span
                  style={{
                    backgroundColor: "var(--brand-secondary)",
                    color: "var(--brand-secondary-foreground)",
                  }}
                  className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                >
                  {items.length} {items.length === 1 ? "item" : "itens"}
                </span>
              </div>

              <div
                className={
                  layoutMode === "grid"
                    ? "grid grid-cols-2 gap-2.5 lg:grid-cols-3 lg:gap-4"
                    : "space-y-2.5 lg:grid lg:grid-cols-2 lg:gap-3.5 lg:space-y-0"
                }
              >
                {items.map((product) => {
                  const pricing = resolveProductPricing(
                    product,
                    settings.features_json.nightly_offer
                  );
                  const availableGroups = product.addon_groups.filter(
                    (g) => g.items.some((it) => it.available)
                  );
                  return (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => setInspectProduct(product)}
                      style={{
                        backgroundColor: "var(--brand-surface)",
                        borderColor: pricing.isNightlyOffer
                          ? "rgba(16, 185, 129, 0.45)"
                          : "var(--brand-border)",
                        color: "var(--brand-text)",
                      }}
                      className={
                        layoutMode === "grid"
                          ? "flex h-full flex-col gap-2 rounded-xl border p-2.5 text-left shadow-xs transition hover:opacity-95 cursor-pointer lg:p-3.5"
                          : "flex w-full items-start gap-3 rounded-xl border p-3 text-left shadow-xs transition hover:opacity-95 cursor-pointer lg:p-3.5"
                      }
                    >
                      {pricing.displayImageUrl ? (
                        <div
                          style={{
                            backgroundColor: "var(--brand-surface-muted)",
                          }}
                          className={
                            layoutMode === "grid"
                              ? "relative h-28 w-full overflow-hidden rounded-lg lg:h-36"
                              : "relative h-20 w-20 shrink-0 overflow-hidden rounded-lg lg:h-24 lg:w-24"
                          }
                        >
                          <Image
                            src={pricing.displayImageUrl}
                            alt={product.name}
                            fill
                            className="object-cover"
                          />
                          {pricing.isNightlyOffer ? (
                            <span className="absolute left-1 top-1 inline-flex items-center gap-0.5 rounded bg-emerald-600 px-1.5 py-0.5 text-[9px] font-bold text-white shadow-xs">
                              <Flame className="h-2.5 w-2.5" />-
                              {pricing.discountPercent}%
                            </span>
                          ) : null}
                        </div>
                      ) : null}

                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-bold">{product.name}</p>
                            {pricing.isNightlyOffer ? (
                              <span className="mt-0.5 inline-flex items-center gap-1 rounded bg-emerald-600 px-1.5 py-0.5 text-[9px] font-bold text-white">
                                <Flame className="h-2.5 w-2.5" />
                                {pricing.badgeText}
                              </span>
                            ) : null}
                          </div>
                          {pricing.isNightlyOffer ? (
                            <div className="shrink-0 text-right leading-tight">
                              <span className="block text-[10px] text-zinc-400 line-through">
                                {formatBRL(pricing.originalBasePrice)}
                              </span>
                              <span className="text-xs font-bold text-emerald-600">
                                {formatBRL(pricing.effectiveBasePrice)}
                              </span>
                            </div>
                          ) : (
                            <span
                              style={{
                                backgroundColor: "var(--brand-primary-soft)",
                                color: "var(--brand-text)",
                              }}
                              className="shrink-0 rounded px-1.5 py-0.5 text-xs font-bold"
                            >
                              {(() => {
                                const display = getProductDisplayPrice(product);
                                return display.isStartingFrom
                                  ? `A partir de ${formatBRL(display.price)}`
                                  : formatBRL(display.price);
                              })()}
                            </span>
                          )}
                        </div>

                        {product.description ? (
                          <p className="mt-1 line-clamp-2 text-xs opacity-75">
                            {product.description}
                          </p>
                        ) : null}

                        {availableGroups.length > 0 ? (
                          <p className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium opacity-70">
                            <span>
                              Ver adicionais disponíveis (
                              {availableGroups.length}{" "}
                              {availableGroups.length === 1 ? "grupo" : "grupos"}
                              )
                            </span>
                            <ChevronRight className="h-3 w-3" />
                          </p>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </main>

      <footer className="mt-8 space-y-2 px-4 text-center text-[11px] text-[var(--brand-text)] opacity-80">
        <p>
          {settings.features_json.footer_message ||
            "Cardápio digital — faça seu pedido com nossa equipe."}
        </p>
        {whatsappUrl || instagramUrl ? (
          <div className="flex flex-wrap items-center justify-center gap-4">
            {whatsappUrl ? (
              <a
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold hover:underline"
              >
                <MessageCircle
                  className="h-3.5 w-3.5"
                  style={{ color: "var(--brand-primary)" }}
                />
                WhatsApp
              </a>
            ) : null}
            {instagramUrl ? (
              <a
                href={instagramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold hover:underline"
              >
                <Instagram
                  className="h-3.5 w-3.5"
                  style={{ color: "var(--brand-secondary)" }}
                />
                {instagramLabel}
              </a>
            ) : null}
          </div>
        ) : null}
      </footer>

      {/* Multi-product Nightly Offer Options Sheet */}
      <BottomSheetModal
        open={Boolean(inspectOfferGroup)}
        onOpenChange={(open) => {
          if (!open) setInspectOfferGroup(null);
        }}
        title={inspectOfferGroup?.title ?? "Oferta da Noite"}
        hideDefaultClose
        className="max-h-[90dvh] sm:max-w-xl"
      >
        {inspectOfferGroup ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div
              style={{
                backgroundColor: "var(--brand-surface, #ffffff)",
                borderColor: "var(--brand-border, rgba(0,0,0,0.12))",
                color: "var(--brand-text, #1f2937)",
              }}
              className="flex shrink-0 items-center justify-between gap-3 border-b px-5 py-3.5"
            >
              <h3 className="truncate text-base font-bold">
                {inspectOfferGroup.title}
              </h3>
              <button
                type="button"
                onClick={() => setInspectOfferGroup(null)}
                aria-label="Fechar oferta"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full opacity-75 transition hover:bg-black/5 hover:opacity-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {inspectOfferGroup.displayImageUrl ? (
                <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl bg-zinc-100">
                  <Image
                    src={inspectOfferGroup.displayImageUrl}
                    alt={inspectOfferGroup.title}
                    fill
                    className="object-cover object-center"
                  />
                  <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white shadow-sm">
                    <Flame className="h-3.5 w-3.5" />
                    {inspectOfferGroup.badgeText}
                  </span>
                </div>
              ) : null}

              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-sm text-zinc-400 line-through">
                  {inspectOfferGroup.hasUniformOriginalPrice
                    ? formatBRL(inspectOfferGroup.originalPriceMin)
                    : `${formatBRL(inspectOfferGroup.originalPriceMin)} – ${formatBRL(inspectOfferGroup.originalPriceMax)}`}
                </span>
                <span className="text-lg font-bold text-emerald-600">
                  {formatBRL(inspectOfferGroup.promoPrice)}
                </span>
              </div>

              {inspectOfferGroup.description ? (
                <p className="text-sm text-zinc-600">
                  {inspectOfferGroup.description}
                </p>
              ) : null}

              <div className="divide-y divide-zinc-200 overflow-hidden rounded-xl border border-zinc-200">
                {inspectOfferGroup.eligibleProducts.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setInspectOfferGroup(null);
                      setInspectProduct(opt);
                    }}
                    className="flex w-full items-center justify-between gap-3 bg-white px-4 py-3 text-left transition hover:bg-zinc-50 cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-zinc-900">
                        {opt.name}
                      </p>
                      {opt.description ? (
                        <p className="mt-0.5 text-xs text-zinc-500">
                          {opt.description}
                        </p>
                      ) : null}
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </BottomSheetModal>

      {/* Read-only Product & Addons Details Modal */}
      <BottomSheetModal
        open={Boolean(inspectProduct)}
        onOpenChange={(open) => {
          if (!open) setInspectProduct(null);
        }}
        title={inspectProduct ? inspectProduct.name : "Detalhes do item"}
        hideDefaultClose
        className="max-h-[90dvh] sm:max-w-xl"
      >
        {inspectProduct ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div
              style={{
                backgroundColor: "var(--brand-surface, #ffffff)",
                borderColor: "var(--brand-border, rgba(0,0,0,0.12))",
                color: "var(--brand-text, #1f2937)",
              }}
              className="flex shrink-0 items-center justify-between gap-3 border-b px-5 py-3.5"
            >
              <h3 className="truncate text-base font-bold">
                {inspectProduct.name}
              </h3>
              <button
                type="button"
                onClick={() => setInspectProduct(null)}
                aria-label="Fechar detalhes do item"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full opacity-75 transition hover:bg-black/5 hover:opacity-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {(() => {
                const inspectPricing = resolveProductPricing(
                  inspectProduct,
                  settings.features_json.nightly_offer
                );
                return (
                  <>
                    {inspectPricing.displayImageUrl ? (
                      <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl bg-zinc-100">
                        <Image
                          src={inspectPricing.displayImageUrl}
                          alt={inspectProduct.name}
                          fill
                          className="object-cover object-center"
                        />
                        {inspectPricing.isNightlyOffer ? (
                          <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white shadow-sm">
                            <Flame className="h-3.5 w-3.5" />
                            {inspectPricing.badgeText} • -
                            {inspectPricing.discountPercent}%
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    <div>
                      {inspectPricing.isNightlyOffer ? (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                            {inspectPricing.badgeText}
                          </span>
                          <div className="flex items-baseline gap-2">
                            <span className="text-xs text-zinc-400 line-through">
                              {formatBRL(inspectPricing.originalBasePrice)}
                            </span>
                            <span className="rounded-md bg-emerald-600 px-2.5 py-0.5 text-sm font-bold text-white">
                              {formatBRL(inspectPricing.effectiveBasePrice)}
                            </span>
                          </div>
                        </div>
                      ) : (
                        (() => {
                          const display = getProductDisplayPrice(inspectProduct);
                          return (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                                {display.isStartingFrom
                                  ? "A partir de"
                                  : "Valor base"}
                              </span>
                              <span
                                style={{
                                  backgroundColor: "var(--brand-primary)",
                                  color: "var(--brand-primary-foreground)",
                                }}
                                className="rounded-md px-2.5 py-0.5 text-sm font-bold"
                              >
                                {formatBRL(display.price)}
                              </span>
                            </div>
                          );
                        })()
                      )}
                      {inspectProduct.description ? (
                        <p className="mt-2 text-sm leading-relaxed text-zinc-600">
                          {inspectProduct.description}
                        </p>
                      ) : null}
                    </div>
                  </>
                );
              })()}

            {inspectProduct.addon_groups.length > 0 ? (
              <div className="space-y-3 border-t border-zinc-200 pt-3">
                <p className="text-xs font-bold uppercase tracking-wide text-zinc-700">
                  Opções e Adicionais
                </p>
                {inspectProduct.addon_groups.map((group) => {
                  const availItems = group.items.filter((i) => i.available);
                  if (availItems.length === 0) return null;
                  const rule = normalizeAddonGroupPricingRule(group.pricing_rule);
                  const isSplit = isSplitPricingGroup(group);
                  const showAbsolute =
                    isSplit || Number(inspectProduct.base_price) === 0;
                  const canSearch = availItems.length >= 6;
                  const isSearchOpen = Boolean(openSearchGroupIds[group.id]);
                  const q = (groupSearches[group.id] ?? "").trim().toLowerCase();
                  const visibleItems =
                    canSearch && q
                      ? availItems.filter(
                          (it) =>
                            it.name.toLowerCase().includes(q) ||
                            (it.description ?? "").toLowerCase().includes(q)
                        )
                      : availItems;

                  return (
                    <div
                      key={group.id}
                      className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold text-zinc-900">
                            {group.name}
                          </p>
                          <p className="text-[11px] text-zinc-500">
                            {group.min_select > 0
                              ? `Obrigatório (mín. ${group.min_select}${group.max_select > 0 ? `, máx. ${group.max_select}` : ""})`
                              : group.max_select > 0
                                ? `Opcional (até ${group.max_select})`
                                : "Opcional"}
                          </p>
                        </div>
                        {canSearch ? (
                          <button
                            type="button"
                            aria-label={`Buscar em ${group.name}`}
                            onClick={() =>
                              setOpenSearchGroupIds((prev) => ({
                                ...prev,
                                [group.id]: !prev[group.id],
                              }))
                            }
                            className="flex h-7 w-7 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-600 cursor-pointer"
                          >
                            <Search className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </div>

                      {rule === "AVERAGE" ? (
                        <p className="rounded bg-amber-100/80 px-2 py-1 text-[11px] font-medium text-amber-900">
                          O valor final será a média dos preços das opções escolhidas
                        </p>
                      ) : rule === "HIGHEST" ? (
                        <p className="rounded bg-amber-100/80 px-2 py-1 text-[11px] font-medium text-amber-900">
                          Será cobrado o maior valor entre as opções escolhidas
                        </p>
                      ) : null}

                      {canSearch && isSearchOpen ? (
                        <div className="relative">
                          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                          <Input
                            value={groupSearches[group.id] ?? ""}
                            onChange={(e) =>
                              setGroupSearches((prev) => ({
                                ...prev,
                                [group.id]: e.target.value,
                              }))
                            }
                            placeholder="Buscar sabor ou ingrediente..."
                            className="h-8 bg-white pl-8 pr-7 text-xs"
                          />
                        </div>
                      ) : null}

                      <ul className="divide-y divide-zinc-200/70 text-xs">
                        {visibleItems.map((item) => (
                          <li
                            key={item.id}
                            className="flex items-start justify-between gap-2 py-2"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-medium text-zinc-800">
                                  {item.name}
                                </span>
                                {item.is_featured ? (
                                  <span
                                    style={{
                                      backgroundColor: "var(--brand-secondary)",
                                      color: "var(--brand-secondary-foreground)",
                                    }}
                                    className="rounded px-1.5 py-0.5 text-[9px] font-bold uppercase"
                                  >
                                    MAIS PEDIDO
                                  </span>
                                ) : null}
                              </div>
                              {item.description ? (
                                <p className="mt-0.5 text-[11px] text-zinc-500">
                                  {item.description}
                                </p>
                              ) : null}
                            </div>
                            <span className="shrink-0 font-semibold text-zinc-700">
                              {item.price > 0
                                ? showAbsolute
                                  ? formatBRL(item.price)
                                  : `+ ${formatBRL(item.price)}`
                                : isSplit
                                  ? formatBRL(0)
                                  : "Incluso"}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            ) : null}
            </div>
          </div>
        ) : null}
      </BottomSheetModal>
    </div>
  );
}
