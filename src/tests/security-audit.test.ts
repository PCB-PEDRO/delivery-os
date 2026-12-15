import fs from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sanitizeOrderTrackingPayload } from "@/lib/domain/tracking";
import { createOrderServerSide } from "@/lib/orders/create-order";
import {
  restoreInventoryForCanceledOrder,
  type InventoryServiceRepository,
} from "@/lib/orders/inventory-service";
import { createMockOrderRepository } from "@/lib/orders/mock-order-repository";
import {
  escapeHtml,
  escapeLikePattern,
  isSafeUuid,
  sanitizePostgrestSearchTerm,
} from "@/lib/utils/security";
import type { InventoryMovement } from "@/types/database";

const mockRequireAdminApi = vi.fn();
const mockRequireStaffApi = vi.fn();
const mockRequireCourierApi = vi.fn();
const mockAdminFrom = vi.fn();

vi.mock("@/lib/auth/server-admin", () => ({
  requireAdminApi: () => mockRequireAdminApi(),
  requireStaffApi: () => mockRequireStaffApi(),
}));

vi.mock("@/lib/auth/server-courier", () => ({
  requireCourierApi: () => mockRequireCourierApi(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (...args: unknown[]) => mockAdminFrom(...args),
    storage: {
      from: () => ({
        upload: vi.fn(),
        getPublicUrl: vi.fn(),
      }),
    },
  }),
}));

import { POST as simulate99FoodRoute } from "@/app/api/99food/simulate/route";
import { GET as getCourierLocationRoute } from "@/app/api/admin/couriers/[id]/location/route";
import { GET as getDashboardRoute } from "@/app/api/admin/dashboard/route";
import { POST as appendOrderItemsRoute } from "@/app/api/admin/orders/[id]/items/route";
import { PATCH as settleOrderPaymentRoute } from "@/app/api/admin/orders/[id]/payment/route";
import { PATCH as patchAdminOrderRoute } from "@/app/api/admin/orders/[id]/route";
import { PUT as putSettingsRoute } from "@/app/api/admin/settings/route";
import { POST as uploadImageRoute } from "@/app/api/admin/upload/route";
import { POST as postCourierLocationRoute } from "@/app/api/courier/location/route";

function walkFiles(dir: string, filterFn: (fullPath: string) => boolean): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, filterFn));
    } else if (filterFn(full)) {
      results.push(full);
    }
  }
  return results;
}

