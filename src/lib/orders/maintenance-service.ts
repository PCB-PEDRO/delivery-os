import {
  buildOrdersCsv,
  computeMonthlySummariesFromOrders,
  exportCsvQuerySchema,
  getMaceioDateBoundariesIso,
  getYearMonthInMaceio,
  purgeOrdersSchema,
  type OrderItemRowForSummary,
  type OrderRowForSummary,
} from "@/lib/domain/maintenance";
import { isMissingTableError } from "@/lib/orders/supabase-order-repository";
import { createAdminClient } from "@/lib/supabase/admin";
import type { MonthlySalesSummary, Order, OrderItem } from "@/types/database";

export interface StorageOverviewData {
  totalOrdersCount: number;
  oldestOrderDate: string | null;
  staleGpsLogsCount: number;
  summariesTableReady: boolean;
  summaries: MonthlySalesSummary[];
}

export interface PurgeOrderCandidate extends OrderRowForSummary {
  cash_register_id: string | null;
}

export type OrderForCsvExport = Pick<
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
>;

export interface MaintenanceRepository {
  getTotalOrdersCount(): Promise<number>;
  getOldestOrderDate(): Promise<string | null>;
  countStaleGpsLogs(cutoffIso: string): Promise<number>;
  deleteStaleGpsLogs(cutoffIso: string): Promise<{
    deletedOrderLocations: number;
    deletedCourierLocations: number;
  }>;
  getMonthlySummaries(): Promise<{
    ready: boolean;
    summaries: MonthlySalesSummary[];
  }>;
  upsertMonthlySummaries(summaries: MonthlySalesSummary[]): Promise<void>;
  getClosedOrdersAndItems(): Promise<{
    orders: OrderRowForSummary[];
    items: OrderItemRowForSummary[];
  }>;
  getOpenCashRegisterIds(): Promise<string[]>;
  getPurgeCandidates(cutoffIso: string): Promise<PurgeOrderCandidate[]>;
  getOrdersForCsv(params: {
    startIso?: string;
    endIso?: string;
  }): Promise<{
    orders: OrderForCsvExport[];
    items: Array<Pick<OrderItem, "order_id" | "product_name" | "quantity">>;
  }>;
  deleteOrdersCascade(orderIds: string[]): Promise<{
    deletedOrdersCount: number;
    deletedItemsCount: number;
  }>;
}

export const STALE_GPS_HOURS = 48;

export function getStaleGpsCutoffIso(now: Date = new Date()): string {
  return new Date(now.getTime() - STALE_GPS_HOURS * 60 * 60 * 1000).toISOString();
}

export function getPurgeCutoffIso(
  olderThanDays: 90 | 180 | 365,
  now: Date = new Date()
): string {
  return new Date(
    now.getTime() - olderThanDays * 24 * 60 * 60 * 1000
  ).toISOString();
}

export class SupabaseMaintenanceRepository implements MaintenanceRepository {
  private get client() {
    return createAdminClient();
  }

  async getTotalOrdersCount(): Promise<number> {
    const { count, error } = await this.client
      .from("orders")
      .select("id", { count: "exact", head: true });
    if (error) throw error;
    return Number(count ?? 0);
  }

  async getOldestOrderDate(): Promise<string | null> {
    const { data, error } = await this.client
      .from("orders")
      .select("created_at")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    return data?.created_at ? String(data.created_at) : null;
  }

  private async getStaleOrderLiveLocationIds(cutoffIso: string): Promise<string[]> {
    const { data: liveRows, error: liveErr } = await this.client
      .from("order_live_locations")
      .select("order_id, updated_at");

    if (liveErr) {
      if (isMissingTableError(liveErr)) return [];
      throw liveErr;
    }

    const rows = (liveRows ?? []) as Array<{
      order_id: string;
      updated_at: string;
    }>;
    if (rows.length === 0) return [];

    const staleSet = new Set<string>();
    const recentOrderIds: string[] = [];
    for (const row of rows) {
      if (row.updated_at < cutoffIso) {
        staleSet.add(String(row.order_id));
      } else {
        recentOrderIds.push(String(row.order_id));
      }
    }

    if (recentOrderIds.length > 0) {
      const { data: finishedOrders, error: ordErr } = await this.client
        .from("orders")
        .select("id")
        .in("id", recentOrderIds)
        .in("status", ["CONCLUDED", "CANCELLED"]);
      if (ordErr) throw ordErr;
      for (const ord of finishedOrders ?? []) {
        staleSet.add(String(ord.id));
      }
    }

    return Array.from(staleSet);
  }

