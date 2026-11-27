import { z } from "zod";
import { roundCurrency } from "@/lib/utils/currency";
import { sanitizePhoneDigits } from "@/lib/utils/whatsapp";
import type {
  AddressData,
  Order,
  OrderPaymentMethod,
  OrderPaymentStatus,
  OrderStatus,
} from "@/types/database";

export const courierOrderPatchSchema = z.object({
  status: z.enum(["DISPATCHED", "CONCLUDED"]),
});

export const courierLocationSchema = z.object({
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
});

export interface CourierTransitionCheckInput {
  orderCourierId: string | null | undefined;
  actingUserId: string;
  currentStatus: OrderStatus;
  nextStatus: OrderStatus;
}

export function canCourierTransitionOrder({
  orderCourierId,
  actingUserId,
  currentStatus,
  nextStatus,
}: CourierTransitionCheckInput): {
  allowed: boolean;
  httpStatus: 200 | 400 | 403;
  error?: string;
} {
  if (!orderCourierId || orderCourierId !== actingUserId) {
    return {
      allowed: false,
      httpStatus: 403,
      error: "Você só pode atualizar pedidos atribuídos a você.",
    };
  }

  if (currentStatus === "PREPARING" && nextStatus === "DISPATCHED") {
    return { allowed: true, httpStatus: 200 };
  }

  if (currentStatus === "DISPATCHED" && nextStatus === "CONCLUDED") {
    return { allowed: true, httpStatus: 200 };
  }

  return {
    allowed: false,
    httpStatus: 400,
    error: `Transição não permitida para o entregador (${currentStatus} -> ${nextStatus}).`,
  };
}

export function buildCourierStatusUpdatePayload(
  order: {
    payment_status?: OrderPaymentStatus | null;
    payment_method?: OrderPaymentMethod;
  },
  nextStatus: "DISPATCHED" | "CONCLUDED",
  now: Date = new Date()
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    status: nextStatus,
  };

  if (nextStatus === "CONCLUDED") {
    const nowIso = now.toISOString();
    payload.delivered_at = nowIso;

    // Mark cash/card/pix on-delivery orders with PENDING payment status as PAID on delivery confirmation
    if (
      order.payment_status !== "PAID" &&
      order.payment_status !== "PAY_LATER"
    ) {
      payload.payment_status = "PAID";
      payload.paid_at = nowIso;
    }
  }

  return payload;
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

export interface GpsFixSample {
  lat: number;
  lng: number;
  timestampMs: number;
}

export function shouldSendLocationUpdate(
  lastSent: GpsFixSample | null,
  next: GpsFixSample,
  options?: {
    minIntervalMs?: number;
    minDistanceMeters?: number;
    minFloorMs?: number;
  }
): boolean {
  if (!lastSent) return true;

  const minIntervalMs = options?.minIntervalMs ?? 15000;
  const minDistanceMeters = options?.minDistanceMeters ?? 25;
  const minFloorMs = options?.minFloorMs ?? 5000;

  const elapsed = next.timestampMs - lastSent.timestampMs;
  if (elapsed < minFloorMs) return false;
  if (elapsed >= minIntervalMs) return true;

  const distance = calculateDistanceMeters(
    lastSent.lat,
    lastSent.lng,
    next.lat,
    next.lng
  );
  return distance >= minDistanceMeters;
}

export function formatDeliveryAddressText(
  address: AddressData | null | undefined
): string {
  if (!address) return "";
  return `${address.street}, ${address.number}, ${address.neighborhood_name}, Maceió - AL`;
}

export function buildGoogleMapsAddressUrl(
  address: AddressData | null | undefined
): string {
  const query = formatDeliveryAddressText(address);
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    query
  )}`;
}

export function buildWazeAddressUrl(
  address: AddressData | null | undefined
): string {
  const query = formatDeliveryAddressText(address);
  return `https://waze.com/ul?q=${encodeURIComponent(query)}&navigate=yes`;
}

export function buildGoogleMapsCoordsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}

export function buildCustomerWhatsAppUrl(
  phone: string,
  displayNumber: number,
  customerName: string
): string {
  const digits = sanitizePhoneDigits(phone);
  const full = digits.startsWith("55") ? digits : `55${digits}`;
  const text = `Olá ${customerName}, sou o entregador do seu pedido #${displayNumber}! Estou a caminho.`;
  return `https://wa.me/${full}?text=${encodeURIComponent(text)}`;
}

export type EarningsPeriod = "today" | "week" | "month";

