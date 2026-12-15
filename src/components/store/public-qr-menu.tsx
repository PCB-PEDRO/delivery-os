"use client";

import * as React from "react";
import Image from "next/image";
import { ChevronRight, Instagram, MapPin, Search, X } from "lucide-react";
import { PromoBanners } from "@/components/store/promo-banners";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { BottomSheetModal } from "@/components/ui/modal-sheet";
import { isSafeExternalUrl } from "@/lib/domain/store-settings";
import { isStoreCurrentlyOpen } from "@/lib/domain/store-hours";
import { formatBRL } from "@/lib/utils/currency";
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
  const hasInstagram =
    Boolean(settings.instagram_url.trim()) &&
    isSafeExternalUrl(settings.instagram_url);

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col pb-12">
      {/* Header */}
      <header
        className={`relative border-b border-black/10 ${
          isDarkHeader ? "bg-zinc-950 text-white" : "bg-white text-zinc-900"
        }`}
      >
        {settings.banner_url ? (
          <div className="relative h-28 w-full overflow-hidden sm:h-36">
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

        <div className="flex items-start gap-3 px-4 py-4">
          {settings.logo_url ? (
            <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-black/10 bg-white shadow-xs">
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
              <h1 className="text-lg font-bold tracking-tight sm:text-xl">
                {settings.name}
              </h1>
              <Badge variant={openStatus.isOpen ? "success" : "neutral"}>
                {openStatus.isOpen ? "Aberto agora" : "Fechado no momento"}
              </Badge>
            </div>
            {settings.description ? (
              <p
                className={`mt-1 text-xs ${
                  isDarkHeader ? "text-zinc-300" : "text-zinc-600"
                }`}
              >
                {settings.description}
              </p>
            ) : null}
            {settings.address_text || hasInstagram ? (
              <div
                className={`mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] ${
                  isDarkHeader ? "text-zinc-400" : "text-zinc-500"
                }`}
              >
                {settings.address_text ? (
                  <p className="flex items-center gap-1">
                    <MapPin className="h-3 w-3 shrink-0" />
                    <span className="truncate">{settings.address_text}</span>
                  </p>
                ) : null}
                {hasInstagram ? (
                  <a
                    href={settings.instagram_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 hover:underline"
                    style={{ color: "var(--brand-primary)" }}
                  >
                    <Instagram className="h-3 w-3 shrink-0" />
                    <span>Instagram</span>
                  </a>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <PromoBanners
        banners={settings.theme_json.promo_banners}
        show={settings.theme_json.show_promo_banners}
      />

      {/* Search + Sticky Categories */}
      <div className="sticky top-0 z-20 border-b border-black/10 bg-white/95 px-4 py-3 backdrop-blur-sm">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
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
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        <div className="mt-2.5 flex gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setActiveCategoryId("ALL")}
            style={
              activeCategoryId === "ALL"
                ? {
                    backgroundColor: "var(--brand-primary)",
                    color: "var(--brand-primary-foreground)",
                  }
                : undefined
            }
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
              activeCategoryId === "ALL"
                ? ""
                : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"
            }`}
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
                  : undefined
              }
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                activeCategoryId === cat.id
                  ? ""
                  : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>
      </div>

      {/* Menu Sections */}
      <main className="flex-1 space-y-6 px-4 pt-5">
        {sections.length === 0 ? (
          <div className="rounded-xl border border-black/10 bg-white p-8 text-center text-sm text-zinc-500">
            Nenhum item encontrado no cardápio.
          </div>
        ) : (
          sections.map(({ category, items }) => (
            <section key={category.id} className="space-y-3">
              <h2 className="text-base font-bold text-[var(--brand-text)]">
                {category.name}
              </h2>

              <div
                className={
                  layoutMode === "grid"
                    ? "grid grid-cols-2 gap-2.5"
                    : "space-y-2.5"
                }
              >
                {items.map((product) => {
                  const availableGroups = product.addon_groups.filter(
                    (g) => g.items.some((it) => it.available)
                  );
                  return (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => setInspectProduct(product)}
                      className={
                        layoutMode === "grid"
                          ? "flex h-full flex-col gap-2 rounded-xl border border-black/10 bg-white p-2.5 text-left shadow-xs transition hover:border-black/25 cursor-pointer"
                          : "flex w-full items-start gap-3 rounded-xl border border-black/10 bg-white p-3 text-left shadow-xs transition hover:border-black/25 cursor-pointer"
                      }
                    >
                      {product.image_url ? (
                        <div
                          className={
                            layoutMode === "grid"
                              ? "relative h-28 w-full overflow-hidden rounded-lg bg-zinc-100"
                              : "relative h-20 w-20 shrink-0 overflow-hidden rounded-lg bg-zinc-100"
                          }
                        >
                          <Image
                            src={product.image_url}
                            alt={product.name}
                            fill
                            className="object-cover"
                          />
                        </div>
                      ) : null}

                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-sm font-bold text-zinc-900">
                            {product.name}
                          </p>
                          <span
                            className="shrink-0 text-sm font-bold"
                            style={{ color: "var(--brand-primary)" }}
                          >
                            {formatBRL(product.base_price)}
                          </span>
                        </div>

                        {product.description ? (
                          <p className="mt-1 line-clamp-2 text-xs text-zinc-600">
                            {product.description}
                          </p>
                        ) : null}

                        {availableGroups.length > 0 ? (
                          <p className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500">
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

      <footer className="mt-8 px-4 text-center text-[11px] text-[var(--brand-text)] opacity-75">
        {settings.features_json.footer_message ||
          "Cardápio digital — faça seu pedido com nossa equipe."}
      </footer>

      {/* Read-only Product & Addons Details Modal */}
      <BottomSheetModal
        open={Boolean(inspectProduct)}
        onOpenChange={(open) => {
          if (!open) setInspectProduct(null);
        }}
        title={inspectProduct ? inspectProduct.name : "Detalhes do item"}
      >
        {inspectProduct ? (
          <div className="max-h-[82dvh] overflow-y-auto p-5 space-y-4">
            {inspectProduct.image_url ? (
              <div className="relative h-44 w-full overflow-hidden rounded-xl bg-zinc-100">
                <Image
                  src={inspectProduct.image_url}
                  alt={inspectProduct.name}
                  fill
                  className="object-cover"
                />
              </div>
            ) : null}

            <div>
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-lg font-bold text-zinc-900">
                  {inspectProduct.name}
                </h3>
                <span
                  className="text-lg font-bold"
                  style={{ color: "var(--brand-primary)" }}
                >
                  {formatBRL(inspectProduct.base_price)}
                </span>
              </div>
              {inspectProduct.description ? (
                <p className="mt-1 text-sm text-zinc-600">
                  {inspectProduct.description}
                </p>
              ) : null}
            </div>

            {inspectProduct.addon_groups.length > 0 ? (
              <div className="space-y-3 border-t border-zinc-200 pt-3">
                <p className="text-xs font-bold uppercase tracking-wide text-zinc-700">
                  Opções e Adicionais
                </p>
                {inspectProduct.addon_groups.map((group) => {
                  const availItems = group.items.filter((i) => i.available);
                  if (availItems.length === 0) return null;
                  return (
                    <div
                      key={group.id}
                      className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-bold text-zinc-900">
                          {group.name}
                        </p>
                        <span className="text-[11px] text-zinc-500">
                          {group.min_select > 0
                            ? `Obrigatório (mín. ${group.min_select})`
                            : "Opcional"}
                        </span>
                      </div>
                      <ul className="divide-y divide-zinc-200/70 text-xs">
                        {availItems.map((item) => (
                          <li
                            key={item.id}
                            className="flex items-center justify-between py-1.5"
                          >
                            <span className="text-zinc-800">{item.name}</span>
                            <span className="font-semibold text-zinc-700">
                              {item.price > 0
                                ? `+ ${formatBRL(item.price)}`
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
        ) : null}
      </BottomSheetModal>
    </div>
  );
}
