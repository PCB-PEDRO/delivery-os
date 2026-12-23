import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  computeResizedDimensions,
  extractStorageObjectPath,
  shouldOptimizeExistingImage,
  WEBP_SKIP_THRESHOLD_BYTES,
} from "@/lib/domain/image-optimization";
import {
  buildOrdersCsv,
  computeMonthlySummariesFromOrders,
  escapeCsvCell,
} from "@/lib/domain/maintenance";
import {
  purgeOldOrdersService,
  type MaintenanceRepository,
  type PurgeOrderCandidate,
} from "@/lib/orders/maintenance-service";
import type { MonthlySalesSummary } from "@/types/database";

const mockRequireAdminApi = vi.fn();

vi.mock("@/lib/auth/server-admin", () => ({
  requireAdminApi: () => mockRequireAdminApi(),
}));

import { GET as exportCsvRoute } from "@/app/api/admin/maintenance/export-csv/route";
import { POST as purgeOrdersRoute } from "@/app/api/admin/maintenance/purge-orders/route";

describe("Image optimization domain rules", () => {
  const supabaseUrl = "https://abcxyz.supabase.co";

  it("extracts relative path only for matching Supabase Storage URLs", () => {
    expect(
      extractStorageObjectPath(
        "https://abcxyz.supabase.co/storage/v1/object/public/menu-images/products/burger.png",
        supabaseUrl
      )
    ).toBe("products/burger.png");

    expect(
      extractStorageObjectPath("https://cdn.example.com/burger.png", supabaseUrl)
    ).toBeNull();
    expect(
      extractStorageObjectPath("/images/burger-smash.svg", supabaseUrl)
    ).toBeNull();
    expect(
      extractStorageObjectPath(
        "https://other.supabase.co/storage/v1/object/public/menu-images/products/a.jpg",
        supabaseUrl
      )
    ).toBeNull();
  });

  it("ignores SVGs, external URLs and small WebPs (<= 180 KB) while flagging JPG/PNG and large WebPs", () => {
    expect(
      shouldOptimizeExistingImage({
        url: "https://cdn.external.com/photo.jpg",
        sizeBytes: 500_000,
        supabaseUrl,
      }).eligible
    ).toBe(false);

    expect(
      shouldOptimizeExistingImage({
        url: "https://abcxyz.supabase.co/storage/v1/object/public/menu-images/store/logo.svg",
        contentType: "image/svg+xml",
        sizeBytes: 25_000,
        supabaseUrl,
      }).eligible
    ).toBe(false);

    expect(
      shouldOptimizeExistingImage({
        url: "https://abcxyz.supabase.co/storage/v1/object/public/menu-images/products/ok.webp",
        contentType: "image/webp",
        sizeBytes: WEBP_SKIP_THRESHOLD_BYTES,
        supabaseUrl,
      }).eligible
    ).toBe(false);

    expect(
      shouldOptimizeExistingImage({
        url: "https://abcxyz.supabase.co/storage/v1/object/public/menu-images/products/big.webp",
        contentType: "image/webp",
        sizeBytes: WEBP_SKIP_THRESHOLD_BYTES + 1,
        supabaseUrl,
      }).eligible
    ).toBe(true);

    expect(
      shouldOptimizeExistingImage({
        url: "https://abcxyz.supabase.co/storage/v1/object/public/menu-images/products/raw.png",
        contentType: "image/png",
        sizeBytes: 120_000,
        supabaseUrl,
      }).eligible
    ).toBe(true);
  });

  it("computes aspect-preserving dimensions without upscaling", () => {
    expect(computeResizedDimensions(2000, 1000, 1000)).toEqual({
      width: 1000,
      height: 500,
    });
    expect(computeResizedDimensions(600, 400, 1000)).toEqual({
      width: 600,
      height: 400,
    });
  });
});

