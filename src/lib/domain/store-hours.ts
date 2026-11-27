import type { OpeningHourSlot, StoreSettings } from "@/types/database";

const WEEKDAY_MAP: Record<string, 0 | 1 | 2 | 3 | 4 | 5 | 6> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function parseTimeToMinutes(timeStr: string): number {
  const [hoursStr, minutesStr] = timeStr.split(":");
  const hours = Number(hoursStr);
  const minutes = Number(minutesStr);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) {
    return 0;
  }
  return hours * 60 + minutes;
}

export function getMaceioWeekdayAndMinutes(date: Date): {
  day: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  minutes: number;
} {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Maceio",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const weekdayPart = parts.find((p) => p.type === "weekday")?.value ?? "Sun";
  const hourRaw = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const minuteRaw = Number(
    parts.find((p) => p.type === "minute")?.value ?? "0"
  );

  // Some ICU versions emit "24" for midnight
  const hour = hourRaw === 24 ? 0 : hourRaw;
  const day = WEEKDAY_MAP[weekdayPart] ?? 0;

  return {
    day,
    minutes: hour * 60 + minuteRaw,
  };
}

function isWithinSlot(slot: OpeningHourSlot, currentMinutes: number): boolean {
  if (!slot.enabled) return false;
  const openMinutes = parseTimeToMinutes(slot.open);
  const closeMinutes = parseTimeToMinutes(slot.close);

  if (closeMinutes > openMinutes) {
    return currentMinutes >= openMinutes && currentMinutes <= closeMinutes;
  }

  // Same-day portion of an overnight shift (e.g. 18:00 -> 02:00)
  return currentMinutes >= openMinutes;
}

function isWithinOvernightPreviousSlot(
  prevSlot: OpeningHourSlot | undefined,
  currentMinutes: number
): boolean {
  if (!prevSlot || !prevSlot.enabled) return false;
  const openMinutes = parseTimeToMinutes(prevSlot.open);
  const closeMinutes = parseTimeToMinutes(prevSlot.close);

  if (closeMinutes <= openMinutes) {
    return currentMinutes <= closeMinutes;
  }
  return false;
}

export interface StoreOpenStatus {
  isOpen: boolean;
  reason:
    | "OPEN"
    | "MANUAL_CLOSED"
    | "OUTSIDE_HOURS"
    | "CASH_REGISTER_CLOSED";
}

export function isStoreCurrentlyOpen(
  settings: Pick<
    StoreSettings,
    "is_open" | "manual_override" | "opening_hours_json"
  >,
  now: Date = new Date(),
  options?: { hasOpenCashRegister?: boolean }
): StoreOpenStatus {
  if (options?.hasOpenCashRegister === false) {
    return { isOpen: false, reason: "CASH_REGISTER_CLOSED" };
  }

  if (!settings.is_open || settings.manual_override === "FORCE_CLOSED") {
    return { isOpen: false, reason: "MANUAL_CLOSED" };
  }

  if (settings.manual_override === "FORCE_OPEN") {
    return { isOpen: true, reason: "OPEN" };
  }

  const { day, minutes } = getMaceioWeekdayAndMinutes(now);
  const todaySlot = settings.opening_hours_json.find((s) => s.day === day);
  if (todaySlot && isWithinSlot(todaySlot, minutes)) {
    return { isOpen: true, reason: "OPEN" };
  }

  const prevDay = ((day + 6) % 7) as 0 | 1 | 2 | 3 | 4 | 5 | 6;
  const prevSlot = settings.opening_hours_json.find((s) => s.day === prevDay);
  if (isWithinOvernightPreviousSlot(prevSlot, minutes)) {
    return { isOpen: true, reason: "OPEN" };
  }

  return { isOpen: false, reason: "OUTSIDE_HOURS" };
}