function getMaceioDateParts(now: Date): {
  year: number;
  month: number;
  day: number;
  weekdayIndex: number; // 0 = Sun ... 6 = Sat
} {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Maceio",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  });

  const parts = formatter.formatToParts(now);
  const year = Number(parts.find((p) => p.type === "year")?.value ?? "2026");
  const month = Number(parts.find((p) => p.type === "month")?.value ?? "1");
  const day = Number(parts.find((p) => p.type === "day")?.value ?? "1");
  const weekdayStr = parts.find((p) => p.type === "weekday")?.value ?? "Sun";

  const map: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  return {
    year,
    month,
    day,
    weekdayIndex: map[weekdayStr] ?? 0,
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function getMaceioPeriodRange(
  period: EarningsPeriod,
  now: Date = new Date()
): { startIso: string; endIso: string; label: string } {
  const { year, month, day, weekdayIndex } = getMaceioDateParts(now);
  const todayStr = `${year}-${pad2(month)}-${pad2(day)}`;
  const end = new Date(`${todayStr}T23:59:59.999-03:00`);

  if (period === "today") {
    const start = new Date(`${todayStr}T00:00:00.000-03:00`);
    return {
      startIso: start.toISOString(),
      endIso: end.toISOString(),
      label: `Hoje (${pad2(day)}/${pad2(month)})`,
    };
  }

  if (period === "week") {
    // Week starts Monday (Mon=1 -> offset 0, Sun=0 -> offset 6)
    const daysSinceMonday = (weekdayIndex + 6) % 7;
    const todayMidnightUtc = Date.UTC(year, month - 1, day);
    const mondayDate = new Date(
      todayMidnightUtc - daysSinceMonday * 86400 * 1000
    );
    const startStr = `${mondayDate.getUTCFullYear()}-${pad2(
      mondayDate.getUTCMonth() + 1
    )}-${pad2(mondayDate.getUTCDate())}`;
    const start = new Date(`${startStr}T00:00:00.000-03:00`);
    return {
      startIso: start.toISOString(),
      endIso: end.toISOString(),
      label: "Esta semana",
    };
  }

  const monthStartStr = `${year}-${pad2(month)}-01`;
  const start = new Date(`${monthStartStr}T00:00:00.000-03:00`);
  return {
    startIso: start.toISOString(),
    endIso: end.toISOString(),
    label: `Mês ${pad2(month)}/${year}`,
  };
}

export interface CourierDeliveryEarningItem {
  id: string;
  display_number: number;
  customer_name: string;
  neighborhood_name: string;
  courier_fee: number;
  delivered_at: string;
}

export function calculateCourierEarnings(
  orders: Pick<
    Order,
    | "id"
    | "display_number"
    | "courier_id"
    | "status"
    | "courier_fee"
    | "customer_name"
    | "address_json"
    | "delivered_at"
    | "created_at"
  >[],
  courierId: string,
  period: EarningsPeriod,
  now: Date = new Date()
): {
  label: string;
  completedCount: number;
  totalEarnings: number;
  deliveries: CourierDeliveryEarningItem[];
} {
  const range = getMaceioPeriodRange(period, now);
  const startMs = new Date(range.startIso).getTime();
  const endMs = new Date(range.endIso).getTime();

  const matching = orders
    .filter((order) => {
      if (order.courier_id !== courierId || order.status !== "CONCLUDED") {
        return false;
      }
      const refIso = order.delivered_at ?? order.created_at;
      const refMs = new Date(refIso).getTime();
      return !Number.isNaN(refMs) && refMs >= startMs && refMs <= endMs;
    })
    .sort((a, b) => {
      const aMs = new Date(a.delivered_at ?? a.created_at).getTime();
      const bMs = new Date(b.delivered_at ?? b.created_at).getTime();
      return bMs - aMs;
    });

  const totalEarnings = roundCurrency(
    matching.reduce((sum, order) => sum + Number(order.courier_fee ?? 0), 0)
  );

  const deliveries: CourierDeliveryEarningItem[] = matching.map((order) => ({
    id: order.id,
    display_number: Number(order.display_number),
    customer_name: order.customer_name,
    neighborhood_name:
      order.address_json?.neighborhood_name ?? "Entrega avulsa",
    courier_fee: roundCurrency(Number(order.courier_fee ?? 0)),
    delivered_at: order.delivered_at ?? order.created_at,
  }));

  return {
    label: range.label,
    completedCount: deliveries.length,
    totalEarnings,
    deliveries,
  };
}