describe("Monthly sales summaries consolidation", () => {
  it("computes revenue, ticket, payment breakdown, top products and excludes canceled orders", () => {
    const orders = [
      {
        id: "o1",
        status: "CONCLUDED" as const,
        subtotal: 50,
        delivery_fee: 8,
        discount_amount: 5,
        total: 53,
        payment_method: "PIX" as const,
        created_at: "2026-01-10T15:00:00.000Z",
      },
      {
        id: "o2",
        status: "CONCLUDED" as const,
        subtotal: 40,
        delivery_fee: 0,
        discount_amount: 0,
        total: 40,
        payment_method: "CASH" as const,
        created_at: "2026-01-20T22:00:00.000Z",
      },
      {
        id: "o3",
        status: "CANCELLED" as const,
        subtotal: 100,
        delivery_fee: 10,
        discount_amount: 0,
        total: 110,
        payment_method: "PIX" as const,
        created_at: "2026-01-25T18:00:00.000Z",
      },
    ];
    const items = [
      { order_id: "o1", product_name: "Smash Duplo", quantity: 2, unit_price: 25 },
      { order_id: "o2", product_name: "Smash Duplo", quantity: 1, unit_price: 40 },
    ];

    const archivedMonth: MonthlySalesSummary = {
      year_month: "2025-05",
      orders_count: 120,
      canceled_count: 4,
      gross_revenue: 6000,
      delivery_fees: 400,
      discounts_total: 100,
      net_revenue: 5900,
      average_ticket: 49.17,
      payment_breakdown_json: { PIX: { count: 80, total: 3900 } },
      top_products_json: [],
      updated_at: "2025-12-01T00:00:00.000Z",
    };

    const result = computeMonthlySummariesFromOrders(orders, items, [archivedMonth]);
    expect(result).toHaveLength(2);

    const jan = result.find((s) => s.year_month === "2026-01")!;
    expect(jan.orders_count).toBe(2);
    expect(jan.canceled_count).toBe(1);
    expect(jan.gross_revenue).toBe(98);
    expect(jan.delivery_fees).toBe(8);
    expect(jan.discounts_total).toBe(5);
    expect(jan.net_revenue).toBe(93);
    expect(jan.average_ticket).toBe(46.5);
    expect(jan.payment_breakdown_json).toEqual({
      PIX: { count: 1, total: 53 },
      CASH: { count: 1, total: 40 },
    });
    expect(jan.top_products_json[0]).toEqual({
      product_name: "Smash Duplo",
      quantity: 3,
      revenue: 90,
    });

    // Previously archived month preserved intact
    expect(result.find((s) => s.year_month === "2025-05")).toEqual(archivedMonth);
  });

  it("never overwrites a higher archived month with a smaller live count", () => {
    const existing: MonthlySalesSummary = {
      year_month: "2025-08",
      orders_count: 50,
      canceled_count: 2,
      gross_revenue: 2500,
      delivery_fees: 200,
      discounts_total: 50,
      net_revenue: 2450,
      average_ticket: 49,
      payment_breakdown_json: {},
      top_products_json: [],
      updated_at: "2026-01-01T00:00:00.000Z",
    };

    const partialLive = [
      {
        id: "o-rem",
        status: "CONCLUDED" as const,
        subtotal: 30,
        delivery_fee: 0,
        discount_amount: 0,
        total: 30,
        payment_method: "PIX" as const,
        created_at: "2025-08-15T15:00:00.000Z",
      },
    ];

    const res = computeMonthlySummariesFromOrders(partialLive, [], [existing]);
    expect(res[0]).toEqual(existing);
  });
});

