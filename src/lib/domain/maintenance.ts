import { z } from "zod";
import {
  formatOrderOrigin,
  formatOrderType,
} from "@/lib/domain/order-status";
import { roundCurrency } from "@/lib/utils/currency";
import type {
  MonthlyPaymentBreakdownEntry,
  MonthlySalesSummary,
  MonthlyTopProduct,
  Order,
  OrderItem,
} from "@/types/database";

export const purgeOrdersSchema = z.object({
  olderThanDays: z.union([z.literal(90), z.literal(180), z.literal(365)], {
    errorMap: () => ({
      message: "Selecione um período válido: 90, 180 ou 365 dias.",
    }),
  }),
  confirmText: z.literal("ARQUIVAR", {
    errorMap: () => ({
      message: 'Digite exatamente "ARQUIVAR" para confirmar a operação.',
    }),
  }),
});

export type PurgeOrdersInput = z.infer<typeof purgeOrdersSchema>;

export const exportCsvQuerySchema = z.object({
  from: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inicial inválida (use YYYY-MM-DD).")
    .optional(),
  to: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Data final inválida (use YYYY-MM-DD).")
    .optional(),
});

const MACEIO_TIMEZONE = "America/Maceio";

export function getYearMonthInMaceio(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return isoDate.slice(0, 7);
  }
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: MACEIO_TIMEZONE,
    year: "numeric",
    month: "2-digit",
  });
  const parts = formatter.formatToParts(date);
  const year = parts.find((p) => p.type === "year")?.value ?? "1970";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  return `${year}-${month}`;
}

export function getMaceioDateBoundariesIso(
  fromDate: string,
  toDate: string
): { startIso: string; endIso: string } {
  // Maceio is UTC-03:00 year-round (no DST)
  const startIso = `${fromDate}T00:00:00.000-03:00`;
  const endIso = `${toDate}T23:59:59.999-03:00`;
  return { startIso, endIso };
}

export type OrderRowForSummary = Pick<
  Order,
  | "id"
  | "status"
  | "subtotal"
  | "delivery_fee"
  | "discount_amount"
  | "total"
  | "payment_method"
  | "created_at"
>;

export type OrderItemRowForSummary = Pick<
  OrderItem,
  "order_id" | "product_name" | "quantity" | "unit_price"
>;

function mergePaymentBreakdowns(
  existing: Record<string, MonthlyPaymentBreakdownEntry>,
  incoming: Record<string, MonthlyPaymentBreakdownEntry>
): Record<string, MonthlyPaymentBreakdownEntry> {
  const merged: Record<string, MonthlyPaymentBreakdownEntry> = {};
  for (const [k, v] of Object.entries(existing)) {
    merged[k] = { count: Number(v.count) || 0, total: roundCurrency(Number(v.total) || 0) };
  }
  for (const [k, v] of Object.entries(incoming)) {
    const prev = merged[k] ?? { count: 0, total: 0 };
    merged[k] = {
      count: prev.count + (Number(v.count) || 0),
      total: roundCurrency(prev.total + (Number(v.total) || 0)),
    };
  }
  return merged;
}

