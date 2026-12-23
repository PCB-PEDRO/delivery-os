import { roundCurrency } from "@/lib/utils/currency";
import type { NightlyOfferConfig, Product } from "@/types/database";

export const DEFAULT_NIGHTLY_OFFER_BADGE = "Oferta da Noite";

export const DEFAULT_NIGHTLY_OFFER_CONFIG: NightlyOfferConfig = {
  enabled: false,
  product_id: null,
  product_ids: [],
  title: null,
  description: null,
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

export interface ResolvedNightlyOfferGroup<
  T extends Pick<Product, "id" | "name" | "description" | "base_price" | "image_url" | "available" | "in_stock">,
> {
  isMultiProduct: boolean;
  eligibleProducts: T[];
  primaryProduct: T;
  title: string;
  description: string;
  promoPrice: number;
  originalPriceMin: number;
  originalPriceMax: number;
  hasUniformOriginalPrice: boolean;
  discountPercentMin: number;
  discountPercentMax: number;
  maxSavingsAmount: number;
  displayImageUrl: string;
  badgeText: string;
}

type NightlyOfferProductInput = Pick<
  Product,
  "id" | "base_price" | "image_url" | "available" | "in_stock"
>;

/**
 * Unifies `product_ids` and legacy `product_id` into a deduplicated ordered array.
 */
export function getNightlyOfferProductIds(
  nightlyOffer?: Pick<NightlyOfferConfig, "product_id" | "product_ids"> | null
): string[] {
  if (!nightlyOffer) return [];

  const result: string[] = [];
  const seen = new Set<string>();

  if (Array.isArray(nightlyOffer.product_ids)) {
    for (const rawId of nightlyOffer.product_ids) {
      if (typeof rawId !== "string") continue;
      const trimmed = rawId.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        result.push(trimmed);
      }
    }
  }

  if (typeof nightlyOffer.product_id === "string") {
    const legacy = nightlyOffer.product_id.trim();
    if (legacy && !seen.has(legacy)) {
      seen.add(legacy);
      result.push(legacy);
    }
  }

  return result;
}

/**
 * Checks whether the configured Nightly Offer applies to a given product.
 * Automatically returns false if disabled, not in the offer's product list,
 * unavailable, out of stock, or if promo_price is not strictly between 0 and base_price.
 */
export function isProductNightlyOfferActive(
  product: NightlyOfferProductInput | null | undefined,
  nightlyOffer?: NightlyOfferConfig | null
): boolean {
  if (!product || !nightlyOffer) return false;
  if (!nightlyOffer.enabled) return false;

  const productIds = getNightlyOfferProductIds(nightlyOffer);
  if (!productIds.includes(product.id)) return false;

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
 * for a single product without mutating the original catalog record.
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

function summarizeOptionNames(names: string[]): string {
  if (names.length === 0) return "";
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} ou ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} ou ${names[names.length - 1]}`;
}

/**
 * Resolves the unified display payload for the Nightly Offer highlight card
 * supporting both single-product and multi-product promotions.
 */
export function resolveNightlyOfferGroupDisplay<
  T extends Pick<
    Product,
    "id" | "name" | "description" | "base_price" | "image_url" | "available" | "in_stock"
  >,
>(
  products: readonly T[],
  nightlyOffer?: NightlyOfferConfig | null
): ResolvedNightlyOfferGroup<T> | null {
  if (!nightlyOffer?.enabled) return null;

  const orderedIds = getNightlyOfferProductIds(nightlyOffer);
  if (orderedIds.length === 0) return null;

  const byId = new Map(products.map((p) => [p.id, p]));
  const eligibleProducts: T[] = [];

  for (const id of orderedIds) {
    const product = byId.get(id);
    if (!product) continue;
    if (isProductNightlyOfferActive(product, nightlyOffer)) {
      eligibleProducts.push(product);
    }
  }

  if (eligibleProducts.length === 0) return null;

  const primaryProduct = eligibleProducts[0];
  const promoPrice = roundCurrency(Number(nightlyOffer.promo_price));
  const originalPrices = eligibleProducts.map((p) =>
    roundCurrency(Number(p.base_price))
  );
  const originalPriceMin = Math.min(...originalPrices);
  const originalPriceMax = Math.max(...originalPrices);
  const hasUniformOriginalPrice = originalPriceMin === originalPriceMax;

  const discounts = originalPrices.map((orig) =>
    Math.max(1, Math.round(((orig - promoPrice) / orig) * 100))
  );
  const discountPercentMin = Math.min(...discounts);
  const discountPercentMax = Math.max(...discounts);
  const maxSavingsAmount = roundCurrency(originalPriceMax - promoPrice);

  const badgeText =
    nightlyOffer.badge_text?.trim().slice(0, 32) || DEFAULT_NIGHTLY_OFFER_BADGE;
  const displayImageUrl =
    nightlyOffer.promo_image_url?.trim() || primaryProduct.image_url || "";

  const isMultiProduct = eligibleProducts.length >= 2;
  const customTitle = nightlyOffer.title?.trim() || "";
  const customDescription = nightlyOffer.description?.trim() || "";

  if (!isMultiProduct) {
    return {
      isMultiProduct: false,
      eligibleProducts,
      primaryProduct,
      title: primaryProduct.name,
      description: primaryProduct.description ?? "",
      promoPrice,
      originalPriceMin,
      originalPriceMax,
      hasUniformOriginalPrice: true,
      discountPercentMin,
      discountPercentMax,
      maxSavingsAmount,
      displayImageUrl,
      badgeText,
    };
  }

  const namesSummary = summarizeOptionNames(
    eligibleProducts.map((p) => p.name)
  );

  return {
    isMultiProduct: true,
    eligibleProducts,
    primaryProduct,
    title: customTitle || namesSummary,
    description:
      customDescription || `Escolha entre ${namesSummary}`,
    promoPrice,
    originalPriceMin,
    originalPriceMax,
    hasUniformOriginalPrice,
    discountPercentMin,
    discountPercentMax,
    maxSavingsAmount,
    displayImageUrl,
    badgeText,
  };
}

/**
 * Finds the primary active Nightly Offer product from a list of products.
 */
export function findActiveNightlyOfferProduct<
  T extends NightlyOfferProductInput,
>(
  products: readonly T[],
  nightlyOffer?: NightlyOfferConfig | null
): { product: T; pricing: ResolvedProductPricing } | null {
  if (!nightlyOffer?.enabled) return null;

  const productIds = getNightlyOfferProductIds(nightlyOffer);
  for (const id of productIds) {
    const product = products.find((p) => p.id === id);
    if (!product) continue;
    const pricing = resolveProductPricing(product, nightlyOffer);
    if (pricing.isNightlyOffer) {
      return { product, pricing };
    }
  }

  return null;
}