describe("CSV export & formula injection protection", () => {
  it("escapes cells starting with =, +, -, @ and adds UTF-8 BOM with ; separator", () => {
    expect(escapeCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(escapeCsvCell("+1+2")).toBe("'+1+2");
    expect(escapeCsvCell("-100")).toBe("'-100");
    expect(escapeCsvCell("@SUM(A1:A2)")).toBe("'@SUM(A1:A2)");
    expect(escapeCsvCell("João; Maria")).toBe('"João; Maria"');

    const csv = buildOrdersCsv(
      [
        {
          id: "o1",
          display_number: 101,
          origin: "OWN_MENU",
          status: "CONCLUDED",
          customer_name: "=HACK()",
          customer_phone: "82999990000",
          delivery_type: "DELIVERY",
          subtotal: 35.5,
          delivery_fee: 5,
          discount_amount: 0,
          total: 40.5,
          payment_method: "PIX",
          payment_status: "PAID",
          coupon_code: null,
          created_at: "2026-01-10T15:00:00.000Z",
        },
      ],
      [{ order_id: "o1", product_name: "Burger", quantity: 1 }]
    );

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain(";'=HACK();");
    expect(csv).toContain("35,50;5,00;0,00;;40,50");

    const counterCsv = buildOrdersCsv(
      [
        {
          id: "o2",
          display_number: 102,
          origin: "COUNTER",
          status: "CONCLUDED",
          customer_name: "Mesa",
          customer_phone: "",
          delivery_type: "COUNTER",
          subtotal: 25,
          delivery_fee: 0,
          discount_amount: 0,
          total: 25,
          payment_method: "PIX",
          payment_status: "PAID",
          coupon_code: null,
          created_at: "2026-01-10T16:00:00.000Z",
        },
      ],
      [{ order_id: "o2", product_name: "Suco", quantity: 1 }]
    );

    expect(counterCsv).toContain(";Mesa;CONCLUDED;Mesa;");
    expect(counterCsv).not.toMatch(/balc[aã]o/i);
  });
});

describe("purgeOldOrdersService safety locks & API protection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks unauthenticated (401) and ATTENDANT (403) requests on purge and export-csv routes", async () => {
    for (const status of [401, 403] as const) {
      mockRequireAdminApi.mockResolvedValue({
        ok: false,
        response: NextResponse.json({ error: "Denied" }, { status }),
      });

      const purgeRes = await purgeOrdersRoute(
        new Request("http://localhost/api/admin/maintenance/purge-orders", {
          method: "POST",
          body: JSON.stringify({ olderThanDays: 365, confirmText: "ARQUIVAR" }),
        })
      );
      expect(purgeRes.status).toBe(status);

      const csvRes = await exportCsvRoute(
        new Request("http://localhost/api/admin/maintenance/export-csv")
      );
      expect(csvRes.status).toBe(status);
    }
  });

  it("rejects purge without explicit ARQUIVAR confirmation text", async () => {
    const callOrder: string[] = [];
    const repo = createStubMaintenanceRepo([], [], callOrder);
    const res = await purgeOldOrdersService(
      { olderThanDays: 365, confirmText: "CONFIRMAR" },
      repo
    );
    expect(res).toMatchObject({ ok: false, status: 400 });
    expect(callOrder).toEqual([]);
  });

  it("consolidates monthly summaries BEFORE deleting and skips open cash register orders", async () => {
    const callOrder: string[] = [];
    const now = new Date("2026-12-22T12:00:00.000Z");

    const oldClosed: PurgeOrderCandidate = {
      id: "ord-old-closed",
      status: "CONCLUDED",
      subtotal: 60,
      delivery_fee: 5,
      discount_amount: 0,
      total: 65,
      payment_method: "PIX",
      created_at: "2025-01-10T15:00:00.000Z",
      cash_register_id: "cash-closed-1",
    };
    const oldOpenCash: PurgeOrderCandidate = {
      id: "ord-old-open-cash",
      status: "CONCLUDED",
      subtotal: 40,
      delivery_fee: 0,
      discount_amount: 0,
      total: 40,
      payment_method: "CASH",
      created_at: "2025-01-12T15:00:00.000Z",
      cash_register_id: "cash-OPEN",
    };

    const deletedIds: string[] = [];
    const repo = createStubMaintenanceRepo(
      [oldClosed, oldOpenCash],
      ["cash-OPEN"],
      callOrder,
      deletedIds
    );

    const res = await purgeOldOrdersService(
      { olderThanDays: 365, confirmText: "ARQUIVAR" },
      repo,
      now
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    // Consolidation happened strictly BEFORE delete
    expect(callOrder.indexOf("upsertMonthlySummaries")).toBeGreaterThanOrEqual(0);
    expect(callOrder.indexOf("upsertMonthlySummaries")).toBeLessThan(
      callOrder.indexOf("deleteOrdersCascade")
    );

    // Only order outside open cash register was purged
    expect(deletedIds).toEqual(["ord-old-closed"]);
    expect(res.data.deletedOrdersCount).toBe(1);
    expect(res.data.archivedMonths).toEqual(["2025-01"]);
  });
});

function createStubMaintenanceRepo(
  candidates: PurgeOrderCandidate[],
  openCashIds: string[],
  callOrder: string[],
  deletedIdsOut: string[] = []
): MaintenanceRepository {
  let summaries: MonthlySalesSummary[] = [];
  return {
    async getTotalOrdersCount() {
      return candidates.length;
    },
    async getOldestOrderDate() {
      return candidates[0]?.created_at ?? null;
    },
    async countStaleGpsLogs() {
      return 0;
    },
    async deleteStaleGpsLogs() {
      return { deletedOrderLocations: 0, deletedCourierLocations: 0 };
    },
    async getMonthlySummaries() {
      return { ready: true, summaries };
    },
    async upsertMonthlySummaries(next) {
      callOrder.push("upsertMonthlySummaries");
      summaries = next;
    },
    async getClosedOrdersAndItems() {
      return { orders: candidates, items: [] };
    },
    async getOpenCashRegisterIds() {
      return openCashIds;
    },
    async getPurgeCandidates() {
      return candidates;
    },
    async getOrdersForCsv() {
      return { orders: [], items: [] };
    },
    async deleteOrdersCascade(orderIds) {
      callOrder.push("deleteOrdersCascade");
      deletedIdsOut.push(...orderIds);
      return {
        deletedOrdersCount: orderIds.length,
        deletedItemsCount: orderIds.length,
      };
    },
  };
}