export function computeMonthlySummariesFromOrders(
  orders: OrderRowForSummary[],
  orderItems: OrderItemRowForSummary[],
  existingSummaries: MonthlySalesSummary[] = [],
  nowIso: string = new Date().toISOString()
): MonthlySalesSummary[] {
  const itemsByOrder = new Map<string, OrderItemRowForSummary[]>();
  for (const item of orderItems) {
    const list = itemsByOrder.get(item.order_id) ?? [];
    list.push(item);
    itemsByOrder.set(item.order_id, list);
  }

  const buckets = new Map<
    string,
    {
      ordersCount: number;
      canceledCount: number;
      grossRevenue: number;
      deliveryFees: number;
      discountsTotal: number;
      netRevenue: number;
      payments: Record<string, MonthlyPaymentBreakdownEntry>;
      products: Map<string, { quantity: number; revenue: number }>;
    }
  >();

  for (const order of orders) {
    if (order.status !== "CONCLUDED" && order.status !== "CANCELLED") {
      continue;
    }

    const ym = getYearMonthInMaceio(order.created_at);
    let bucket = buckets.get(ym);
    if (!bucket) {
      bucket = {
        ordersCount: 0,
        canceledCount: 0,
        grossRevenue: 0,
        deliveryFees: 0,
        discountsTotal: 0,
        netRevenue: 0,
        payments: {},
        products: new Map(),
      };
      buckets.set(ym, bucket);
    }

    if (order.status === "CANCELLED") {
      bucket.canceledCount += 1;
      continue;
    }

    const subtotal = Number(order.subtotal) || 0;
    const deliveryFee = Number(order.delivery_fee) || 0;
    const discount = Number(order.discount_amount) || 0;
    const total = Number(order.total) || 0;

    bucket.ordersCount += 1;
    bucket.grossRevenue = roundCurrency(
      bucket.grossRevenue + subtotal + deliveryFee
    );
    bucket.deliveryFees = roundCurrency(bucket.deliveryFees + deliveryFee);
    bucket.discountsTotal = roundCurrency(bucket.discountsTotal + discount);
    bucket.netRevenue = roundCurrency(bucket.netRevenue + total);

    const pm = String(order.payment_method || "OTHER");
    const prevPm = bucket.payments[pm] ?? { count: 0, total: 0 };
    bucket.payments[pm] = {
      count: prevPm.count + 1,
      total: roundCurrency(prevPm.total + total),
    };

    const items = itemsByOrder.get(order.id) ?? [];
    for (const item of items) {
      const name = String(item.product_name || "Item").trim() || "Item";
      const qty = Math.max(0, Number(item.quantity) || 0);
      const rev = roundCurrency((Number(item.unit_price) || 0) * qty);
      const prevProd = bucket.products.get(name) ?? { quantity: 0, revenue: 0 };
      bucket.products.set(name, {
        quantity: prevProd.quantity + qty,
        revenue: roundCurrency(prevProd.revenue + rev),
      });
    }
  }

  const existingByYm = new Map<string, MonthlySalesSummary>();
  for (const existing of existingSummaries) {
    existingByYm.set(existing.year_month, existing);
  }

  const results = new Map<string, MonthlySalesSummary>();

  // First preserve ALL previously archived/consolidated summaries
  for (const [ym, existing] of existingByYm.entries()) {
    results.set(ym, existing);
  }

  for (const [ym, bucket] of buckets.entries()) {
    const computedTopProducts: MonthlyTopProduct[] = Array.from(
      bucket.products.entries()
    )
      .map(([product_name, stats]) => ({
        product_name,
        quantity: stats.quantity,
        revenue: stats.revenue,
      }))
      .sort((a, b) => b.revenue - a.revenue || b.quantity - a.quantity)
      .slice(0, 10);

    const computedAvg =
      bucket.ordersCount > 0
        ? roundCurrency(bucket.netRevenue / bucket.ordersCount)
        : 0;

    const existing = existingByYm.get(ym);
    if (!existing) {
      results.set(ym, {
        year_month: ym,
        orders_count: bucket.ordersCount,
        canceled_count: bucket.canceledCount,
        gross_revenue: bucket.grossRevenue,
        delivery_fees: bucket.deliveryFees,
        discounts_total: bucket.discountsTotal,
        net_revenue: bucket.netRevenue,
        average_ticket: computedAvg,
        payment_breakdown_json: bucket.payments,
        top_products_json: computedTopProducts,
        updated_at: nowIso,
      });
      continue;
    }

    // Never shrink a previously archived month whose raw orders may have been purged:
    // If existing already has more (or equal) total closed orders and computed is smaller,
    // preserve the existing snapshot safely.
    const existingClosedTotal = existing.orders_count + existing.canceled_count;
    const computedClosedTotal = bucket.ordersCount + bucket.canceledCount;

    if (computedClosedTotal >= existingClosedTotal) {
      results.set(ym, {
        ...existing,
        year_month: ym,
        orders_count: bucket.ordersCount,
        canceled_count: bucket.canceledCount,
        gross_revenue: bucket.grossRevenue,
        delivery_fees: bucket.deliveryFees,
        discounts_total: bucket.discountsTotal,
        net_revenue: bucket.netRevenue,
        average_ticket: computedAvg,
        payment_breakdown_json: bucket.payments,
        top_products_json: computedTopProducts,
        updated_at: nowIso,
      });
    } else {
      // Keep archived summary intact (do not overwrite higher historical counts with partial live rows)
      results.set(ym, existing);
    }
  }

  return Array.from(results.values()).sort((a, b) =>
    b.year_month.localeCompare(a.year_month)
  );
}

/**
 * Merges a batch of orders about to be purged into existing monthly summaries,
 * adding their numbers on top of any already-archived counts for that month
 * only when purging a subset of a month that already had archived rows.
 */
