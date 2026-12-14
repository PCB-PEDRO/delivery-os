import { z } from "zod";

export const ninetyNineFoodOptionSchema = z.object({
  id: z.string().trim().optional(),
  external_code: z.string().trim().optional(),
  sku: z.string().trim().optional(),
  group_name: z.string().trim().optional(),
  name: z.string().trim().min(1),
  quantity: z.number().int().min(1).default(1),
  unit_price: z.number().min(0).default(0),
});

export const ninetyNineFoodOrderItemSchema = z.object({
  id: z.string().trim().optional(),
  external_code: z.string().trim().optional(),
  sku: z.string().trim().optional(),
  name: z.string().trim().min(1),
  quantity: z.number().int().min(1).default(1),
  unit_price: z.number().min(0).default(0),
  total_price: z.number().min(0).optional(),
  notes: z.string().trim().nullable().optional(),
  options: z.array(ninetyNineFoodOptionSchema).default([]),
});

export const ninetyNineFoodAddressSchema = z.object({
  street: z.string().trim().optional(),
  number: z.string().trim().optional(),
  complement: z.string().trim().optional(),
  reference: z.string().trim().optional(),
  neighborhood: z.string().trim().optional(),
  formatted_address: z.string().trim().optional(),
});

export const ninetyNineFoodOrderSchema = z.object({
  external_order_id: z.string().trim().min(1, "external_order_id obrigatório."),
  display_code: z.string().trim().optional(),
  store_id: z.string().trim().optional(),
  delivery_mode: z
    .enum(["OWN_DELIVERY", "PLATFORM_DELIVERY", "PICKUP"])
    .default("OWN_DELIVERY"),
  customer: z
    .object({
      name: z.string().trim().optional(),
      phone: z.string().trim().optional(),
    })
    .default({}),
  address: ninetyNineFoodAddressSchema.nullable().optional(),
  payment: z
    .object({
      method: z
        .enum(["ONLINE", "PIX", "CARD", "CASH"])
        .default("ONLINE"),
      is_prepaid: z.boolean().default(true),
      change_for: z.number().positive().nullable().optional(),
    })
    .default({ method: "ONLINE", is_prepaid: true }),
  items: z.array(ninetyNineFoodOrderItemSchema).min(1),
  subtotal: z.number().min(0).optional(),
  delivery_fee: z.number().min(0).default(0),
  discount_amount: z.number().min(0).default(0),
  total: z.number().min(0).optional(),
  notes: z.string().trim().nullable().optional(),
  created_at: z.string().optional(),
});

export type NinetyNineFoodOrderPayload = z.infer<
  typeof ninetyNineFoodOrderSchema
>;

export const ninetyNineFoodWebhookEventSchema = z.discriminatedUnion(
  "event_type",
  [
    z.object({
      event_type: z.literal("ORDER_CREATED"),
      order: ninetyNineFoodOrderSchema,
    }),
    z.object({
      event_type: z.literal("NEW_ORDER"),
      order: ninetyNineFoodOrderSchema,
    }),
    z.object({
      event_type: z.literal("ORDER_CANCELLED"),
      external_order_id: z
        .string()
        .trim()
        .min(1, "external_order_id obrigatório."),
      reason: z.string().trim().optional(),
    }),
  ]
);

export type NinetyNineFoodWebhookEvent = z.infer<
  typeof ninetyNineFoodWebhookEventSchema
>;

export type NinetyNineFoodSyncAction =
  | "CONFIRM"
  | "MARK_READY"
  | "DISPATCH"
  | "CANCEL";
