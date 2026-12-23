import {
  DEFAULT_NIGHTLY_OFFER_BADGE,
  DEFAULT_NIGHTLY_OFFER_CONFIG,
  getNightlyOfferProductIds,
} from "@/lib/domain/nightly-offer";
import { getContrastTextColor } from "@/lib/utils/theme";
import type {
  FeaturesConfig,
  ManualOverride,
  NightlyOfferConfig,
  OpeningHourSlot,
  PaymentMethod,
  PromoBanner,
  StoreSettings,
  ThemeConfig,
} from "@/types/database";

const DEFAULT_OPENING_HOURS: OpeningHourSlot[] = [
  { day: 0, enabled: true, open: "18:00", close: "23:30" },
  { day: 1, enabled: false, open: "18:00", close: "23:30" },
  { day: 2, enabled: true, open: "18:00", close: "23:30" },
  { day: 3, enabled: true, open: "18:00", close: "23:30" },
  { day: 4, enabled: true, open: "18:00", close: "23:30" },
  { day: 5, enabled: true, open: "18:00", close: "23:59" },
  { day: 6, enabled: true, open: "18:00", close: "23:59" },
];

export const DEFAULT_THEME_CONFIG: ThemeConfig = {
  primary_color: "#ECB90B",
  primary_contrast_color: getContrastTextColor("#ECB90B"),
  secondary_color: "#1F2937",
  background_color: "#F4F5F7",
  text_color: "#1F2937",
  header_style: "light",
  layout_mode: "list",
  show_featured: true,
  show_promo_banners: false,
  promo_banners: [],
};

export const DEFAULT_FEATURES_CONFIG: FeaturesConfig = {
  enable_delivery: true,
  enable_pickup: true,
  enable_dine_in: false,
  enable_coupons: true,
  require_courier_on_dispatch: true,
  enable_waiter_ready_alert: false,
  auto_accept_orders: false,
  nightly_offer: { ...DEFAULT_NIGHTLY_OFFER_CONFIG },
  payment_methods: ["PIX", "CARD_ON_DELIVERY", "CASH"],
  card_brands: ["Visa", "Mastercard", "Elo", "Hipercard"],
  pix_key: "",
  receipt_footer_text: "",
  closed_message:
    "No momento estamos fechados. Confira nosso horário de atendimento e volte em breve!",
  footer_message: "",
};

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  id: "default-store-settings",
  name: "Delis Delivery",
  description: "",
  logo_url: "",
  banner_url: "",
  favicon_url: "",
  whatsapp: "",
  instagram_url: "",
  address_text: "",
  is_open: true,
  manual_override: "AUTO",
  opening_hours_json: DEFAULT_OPENING_HOURS,
  min_order_value: 0,
  free_delivery_min_value: null,
  auto_accept_ifood: false,
  ninety_nine_food_enabled: false,
  ninety_nine_food_store_id: null,
  ninety_nine_food_auto_accept: false,
  theme_json: DEFAULT_THEME_CONFIG,
  features_json: DEFAULT_FEATURES_CONFIG,
};

export function isSafeAssetUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith("/")) {
    return !trimmed.startsWith("//") && !trimmed.startsWith("/\\");
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function isSafeExternalUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export type InstagramNormalizationResult =
  | { ok: true; value: string }
  | { ok: false; error: string };

/**
 * Normalizes Instagram input (`@usuario`, `usuario`, `instagram.com/usuario`, or `https://...`)
 * while explicitly rejecting unsafe protocols (`javascript:`, `data:`, `vbscript:`, `//...`).
 */
export function normalizeInstagramInput(
  raw: string
): InstagramNormalizationResult {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: "" };

  if (
    /^(javascript|data|vbscript|file|ftp):/i.test(trimmed) ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    /\s/.test(trimmed)
  ) {
    return {
      ok: false,
      error: "Instagram inválido. Informe @usuario ou URL https://instagram.com/...",
    };
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (
        (parsed.protocol === "http:" || parsed.protocol === "https:") &&
        parsed.hostname.includes(".")
      ) {
        return { ok: true, value: trimmed };
      }
    } catch {
      return {
        ok: false,
        error: "URL do Instagram inválida. Use https://instagram.com/sua_loja.",
      };
    }
    return {
      ok: false,
      error: "URL do Instagram inválida. Use https://instagram.com/sua_loja.",
    };
  }

  if (/^(?:www\.)?instagram\.com\/.+/i.test(trimmed)) {
    const candidate = `https://${trimmed}`;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === "https:" && parsed.pathname.length > 1) {
        return { ok: true, value: candidate };
      }
    } catch {
      return {
        ok: false,
        error: "URL do Instagram inválida.",
      };
    }
  }

  if (/^@?[a-zA-Z0-9._]{1,30}$/.test(trimmed)) {
    const handle = trimmed.replace(/^@+/, "");
    if (!handle || /^\.+$/.test(handle)) {
      return {
        ok: false,
        error: "Informe um @usuario válido do Instagram.",
      };
    }
    return { ok: true, value: `https://instagram.com/${handle}` };
  }

  return {
    ok: false,
    error: "Instagram inválido. Informe @usuario ou URL https://instagram.com/...",
  };
}