describe("1. Static Security Audit (secrets, route guards, session checks, RLS)", () => {
  const rootDir = process.cwd();

  it("never references secret env vars or admin client inside 'use client' files", () => {
    const clientFiles = walkFiles(path.join(rootDir, "src"), (f) =>
      /\.(ts|tsx)$/.test(f)
    );

    const violations: string[] = [];
    for (const file of clientFiles) {
      const content = fs.readFileSync(file, "utf8");
      if (!/^\s*["']use client["']/.test(content)) continue;

      if (
        /SUPABASE_SERVICE_ROLE_KEY|process\.env\.IFOOD_CLIENT_SECRET|process\.env\.NINETY_NINE_FOOD_APP_SECRET|process\.env\.NINETY_NINE_FOOD_WEBHOOK_SECRET|@\/lib\/supabase\/admin/.test(
          content
        )
      ) {
        violations.push(path.relative(rootDir, file));
      }
    }

    expect(violations).toEqual([]);
  });

  it("enforces server-side auth guards on every /api/admin and /api/courier route and bans server auth.getSession()", () => {
    const adminRoutes = walkFiles(
      path.join(rootDir, "src", "app", "api", "admin"),
      (f) => f.endsWith("route.ts")
    );
    const courierRoutes = walkFiles(
      path.join(rootDir, "src", "app", "api", "courier"),
      (f) => f.endsWith("route.ts")
    );

    for (const routeFile of adminRoutes) {
      const content = fs.readFileSync(routeFile, "utf8");
      const hasAdminOrStaffGuard =
        /requireAdminApi|requireStaffApi|handleAdminCreate|handleStaffCreate|handleAdminUpdate|handleStaffAvailabilityOrAdminUpdate|handleAdminDelete/.test(
          content
        );
      expect(
        hasAdminOrStaffGuard,
        `Missing admin/staff guard in ${path.relative(rootDir, routeFile)}`
      ).toBe(true);
    }

    for (const routeFile of courierRoutes) {
      const content = fs.readFileSync(routeFile, "utf8");
      expect(
        /requireCourierApi/.test(content),
        `Missing requireCourierApi in ${path.relative(rootDir, routeFile)}`
      ).toBe(true);
    }

    const serverFiles = walkFiles(
      path.join(rootDir, "src"),
      (f) => /\.(ts|tsx)$/.test(f) && !f.endsWith(".test.ts")
    );
    const getSessionViolations: string[] = [];
    for (const file of serverFiles) {
      const content = fs.readFileSync(file, "utf8");
      if (/^\s*["']use client["']/.test(content)) continue;
      if (/auth\.getSession\(/.test(content)) {
        getSessionViolations.push(path.relative(rootDir, file));
      }
    }
    expect(getSessionViolations).toEqual([]);
  });

  it("enables Row Level Security (RLS) on every table created in SQL migrations", () => {
    const migrationsDir = path.join(rootDir, "supabase", "migrations");
    const sqlFiles = walkFiles(migrationsDir, (f) => f.endsWith(".sql")).sort();
    const combinedSql = sqlFiles
      .map((f) => fs.readFileSync(f, "utf8"))
      .join("\n");

    const createdTables = new Set<string>();
    for (const match of combinedSql.matchAll(
      /create\s+table\s+if\s+not\s+exists\s+(public\.[a-z0-9_]+)/gi
    )) {
      createdTables.add(match[1].toLowerCase());
    }

    expect(createdTables.size).toBeGreaterThan(10);

    for (const tableName of createdTables) {
      const rlsRegex = new RegExp(
        `alter\\s+table\\s+(?:if\\s+exists\\s+)?${tableName.replace(".", "\\.")}\\s+enable\\s+row\\s+level\\s+security`,
        "i"
      );
      expect(
        rlsRegex.test(combinedSql),
        `Missing ENABLE ROW LEVEL SECURITY for ${tableName}`
      ).toBe(true);
    }
  });
});

describe("2. Authorization Matrix & Privilege Escalation Prevention", () => {
  const sampleUuid = "550e8400-e29b-41d4-a716-446655440555";

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated (401) and ATTENDANT (403) requests on ADMIN-exclusive endpoints", async () => {
    for (const status of [401, 403] as const) {
      mockRequireAdminApi.mockResolvedValue({
        ok: false,
        response: NextResponse.json(
          { error: status === 401 ? "Não autenticado" : "Proibido" },
          { status }
        ),
      });

      const dashRes = await getDashboardRoute(
        new Request("http://localhost:3000/api/admin/dashboard?period=today")
      );
      expect(dashRes.status).toBe(status);

      const settingsRes = await putSettingsRoute(
        new Request("http://localhost:3000/api/admin/settings", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        })
      );
      expect(settingsRes.status).toBe(status);

      const uploadRes = await uploadImageRoute(
        new Request("http://localhost:3000/api/admin/upload", {
          method: "POST",
        })
      );
      expect(uploadRes.status).toBe(status);

      const courierLocRes = await getCourierLocationRoute(
        new Request(
          `http://localhost:3000/api/admin/couriers/${sampleUuid}/location`
        ),
        { params: Promise.resolve({ id: sampleUuid }) }
      );
      expect(courierLocRes.status).toBe(status);

      const sim99Res = await simulate99FoodRoute();
      expect(sim99Res.status).toBe(status);
    }
  });
});

describe("3. Input Validation, Injection Defense & Stored XSS Prevention", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("neutralizes PostgREST filter operators, SQL LIKE wildcards, and HTML XSS payloads", () => {
    expect(
      sanitizePostgrestSearchTerm("ana,id.eq.1,phone.ilike.*(%)'; DROP TABLE--")
    ).toBe("ana id eq 1 phone ilike DROP TABLE--");

    expect(escapeLikePattern("100%_off\\")).toBe("100\\%\\_off\\\\");

    expect(
      escapeHtml(`<script>alert("xss")</script>'&`)
    ).toBe("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;&#39;&amp;");

    expect(isSafeUuid("550e8400-e29b-41d4-a716-446655440000")).toBe(true);
    expect(isSafeUuid("1'; DROP TABLE orders;--")).toBe(false);
  });

  it("blocks SVG upload (image/svg+xml) to prevent Stored XSS", async () => {
    mockRequireAdminApi.mockResolvedValue({
      ok: true,
      user: { id: "admin-1" },
      profile: { role: "ADMIN", active: true },
    });

    const formData = new FormData();
    const svgBlob = new Blob(["<svg onload=alert(1)></svg>"], {
      type: "image/svg+xml",
    });
    formData.append("file", svgBlob, "evil.svg");

    const res = await uploadImageRoute(
      new Request("http://localhost:3000/api/admin/upload", {
        method: "POST",
        body: formData,
      })
    );

    expect(res.status).toBe(400);
  });

  it("rejects malformed non-UUID IDs on admin order mutation routes with 400", async () => {
    mockRequireStaffApi.mockResolvedValue({
      ok: true,
      user: { id: "admin-1" },
      profile: { role: "ADMIN", active: true },
    });

    const patchRes = await patchAdminOrderRoute(
      new Request("http://localhost:3000/api/admin/orders/not-a-uuid", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "PREPARING" }),
      }),
      { params: Promise.resolve({ id: "not-a-uuid" }) }
    );
    expect(patchRes.status).toBe(400);

    const itemsRes = await appendOrderItemsRoute(
      new Request("http://localhost:3000/api/admin/orders/not-a-uuid/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: [] }),
      }),
      { params: Promise.resolve({ id: "not-a-uuid" }) }
    );
    expect(itemsRes.status).toBe(400);

    const payRes = await settleOrderPaymentRoute(
      new Request("http://localhost:3000/api/admin/orders/not-a-uuid/payment", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentMethod: "PIX" }),
      }),
      { params: Promise.resolve({ id: "not-a-uuid" }) }
    );
    expect(payRes.status).toBe(400);
  });

  it("rejects invalid quantities (<=0, float, >99) and injection characters in couponCode", async () => {
    const repo = createMockOrderRepository();
    const nowOpen = new Date("2026-11-25T23:00:00.000Z");

    for (const badQty of [0, -2, 1.5, 100]) {
      const res = await createOrderServerSide(
        {
          customerName: "Cliente Teste",
          customerPhone: "82999112233",
          deliveryType: "PICKUP",
          paymentMethod: "PIX",
          items: [
            {
              productId: "prod-smash-classico",
              quantity: badQty,
              selectedAddonItemIds: ["add-smash-ponto", "add-pao-brioche"],
            },
          ],
        },
        repo,
        nowOpen
      );
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.status).toBe(400);
    }

    const badCouponRes = await createOrderServerSide(
      {
        customerName: "Cliente Teste",
        customerPhone: "82999112233",
        deliveryType: "PICKUP",
        paymentMethod: "PIX",
        couponCode: "DELIS%';DROP--",
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 1,
            selectedAddonItemIds: ["add-smash-ponto", "add-pao-brioche"],
          },
        ],
      },
      repo,
      nowOpen
    );
    expect(badCouponRes.ok).toBe(false);
    if (!badCouponRes.ok) expect(badCouponRes.status).toBe(400);
  });
});

