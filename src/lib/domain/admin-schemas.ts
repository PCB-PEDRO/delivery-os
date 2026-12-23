import { z } from "zod";
import {
  isSafeAssetUrl,
  normalizeInstagramInput,
} from "@/lib/domain/store-settings";
import {
  normalizeBrazilWhatsAppDigits,
  sanitizePhoneDigits,
} from "@/lib/utils/whatsapp";

const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Informe uma cor hex válida (#RRGGBB).")
  .transform((val) => val.toUpperCase());

const safeAssetUrlBaseSchema = z
  .string()
  .trim()
  .max(500, "URL de imagem muito longa.")
  .refine(
    isSafeAssetUrl,
    "URL de imagem inválida. Use um caminho interno (/...) ou endereço http(s)://."
  );

const safeAssetUrlSchema = safeAssetUrlBaseSchema.default("");

const safeInstagramSchema = z
  .string()
  .trim()
  .max(300, "URL do Instagram muito longa.")
  .transform((val, ctx) => {
    const res = normalizeInstagramInput(val);
    if (!res.ok) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: res.error,
      });
      return z.NEVER;
    }
    return res.value;
  });

const whatsappFieldSchema = z
  .string()
  .trim()
  .max(30, "Número de WhatsApp muito longo.")
  .transform((val, ctx) => {
    if (!val) return "";
    const digits = sanitizePhoneDigits(val);
    if (digits.length < 8 || digits.length > 15) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "WhatsApp inválido. Informe DDD + número (ex: (82) 99999-9999).",
      });
      return z.NEVER;
    }
    return normalizeBrazilWhatsAppDigits(val);
  });

const timeHHmmSchema = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Horário inválido (use HH:mm).");

export const loginSchema = z.object({
  email: z.string().trim().email("Informe um e-mail válido."),
  password: z.string().min(6, "A senha deve ter ao menos 6 caracteres."),
});

export const categorySchema = z.object({
  name: z.string().trim().min(2, "Nome obrigatório.").max(80),
  sort_order: z.number().int().min(0).max(9999).default(0),
  active: z.boolean().default(true),
});

const optionalExternalCodeSchema = z
  .string()
  .trim()
  .max(80, "Código externo muito longo.")
  .nullable()
  .optional()
  .transform((val) => (val && val.length > 0 ? val : null));

export const productSchema = z.object({
  category_id: z.string().uuid("Categoria inválida."),
  name: z.string().trim().min(2, "Nome obrigatório.").max(120),
  description: z.string().trim().max(500).default(""),
  base_price: z.number().min(0, "Preço não pode ser negativo."),
  image_url: z.string().trim().max(500).default(""),
  is_featured: z.boolean().default(false),
  allow_fractional: z.boolean().default(false),
  fractional_pricing_rule: z
    .enum(["HIGHEST", "AVERAGE"])
    .nullable()
    .optional(),
  available: z.boolean().default(true),
  external_code: optionalExternalCodeSchema,
});

export const productPatchSchema = productSchema.partial();

export const addonGroupBaseSchema = z.object({
  product_id: z.string().uuid("Produto inválido."),
  name: z.string().trim().min(2, "Nome obrigatório.").max(100),
  min_select: z.number().int().min(0).max(50),
  max_select: z.number().int().min(0).max(50),
  sort_order: z.number().int().min(0).max(999).default(0),
  pricing_rule: z.enum(["SUM", "AVERAGE", "HIGHEST"]).default("SUM"),
});

export const addonGroupSchema = addonGroupBaseSchema.superRefine((data, ctx) => {
  if (data.max_select > 0 && data.max_select < data.min_select) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["max_select"],
      message: "O máximo deve ser maior ou igual ao mínimo.",
    });
  }
});

export const addonGroupPatchSchema = z.object({
  product_id: z.string().uuid("Produto inválido.").optional(),
  name: z.string().trim().min(2, "Nome obrigatório.").max(100).optional(),
  min_select: z.number().int().min(0).max(50).optional(),
  max_select: z.number().int().min(0).max(50).optional(),
  sort_order: z.number().int().min(0).max(999).optional(),
  pricing_rule: z.enum(["SUM", "AVERAGE", "HIGHEST"]).optional(),
});

