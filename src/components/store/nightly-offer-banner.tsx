"use client";

import Image from "next/image";
import { ChevronRight, Flame } from "lucide-react";
import {
  resolveNightlyOfferGroupDisplay,
  type ResolvedNightlyOfferGroup,
} from "@/lib/domain/nightly-offer";
import { formatBRL } from "@/lib/utils/currency";
import type { NightlyOfferConfig, ProductWithAddons } from "@/types/database";

interface NightlyOfferBannerProps {
  products: ProductWithAddons[];
  nightlyOffer?: NightlyOfferConfig | null;
  onSelectProduct: (product: ProductWithAddons) => void;
  onSelectOfferGroup?: (group: ResolvedNightlyOfferGroup<ProductWithAddons>) => void;
  className?: string;
}

export function NightlyOfferBanner({
  products,
  nightlyOffer,
  onSelectProduct,
  onSelectOfferGroup,
  className,
}: NightlyOfferBannerProps) {
  const offerGroup = resolveNightlyOfferGroupDisplay(products, nightlyOffer);
  if (!offerGroup) return null;

  const discountLabel =
    offerGroup.discountPercentMin === offerGroup.discountPercentMax
      ? `-${offerGroup.discountPercentMax}%`
      : `Até -${offerGroup.discountPercentMax}%`;

  const originalPriceLabel = offerGroup.hasUniformOriginalPrice
    ? formatBRL(offerGroup.originalPriceMin)
    : `${formatBRL(offerGroup.originalPriceMin)} – ${formatBRL(offerGroup.originalPriceMax)}`;

  const handleClick = () => {
    if (offerGroup.isMultiProduct && onSelectOfferGroup) {
      onSelectOfferGroup(offerGroup);
      return;
    }
    onSelectProduct(offerGroup.primaryProduct);
  };

  return (
    <section
      aria-label={offerGroup.badgeText}
      data-testid="nightly-offer-banner"
      className={["px-3 pt-4 lg:px-0 lg:pt-5", className].filter(Boolean).join(" ")}
    >
      <button
        type="button"
        onClick={handleClick}
        style={{
          backgroundColor: "var(--brand-surface)",
          color: "var(--brand-text)",
        }}
        className="group flex w-full items-stretch gap-3 overflow-hidden rounded-xl border border-emerald-500/35 bg-gradient-to-r from-emerald-500/[0.08] via-transparent to-transparent p-2.5 text-left shadow-sm transition hover:border-emerald-500/60 hover:shadow-md active:scale-[0.995] cursor-pointer sm:gap-4 sm:p-3.5"
      >
        <div
          style={{ backgroundColor: "var(--brand-surface-muted)" }}
          className="relative h-24 w-24 shrink-0 self-center overflow-hidden rounded-lg sm:h-28 sm:w-32 lg:h-32 lg:w-36"
        >
          {offerGroup.displayImageUrl ? (
            <Image
              src={offerGroup.displayImageUrl}
              alt={offerGroup.title}
              fill
              className="object-cover object-center transition duration-300 group-hover:scale-105"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-emerald-600">
              <Flame className="h-8 w-8" />
            </div>
          )}
          <span className="absolute left-1.5 top-1.5 rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white shadow-xs">
            {discountLabel}
          </span>
        </div>

        <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                <Flame className="h-3 w-3" />
                {offerGroup.badgeText}
              </span>
              {offerGroup.isMultiProduct ? (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                  {offerGroup.eligibleProducts.length} opções
                </span>
              ) : (
                <span className="text-[11px] font-semibold text-emerald-600">
                  Economize {formatBRL(offerGroup.maxSavingsAmount)}
                </span>
              )}
            </div>

            <h2 className="mt-1.5 line-clamp-1 text-base font-bold leading-snug sm:text-lg">
              {offerGroup.title}
            </h2>

            {offerGroup.description ? (
              <p className="mt-0.5 line-clamp-2 text-xs font-light leading-relaxed opacity-75 sm:text-sm">
                {offerGroup.description}
              </p>
            ) : null}
          </div>

          <div className="mt-2 flex flex-wrap items-end justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-xs text-zinc-400 line-through sm:text-sm">
                {originalPriceLabel}
              </span>
              <span className="text-lg font-bold text-emerald-600 sm:text-xl">
                {formatBRL(offerGroup.promoPrice)}
              </span>
            </div>

            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white shadow-xs transition group-hover:bg-emerald-700">
              {offerGroup.isMultiProduct ? "Escolher opção" : "Aproveitar"}
              <ChevronRight className="h-3.5 w-3.5" />
            </span>
          </div>
        </div>
      </button>
    </section>
  );
}