export function mergePurgingBatchIntoSummaries(
  existingSummaries: MonthlySalesSummary[],
  allOrdersForAffectedMonths: OrderRowForSummary[],
  allItemsForAffectedMonths: OrderItemRowForSummary[],
  nowIso: string = new Date().toISOString()
): MonthlySalesSummary[] {
  return computeMonthlySummariesFromOrders(
    allOrdersForAffectedMonths,
    allItemsForAffectedMonths,
    existingSummaries,
    nowIso
  );
}

export function mergeAdditiveSummary(
  existing: MonthlySalesSummary | undefined,
  delta: MonthlySalesSummary,
  nowIso: string = new Date().toISOString()
): MonthlySalesSummary {
  if (!existing) return { ...delta, updated_at: nowIso };
  const ordersCount = existing.orders_count + delta.orders_count;
  const canceledCount = existing.canceled_count + delta.canceled_count;
  const grossRevenue = roundCurrency(existing.gross_revenue + delta.gross_revenue);
  const deliveryFees = roundCurrency(existing.delivery_fees + delta.delivery_fees);
  const discountsTotal = roundCurrency(
    existing.discounts_total + delta.discounts_total
  );
  const netRevenue = roundCurrency(existing.net_revenue + delta.net_revenue);
  const averageTicket =
    ordersCount > 0 ? roundCurrency(netRevenue / ordersCount) : 0;

  return {
    ...existing,
    orders_count: ordersCount,
    canceled_count: canceledCount,
    gross_revenue: grossRevenue,
    delivery_fees: deliveryFees,
    discounts_total: discountsTotal,
    net_revenue: netRevenue,
    average_ticket: averageTicket,
    payment_breakdown_json: mergePaymentBreakdowns(
      existing.payment_breakdown_json ?? {},
      delta.payment_breakdown_json ?? {}
    ),
    top_products_json:
      delta.top_products_json.length > 0
        ? delta.top_products_json
        : existing.top_products_json,
    updated_at: nowIso,
  };
}

/**
 * Escapes a single CSV cell using `;` delimiter and OWASP CSV Formula Injection defense.
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let str = String(value);

  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }

  const needsQuotes = /[;"\r\n]/.test(str);
  if (needsQuotes) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatMoneyPtBr(value: number): string {
  return (Number(value) || 0).toFixed(2).replace(".", ",");
}

export function buildOrdersCsv(
  orders: Array<
    Pick<
      Order,
      | "id"
      | "display_number"
      | "origin"
      | "status"
      | "customer_name"
      | "customer_phone"
      | "delivery_type"
      | "subtotal"
      | "delivery_fee"
      | "discount_amount"
      | "total"
      | "payment_method"
      | "payment_status"
      | "coupon_code"
      | "created_at"
    >
  >,
  orderItems: Array<Pick<OrderItem, "order_id" | "product_name" | "quantity">>
): string {
  const itemsByOrder = new Map<string, string[]>();
  for (const item of orderItems) {
    const list = itemsByOrder.get(item.order_id) ?? [];
    list.push(`${item.quantity}x ${item.product_name}`);
    itemsByOrder.set(item.order_id, list);
  }

  const header = [
    "Numero",
    "Data",
    "Origem",
    "Status",
    "Modalidade",
    "Cliente",
    "Telefone",
    "Itens",
    "Subtotal",
    "Taxa Entrega",
    "Desconto",
    "Cupom",
    "Total",
    "Pagamento",
    "Status Pagamento",
  ]
    .map(escapeCsvCell)
    .join(";");

  const rows = orders.map((order) => {
    const itemsSummary = (itemsByOrder.get(order.id) ?? []).join(" | ");
    return [
      order.display_number,
      order.created_at,
      formatOrderOrigin(order.origin),
      order.status,
      formatOrderType(order.delivery_type),
      order.customer_name,
      order.customer_phone,
      itemsSummary,
      formatMoneyPtBr(order.subtotal),
      formatMoneyPtBr(order.delivery_fee),
      formatMoneyPtBr(order.discount_amount),
      order.coupon_code ?? "",
      formatMoneyPtBr(order.total),
      order.payment_method,
      order.payment_status ?? "",
    ]
      .map(escapeCsvCell)
      .join(";");
  });

  // UTF-8 BOM so Microsoft Excel (pt-BR) opens accents and `;` columns properly
  return `\uFEFF${[header, ...rows].join("\r\n")}`;
}