export const addonItemSchema = z.object({
  group_id: z.string().uuid("Grupo inválido."),
  name: z.string().trim().min(1, "Nome obrigatório.").max(100),
  description: z
    .string()
    .trim()
    .max(300, "Descrição muito longa.")
    .nullable()
    .optional()
    .transform((val) => (val && val.length > 0 ? val : null)),
  price: z.number().min(0, "Preço não pode ser negativo."),
  available: z.boolean().default(true),
  is_featured: z.boolean().default(false),
  external_code: optionalExternalCodeSchema,
  linked_product_id: z
    .string()
    .uuid("Produto vinculado inválido.")
    .nullable()
    .optional(),
});

export const addonItemPatchSchema = z.object({
  group_id: z.string().uuid("Grupo inválido.").optional(),
  name: z.string().trim().min(1, "Nome obrigatório.").max(100).optional(),
  description: z
    .string()
    .trim()
    .max(300, "Descrição muito longa.")
    .nullable()
    .optional()
    .transform((val) =>
      val === undefined ? undefined : val && val.length > 0 ? val : null
    ),
  price: z.number().min(0, "Preço não pode ser negativo.").optional(),
  available: z.boolean().optional(),
  is_featured: z.boolean().optional(),
  external_code: optionalExternalCodeSchema,
  linked_product_id: z
    .string()
    .uuid("Produto vinculado inválido.")
    .nullable()
    .optional(),
});

export const neighborhoodSchema = z.object({
  name: z.string().trim().min(2, "Nome do bairro obrigatório.").max(100),
  delivery_fee: z.number().min(0, "Taxa de entrega inválida."),
  courier_fee: z.number().min(0, "Repasse do motoboy inválido."),
  estimated_minutes: z
    .number()
    .int()
    .min(5, "Tempo mínimo de 5 minutos.")
    .max(240),
  active: z.boolean().default(true),
});

export const couponSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(3, "Código deve ter ao menos 3 caracteres.")
      .max(32)
      .transform((v) => v.toUpperCase().replace(/\s+/g, "")),
    discount_type: z.enum(["PERCENTAGE", "FIXED"]),
    discount_value: z.number().positive("Valor do desconto deve ser > 0."),
    min_order_value: z.number().min(0).default(0),
    max_uses: z.number().int().positive().nullable().optional(),
    expires_at: z.string().nullable().optional(),
    active: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.discount_type === "PERCENTAGE" && data.discount_value > 100) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["discount_value"],
        message: "Desconto percentual não pode exceder 100%.",
      });
    }
  });

export const nightlyOfferConfigSchema = z.object({
  enabled: z.boolean(),
  product_id: z.string().uuid("Produto inválido.").nullable().default(null),
  product_ids: z
    .array(z.string().uuid("Produto inválido."))
    .max(20, "Limite máximo de 20 produtos por oferta.")
    .optional(),
  title: z
    .string()
    .trim()
    .max(60, "O título da oferta deve ter no máximo 60 caracteres.")
    .nullable()
    .optional()
    .default(null),
  description: z
    .string()
    .trim()
    .max(140, "A descrição da oferta deve ter no máximo 140 caracteres.")
    .nullable()
    .optional()
    .default(null),
  promo_price: z
    .number()
    .positive("O valor promocional deve ser maior que zero.")
    .nullable()
    .default(null),
  promo_image_url: z
    .string()
    .trim()
    .max(500, "URL de imagem muito longa.")
    .refine(
      isSafeAssetUrl,
      "URL de imagem inválida. Use um caminho interno (/...) ou endereço http(s)://."
    )
    .nullable()
    .default(null),
  badge_text: z
    .string()
    .trim()
    .max(32, "O rótulo da oferta deve ter no máximo 32 caracteres.")
    .default("Oferta da Noite"),
});

