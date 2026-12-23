import { roundCurrency } from "@/lib/utils/currency";
import type { NightlyOfferConfig, Product } from "@/types/database";

export const DEFAULT_NIGHTLY_OFFER_BADGE = "Oferta da Noite";

export const DEFAULT_NIGHTLY_OFFER_CONFIG: NightlyOfferConfig = {
  enabled: false,
  product_id: null,
  promo_price: null,
  promo_image_url: null,
  badge_text: DEFAULT_NIGHTLY_OFFER_BADGE,
};

export interface ResolvedProductPricing {
  effectiveBasePrice: number;
  originalBasePrice: number;
  isNightlyOffer: boolean;
  discountPercent: number;
  savingsAmount: number;
  displayImageUrl: string;
  badgeText: string;
}

type NightlyOfferProductInput = Pick<
  Product,
  "id" | "base_price" | "image_url" | "available" | "in_stock"
>;

/**
 * Checks whether the configured Nightly Offer applies to a given product.
 * Automatically returns false if disabled, mismatched, unavailable, out of stock,
 * or if promo_price is not strictly between 0 and product.base_price.
 */
export function isProductNightlyOfferActive(
  product: NightlyOfferProductInput | null | undefined,
  nightlyOffer?: NightlyOfferConfig | null
): boolean {
  if (!product || !nightlyOffer) return false;
  if (!nightlyOffer.enabled) return false;
  if (!nightlyOffer.product_id || nightlyOffer.product_id !== product.id) {
    return false;
  }
  if (product.available === false) return false;
  if (product.in_stock === false) return false;

  const originalPrice = Number(product.base_price);
  if (!Number.isFinite(originalPrice) || originalPrice <= 0) return false;

  const promoPrice = nightlyOffer.promo_price;
  if (typeof promoPrice !== "number" || !Number.isFinite(promoPrice)) {
    return false;
  }

  const roundedOriginal = roundCurrency(originalPrice);
  const roundedPromo = roundCurrency(promoPrice);
  return roundedPromo > 0 && roundedPromo < roundedOriginal;
}

/**
 * Resolves effective pricing, discount badge metrics, and display image URL
 * for a product without mutating the original catalog record.
 */
export function resolveProductPricing(
  product: NightlyOfferProductInput,
  nightlyOffer?: NightlyOfferConfig | null
): ResolvedProductPricing {
  const originalBasePrice = roundCurrency(Math.max(0, Number(product.base_price) || 0));
  const fallbackImage = product.image_url ?? "";

  if (!isProductNightlyOfferActive(product, nightlyOffer)) {
    return {
      effectiveBasePrice: originalBasePrice,
      originalBasePrice,
      isNightlyOffer: false,
      discountPercent: 0,
      savingsAmount: 0,
      displayImageUrl: fallbackImage,
      badgeText: DEFAULT_NIGHTLY_OFFER_BADGE,
    };
  }

  const effectiveBasePrice = roundCurrency(Number(nightlyOffer!.promo_price));
  const savingsAmount = roundCurrency(originalBasePrice - effectiveBasePrice);
  const discountPercent = Math.max(
    1,
    Math.round((savingsAmount / originalBasePrice) * 100)
  );
  const promoImage = nightlyOffer?.promo_image_url?.trim() || "";
  const badgeText =
    nightlyOffer?.badge_text?.trim().slice(0, 32) || DEFAULT_NIGHTLY_OFFER_BADGE;

  return {
    effectiveBasePrice,
    originalBasePrice,
    isNightlyOffer: true,
    discountPercent,
    savingsAmount,
    displayImageUrl: promoImage || fallbackImage,
    badgeText,
  };
}

/**
 * Finds the currently active Nightly Offer product from a list of products.
 */
export function findActiveNightlyOfferProduct<
  T extends NightlyOfferProductInput,
>(
  products: readonly T[],
  nightlyOffer?: NightlyOfferConfig | null
): { product: T; pricing: ResolvedProductPricing } | null {
  if (!nightlyOffer?.enabled || !nightlyOffer.product_id) return null;

  const product = products.find((p) => p.id === nightlyOffer.product_id);
  if (!product) return null;

  const pricing = resolveProductPricing(product, nightlyOffer);
  if (!pricing.isNightlyOffer) return null;

  return { product, pricing };
}