describe("4. Financial Integrity (Anti-Price-Tampering), Anti-IDOR & Idempotency", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("recalculates prices strictly on server even when client tampers unitPrice, subtotal, deliveryFee, and total", async () => {
    const repo = createMockOrderRepository();
    const nowOpen = new Date("2026-11-25T23:00:00.000Z");

    const res = await createOrderServerSide(
      {
        customerName: "Cliente Auditor",
        customerPhone: "82999112233",
        deliveryType: "DELIVERY",
        neighborhoodId: "nb-ponta-verde",
        address: { street: "Rua Teste", number: "100" },
        paymentMethod: "PIX",
        subtotal: 0.01,
        deliveryFee: 0,
        discountAmount: 999,
        total: 0.01,
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 1,
            unitPrice: 0.01,
            selectedAddonItemIds: ["add-smash-ponto", "add-pao-brioche"],
          },
        ],
      },
      repo,
      nowOpen
    );

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // 29.90 product + 5.00 Ponta Verde delivery = 34.90
    expect(res.data.subtotal).toBe(29.9);
    expect(res.data.deliveryFee).toBe(5);
    expect(res.data.total).toBe(34.9);
  });

  it("strips PII from public tracking payload and blocks IDOR courier location updates", async () => {
    const sanitized = sanitizeOrderTrackingPayload({
      order: {
        display_number: 500,
        status: "PREPARING",
        delivery_type: "DELIVERY",
        subtotal: 30,
        delivery_fee: 5,
        discount_amount: 0,
        total: 35,
        payment_method: "PIX",
        created_at: "2026-12-15T12:00:00.000Z",
        delivered_at: null,
      },
      items: [
        {
          product_name: "Burger",
          quantity: 1,
          unit_price: 30,
          addons_json: [],
        },
      ],
      store: {
        name: "Delis",
        logo_url: "/logo.png",
        whatsapp: "82999887766",
        theme_json: {
          primary_color: "#ecb90b",
          secondary_color: "#1f2937",
          background_color: "#f4f5f7",
          text_color: "#1f2937",
          header_style: "light",
          layout_mode: "list",
          show_featured: true,
          show_promo_banners: true,
          promo_banners: [],
        },
      },
      courierFullName: "João Motoboy",
      liveLocation: {
        lat: -9.66,
        lng: -35.73,
        updated_at: "2026-12-15T12:05:00.000Z",
      },
    });

    expect(sanitized.courier).toBeNull();
    expect(JSON.stringify(sanitized)).not.toContain("João");

    mockRequireCourierApi.mockResolvedValue({
      ok: true,
      user: { id: "courier-A" },
    });
    mockAdminFrom.mockImplementation((table: string) => {
      if (table === "orders") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: async () => ({
                  data: [{ id: "ord-owned-by-A", tracking_token: "tok-A" }],
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      return {};
    });

    const idorRes = await postCourierLocationRoute(
      new Request("http://localhost:3000/api/courier/location", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lat: -9.66,
          lng: -35.73,
          orderId: "ord-owned-by-B",
        }),
      })
    );
    expect(idorRes.status).toBe(403);
  });

  it("ensures cancel inventory restoration is idempotent across repeated executions", async () => {
    let stockQty = 10;
    const movements: InventoryMovement[] = [
      {
        id: "mov-sale-1",
        inventory_item_id: "inv-1",
        type: "SALE",
        quantity_delta: -2,
        order_id: "ord-cancel-1",
        order_item_id: "oi-1",
        reason: "Venda pedido",
        created_by: null,
        created_at: "2026-12-15T12:00:00.000Z",
      },
    ];

    const fakeRepo: InventoryServiceRepository = {
      getAllInventoryItems: async () => [],
      getInventoryItemById: async () => null,
      getProductRecipesByProductIds: async () => [],
      getAddonRecipesByAddonIds: async () => [],
      getAddonItemsByIds: async () => [],
      insertMovementIdempotent: async (input) => {
        const exists = movements.some(
          (m) =>
            m.inventory_item_id === input.inventory_item_id &&
            m.order_item_id === input.order_item_id &&
            m.type === input.type
        );
        if (exists) {
          return { inserted: false, movement: null };
        }
        const created: InventoryMovement = {
          id: `mov-${movements.length + 1}`,
          inventory_item_id: input.inventory_item_id,
          type: input.type,
          quantity_delta: input.quantity_delta,
          order_id: input.order_id,
          order_item_id: input.order_item_id,
          reason: input.reason,
          created_by: input.created_by,
          created_at: new Date().toISOString(),
        };
        movements.push(created);
        return { inserted: true, movement: created };
      },
      adjustInventoryItemQuantity: async (_id, delta) => {
        stockQty += delta;
      },
      getSaleMovementsByOrderId: async (orderId) =>
        movements.filter(
          (m) => m.order_id === orderId && m.type === "SALE"
        ),
      updateLinkedAddonsAvailability: async () => 0,
    };

    const first = await restoreInventoryForCanceledOrder(
      "ord-cancel-1",
      fakeRepo,
      "admin-1"
    );
    expect(first.restoredCount).toBe(1);
    expect(stockQty).toBe(12);

    // Duplicate cancel call -> must NOT restore twice
    const second = await restoreInventoryForCanceledOrder(
      "ord-cancel-1",
      fakeRepo,
      "admin-1"
    );
    expect(second.restoredCount).toBe(0);
    expect(stockQty).toBe(12);
  });
});