  async countStaleGpsLogs(cutoffIso: string): Promise<number> {
    const [staleOrderLocIds, courierRes] = await Promise.all([
      this.getStaleOrderLiveLocationIds(cutoffIso),
      this.client
        .from("courier_locations")
        .select("courier_id", { count: "exact", head: true })
        .lt("updated_at", cutoffIso),
    ]);

    const staleCouriers =
      courierRes.error && isMissingTableError(courierRes.error)
        ? 0
        : Number(courierRes.count ?? 0);

    return staleOrderLocIds.length + staleCouriers;
  }

  async deleteStaleGpsLogs(cutoffIso: string): Promise<{
    deletedOrderLocations: number;
    deletedCourierLocations: number;
  }> {
    const staleOrderIds = await this.getStaleOrderLiveLocationIds(cutoffIso);
    let deletedOrderLocations = 0;

    if (staleOrderIds.length > 0) {
      const { error } = await this.client
        .from("order_live_locations")
        .delete()
        .in("order_id", staleOrderIds);
      if (error && !isMissingTableError(error)) {
        throw error;
      }
      deletedOrderLocations = staleOrderIds.length;
    }

    let deletedCourierLocations = 0;
    const { data: deletedCouriers, error: courierErr } = await this.client
      .from("courier_locations")
      .delete()
      .lt("updated_at", cutoffIso)
      .select("courier_id");

    if (courierErr && !isMissingTableError(courierErr)) {
      throw courierErr;
    }
    deletedCourierLocations = (deletedCouriers ?? []).length;

    return { deletedOrderLocations, deletedCourierLocations };
  }

  async getMonthlySummaries(): Promise<{
    ready: boolean;
    summaries: MonthlySalesSummary[];
  }> {
    const { data, error } = await this.client
      .from("monthly_sales_summaries")
      .select("*")
      .order("year_month", { ascending: false });

    if (error) {
      if (isMissingTableError(error)) {
        return { ready: false, summaries: [] };
      }
      throw error;
    }

    const summaries: MonthlySalesSummary[] = (data ?? []).map((row) => ({
      id: String(row.id),
      year_month: String(row.year_month),
      orders_count: Number(row.orders_count ?? 0),
      canceled_count: Number(row.canceled_count ?? 0),
      gross_revenue: Number(row.gross_revenue ?? 0),
      delivery_fees: Number(row.delivery_fees ?? 0),
      discounts_total: Number(row.discounts_total ?? 0),
      net_revenue: Number(row.net_revenue ?? 0),
      average_ticket: Number(row.average_ticket ?? 0),
      payment_breakdown_json:
        (row.payment_breakdown_json as MonthlySalesSummary["payment_breakdown_json"]) ??
        {},
      top_products_json: Array.isArray(row.top_products_json)
        ? (row.top_products_json as MonthlySalesSummary["top_products_json"])
        : [],
      updated_at: String(row.updated_at),
    }));

    return { ready: true, summaries };
  }

  async upsertMonthlySummaries(summaries: MonthlySalesSummary[]): Promise<void> {
    if (summaries.length === 0) return;

    const payload = summaries.map((s) => ({
      year_month: s.year_month,
      orders_count: s.orders_count,
      canceled_count: s.canceled_count,
      gross_revenue: s.gross_revenue,
      delivery_fees: s.delivery_fees,
      discounts_total: s.discounts_total,
      net_revenue: s.net_revenue,
      average_ticket: s.average_ticket,
      payment_breakdown_json: s.payment_breakdown_json,
      top_products_json: s.top_products_json,
      updated_at: s.updated_at,
    }));

    const { error } = await this.client
      .from("monthly_sales_summaries")
      .upsert(payload, { onConflict: "year_month" });

    if (error) throw error;
  }

