import { z } from "zod";
import { roundCurrency } from "@/lib/utils/currency";
import { sanitizePhoneDigits } from "@/lib/utils/whatsapp";
import type {
  CartItem,
  Coupon,
  DeliveryType,
  Neighborhood,
  PaymentMethod,
} from "@/types/database";

export interface CouponValidationResult {
  valid: boolean;
  coupon: Coupon | null;
  discountAmount: number;
  error?: string;
}

export function validateCoupon(
  rawCode: string,
  coupons: Coupon[],
  subtotal: number,
  now: Date = new Date()
): CouponValidationResult {
  const normalizedCode = rawCode.trim().toUpperCase();
  if (!normalizedCode) {
    return {
      valid: false,
      coupon: null,
      discountAmount: 0,
      error: "Informe um código de cupom.",
    };
  }

  const found = coupons.find(
    (c) => c.code.trim().toUpperCase() === normalizedCode
  );
  if (!found || !found.active) {
    return {
      valid: false,
      coupon: null,
      discountAmount: 0,
      error: "Cupom inválido ou inativo.",
    };
  }

  if (found.expires_at) {
    const expiresTime = new Date(found.expires_at).getTime();
    if (!Number.isNaN(expiresTime) && now.getTime() > expiresTime) {
      return {
        valid: false,
        coupon: null,
        discountAmount: 0,
        error: "Este cupom já expirou.",
      };
    }
  }

  if (found.max_uses !== null && found.current_uses >= found.max_uses) {
    return {
      valid: false,
      coupon: null,
      discountAmount: 0,
      error: "Limite de usos deste cupom foi atingido.",
    };
  }

  if (subtotal < found.min_order_value) {
    return {
      valid: false,
      coupon: null,
      discountAmount: 0,
      error: `Pedido mínimo de R$ ${found.min_order_value
        .toFixed(2)
        .replace(".", ",")} para usar este cupom.`,
    };
  }

  const rawDiscount =
    found.discount_type === "PERCENTAGE"
      ? (subtotal * found.discount_value) / 100
      : found.discount_value;

  const discountAmount = roundCurrency(Math.min(subtotal, Math.max(0, rawDiscount)));

  return {
    valid: true,
    coupon: found,
    discountAmount,
  };
}

export interface CalculateOrderTotalsInput {
  items: Pick<CartItem, "total_price">[];
  deliveryType: DeliveryType;
  neighborhood: Pick<Neighborhood, "delivery_fee"> | null;
  coupon: Coupon | null;
  freeDeliveryMinValue: number | null;
  now?: Date;
}

export interface OrderTotalsSummary {
  subtotal: number;
  discountAmount: number;
  isFreeDelivery: boolean;
  deliveryFee: number;
  freeDeliveryRemaining: number;
  total: number;
}

export function calculateOrderTotals({
  items,
  deliveryType,
  neighborhood,
  coupon,
  freeDeliveryMinValue,
  now = new Date(),
}: CalculateOrderTotalsInput): OrderTotalsSummary {
  const subtotal = roundCurrency(
    items.reduce((sum, item) => sum + item.total_price, 0)
  );

  let discountAmount = 0;
  if (coupon) {
    const couponCheck = validateCoupon(coupon.code, [coupon], subtotal, now);
    if (couponCheck.valid) {
      discountAmount = couponCheck.discountAmount;
    }
  }

  const qualifiesFreeDelivery =
    deliveryType === "DELIVERY" &&
    freeDeliveryMinValue !== null &&
    freeDeliveryMinValue > 0 &&
    subtotal >= freeDeliveryMinValue;

  let deliveryFee = 0;
  if (deliveryType === "DELIVERY" && neighborhood && !qualifiesFreeDelivery) {
    deliveryFee = roundCurrency(neighborhood.delivery_fee);
  }

  const freeDeliveryRemaining =
    deliveryType === "DELIVERY" &&
    freeDeliveryMinValue !== null &&
    freeDeliveryMinValue > subtotal
      ? roundCurrency(freeDeliveryMinValue - subtotal)
      : 0;

  const total = roundCurrency(
    Math.max(0, subtotal - discountAmount) + deliveryFee
  );

  return {
    subtotal,
    discountAmount,
    isFreeDelivery: qualifiesFreeDelivery,
    deliveryFee,
    freeDeliveryRemaining,
    total,
  };
}

export function validateChangeFor(
  paymentMethod: PaymentMethod,
  changeFor: number | null | undefined,
  total: number
): { valid: boolean; error?: string } {
  if (paymentMethod !== "CASH") {
    return { valid: true };
  }

  if (changeFor === null || changeFor === undefined || Number.isNaN(changeFor)) {
    return { valid: true };
  }

  if (changeFor < total) {
    return {
      valid: false,
      error: "O valor do troco deve ser maior ou igual ao total do pedido.",
    };
  }

  return { valid: true };
}

export interface CheckoutFormValues {
  customerName: string;
  customerPhone: string;
  neighborhoodId?: string;
  street?: string;
  number?: string;
  complement?: string;
  reference?: string;
  paymentMethod: PaymentMethod;
  changeFor?: string;
}

export function createCheckoutFormSchema(params: {
  deliveryType: DeliveryType;
  total: number;
  allowedPaymentMethods: PaymentMethod[];
}) {
  return z
    .object({
      customerName: z
        .string()
        .trim()
        .min(2, "Informe seu nome completo."),
      customerPhone: z
        .string()
        .trim()
        .refine((val) => {
          const digits = sanitizePhoneDigits(val);
          return digits.length >= 10 && digits.length <= 11;
        }, "Informe um WhatsApp válido com DDD."),
      neighborhoodId: z.string().optional(),
      street: z.string().optional(),
      number: z.string().optional(),
      complement: z.string().optional(),
      reference: z.string().optional(),
      paymentMethod: z.enum(["PIX", "CARD_ON_DELIVERY", "CASH"]),
      changeFor: z.string().optional(),
    })
    .superRefine((data, ctx) => {
      if (!params.allowedPaymentMethods.includes(data.paymentMethod)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["paymentMethod"],
          message: "Forma de pagamento não habilitada pela loja.",
        });
      }

      if (params.deliveryType === "DELIVERY") {
        if (!data.neighborhoodId || !data.neighborhoodId.trim()) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["neighborhoodId"],
            message: "Selecione o bairro de entrega.",
          });
        }
        if (!data.street || data.street.trim().length < 3) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["street"],
            message: "Informe a rua/avenida.",
          });
        }
        if (!data.number || !data.number.trim()) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["number"],
            message: "Informe o número.",
          });
        }
      }

      if (data.paymentMethod === "CASH" && data.changeFor && data.changeFor.trim()) {
        const parsed = Number(data.changeFor.replace(",", "."));
        if (Number.isNaN(parsed) || parsed <= 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["changeFor"],
            message: "Informe um valor numérico válido para troco.",
          });
          return;
        }

        const check = validateChangeFor("CASH", parsed, params.total);
        if (!check.valid) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["changeFor"],
            message: check.error ?? "Troco inválido.",
          });
        }
      }
    });
}
