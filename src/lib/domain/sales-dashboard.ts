import { classifySalesChannel } from "@/lib/domain/cash-register";
import { roundCurrency } from "@/lib/utils/currency";
import type {
  ChannelBreakdownEntry,
  Order,
  OrderItem,
} from "@/types/database";

export type DashboardPeriod = "today" | "7d" | "30d" | "custom";

export interface DashboardDateRange {
  period: DashboardPeriod;
  startDate: string; // YYYY-MM-DD (America/Maceio)
  endDate: string; // YYYY-MM-DD (America/Maceio)
  startIso: string;
  endIso: string;
  dayKeys: string[];
}

export interface TopProductEntry {
  productName: string;
  quantity: number;
  revenue: number;
}

export interface DailySalesPoint {
  dateKey: string; // YYYY-MM-DD
  label: string; // DD/MM
  ordersCount: number;
  revenue: number;
}

export interface SalesDashboardData {
  range: {
    period: DashboardPeriod;
    startDate: string;
    endDate: string;
  };
  kpis: {
    totalRevenue: number;
    completedOrdersCount: number;
    averageTicket: number;
    totalDeliveryFees: number;
    totalDiscounts: number;
    cancelledCount: number;
    cancelledTotal: number;
  };
  channels: {
    own_delivery: ChannelBreakdownEntry;
    ifood: ChannelBreakdownEntry;
    ninety_nine_food: ChannelBreakdownEntry;
    local: ChannelBreakdownEntry;
  };
  payments: {
    PIX: ChannelBreakdownEntry;
    CARD_ON_DELIVERY: ChannelBreakdownEntry;
    CASH: ChannelBreakdownEntry;
    PAY_LATER: ChannelBreakdownEntry;
  };
  topProducts: TopProductEntry[];
  dailySeries: DailySalesPoint[];
}