  async getClosedOrdersAndItems(): Promise<{
    orders: OrderRowForSummary[];
    items: OrderItemRowForSummary[];
  }> {
    const { data: ordersData, error: ordersErr } = await this.client
      .from("orders")
      .select(
        "id, status, subtotal, delivery_fee, discount_amount, total, payment_method, created_at"
      )
      .in("status", ["CONCLUDED", "CANCELLED"])
      .order("created_at", { ascending: true });

    if (ordersErr) throw ordersErr;

    const orders: OrderRowForSummary[] = (ordersData ?? []).map((o) => ({
      id: String(o.id),
      status: o.status as Order["status"],
      subtotal: Number(o.subtotal ?? 0),
      delivery_fee: Number(o.delivery_fee ?? 0),
      discount_amount: Number(o.discount_amount ?? 0),
      total: Number(o.total ?? 0),
      payment_method: o.payment_method as Order["payment_method"],
      created_at: String(o.created_at),
    }));

    const orderIds = orders.map((o) => o.id);
    const items: OrderItemRowForSummary[] = [];

    for (let i = 0; i < orderIds.length; i += 200) {
      const chunk = orderIds.slice(i, i + 200);
      const { data: itemsData, error: itemsErr } = await this.client
        .from("order_items")
        .select("order_id, product_name, quantity, unit_price")
        .in("order_id", chunk);
      if (itemsErr) throw itemsErr;
      for (const it of itemsData ?? []) {
        items.push({
          order_id: String(it.order_id),
          product_name: String(it.product_name),
          quantity: Number(it.quantity ?? 0),
          unit_price: Number(it.unit_price ?? 0),
        });
      }
    }

    return { orders, items };
  }

  async getOpenCashRegisterIds(): Promise<string[]> {
    const { data, error } = await this.client
      .from("cash_registers")
      .select("id")
      .is("closed_at", null);

    if (error) {
      if (isMissingTableError(error)) return [];
      throw error;
    }

    return (data ?? []).map((r) => String(r.id));
  }

  async getPurgeCandidates(cutoffIso: string): Promise<PurgeOrderCandidate[]> {
    const { data, error } = await this.client
      .from("orders")
      .select(
        "id, status, subtotal, delivery_fee, discount_amount, total, payment_method, created_at, cash_register_id"
      )
      .in("status", ["CONCLUDED", "CANCELLED"])
      .lt("created_at", cutoffIso)
      .order("created_at", { ascending: true });

    if (error) throw error;

    return (data ?? []).map((o) => ({
      id: String(o.id),
      status: o.status as Order["status"],
      subtotal: Number(o.subtotal ?? 0),
      delivery_fee: Number(o.delivery_fee ?? 0),
      discount_amount: Number(o.discount_amount ?? 0),
      total: Number(o.total ?? 0),
      payment_method: o.payment_method as Order["payment_method"],
      created_at: String(o.created_at),
      cash_register_id: o.cash_register_id ? String(o.cash_register_id) : null,
    }));
  }

  async getOrdersForCsv(params: {
    startIso?: string;
    endIso?: string;
  }): Promise<{
    orders: OrderForCsvExport[];
    items: Array<Pick<OrderItem, "order_id" | "product_name" | "quantity">>;
  }> {
    let query = this.client
      .from("orders")
      .select(
        "id, display_number, origin, status, customer_name, customer_phone, delivery_type, subtotal, delivery_fee, discount_amount, total, payment_method, payment_status, coupon_code, created_at"
      )
      .order("created_at", { ascending: true });

    if (params.startIso) {
      query = query.gte("created_at", params.startIso);
    }
    if (params.endIso) {
      query = query.lte("created_at", params.endIso);
    }

    const { data: ordersData, error: ordersErr } = await query;
    if (ordersErr) throw ordersErr;

    const orders: OrderForCsvExport[] = (ordersData ?? []).map((o) => ({
      id: String(o.id),
      display_number: Number(o.display_number ?? 0),
      origin: o.origin as Order["origin"],
      status: o.status as Order["status"],
      customer_name: String(o.customer_name ?? ""),
      customer_phone: String(o.customer_phone ?? ""),
      delivery_type: o.delivery_type as Order["delivery_type"],
      subtotal: Number(o.subtotal ?? 0),
      delivery_fee: Number(o.delivery_fee ?? 0),
      discount_amount: Number(o.discount_amount ?? 0),
      total: Number(o.total ?? 0),
      payment_method: o.payment_method as Order["payment_method"],
      payment_status: (o.payment_status as Order["payment_status"]) ?? "PENDING",
      coupon_code: o.coupon_code ? String(o.coupon_code) : null,
      created_at: String(o.created_at),
    }));

    const orderIds = orders.map((o) => o.id);
    const items: Array<Pick<OrderItem, "order_id" | "product_name" | "quantity">> = [];
    for (let i = 0; i < orderIds.length; i += 200) {
      const chunk = orderIds.slice(i, i + 200);
      const { data: itemsData, error: itemsErr } = await this.client
        .from("order_items")
        .select("order_id, product_name, quantity")
        .in("order_id", chunk);
      if (itemsErr) throw itemsErr;
      for (const it of itemsData ?? []) {
        items.push({
          order_id: String(it.order_id),
          product_name: String(it.product_name),
          quantity: Number(it.quantity ?? 0),
        });
      }
    }

    return { orders, items };
  }

