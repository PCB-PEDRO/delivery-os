"use client";

import Image from "next/image";
import { Flame, Plus } from "lucide-react";
import { getProductDisplayPrice } from "@/lib/domain/addons";
import { resolveProductPricing } from "@/lib/domain/nightly-offer";
import { formatBRL } from "@/lib/utils/currency";
import type { NightlyOfferConfig, ProductWithAddons } from "@/types/database";

interface ProductCardProps {
  product: ProductWithAddons;
  layoutMode: "list" | "grid";
  nightlyOffer?: NightlyOfferConfig | null;
  onSelect: (product: ProductWithAddons) => void;
}

export function ProductCard({
  product,
  layoutMode,
  nightlyOffer,
  onSelect,
}: ProductCardProps) {
  const pricing = resolveProductPricing(product, nightlyOffer);
  const displayPrice = getProductDisplayPrice(product);
  const priceLabel = displayPrice.isStartingFrom
    ? `A partir de ${formatBRL(displayPrice.price)}`
    : formatBRL(displayPrice.price);

  if (layoutMode === "grid") {
    return (
      <button
        type="button"
        onClick={() => onSelect(product)}
        style={{
          backgroundColor: "var(--brand-surface)",
          borderColor: pricing.isNightlyOffer
            ? "rgba(16, 185, 129, 0.45)"
            : "var(--brand-border)",
          color: "var(--brand-text)",
        }}
        className="flex h-full flex-col overflow-hidden rounded-lg border p-2 text-left shadow-xs transition hover:opacity-95 active:scale-[0.99] cursor-pointer lg:p-3"
      >
        <div
          className="relative h-32 w-full overflow-hidden rounded-lg lg:h-40"
          style={{ backgroundColor: "var(--brand-surface-muted)" }}
        >
          {pricing.displayImageUrl ? (
            <Image
              src={pricing.displayImageUrl}
              alt={product.name}
              fill
              className="object-cover object-center"
            />
          ) : null}
          {pricing.isNightlyOffer ? (
            <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-0.5 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
              <Flame className="h-2.5 w-2.5" />-{pricing.discountPercent}%
            </span>
          ) : product.is_featured ? (
            <span
              className="absolute left-1.5 top-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold"
              style={{
                backgroundColor: "var(--brand-secondary)",
                color: "var(--brand-secondary-foreground)",
              }}
            >
              Mais Pedido
            </span>
          ) : null}
        </div>
        <div className="flex flex-1 flex-col justify-between pt-2">
          <div>
            <h3 className="line-clamp-2 text-base font-medium leading-6">
              {product.name}
            </h3>
            <p className="mt-1 line-clamp-2 text-sm font-light leading-5 opacity-75">
              {product.description}
            </p>
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-2">
            {pricing.isNightlyOffer ? (
              <div className="flex flex-col leading-tight">
                <span className="text-[11px] text-zinc-400 line-through">
                  {formatBRL(pricing.originalBasePrice)}
                </span>
                <span className="text-base font-bold text-emerald-600">
                  {formatBRL(pricing.effectiveBasePrice)}
                </span>
              </div>
            ) : (
              <p className="text-base font-semibold leading-6">
                {displayPrice.isStartingFrom ? (
                  <span className="flex flex-col leading-tight">
                    <span className="text-[11px] font-normal opacity-75">
                      A partir de
                    </span>
                    <span>{formatBRL(displayPrice.price)}</span>
                  </span>
                ) : (
                  priceLabel
                )}
              </p>
            )}
            <span
              aria-hidden="true"
              style={{
                backgroundColor: "var(--brand-primary)",
                color: "var(--brand-primary-foreground)",
              }}
              className="flex h-7 w-7 items-center justify-center rounded-full shadow-xs"
            >
              <Plus className="h-4 w-4" />
            </span>
          </div>
        </div>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onSelect(product)}
      style={{
        backgroundColor: "var(--brand-surface)",
        borderColor: pricing.isNightlyOffer
          ? "rgba(16, 185, 129, 0.45)"
          : "var(--brand-border)",
        color: "var(--brand-text)",
      }}
      className="flex min-h-28 w-full items-stretch justify-between gap-2 rounded-lg border p-2 text-left shadow-xs transition hover:opacity-95 active:scale-[0.995] cursor-pointer lg:gap-4 lg:p-3"
    >
      <div className="flex min-w-0 flex-1 flex-col justify-between p-1">
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="line-clamp-2 text-base font-medium leading-6">
              {product.name}
            </h3>
            {pricing.isNightlyOffer ? (
              <span className="inline-flex items-center gap-1 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                <Flame className="h-2.5 w-2.5" />
                {pricing.badgeText} • -{pricing.discountPercent}%
              </span>
            ) : product.is_featured ? (
              <span
                className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                style={{
                  backgroundColor: "var(--brand-secondary)",
                  color: "var(--brand-secondary-foreground)",
                }}
              >
                Mais Pedido
              </span>
            ) : null}
          </div>
          <p className="mt-1.5 line-clamp-3 text-sm font-light leading-5 opacity-75">
            {product.description}
          </p>
        </div>

        <div className="mt-3 flex items-center gap-2">
          {pricing.isNightlyOffer ? (
            <div className="flex flex-wrap items-baseline gap-1.5">
              <span className="text-xs text-zinc-400 line-through">
                {formatBRL(pricing.originalBasePrice)}
              </span>
              <span className="text-base font-bold leading-6 text-emerald-600">
                {formatBRL(pricing.effectiveBasePrice)}
              </span>
            </div>
          ) : (
            <p className="text-base font-semibold leading-6">{priceLabel}</p>
          )}
          <span
            aria-hidden="true"
            style={{
              backgroundColor: "var(--brand-primary)",
              color: "var(--brand-primary-foreground)",
            }}
            className="inline-flex h-6 w-6 items-center justify-center rounded-full shadow-xs"
          >
            <Plus className="h-3.5 w-3.5" />
          </span>
        </div>
      </div>

      {pricing.displayImageUrl ? (
        <div
          className="relative h-28 w-28 shrink-0 self-center overflow-hidden rounded-lg"
          style={{ backgroundColor: "var(--brand-surface-muted)" }}
        >
          <Image
            src={pricing.displayImageUrl}
            alt={product.name}
            fill
            className="object-cover object-center"
          />
          {pricing.isNightlyOffer ? (
            <span className="absolute left-1.5 top-1.5 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-xs">
              -{pricing.discountPercent}%
            </span>
          ) : null}
        </div>
      ) : null}
    </button>
  );
}
