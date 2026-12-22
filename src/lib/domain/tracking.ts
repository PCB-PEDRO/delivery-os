import { z } from "zod";
import {
  formatSelectedAddonLabel,
  shouldShowIndividualAddonPrice,
} from "@/lib/domain/addons";
import { roundCurrency } from "@/lib/utils/currency";
import { normalizeBrazilWhatsAppDigits } from "@/lib/utils/whatsapp";
import type {
  OrderDeliveryType,
  OrderPaymentMethod,
  OrderStatus,
  SelectedAddon,
  StoreSettings,
} from "@/types/database";

export const TRACKING_TOKEN_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidTrackingToken(token: string): boolean {
  return TRACKING_TOKEN_UUID_REGEX.test(token.trim());
}

export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export interface LiveLocationFix {
  lat: number;
  lng: number;
  timestampMs: number;
  accuracy?: number | null;
  heading?: number | null;
}

export function shouldSendLocationUpdate(
  lastSent: LiveLocationFix | null,
  next: LiveLocationFix,
  options?: {
    minIntervalMs?: number;
    minDistanceMeters?: number;
  }
): boolean {
  if (!lastSent) return true;

  const minIntervalMs = options?.minIntervalMs ?? 9000;
  const minDistanceMeters = options?.minDistanceMeters ?? 15;

  const elapsed = next.timestampMs - lastSent.timestampMs;
  if (elapsed < 0) return false;
  if (elapsed >= minIntervalMs) return true;

  const distance = calculateDistanceMeters(
    lastSent.lat,
    lastSent.lng,
    next.lat,
    next.lng
  );
  return distance >= minDistanceMeters;
}

export const courierLiveLocationSchema = z.object({
  lat: z
    .number()
    .finite("Latitude inválida.")
    .min(-90, "Latitude fora do intervalo.")
    .max(90, "Latitude fora do intervalo."),
  lng: z
    .number()
    .finite("Longitude inválida.")
    .min(-180, "Longitude fora do intervalo.")
    .max(180, "Longitude fora do intervalo."),
  accuracy: z.number().finite().min(0).nullable().optional(),
  heading: z.number().finite().min(0).max(360).nullable().optional(),
  orderId: z.string().trim().min(1).optional(),
});

export function extractFirstName(fullName: string | null | undefined): string {
  const trimmed = (fullName ?? "").trim();
  if (!trimmed) return "Entregador";
  const first = trimmed.split(/\s+/)[0];
  return first || "Entregador";
}

export type TrackedOrderType = "DELIVERY" | "PICKUP" | "COUNTER";

export function normalizeTrackedOrderType(
  deliveryType: OrderDeliveryType
): TrackedOrderType {
  if (deliveryType === "DELIVERY") return "DELIVERY";
  if (deliveryType === "PICKUP") return "PICKUP";
  return "COUNTER";
}

export interface PublicTrackedAddon {
  name: string;
  quantity: number;
  price: number;
}

export interface PublicTrackedOrderItem {
  name: string;
  quantity: number;
  unitPrice: number;
  addons: PublicTrackedAddon[];
}

export interface PublicTrackedLocation {
  lat: number;
  lng: number;
  accuracy: number | null;
  heading: number | null;
  updatedAt: string;
}

export interface PublicTrackedCourier {
  firstName: string;
  location: PublicTrackedLocation | null;
}

export interface PublicTrackedStore {
  name: string;
  logoUrl: string | null;
  primaryColor: string;
  secondaryColor: string;
  backgroundColor: string;
  textColor: string;
  whatsapp: string | null;
}

export interface PublicOrderTrackingData {
  orderNumber: number;
  status: OrderStatus;
  orderType: TrackedOrderType;
  createdAt: string;
  updatedAt: string;
  items: PublicTrackedOrderItem[];
  subtotal: number;
  deliveryFee: number;
  discount: number;
  total: number;
  paymentMethod: OrderPaymentMethod;
  store: PublicTrackedStore;
  courier: PublicTrackedCourier | null;
}

export interface SanitizeOrderTrackingInput {
  order: {
    display_number: number;
    status: OrderStatus;
    delivery_type: OrderDeliveryType;
    subtotal: number;
    delivery_fee: number;
    discount_amount: number;
    total: number;
    payment_method: OrderPaymentMethod;
    created_at: string;
    delivered_at: string | null;
  };
  items: Array<{
    product_name: string;
    quantity: number;
    unit_price: number;
    addons_json?: SelectedAddon[] | null;
  }>;
  store: Pick<StoreSettings, "name" | "logo_url" | "whatsapp" | "theme_json">;
  hasAssignedCourier?: boolean;
  courierFullName?: string | null;
  liveLocation?: {
    lat: number;
    lng: number;
    accuracy?: number | null;
    heading?: number | null;
    updated_at: string;
  } | null;
}