function getMaceioDateKey(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Maceio",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const year = utc.getUTCFullYear();
  const month = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const day = String(utc.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function buildDayKeysBetween(startKey: string, endKey: string): string[] {
  const keys: string[] = [];
  let cursor = startKey;
  let guard = 0;
  while (cursor <= endKey && guard < 366) {
    keys.push(cursor);
    cursor = addDaysToDateKey(cursor, 1);
    guard += 1;
  }
  return keys;
}

const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function resolveDashboardDateRange(
  periodRaw?: string | null,
  customStart?: string | null,
  customEnd?: string | null,
  now: Date = new Date()
): DashboardDateRange {
  const todayKey = getMaceioDateKey(now);
  const period: DashboardPeriod =
    periodRaw === "7d" || periodRaw === "30d" || periodRaw === "custom"
      ? periodRaw
      : "today";

  let startDate = todayKey;
  let endDate = todayKey;

  if (period === "7d") {
    startDate = addDaysToDateKey(todayKey, -6);
  } else if (period === "30d") {
    startDate = addDaysToDateKey(todayKey, -29);
  } else if (period === "custom") {
    const validStart =
      customStart && DATE_KEY_REGEX.test(customStart) ? customStart : todayKey;
    const validEnd =
      customEnd && DATE_KEY_REGEX.test(customEnd) ? customEnd : validStart;
    if (validStart <= validEnd) {
      startDate = validStart;
      endDate = validEnd;
    } else {
      startDate = validEnd;
      endDate = validStart;
    }
  }

  return {
    period,
    startDate,
    endDate,
    startIso: new Date(`${startDate}T00:00:00.000-03:00`).toISOString(),
    endIso: new Date(`${endDate}T23:59:59.999-03:00`).toISOString(),
    dayKeys: buildDayKeysBetween(startDate, endDate),
  };
}

function formatDayLabel(dateKey: string): string {
  const [, month, day] = dateKey.split("-");
  return `${day}/${month}`;
}

function addEntry(target: ChannelBreakdownEntry, amount: number): void {
  target.count += 1;
  target.total = roundCurrency(target.total + amount);
}

export function aggregateSalesDashboard(params: {
  range: Pick<DashboardDateRange, "period" | "startDate" | "endDate" | "dayKeys">;
  orders: Pick<
    Order,
    | "id"
    | "origin"
    | "delivery_type"
    | "status"
    | "payment_method"
    | "payment_status"
    | "delivery_fee"
    | "discount_amount"
    | "total"
    | "created_at"
    | "paid_at"
  >[];
  items: Pick<OrderItem, "order_id" | "product_name" | "quantity" | "unit_price">[];
}): SalesDashboardData {
  const { range, orders, items } = params;

  const channels = {
    own_delivery: { count: 0, total: 0 },
    ifood: { count: 0, total: 0 },
    ninety_nine_food: { count: 0, total: 0 },
    local: { count: 0, total: 0 },
  };

  const payments = {
    PIX: { count: 0, total: 0 },
    CARD_ON_DELIVERY: { count: 0, total: 0 },
    CASH: { count: 0, total: 0 },
    PAY_LATER: { count: 0, total: 0 },
  };

  const dailyMap = new Map<string, DailySalesPoint>();
  for (const key of range.dayKeys) {
    dailyMap.set(key, {
      dateKey: key,
      label: formatDayLabel(key),
      ordersCount: 0,
      revenue: 0,
    });
  }

  let totalRevenue = 0;
  let completedOrdersCount = 0;
  let totalDeliveryFees = 0;
  let totalDiscounts = 0;
  let cancelledCount = 0;
  let cancelledTotal = 0;

  const activeOrderIds = new Set<string>();

  for (const order of orders) {
    const orderTotal = roundCurrency(Number(order.total ?? 0));

    if (order.status === "CANCELLED") {
      cancelledCount += 1;
      cancelledTotal = roundCurrency(cancelledTotal + orderTotal);
      continue;
    }

    activeOrderIds.add(order.id);
    completedOrdersCount += 1;
    totalRevenue = roundCurrency(totalRevenue + orderTotal);
    totalDeliveryFees = roundCurrency(
      totalDeliveryFees + Number(order.delivery_fee ?? 0)
    );
    totalDiscounts = roundCurrency(
      totalDiscounts + Number(order.discount_amount ?? 0)
    );

    const channel = classifySalesChannel(order);
    if (channel === "OWN_DELIVERY") {
      addEntry(channels.own_delivery, orderTotal);
    } else if (channel === "IFOOD") {
      addEntry(channels.ifood, orderTotal);
    } else if (channel === "99FOOD") {
      addEntry(channels.ninety_nine_food, orderTotal);
    } else {
      addEntry(channels.local, orderTotal);
    }

    if (order.payment_method === "PIX") {
      addEntry(payments.PIX, orderTotal);
    } else if (order.payment_method === "CARD_ON_DELIVERY") {
      addEntry(payments.CARD_ON_DELIVERY, orderTotal);
    } else if (order.payment_method === "CASH") {
      addEntry(payments.CASH, orderTotal);
    } else {
      addEntry(payments.PAY_LATER, orderTotal);
    }

    const paidKey = order.paid_at
      ? getMaceioDateKey(new Date(order.paid_at))
      : null;
    const createdKey = getMaceioDateKey(new Date(order.created_at));
    const bucket =
      (paidKey ? dailyMap.get(paidKey) : undefined) ?? dailyMap.get(createdKey);
    if (bucket) {
      bucket.ordersCount += 1;
      bucket.revenue = roundCurrency(bucket.revenue + orderTotal);
    }
  }

  const productTotals = new Map<string, TopProductEntry>();
  for (const item of items) {
    if (!activeOrderIds.has(item.order_id)) continue;
    const qty = Number(item.quantity ?? 0);
    const revenue = roundCurrency(Number(item.unit_price ?? 0) * qty);
    const existing = productTotals.get(item.product_name);
    if (existing) {
      existing.quantity += qty;
      existing.revenue = roundCurrency(existing.revenue + revenue);
    } else {
      productTotals.set(item.product_name, {
        productName: item.product_name,
        quantity: qty,
        revenue,
      });
    }
  }

  const topProducts = Array.from(productTotals.values())
    .sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue)
    .slice(0, 10);

  const averageTicket =
    completedOrdersCount > 0
      ? roundCurrency(totalRevenue / completedOrdersCount)
      : 0;

  return {
    range: {
      period: range.period,
      startDate: range.startDate,
      endDate: range.endDate,
    },
    kpis: {
      totalRevenue,
      completedOrdersCount,
      averageTicket,
      totalDeliveryFees,
      totalDiscounts,
      cancelledCount,
      cancelledTotal,
    },
    channels,
    payments,
    topProducts,
    dailySeries: Array.from(dailyMap.values()),
  };
}