  async deleteOrdersCascade(orderIds: string[]): Promise<{
    deletedOrdersCount: number;
    deletedItemsCount: number;
  }> {
    let deletedItemsCount = 0;
    let deletedOrdersCount = 0;

    for (let i = 0; i < orderIds.length; i += 200) {
      const chunk = orderIds.slice(i, i + 200);

      // Remove live GPS entries first
      const liveDel = await this.client
        .from("order_live_locations")
        .delete()
        .in("order_id", chunk);
      if (liveDel.error && !isMissingTableError(liveDel.error)) {
        throw liveDel.error;
      }

      const itemsDel = await this.client
        .from("order_items")
        .delete()
        .in("order_id", chunk)
        .select("id");
      if (itemsDel.error) throw itemsDel.error;
      deletedItemsCount += (itemsDel.data ?? []).length;

      const ordersDel = await this.client
        .from("orders")
        .delete()
        .in("id", chunk)
        .in("status", ["CONCLUDED", "CANCELLED"])
        .select("id");
      if (ordersDel.error) throw ordersDel.error;
      deletedOrdersCount += (ordersDel.data ?? []).length;
    }

    return { deletedOrdersCount, deletedItemsCount };
  }
}

export async function getStorageOverviewService(
  repo: MaintenanceRepository,
  now: Date = new Date()
): Promise<StorageOverviewData> {
  const cutoffIso = getStaleGpsCutoffIso(now);
  const [totalOrdersCount, oldestOrderDate, staleGpsLogsCount, summariesRes] =
    await Promise.all([
      repo.getTotalOrdersCount(),
      repo.getOldestOrderDate(),
      repo.countStaleGpsLogs(cutoffIso),
      repo.getMonthlySummaries(),
    ]);

  return {
    totalOrdersCount,
    oldestOrderDate,
    staleGpsLogsCount,
    summariesTableReady: summariesRes.ready,
    summaries: summariesRes.summaries,
  };
}

export async function consolidateMonthlySummariesService(
  repo: MaintenanceRepository,
  now: Date = new Date()
): Promise<
  | { ok: true; summaries: MonthlySalesSummary[]; updatedMonths: string[] }
  | { ok: false; status: 503; error: string }
> {
  const existingRes = await repo.getMonthlySummaries();
  if (!existingRes.ready) {
    return {
      ok: false,
      status: 503,
      error:
        "Tabela monthly_sales_summaries ainda não existe. Execute a migração 0015_monthly_summaries_and_retention.sql no Supabase.",
    };
  }

  const { orders, items } = await repo.getClosedOrdersAndItems();
  const nextSummaries = computeMonthlySummariesFromOrders(
    orders,
    items,
    existingRes.summaries,
    now.toISOString()
  );

  await repo.upsertMonthlySummaries(nextSummaries);

  return {
    ok: true,
    summaries: nextSummaries,
    updatedMonths: nextSummaries.map((s) => s.year_month),
  };
}

export async function cleanupStaleLocationsService(
  repo: MaintenanceRepository,
  now: Date = new Date()
): Promise<{
  deletedOrderLocations: number;
  deletedCourierLocations: number;
  totalDeleted: number;
}> {
  const cutoffIso = getStaleGpsCutoffIso(now);
  const res = await repo.deleteStaleGpsLogs(cutoffIso);
  return {
    ...res,
    totalDeleted: res.deletedOrderLocations + res.deletedCourierLocations,
  };
}

export async function exportOrdersCsvService(
  rawParams: { from?: string; to?: string },
  repo: MaintenanceRepository
): Promise<
  | { ok: true; csv: string; filename: string; ordersCount: number }
  | { ok: false; status: 400; error: string }