export function sanitizeOrderTrackingPayload({
  order,
  items,
  store,
  hasAssignedCourier,
  courierFullName,
  liveLocation,
}: SanitizeOrderTrackingInput): PublicOrderTrackingData {
  const orderType = normalizeTrackedOrderType(order.delivery_type);
  const canExposeCourier =
    order.status === "DISPATCHED" &&
    orderType === "DELIVERY" &&
    (hasAssignedCourier ?? true);

  const sanitizedLocation: PublicTrackedLocation | null =
    canExposeCourier &&
    liveLocation &&
    Number.isFinite(Number(liveLocation.lat)) &&
    Number.isFinite(Number(liveLocation.lng))
      ? {
          lat: Number(liveLocation.lat),
          lng: Number(liveLocation.lng),
          accuracy:
            liveLocation.accuracy !== null &&
            liveLocation.accuracy !== undefined &&
            Number.isFinite(Number(liveLocation.accuracy))
              ? Number(liveLocation.accuracy)
              : null,
          heading:
            liveLocation.heading !== null &&
            liveLocation.heading !== undefined &&
            Number.isFinite(Number(liveLocation.heading))
              ? Number(liveLocation.heading)
              : null,
          updatedAt: String(liveLocation.updated_at),
        }
      : null;

  const updatedAt =
    sanitizedLocation?.updatedAt ?? order.delivered_at ?? order.created_at;

  const whatsappDigits = normalizeBrazilWhatsAppDigits(store.whatsapp ?? "");

  return {
    orderNumber: Number(order.display_number),
    status: order.status,
    orderType,
    createdAt: order.created_at,
    updatedAt,
    items: items.map((item) => {
      const rawAddons = Array.isArray(item.addons_json) ? item.addons_json : [];
      return {
        name: String(item.product_name),
        quantity: Number(item.quantity),
        unitPrice: roundCurrency(Number(item.unit_price)),
        addons: rawAddons.map((addon) => ({
          name: formatSelectedAddonLabel(addon, rawAddons),
          quantity: Number(addon.quantity ?? 1),
          price: shouldShowIndividualAddonPrice(addon)
            ? roundCurrency(Number(addon.price ?? 0))
            : 0,
        })),
      };
    }),
    subtotal: roundCurrency(Number(order.subtotal ?? 0)),
    deliveryFee: roundCurrency(Number(order.delivery_fee ?? 0)),
    discount: roundCurrency(Number(order.discount_amount ?? 0)),
    total: roundCurrency(Number(order.total ?? 0)),
    paymentMethod: order.payment_method,
    store: {
      name: store.name,
      logoUrl: store.logo_url ?? null,
      primaryColor: store.theme_json.primary_color,
      secondaryColor: store.theme_json.secondary_color,
      backgroundColor: store.theme_json.background_color,
      textColor: store.theme_json.text_color,
      whatsapp: whatsappDigits.length >= 10 ? whatsappDigits : null,
    },
    courier: canExposeCourier
      ? {
          firstName: extractFirstName(courierFullName),
          location: sanitizedLocation,
        }
      : null,
  };
}

export function getTrackingPollIntervalMs(status: OrderStatus): number | null {
  if (status === "CONCLUDED" || status === "CANCELLED") {
    return null;
  }
  if (status === "DISPATCHED") {
    return 8000;
  }
  return 15000;
}

export function formatLocationFreshness(
  updatedAtIso: string,
  nowMs: number = Date.now()
): { label: string; isStale: boolean } {
  const updatedMs = new Date(updatedAtIso).getTime();
  if (Number.isNaN(updatedMs)) {
    return { label: "Atualizado agora", isStale: false };
  }
  const diffSec = Math.max(0, Math.floor((nowMs - updatedMs) / 1000));
  if (diffSec < 45) {
    return { label: "Atualizado agora", isStale: false };
  }
  const mins = Math.max(1, Math.floor(diffSec / 60));
  return {
    label: `Atualizado há ${mins} min`,
    isStale: diffSec >= 180,
  };
}

export const ACTIVE_ORDER_STORAGE_KEY = "delis_active_order_tracking";
export const ACTIVE_ORDER_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export interface StoredActiveOrderTracking {
  trackingToken: string;
  orderNumber: number;
  createdAt: string;
}

export function isTerminalOrderStatus(status: OrderStatus): boolean {
  return status === "CONCLUDED" || status === "CANCELLED";
}

export function isActiveOrderExpired(
  createdAtIso: string,
  nowMs: number = Date.now()
): boolean {
  const createdMs = new Date(createdAtIso).getTime();
  if (Number.isNaN(createdMs)) return true;
  return nowMs - createdMs > ACTIVE_ORDER_MAX_AGE_MS;
}