export const nightlyOfferMutationSchema = z.object({
  enabled: z.boolean(),
  product_id: z.string().trim().nullable().optional().default(null),
  product_ids: z
    .array(z.string().trim())
    .max(20, "Limite máximo de 20 produtos por oferta.")
    .optional(),
  title: z
    .string()
    .trim()
    .max(60, "O título da oferta deve ter no máximo 60 caracteres.")
    .nullable()
    .optional()
    .default(null),
  description: z
    .string()
    .trim()
    .max(140, "A descrição da oferta deve ter no máximo 140 caracteres.")
    .nullable()
    .optional()
    .default(null),
  promo_price: z
    .union([z.number(), z.null()])
    .optional()
    .default(null)
    .refine(
      (val) => val === null || (Number.isFinite(val) && val > 0),
      "Informe um valor promocional maior que zero."
    ),
  promo_image_url: z
    .string()
    .trim()
    .max(500, "URL de imagem muito longa.")
    .refine(
      isSafeAssetUrl,
      "URL de imagem inválida. Use um caminho interno (/...) ou endereço http(s)://."
    )
    .nullable()
    .optional()
    .default(null),
  badge_text: z
    .string()
    .trim()
    .max(32, "O rótulo da oferta deve ter no máximo 32 caracteres.")
    .optional()
    .default("Oferta da Noite"),
});

export const storeSettingsUpdateSchema = z
  .object({
    name: z.string().trim().min(2, "Nome da loja obrigatório.").max(100),
    description: z.string().trim().max(300).default(""),
    logo_url: safeAssetUrlSchema,
    banner_url: safeAssetUrlSchema,
    favicon_url: safeAssetUrlSchema,
    whatsapp: whatsappFieldSchema,
    instagram_url: safeInstagramSchema.default(""),
    address_text: z.string().trim().max(300).default(""),
    is_open: z.boolean(),
    manual_override: z.enum(["AUTO", "FORCE_OPEN", "FORCE_CLOSED"]),
    opening_hours_json: z
      .array(
        z.object({
          day: z.union([
            z.literal(0),
            z.literal(1),
            z.literal(2),
            z.literal(3),
            z.literal(4),
            z.literal(5),
            z.literal(6),
          ]),
          enabled: z.boolean(),
          open: timeHHmmSchema,
          close: timeHHmmSchema,
        })
      )
      .length(7, "Informe os 7 dias da semana."),
    min_order_value: z.number().min(0),
    free_delivery_min_value: z.number().min(0).nullable(),
    auto_accept_ifood: z.boolean(),
    ninety_nine_food_enabled: z.boolean().optional(),
    ninety_nine_food_store_id: z
      .string()
      .trim()
      .max(120)
      .nullable()
      .optional()
      .transform((val) => (val && val.length > 0 ? val : null)),
    ninety_nine_food_auto_accept: z.boolean().optional(),
    theme_json: z.object({
      primary_color: hexColorSchema,
      primary_contrast_color: hexColorSchema.optional(),
      secondary_color: hexColorSchema,
      background_color: hexColorSchema,
      text_color: hexColorSchema,
      header_style: z.enum(["light", "dark"]),
      layout_mode: z.enum(["list", "grid"]),
      show_featured: z.boolean(),
      show_promo_banners: z.boolean(),
      promo_banners: z
        .array(
          z.object({
            id: z.string().trim().min(1).max(60),
            title: z.string().trim().min(1, "Título do banner obrigatório.").max(100),
            subtitle: z.string().trim().max(200).default(""),
            badge: z.string().trim().max(40).optional(),
            highlight: z.string().trim().max(40).optional(),
          })
        )
        .max(10)
        .default([]),
    }),
    features_json: z.object({
      enable_delivery: z.boolean(),
      enable_pickup: z.boolean(),
      enable_dine_in: z.boolean(),
      enable_coupons: z.boolean(),
      require_courier_on_dispatch: z.boolean().default(true),
      enable_waiter_ready_alert: z.boolean().default(false),
      auto_accept_orders: z.boolean().default(false),
      nightly_offer: nightlyOfferConfigSchema.optional(),
      payment_methods: z
        .array(z.enum(["PIX", "CARD_ON_DELIVERY", "CASH"]))
        .min(1, "Selecione ao menos 1 forma de pagamento."),
      card_brands: z.array(z.string().trim().min(1)).default([]),
      pix_key: z.string().trim().max(200).default(""),
      receipt_footer_text: z.string().trim().max(300).default(""),
      closed_message: z.string().trim().max(300).default(""),
      footer_message: z.string().trim().max(200).default(""),
    }),
  })
  .superRefine((data, ctx) => {
    if (
      !data.features_json.enable_delivery &&
      !data.features_json.enable_pickup &&
      !data.features_json.enable_dine_in
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["features_json", "enable_delivery"],
        message: "Ative ao menos uma modalidade de pedido.",
      });
    }
  });

