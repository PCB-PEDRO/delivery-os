import { getContrastTextColor } from "@/lib/utils/theme";
import type {
  FeaturesConfig,
  ManualOverride,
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