export function isSafeInstagramUrl(value: string): boolean {
  return normalizeInstagramInput(value).ok;
}

export function formatInstagramDisplayLabel(value: string): string {
  const normalized = normalizeInstagramInput(value);
  if (!normalized.ok || !normalized.value) return "Instagram";
  try {
    const parsed = new URL(normalized.value);
    const segment = parsed.pathname.split("/").filter(Boolean)[0];
    if (
      segment &&
      !["p", "reel", "reels", "stories", "explore"].includes(
        segment.toLowerCase()
      )
    ) {
      return `@${segment.replace(/^@+/, "")}`;
    }
  } catch {
    return "Instagram";
  }
  return "Instagram";
}

function asString(value: unknown, fallback: string): string {
  return value !== undefined && value !== null ? String(value) : fallback;
}

function normalizeManualOverride(value: unknown): ManualOverride {
  if (value === "FORCE_OPEN" || value === "FORCE_CLOSED" || value === "AUTO") {
    return value;
  }
  return "AUTO";
}

function normalizeOpeningHours(value: unknown): OpeningHourSlot[] {
  if (!Array.isArray(value) || value.length !== 7) {
    return DEFAULT_OPENING_HOURS.map((slot) => ({ ...slot }));
  }
  return value.map((item, idx) => {
    const rec = (item && typeof item === "object" ? item : {}) as Record<
      string,
      unknown
    >;
    const dayNum = Number(rec.day);
    const day =
      Number.isInteger(dayNum) && dayNum >= 0 && dayNum <= 6
        ? (dayNum as OpeningHourSlot["day"])
        : (idx as OpeningHourSlot["day"]);
    return {
      day,
      enabled: Boolean(rec.enabled),
      open: asString(rec.open, "18:00"),
      close: asString(rec.close, "23:30"),
    };
  });
}

function normalizePromoBanners(value: unknown): PromoBanner[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => item && typeof item === "object")
    .map((item, idx) => {
      const rec = item as Record<string, unknown>;
      return {
        id: asString(rec.id, `banner-${idx + 1}`),
        title: asString(rec.title, ""),
        subtitle: asString(rec.subtitle, ""),
        badge:
          rec.badge !== undefined && rec.badge !== null
            ? String(rec.badge)
            : undefined,
        highlight:
          rec.highlight !== undefined && rec.highlight !== null
            ? String(rec.highlight)
            : undefined,
      };
    })
    .filter((b) => b.title.trim().length > 0);
}

function normalizeThemeConfig(value: unknown): ThemeConfig {
  const rec = (value && typeof value === "object" ? value : {}) as Record<
    string,
    unknown
  >;
  const primaryColor = asString(
    rec.primary_color,
    DEFAULT_THEME_CONFIG.primary_color
  ).toUpperCase();
  const secondaryColor = asString(
    rec.secondary_color,
    DEFAULT_THEME_CONFIG.secondary_color
  ).toUpperCase();
  const backgroundColor = asString(
    rec.background_color,
    DEFAULT_THEME_CONFIG.background_color
  ).toUpperCase();
  const textColor = asString(
    rec.text_color,
    DEFAULT_THEME_CONFIG.text_color
  ).toUpperCase();

  return {
    primary_color: primaryColor,
    primary_contrast_color: getContrastTextColor(primaryColor),
    secondary_color: secondaryColor,
    background_color: backgroundColor,
    text_color: textColor,
    header_style: rec.header_style === "dark" ? "dark" : "light",
    layout_mode: rec.layout_mode === "grid" ? "grid" : "list",
    show_featured:
      rec.show_featured !== undefined
        ? Boolean(rec.show_featured)
        : DEFAULT_THEME_CONFIG.show_featured,
    show_promo_banners:
      rec.show_promo_banners !== undefined
        ? Boolean(rec.show_promo_banners)
        : DEFAULT_THEME_CONFIG.show_promo_banners,
    promo_banners: normalizePromoBanners(rec.promo_banners),
  };
}

function normalizePaymentMethods(value: unknown): PaymentMethod[] {
  if (!Array.isArray(value)) {
    return [...DEFAULT_FEATURES_CONFIG.payment_methods];
  }
  const valid = value.filter(
    (m): m is PaymentMethod =>
      m === "PIX" || m === "CARD_ON_DELIVERY" || m === "CASH"
  );
  return valid.length > 0
    ? valid
    : [...DEFAULT_FEATURES_CONFIG.payment_methods];
}

