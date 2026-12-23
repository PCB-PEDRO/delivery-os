"use client";

import * as React from "react";
import Image from "next/image";
import { Check, Flame, Loader2, Search, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BottomSheetModal } from "@/components/ui/modal-sheet";
import {
  DEFAULT_NIGHTLY_OFFER_BADGE,
  getNightlyOfferProductIds,
} from "@/lib/domain/nightly-offer";
import { compressImageToWebpInBrowser } from "@/lib/utils/client-image-optimizer";
import { formatBRL, roundCurrency } from "@/lib/utils/currency";
import type { NightlyOfferConfig, Product } from "@/types/database";

interface NightlyOfferModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  products: Product[];
  currentOffer: NightlyOfferConfig | null;
  onSaved: (nextOffer: NightlyOfferConfig) => void;
}

function parseMoneyInput(raw: string): number {
  const cleaned = raw.replace(/\s/g, "").replace(",", ".");
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : NaN;
}

export function NightlyOfferModal({
  open,
  onOpenChange,
  products,
  currentOffer,
  onSaved,
}: NightlyOfferModalProps) {
  const [search, setSearch] = React.useState("");
  const [selectedProductIds, setSelectedProductIds] = React.useState<string[]>(
    []
  );
  const [offerTitle, setOfferTitle] = React.useState("");
  const [offerDescription, setOfferDescription] = React.useState("");
  const [promoPriceInput, setPromoPriceInput] = React.useState("");
  const [badgeText, setBadgeText] = React.useState(DEFAULT_NIGHTLY_OFFER_BADGE);
  const [promoImageUrl, setPromoImageUrl] = React.useState<string>("");
  const [uploadingImage, setUploadingImage] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setError(null);
    setSearch("");
    setSelectedProductIds(getNightlyOfferProductIds(currentOffer));
    setOfferTitle(currentOffer?.title ?? "");
    setOfferDescription(currentOffer?.description ?? "");
    setPromoPriceInput(
      currentOffer?.promo_price !== null &&
        currentOffer?.promo_price !== undefined
        ? currentOffer.promo_price.toFixed(2).replace(".", ",")
        : ""
    );
    setBadgeText(currentOffer?.badge_text?.trim() || DEFAULT_NIGHTLY_OFFER_BADGE);
    setPromoImageUrl(currentOffer?.promo_image_url ?? "");
  }, [open, currentOffer]);

  const productsById = React.useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  const selectedProducts = React.useMemo(
    () =>
      selectedProductIds
        .map((id) => productsById.get(id))
        .filter((p): p is Product => Boolean(p)),
    [selectedProductIds, productsById]
  );

  const isMultiProduct = selectedProducts.length >= 2;

  const filteredProducts = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    const sorted = [...products].sort((a, b) => {
      const aSelected = selectedProductIds.includes(a.id) ? 0 : 1;
      const bSelected = selectedProductIds.includes(b.id) ? 0 : 1;
      if (aSelected !== bSelected) return aSelected - bSelected;
      const aEligible = a.available && Number(a.base_price) > 0 ? 0 : 1;
      const bEligible = b.available && Number(b.base_price) > 0 ? 0 : 1;
      if (aEligible !== bEligible) return aEligible - bEligible;
      return a.name.localeCompare(b.name, "pt-BR");
    });
    if (!q) return sorted;
    return sorted.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
    );
  }, [products, search, selectedProductIds]);

  const originalPrices = selectedProducts.map((p) =>
    roundCurrency(Number(p.base_price))
  );
  const originalPriceMin =
    originalPrices.length > 0 ? Math.min(...originalPrices) : 0;
  const originalPriceMax =
    originalPrices.length > 0 ? Math.max(...originalPrices) : 0;
  const hasUniformOriginalPrice = originalPriceMin === originalPriceMax;

  const parsedPromoPrice = parseMoneyInput(promoPriceInput);
  const roundedPromo = Number.isFinite(parsedPromoPrice)
    ? roundCurrency(parsedPromoPrice)
    : NaN;

  const blockingProduct =
    selectedProducts.length > 0 && Number.isFinite(roundedPromo) && roundedPromo > 0
      ? selectedProducts.find(
          (p) => roundCurrency(Number(p.base_price)) <= roundedPromo
        ) ?? null
      : null;

  const isPromoPriceValid =
    selectedProducts.length > 0 &&
    originalPriceMin > 0 &&
    Number.isFinite(roundedPromo) &&
    roundedPromo > 0 &&
    roundedPromo < originalPriceMin;

  const discountMin = isPromoPriceValid
    ? Math.max(1, Math.round(((originalPriceMin - roundedPromo) / originalPriceMin) * 100))
    : 0;
  const discountMax = isPromoPriceValid
    ? Math.max(1, Math.round(((originalPriceMax - roundedPromo) / originalPriceMax) * 100))
    : 0;
  const maxSavings = isPromoPriceValid
    ? roundCurrency(originalPriceMax - roundedPromo)
    : 0;

  const previewImageUrl =
    promoImageUrl.trim() || selectedProducts[0]?.image_url || "";
  const previewBadge = badgeText.trim() || DEFAULT_NIGHTLY_OFFER_BADGE;
  const previewTitle = isMultiProduct
    ? offerTitle.trim() || selectedProducts.map((p) => p.name).join(" • ")
    : selectedProducts[0]?.name ?? "";
  const previewDescription = isMultiProduct
    ? offerDescription.trim() ||
      `Escolha entre ${selectedProducts.map((p) => p.name).join(", ")}`
    : selectedProducts[0]?.description ?? "";

  const toggleProductSelection = (product: Product) => {
    const isAlreadySelected = selectedProductIds.includes(product.id);
    if (!isAlreadySelected && (!product.available || Number(product.base_price) <= 0)) {
      return;
    }
    setError(null);
    setSelectedProductIds((prev) =>
      prev.includes(product.id)
        ? prev.filter((id) => id !== product.id)
        : [...prev, product.id]
    );
  };

  const handleImageUpload = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setUploadingImage(true);
    setError(null);
    try {
      const optimized = await compressImageToWebpInBrowser(file, "PRODUCT");
      const formData = new FormData();
      formData.append("file", optimized);
      formData.append("folder", "products");

      const res = await fetch("/api/admin/upload", {
        method: "POST",
        body: formData,
      });
      const body = (await res.json().catch(() => ({}))) as {
        url?: string;
        error?: string;
      };
      if (!res.ok || !body.url) {
        setError(body.error ?? "Não foi possível enviar a foto promocional.");
        return;
      }
      setPromoImageUrl(body.url);
    } catch {
      setError("Erro ao processar ou enviar a imagem promocional.");
    } finally {
      setUploadingImage(false);
    }
  };

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;

    if (selectedProducts.length === 0) {
      setError("Selecione pelo menos 1 produto do cardápio.");
      return;
    }
    if (!Number.isFinite(roundedPromo) || roundedPromo <= 0) {
      setError("Informe um valor promocional maior que zero.");
      return;
    }
    if (blockingProduct) {
      setError(
        `O valor promocional deve ser menor que o preço original de "${blockingProduct.name}" (${formatBRL(blockingProduct.base_price)}).`
      );
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/nightly-offer", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: true,
          product_ids: selectedProductIds,
          product_id: selectedProductIds[0] ?? null,
          title: isMultiProduct ? offerTitle.trim() || null : null,
          description: isMultiProduct ? offerDescription.trim() || null : null,
          promo_price: roundedPromo,
          promo_image_url: promoImageUrl.trim() || null,
          badge_text: previewBadge.slice(0, 32),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        nightlyOffer?: NightlyOfferConfig;
        error?: string;
      };
      if (!res.ok || !body.nightlyOffer) {
        setError(body.error ?? "Não foi possível salvar a Oferta da Noite.");
        return;
      }
      onSaved(body.nightlyOffer);
      onOpenChange(false);
    } catch {
      setError("Erro de conexão ao salvar a Oferta da Noite.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <BottomSheetModal
      open={open}
      onOpenChange={onOpenChange}
      title="Oferta da Noite"
      description="Escolha 1 ou mais produtos do cardápio pelo mesmo valor promocional."
      hideDefaultClose
      className="max-h-[92dvh] sm:max-w-2xl"
    >
      <form
        onSubmit={handleSave}
        className="flex max-h-[88dvh] flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
              <Flame className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-base font-bold text-gray-900">
                Configurar Oferta da Noite
              </h3>
              <p className="text-xs text-gray-500">
                Selecione 1 item (oferta simples) ou vários (cliente escolhe a
                opção no mesmo valor).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label="Fechar modal"
            className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {error}
            </div>
          ) : null}

          {/* Multi-Product Picker */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="nightly-offer-search">
                1. Selecione os produtos participantes *
              </Label>
              <span className="text-[11px] font-semibold text-emerald-700">
                {selectedProducts.length}{" "}
                {selectedProducts.length === 1 ? "selecionado" : "selecionados"}
              </span>
            </div>

            {selectedProducts.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {selectedProducts.map((product) => (
                  <span
                    key={product.id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 py-1 pl-2.5 pr-1.5 text-[11px] font-semibold text-emerald-900"
                  >
                    <span className="max-w-[180px] truncate">{product.name}</span>
                    <span className="text-emerald-700">
                      ({formatBRL(product.base_price)})
                    </span>
                    <button
                      type="button"
                      aria-label={`Remover ${product.name}`}
                      onClick={() => toggleProductSelection(product)}
                      className="rounded-full p-0.5 text-emerald-700 hover:bg-emerald-200/70 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input
                id="nightly-offer-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar produto pelo nome..."
                className="pl-9"
              />
            </div>

            <div className="max-h-48 overflow-y-auto rounded-lg border border-gray-200 divide-y divide-gray-100 bg-white">
              {filteredProducts.length === 0 ? (
                <p className="p-4 text-center text-xs text-gray-500">
                  Nenhum produto encontrado.
                </p>
              ) : (
                filteredProducts.map((product) => {
                  const isSelected = selectedProductIds.includes(product.id);
                  const eligible =
                    product.available && Number(product.base_price) > 0;
                  return (
                    <button
                      key={product.id}
                      type="button"
                      disabled={!eligible && !isSelected}
                      onClick={() => toggleProductSelection(product)}
                      className={`flex w-full items-center gap-3 px-3 py-2 text-left transition ${
                        isSelected
                          ? "bg-emerald-50"
                          : eligible
                          ? "hover:bg-gray-50 cursor-pointer"
                          : "cursor-not-allowed bg-gray-50/70 opacity-55"
                      }`}
                    >
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                          isSelected
                            ? "border-emerald-600 bg-emerald-600 text-white"
                            : "border-gray-300 bg-white"
                        }`}
                      >
                        {isSelected ? <Check className="h-3.5 w-3.5" /> : null}
                      </span>
                      <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-md bg-gray-100">
                        {product.image_url ? (
                          <Image
                            src={product.image_url}
                            alt={product.name}
                            fill
                            className="object-cover"
                          />
                        ) : null}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-semibold text-gray-900">
                          {product.name}
                        </p>
                        <p className="text-[11px] text-gray-500">
                          {Number(product.base_price) <= 0
                            ? "Preço variável por sabor (não elegível)"
                            : !product.available
                            ? "Item pausado no cardápio"
                            : `Preço atual: ${formatBRL(product.base_price)}`}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Multi-product unified title & subtitle */}
          {isMultiProduct ? (
            <div className="grid grid-cols-1 gap-4 rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5 sm:grid-cols-2">
              <div>
                <Label htmlFor="nightly-offer-title">
                  Título do card unificado (opcional)
                </Label>
                <Input
                  id="nightly-offer-title"
                  maxLength={60}
                  placeholder="Ex: Passaporte — Carne, Frango ou Misto"
                  value={offerTitle}
                  onChange={(e) => setOfferTitle(e.target.value)}
                  className="mt-1 bg-white"
                />
              </div>
              <div>
                <Label htmlFor="nightly-offer-description">
                  Descrição curta (opcional)
                </Label>
                <Input
                  id="nightly-offer-description"
                  maxLength={140}
                  placeholder="Ex: Escolha o sabor preferido no mesmo valor"
                  value={offerDescription}
                  onChange={(e) => setOfferDescription(e.target.value)}
                  className="mt-1 bg-white"
                />
              </div>
            </div>
          ) : null}

          {/* Pricing + Label */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="nightly-offer-price">
                2. Valor promocional único (R$) *
              </Label>
              <Input
                id="nightly-offer-price"
                inputMode="decimal"
                placeholder="Ex: 15,00"
                value={promoPriceInput}
                onChange={(e) => setPromoPriceInput(e.target.value)}
                className="mt-1"
              />
              {selectedProducts.length > 0 ? (
                <p className="mt-1 text-[11px]">
                  <span className="text-gray-500">
                    Original:{" "}
                    <strong>
                      {hasUniformOriginalPrice
                        ? formatBRL(originalPriceMin)
                        : `${formatBRL(originalPriceMin)} a ${formatBRL(originalPriceMax)}`}
                    </strong>
                  </span>
                  {isPromoPriceValid ? (
                    <span className="ml-2 font-semibold text-emerald-700">
                      {discountMin === discountMax
                        ? `-${discountMax}%`
                        : `Até -${discountMax}%`}{" "}
                      (economia de até {formatBRL(maxSavings)})
                    </span>
                  ) : blockingProduct ? (
                    <span className="ml-2 font-medium text-rose-600">
                      Deve ser menor que {formatBRL(blockingProduct.base_price)} ({blockingProduct.name})
                    </span>
                  ) : null}
                </p>
              ) : null}
            </div>

            <div>
              <Label htmlFor="nightly-offer-badge">
                Rótulo da oferta (opcional)
              </Label>
              <Input
                id="nightly-offer-badge"
                maxLength={32}
                placeholder={DEFAULT_NIGHTLY_OFFER_BADGE}
                value={badgeText}
                onChange={(e) => setBadgeText(e.target.value)}
                className="mt-1"
              />
              <p className="mt-1 text-[11px] text-gray-500">
                Ex.: &quot;Oferta da Noite&quot;, &quot;Só Hoje&quot;, &quot;Promo Relâmpago&quot;.
              </p>
            </div>
          </div>

          {/* Optional Promo Image Upload */}
          <div className="space-y-2">
            <Label>Foto promocional (opcional)</Label>
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg border border-black/15 bg-white px-3.5 text-xs font-semibold text-gray-800 hover:bg-gray-50">
                {uploadingImage ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
                {uploadingImage ? "Enviando..." : "Enviar foto promocional (WebP)"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={handleImageUpload}
                  disabled={uploadingImage}
                  className="sr-only"
                />
              </label>

              {promoImageUrl.trim() ? (
                <button
                  type="button"
                  onClick={() => setPromoImageUrl("")}
                  className="text-xs font-semibold text-gray-600 underline hover:text-gray-900 cursor-pointer"
                >
                  Usar foto original do produto
                </button>
              ) : null}
            </div>
          </div>

          {/* Live iFood-style Preview */}
          {selectedProducts.length > 0 ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                Prévia ao vivo (estilo iFood)
              </p>
              <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-gradient-to-r from-emerald-50 via-white to-white p-3 shadow-xs">
                <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-lg bg-gray-100">
                  {previewImageUrl ? (
                    <Image
                      src={previewImageUrl}
                      alt={previewTitle}
                      fill
                      className="object-cover"
                    />
                  ) : null}
                  {isPromoPriceValid ? (
                    <span className="absolute left-1 top-1 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
                      {discountMin === discountMax
                        ? `-${discountMax}%`
                        : `Até -${discountMax}%`}
                    </span>
                  ) : null}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                      <Flame className="h-3 w-3" />
                      {previewBadge}
                    </span>
                    {isMultiProduct ? (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                        Escolha entre {selectedProducts.length} opções
                      </span>
                    ) : null}
                  </div>
                  <p className="truncate text-sm font-bold text-gray-900">
                    {previewTitle}
                  </p>
                  {previewDescription ? (
                    <p className="line-clamp-1 text-xs text-gray-500">
                      {previewDescription}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="text-xs text-zinc-400 line-through">
                      {hasUniformOriginalPrice
                        ? formatBRL(originalPriceMin)
                        : `${formatBRL(originalPriceMin)} – ${formatBRL(originalPriceMax)}`}
                    </span>
                    <span className="text-base font-bold text-emerald-600">
                      {isPromoPriceValid
                        ? formatBRL(roundedPromo)
                        : formatBRL(originalPriceMin)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-gray-200 bg-gray-50 px-6 py-4">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            disabled={saving || uploadingImage || !isPromoPriceValid}
            className="bg-emerald-600 text-white hover:bg-emerald-700"
          >
            {saving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Salvando...
              </>
            ) : (
              "Salvar Oferta da Noite"
            )}
          </Button>
        </div>
      </form>
    </BottomSheetModal>
  );
}
