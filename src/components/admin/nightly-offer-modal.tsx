"use client";

import * as React from "react";
import Image from "next/image";
import { Flame, Loader2, Search, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BottomSheetModal } from "@/components/ui/modal-sheet";
import { DEFAULT_NIGHTLY_OFFER_BADGE } from "@/lib/domain/nightly-offer";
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
  const [selectedProductId, setSelectedProductId] = React.useState<string>("");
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
    setSelectedProductId(currentOffer?.product_id ?? "");
    setPromoPriceInput(
      currentOffer?.promo_price !== null &&
        currentOffer?.promo_price !== undefined
        ? currentOffer.promo_price.toFixed(2).replace(".", ",")
        : ""
    );
    setBadgeText(currentOffer?.badge_text?.trim() || DEFAULT_NIGHTLY_OFFER_BADGE);
    setPromoImageUrl(currentOffer?.promo_image_url ?? "");
  }, [open, currentOffer]);

  const selectedProduct = React.useMemo(
    () => products.find((p) => p.id === selectedProductId) ?? null,
    [products, selectedProductId]
  );

  const filteredProducts = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    const sorted = [...products].sort((a, b) => {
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
  }, [products, search]);

  const parsedPromoPrice = parseMoneyInput(promoPriceInput);
  const originalPrice = selectedProduct
    ? roundCurrency(Number(selectedProduct.base_price))
    : 0;
  const isPromoPriceValid =
    selectedProduct !== null &&
    originalPrice > 0 &&
    Number.isFinite(parsedPromoPrice) &&
    parsedPromoPrice > 0 &&
    roundCurrency(parsedPromoPrice) < originalPrice;
  const savingsAmount = isPromoPriceValid
    ? roundCurrency(originalPrice - roundCurrency(parsedPromoPrice))
    : 0;
  const discountPercent = isPromoPriceValid
    ? Math.max(1, Math.round((savingsAmount / originalPrice) * 100))
    : 0;

  const previewImageUrl = promoImageUrl.trim() || selectedProduct?.image_url || "";
  const previewBadge = badgeText.trim() || DEFAULT_NIGHTLY_OFFER_BADGE;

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

    if (!selectedProduct) {
      setError("Selecione um produto do cardápio.");
      return;
    }
    if (originalPrice <= 0) {
      setError(
        "Produtos com preço base R$ 0,00 (precificados por sabor) não suportam Oferta da Noite por valor fixo."
      );
      return;
    }
    if (!Number.isFinite(parsedPromoPrice) || parsedPromoPrice <= 0) {
      setError("Informe um valor promocional maior que zero.");
      return;
    }
    const roundedPromo = roundCurrency(parsedPromoPrice);
    if (roundedPromo >= originalPrice) {
      setError(
        `O valor promocional deve ser menor que o preço original (${formatBRL(originalPrice)}).`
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
          product_id: selectedProduct.id,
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
      description="Escolha 1 produto do cardápio para destaque promocional estilo iFood."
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
                O preço e a foto originais do produto permanecem intactos.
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

          {/* Product Picker */}
          <div className="space-y-2">
            <Label htmlFor="nightly-offer-search">
              1. Selecione o produto da oferta *
            </Label>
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
                  const isSelected = product.id === selectedProductId;
                  const eligible =
                    product.available && Number(product.base_price) > 0;
                  return (
                    <button
                      key={product.id}
                      type="button"
                      disabled={!eligible}
                      onClick={() => {
                        setSelectedProductId(product.id);
                        setError(null);
                      }}
                      className={`flex w-full items-center gap-3 px-3 py-2 text-left transition ${
                        isSelected
                          ? "bg-emerald-50 ring-1 ring-inset ring-emerald-400"
                          : eligible
                          ? "hover:bg-gray-50 cursor-pointer"
                          : "cursor-not-allowed bg-gray-50/70 opacity-55"
                      }`}
                    >
                      <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-md bg-gray-100">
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
                      {isSelected ? (
                        <span className="shrink-0 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                          Selecionado
                        </span>
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Pricing + Label */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="nightly-offer-price">
                2. Valor promocional (R$) *
              </Label>
              <Input
                id="nightly-offer-price"
                inputMode="decimal"
                placeholder="Ex: 26,90"
                value={promoPriceInput}
                onChange={(e) => setPromoPriceInput(e.target.value)}
                className="mt-1"
              />
              {selectedProduct ? (
                <p className="mt-1 text-[11px]">
                  <span className="text-gray-500">
                    Original: <strong>{formatBRL(originalPrice)}</strong>
                  </span>
                  {isPromoPriceValid ? (
                    <span className="ml-2 font-semibold text-emerald-700">
                      -{discountPercent}% (economia de {formatBRL(savingsAmount)})
                    </span>
                  ) : promoPriceInput.trim() &&
                    Number.isFinite(parsedPromoPrice) &&
                    parsedPromoPrice >= originalPrice ? (
                    <span className="ml-2 font-medium text-rose-600">
                      Deve ser menor que {formatBRL(originalPrice)}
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
          {selectedProduct ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                Prévia ao vivo (estilo iFood)
              </p>
              <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-gradient-to-r from-emerald-50 via-white to-white p-3 shadow-xs">
                <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-lg bg-gray-100">
                  {previewImageUrl ? (
                    <Image
                      src={previewImageUrl}
                      alt={selectedProduct.name}
                      fill
                      className="object-cover"
                    />
                  ) : null}
                  {isPromoPriceValid ? (
                    <span className="absolute left-1 top-1 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
                      -{discountPercent}%
                    </span>
                  ) : null}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                    <Flame className="h-3 w-3" />
                    {previewBadge}
                  </span>
                  <p className="truncate text-sm font-bold text-gray-900">
                    {selectedProduct.name}
                  </p>
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="text-xs text-zinc-400 line-through">
                      {formatBRL(originalPrice)}
                    </span>
                    <span className="text-base font-bold text-emerald-600">
                      {isPromoPriceValid
                        ? formatBRL(roundCurrency(parsedPromoPrice))
                        : formatBRL(originalPrice)}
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