> {
  const parsed = exportCsvQuerySchema.safeParse({
    from: rawParams.from || undefined,
    to: rawParams.to || undefined,
  });
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      error: parsed.error.issues[0]?.message ?? "Parâmetros de data inválidos.",
    };
  }

  let startIso: string | undefined;
  let endIso: string | undefined;
  if (parsed.data.from && parsed.data.to) {
    if (parsed.data.from > parsed.data.to) {
      return {
        ok: false,
        status: 400,
        error: "A data inicial não pode ser maior que a data final.",
      };
    }
    const bounds = getMaceioDateBoundariesIso(parsed.data.from, parsed.data.to);
    startIso = bounds.startIso;
    endIso = bounds.endIso;
  } else if (parsed.data.from) {
    startIso = getMaceioDateBoundariesIso(parsed.data.from, parsed.data.from).startIso;
  } else if (parsed.data.to) {
    endIso = getMaceioDateBoundariesIso(parsed.data.to, parsed.data.to).endIso;
  }

  const { orders, items } = await repo.getOrdersForCsv({ startIso, endIso });
  const csv = buildOrdersCsv(orders, items);
  const filenameSuffix =
    parsed.data.from && parsed.data.to
      ? `${parsed.data.from}_a_${parsed.data.to}`
      : "completo";

  return {
    ok: true,
    csv,
    filename: `historico-pedidos-${filenameSuffix}.csv`,
    ordersCount: orders.length,
  };
}

export async function purgeOldOrdersService(
  rawBody: unknown,
  repo: MaintenanceRepository,
  now: Date = new Date()
): Promise<
  | {
      ok: true;
      data: {
        archivedMonths: string[];
        deletedOrdersCount: number;
        deletedItemsCount: number;
        cutoffDate: string;
        summaries: MonthlySalesSummary[];
      };
    }
  | { ok: false; status: 400 | 503; error: string }
> {
  const parsed = purgeOrdersSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      error:
        parsed.error.issues[0]?.message ??
        "Dados inválidos para arquivamento de pedidos.",
    };
  }

  const existingRes = await repo.getMonthlySummaries();
  if (!existingRes.ready) {
    return {
      ok: false,
      status: 503,
      error:
        "Tabela monthly_sales_summaries ainda não existe. Execute a migração 0015_monthly_summaries_and_retention.sql antes de arquivar pedidos.",
    };
  }

  const cutoffDate = getPurgeCutoffIso(parsed.data.olderThanDays, now);
  const [openCashIds, candidates] = await Promise.all([
    repo.getOpenCashRegisterIds(),
    repo.getPurgeCandidates(cutoffDate),
  ]);
  const openCashSet = new Set(openCashIds);

  // Strictly enforce safety locks:
  // 1) Only CONCLUDED or CANCELLED
  // 2) Never linked to an OPEN cash register (closed_at IS NULL)
  const eligibleOrders = candidates.filter(
    (order) =>
      (order.status === "CONCLUDED" || order.status === "CANCELLED") &&
      (!order.cash_register_id || !openCashSet.has(order.cash_register_id))
  );

  if (eligibleOrders.length === 0) {
    return {
      ok: true,
      data: {
        archivedMonths: [],
        deletedOrdersCount: 0,
        deletedItemsCount: 0,
        cutoffDate,
        summaries: existingRes.summaries,
      },
    };
  }

  // MANDATORY STEP 1: Consolidate ALL closed orders into monthly_sales_summaries BEFORE deleting anything
  const { orders: allClosedOrders, items: allClosedItems } =
    await repo.getClosedOrdersAndItems();
  const nextSummaries = computeMonthlySummariesFromOrders(
    allClosedOrders,
    allClosedItems,
    existingRes.summaries,
    now.toISOString()
  );
  await repo.upsertMonthlySummaries(nextSummaries);

  // MANDATORY STEP 2: Delete only eligible old closed orders (not linked to open cash registers)
  const eligibleIds = eligibleOrders.map((o) => o.id);
  const archivedMonths = Array.from(
    new Set(eligibleOrders.map((o) => getYearMonthInMaceio(o.created_at)))
  ).sort();

  const { deletedOrdersCount, deletedItemsCount } =
    await repo.deleteOrdersCascade(eligibleIds);

  return {
    ok: true,
    data: {
      archivedMonths,
      deletedOrdersCount,
      deletedItemsCount,
      cutoffDate,
      summaries: nextSummaries,
    },
  };
}

let lastAutoGpsCleanupMs = 0;
const AUTO_GPS_CLEANUP_THROTTLE_MS = 10 * 60 * 1000;

export async function safeCleanupStaleLocationsThrottled(): Promise<void> {
  const nowMs = Date.now();
  if (nowMs - lastAutoGpsCleanupMs < AUTO_GPS_CLEANUP_THROTTLE_MS) {
    return;
  }
  lastAutoGpsCleanupMs = nowMs;
  try {
    const repo = new SupabaseMaintenanceRepository();
    await cleanupStaleLocationsService(repo, new Date(nowMs));
  } catch (err) {
    console.warn("[maintenance] Non-blocking auto GPS cleanup error:", err);
  }
}