function normalizeNightlyOfferConfig(value: unknown): NightlyOfferConfig {
  if (!value || typeof value !== "object") {
    return { ...DEFAULT_NIGHTLY_OFFER_CONFIG, product_ids: [] };
  }
  const rec = value as Record<string, unknown>;
  const productIds = getNightlyOfferProductIds({
    product_id: typeof rec.product_id === "string" ? rec.product_id : null,
    product_ids: Array.isArray(rec.product_ids)
      ? rec.product_ids.filter((id): id is string => typeof id === "string")
      : undefined,
  });
  const primaryProductId = productIds[0] ?? null;

  let promoPrice: number | null = null;
  if (rec.promo_price !== null && rec.promo_price !== undefined && rec.promo_price !== "") {
    const parsed = Number(rec.promo_price);
    if (Number.isFinite(parsed) && parsed > 0) {
      promoPrice = Math.round(parsed * 100) / 100;
    }
  }

  let promoImageUrl: string | null = null;
  if (
    typeof rec.promo_image_url === "string" &&
    rec.promo_image_url.trim().length > 0 &&
    isSafeAssetUrl(rec.promo_image_url.trim())
  ) {
    promoImageUrl = rec.promo_image_url.trim();
  }

  const title =
    typeof rec.title === "string" && rec.title.trim().length > 0
      ? rec.title.trim().slice(0, 60)
      : null;

  const description =
    typeof rec.description === "string" && rec.description.trim().length > 0
      ? rec.description.trim().slice(0, 140)
      : null;

  const badgeText =
    typeof rec.badge_text === "string" && rec.badge_text.trim().length > 0
      ? rec.badge_text.trim().slice(0, 32)
      : DEFAULT_NIGHTLY_OFFER_BADGE;

  return {
    enabled: Boolean(rec.enabled) && productIds.length > 0 && promoPrice !== null,
    product_id: primaryProductId,
    product_ids: productIds,
    title,
    description,
    promo_price: promoPrice,
    promo_image_url: promoImageUrl,
    badge_text: badgeText,
  };
}

function normalizeFeaturesConfig(value: unknown): FeaturesConfig {
  const rec = (value && typeof value === "object" ? value : {}) as Record<
    string,
    unknown
  >;
  return {
    enable_delivery:
      rec.enable_delivery !== undefined
        ? Boolean(rec.enable_delivery)
        : DEFAULT_FEATURES_CONFIG.enable_delivery,
    enable_pickup:
      rec.enable_pickup !== undefined
        ? Boolean(rec.enable_pickup)
        : DEFAULT_FEATURES_CONFIG.enable_pickup,
    enable_dine_in:
      rec.enable_dine_in !== undefined
        ? Boolean(rec.enable_dine_in)
        : DEFAULT_FEATURES_CONFIG.enable_dine_in,
    enable_coupons:
      rec.enable_coupons !== undefined
        ? Boolean(rec.enable_coupons)
        : DEFAULT_FEATURES_CONFIG.enable_coupons,
    require_courier_on_dispatch:
      rec.require_courier_on_dispatch !== undefined
        ? Boolean(rec.require_courier_on_dispatch)
        : DEFAULT_FEATURES_CONFIG.require_courier_on_dispatch,
    enable_waiter_ready_alert:
      rec.enable_waiter_ready_alert !== undefined
        ? Boolean(rec.enable_waiter_ready_alert)
        : DEFAULT_FEATURES_CONFIG.enable_waiter_ready_alert,
    auto_accept_orders:
      rec.auto_accept_orders !== undefined
        ? Boolean(rec.auto_accept_orders)
        : DEFAULT_FEATURES_CONFIG.auto_accept_orders,
    nightly_offer: normalizeNightlyOfferConfig(rec.nightly_offer),
    payment_methods: normalizePaymentMethods(rec.payment_methods),
    card_brands: Array.isArray(rec.card_brands)
      ? rec.card_brands.map((b) => String(b)).filter(Boolean)
      : [...DEFAULT_FEATURES_CONFIG.card_brands],
    pix_key: asString(rec.pix_key, DEFAULT_FEATURES_CONFIG.pix_key),
    receipt_footer_text: asString(
      rec.receipt_footer_text,
      DEFAULT_FEATURES_CONFIG.receipt_footer_text
    ),
    closed_message: asString(
      rec.closed_message,
      DEFAULT_FEATURES_CONFIG.closed_message
    ),
    footer_message: asString(
      rec.footer_message,
      DEFAULT_FEATURES_CONFIG.footer_message
    ),
  };
}