const promoBannerItemSchema = z.object({
  id: z.string().trim().min(1).max(60),
  title: z.string().trim().min(1, "Título do banner obrigatório.").max(100),
  subtitle: z.string().trim().max(200).default(""),
  badge: z.string().trim().max(40).optional(),
  highlight: z.string().trim().max(40).optional(),
});

const openingHourSlotSchema = z.object({
  day: z.union([
    z.literal(0),
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
    z.literal(5),
    z.literal(6),
  ]),
  enabled: z.boolean(),
  open: timeHHmmSchema,
  close: timeHHmmSchema,
});

export const storeSettingsPatchSchema = z
  .object({
    name: z.string().trim().min(2, "Nome da loja obrigatório.").max(100),
    description: z.string().trim().max(300),
    logo_url: safeAssetUrlBaseSchema,
    banner_url: safeAssetUrlBaseSchema,
    favicon_url: safeAssetUrlBaseSchema,
    whatsapp: whatsappFieldSchema,
    instagram_url: safeInstagramSchema,
    address_text: z.string().trim().max(300),
    is_open: z.boolean(),
    manual_override: z.enum(["AUTO", "FORCE_OPEN", "FORCE_CLOSED"]),
    opening_hours_json: z
      .array(openingHourSlotSchema)
      .length(7, "Informe os 7 dias da semana."),
    min_order_value: z.number().min(0),
    free_delivery_min_value: z.number().min(0).nullable(),
    auto_accept_ifood: z.boolean(),
    ninety_nine_food_enabled: z.boolean(),
    ninety_nine_food_store_id: z
      .string()
      .trim()
      .max(120)
      .nullable()
      .transform((val) => (val && val.length > 0 ? val : null)),
    ninety_nine_food_auto_accept: z.boolean(),
    theme_json: z
      .object({
        primary_color: hexColorSchema,
        primary_contrast_color: hexColorSchema,
        secondary_color: hexColorSchema,
        background_color: hexColorSchema,
        text_color: hexColorSchema,
        header_style: z.enum(["light", "dark"]),
        layout_mode: z.enum(["list", "grid"]),
        show_featured: z.boolean(),
        show_promo_banners: z.boolean(),
        promo_banners: z.array(promoBannerItemSchema).max(10),
      })
      .partial(),
    features_json: z
      .object({
        enable_delivery: z.boolean(),
        enable_pickup: z.boolean(),
        enable_dine_in: z.boolean(),
        enable_coupons: z.boolean(),
        require_courier_on_dispatch: z.boolean(),
        enable_waiter_ready_alert: z.boolean(),
        auto_accept_orders: z.boolean(),
        nightly_offer: nightlyOfferConfigSchema,
        payment_methods: z
          .array(z.enum(["PIX", "CARD_ON_DELIVERY", "CASH"]))
          .min(1, "Selecione ao menos 1 forma de pagamento."),
        card_brands: z.array(z.string().trim().min(1)),
        pix_key: z.string().trim().max(200),
        receipt_footer_text: z.string().trim().max(300),
        closed_message: z.string().trim().max(300),
        footer_message: z.string().trim().max(200),
      })
      .partial(),
  })
  .partial();

export const updateOrderAdminSchema = z.object({
  status: z
    .enum([
      "PENDING",
      "PREPARING",
      "READY",
      "DISPATCHED",
      "CONCLUDED",
      "CANCELLED",
    ])
    .optional(),
  courier_id: z.string().uuid().nullable().optional(),
});