/**
 * Normalizes a raw `store_settings` row from Supabase into a strongly typed `StoreSettings` object
 * without clobbering intentionally blank string values with mock defaults.
 */
export function normalizeStoreSettings(
  raw: Record<string, unknown> | null | undefined,
  fallback: StoreSettings = DEFAULT_STORE_SETTINGS
): StoreSettings {
  if (!raw || typeof raw !== "object") {
    return {
      ...fallback,
      opening_hours_json: fallback.opening_hours_json.map((s) => ({ ...s })),
      theme_json: {
        ...fallback.theme_json,
        primary_contrast_color: getContrastTextColor(
          fallback.theme_json.primary_color
        ),
        promo_banners: fallback.theme_json.promo_banners.map((b) => ({ ...b })),
      },
      features_json: {
        ...fallback.features_json,
        nightly_offer: fallback.features_json.nightly_offer
          ? { ...fallback.features_json.nightly_offer }
          : { ...DEFAULT_NIGHTLY_OFFER_CONFIG },
        payment_methods: [...fallback.features_json.payment_methods],
        card_brands: [...fallback.features_json.card_brands],
      },
    };
  }

  return {
    id: asString(raw.id, fallback.id),
    name: asString(raw.name, fallback.name),
    description: asString(raw.description, fallback.description),
    logo_url: asString(raw.logo_url, fallback.logo_url),
    banner_url: asString(raw.banner_url, fallback.banner_url),
    favicon_url: asString(raw.favicon_url, fallback.favicon_url),
    whatsapp: asString(raw.whatsapp, fallback.whatsapp),
    instagram_url: asString(raw.instagram_url, fallback.instagram_url),
    address_text: asString(raw.address_text, fallback.address_text),
    is_open: raw.is_open !== undefined ? Boolean(raw.is_open) : fallback.is_open,
    manual_override: normalizeManualOverride(
      raw.manual_override ?? fallback.manual_override
    ),
    opening_hours_json: normalizeOpeningHours(raw.opening_hours_json),
    min_order_value: Number(raw.min_order_value ?? fallback.min_order_value ?? 0),
    free_delivery_min_value:
      raw.free_delivery_min_value !== null &&
      raw.free_delivery_min_value !== undefined
        ? Number(raw.free_delivery_min_value)
        : null,
    auto_accept_ifood:
      raw.auto_accept_ifood !== undefined
        ? Boolean(raw.auto_accept_ifood)
        : fallback.auto_accept_ifood,
    ninety_nine_food_enabled: Boolean(
      raw.ninety_nine_food_enabled ?? fallback.ninety_nine_food_enabled ?? false
    ),
    ninety_nine_food_store_id:
      raw.ninety_nine_food_store_id !== null &&
      raw.ninety_nine_food_store_id !== undefined &&
      String(raw.ninety_nine_food_store_id).trim().length > 0
        ? String(raw.ninety_nine_food_store_id)
        : null,
    ninety_nine_food_auto_accept: Boolean(
      raw.ninety_nine_food_auto_accept ??
        fallback.ninety_nine_food_auto_accept ??
        false
    ),
    theme_json: normalizeThemeConfig(raw.theme_json),
    features_json: normalizeFeaturesConfig(raw.features_json),
  };
}

export interface StoreSettingsPartialPatch
  extends Partial<Omit<StoreSettings, "id" | "theme_json" | "features_json">> {
  theme_json?: Partial<ThemeConfig>;
  features_json?: Partial<FeaturesConfig>;
}

function stripUndefinedKeys<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const result: Partial<T> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      result[key as keyof T] = value as T[keyof T];
    }
  }
  return result;
}

/**
 * Performs a safe deep merge of a partial settings update onto an existing
 * normalized `StoreSettings` record without losing sibling keys inside
 * `theme_json` or `features_json`.
 */
export function mergeStoreSettings(
  base: StoreSettings,
  patch: StoreSettingsPartialPatch
): StoreSettings {
  const {
    theme_json: themePatch,
    features_json: featuresPatch,
    opening_hours_json: hoursPatch,
    ...topLevelPatch
  } = patch;

  const mergedRaw: Record<string, unknown> = {
    ...base,
    ...stripUndefinedKeys(topLevelPatch as Record<string, unknown>),
    opening_hours_json:
      hoursPatch !== undefined ? hoursPatch : base.opening_hours_json,
    theme_json: themePatch
      ? {
          ...base.theme_json,
          ...stripUndefinedKeys(themePatch as Record<string, unknown>),
        }
      : base.theme_json,
    features_json: featuresPatch
      ? {
          ...base.features_json,
          ...stripUndefinedKeys(featuresPatch as Record<string, unknown>),
        }
      : base.features_json,
  };

  return normalizeStoreSettings(mergedRaw, base);
}
