import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextResponse } from "next/server";
import {
  filterCustomersInMemory,
  formatPhoneDisplay,
  normalizePhone,
  upsertCustomerFromOrder,
  type CustomerInsertRecord,
  type CustomerRepository,
  type CustomerUpdatePatch,
} from "@/lib/domain/customers";
import { mockStoreSettings } from "@/lib/mock-data";
import { createOrderServerSide } from "@/lib/orders/create-order";
import { createMockOrderRepository } from "@/lib/orders/mock-order-repository";
import {
  createPosOrderServerSide,
  type PosOrderRepository,
} from "@/lib/orders/pos-order";
import type { Customer, Neighborhood, ProductWithAddons } from "@/types/database";
import { mockAddonGroups, mockAddonItems, mockNeighborhoods, mockProducts } from "@/lib/mock-data";

const mockRequireAdminApi = vi.fn();
const mockRepoSearch = vi.fn();

vi.mock("@/lib/auth/server-admin", () => ({
  requireAdminApi: () => mockRequireAdminApi(),
  requireStaffApi: () => mockRequireAdminApi(),
}));

vi.mock("@/lib/orders/supabase-customer-repository", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("@/lib/orders/supabase-customer-repository")
    >();
  return {
    ...actual,
    SupabaseCustomerRepository: vi.fn().mockImplementation(() => ({
      search: (...args: unknown[]) => mockRepoSearch(...args),
    })),
  };
});

import { GET as getCustomersRoute } from "@/app/api/admin/customers/route";

function createInMemoryCustomerRepository(
  seed: Customer[] = []
): CustomerRepository & { rows: Customer[] } {
  const rows: Customer[] = [...seed];
  let seq = 10;

  return {
    rows,
    async findByPhone(normalizedPhone: string) {
      return rows.find((c) => c.phone === normalizedPhone) ?? null;
    },
    async insertCustomer(record: CustomerInsertRecord) {
      seq += 1;
      const nowIso = record.last_order_at;
      const created: Customer = {
        id: `cust-${seq}`,
        phone: record.phone,
        full_name: record.full_name,
        neighborhood_id: record.neighborhood_id,
        street: record.street,
        address_number: record.address_number,
        complement: record.complement,
        reference: record.reference,
        notes: record.notes,
        orders_count: record.orders_count,
        last_order_at: nowIso,
        created_at: nowIso,
        updated_at: nowIso,
      };
      rows.push(created);
      return created;
    },
    async updateCustomer(id: string, patch: CustomerUpdatePatch) {
      const idx = rows.findIndex((c) => c.id === id);
      if (idx < 0) throw new Error("Not found");
      const updated: Customer = {
        ...rows[idx],
        ...patch,
      };
      rows[idx] = updated;
      return updated;
    },
    async search(query: string, limit = 8) {
      return filterCustomersInMemory(rows, query, limit);
    },
  };
}

describe("customers domain helpers", () => {
  it("normalizes and formats Brazilian phone numbers", () => {
    expect(normalizePhone("(82) 99911-2233")).toBe("82999112233");
    expect(normalizePhone(" +55 82 9 8877-6655 ")).toBe("5582988776655");
    expect(formatPhoneDisplay("82999112233")).toBe("(82) 99911-2233");
    expect(formatPhoneDisplay("8233112233")).toBe("(82) 3311-2233");
  });

  it("filters customers by phone or name, sorted by last_order_at desc, up to limit", () => {
    const base: Customer[] = Array.from({ length: 10 }, (_, idx) => ({
      id: `c-${idx}`,
      phone: `8299900000${idx}`,
      full_name: `Maria Cliente ${idx}`,
      neighborhood_id: null,
      street: "Rua Teste",
      address_number: String(idx + 1),
      complement: null,
      reference: null,
      notes: null,
      orders_count: idx + 1,
      last_order_at: new Date(Date.UTC(2026, 10, idx + 1)).toISOString(),
      created_at: new Date(Date.UTC(2026, 10, 1)).toISOString(),
      updated_at: new Date(Date.UTC(2026, 10, idx + 1)).toISOString(),
    }));

    const byName = filterCustomersInMemory(base, "maria", 8);
    expect(byName).toHaveLength(8);
    expect(byName[0].id).toBe("c-9");

    const byPhone = filterCustomersInMemory(base, "9900-0003", 8);
    expect(byPhone).toHaveLength(1);
    expect(byPhone[0].full_name).toBe("Maria Cliente 3");
  });

  it("upserts idempotently by phone, updates address when provided, preserves address on counter orders, and increments orders_count", async () => {
    const repo = createInMemoryCustomerRepository();

    // Short/empty phone is ignored cleanly
    const ignored = await upsertCustomerFromOrder(
      { phone: "1234", fullName: "Curto" },
      repo
    );
    expect(ignored).toBeNull();
    expect(repo.rows).toHaveLength(0);

    // 1st order (Delivery) -> creates customer
    const first = await upsertCustomerFromOrder(
      {
        phone: "(82) 99911-2233",
        fullName: "João Pereira",
        neighborhoodId: "nb-ponta-verde",
        street: "Rua Mário de Gusmão",
        addressNumber: "100",
        complement: "Apto 202",
        reference: "Próx. praça",
        orderDate: new Date("2026-11-20T20:00:00.000Z"),
      },
      repo
    );

    expect(first).not.toBeNull();
    expect(first?.phone).toBe("82999112233");
    expect(first?.orders_count).toBe(1);
    expect(first?.street).toBe("Rua Mário de Gusmão");

    // 2nd order (new address) -> updates address & increments orders_count
    const second = await upsertCustomerFromOrder(
      {
        phone: "82 999112233",
        fullName: "João Pereira Silva",
        neighborhoodId: "nb-jatiuca",
        street: "Av. Júlio Marques Luz",
        addressNumber: "450",
        orderDate: new Date("2026-11-22T20:00:00.000Z"),
      },
      repo
    );

    expect(second?.orders_count).toBe(2);
    expect(second?.full_name).toBe("João Pereira Silva");
    expect(second?.neighborhood_id).toBe("nb-jatiuca");
    expect(second?.street).toBe("Av. Júlio Marques Luz");
    expect(repo.rows).toHaveLength(1);

    // 3rd order (Balcão without address or with generic name "Balcão") -> preserves previous name & address
    const third = await upsertCustomerFromOrder(
      {
        phone: "82999112233",
        fullName: "Balcão",
        orderDate: new Date("2026-11-26T21:00:00.000Z"),
      },
      repo
    );

    expect(third?.orders_count).toBe(3);
    expect(third?.full_name).toBe("João Pereira Silva");
    expect(third?.street).toBe("Av. Júlio Marques Luz");
    expect(third?.neighborhood_id).toBe("nb-jatiuca");

    // 4th order (Mesa generic label) -> also preserves previous name & address
    const fourth = await upsertCustomerFromOrder(
      {
        phone: "82999112233",
        fullName: "Mesa",
        orderDate: new Date("2026-11-26T22:00:00.000Z"),
      },
      repo
    );

    expect(fourth?.orders_count).toBe(4);
    expect(fourth?.full_name).toBe("João Pereira Silva");
    expect(fourth?.street).toBe("Av. Júlio Marques Luz");
    expect(fourth?.neighborhood_id).toBe("nb-jatiuca");
  });
});

describe("GET /api/admin/customers security and search", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks unauthenticated/non-admin callers via requireAdminApi", async () => {
    mockRequireAdminApi.mockResolvedValue({
      ok: false,
      response: NextResponse.json({ error: "Não autorizado." }, { status: 401 }),
    });

    const res = await getCustomersRoute(
      new Request("http://localhost:3000/api/admin/customers?q=82999")
    );
    expect(res.status).toBe(401);
    expect(mockRepoSearch).not.toHaveBeenCalled();
  });

  it("returns filtered customers for authorized admin callers", async () => {
    mockRequireAdminApi.mockResolvedValue({
      ok: true,
      userId: "admin-1",
    });
    mockRepoSearch.mockResolvedValue([
      {
        id: "cust-1",
        phone: "82999112233",
        full_name: "Ana Costa",
        orders_count: 4,
      },
    ]);

    const res = await getCustomersRoute(
      new Request("http://localhost:3000/api/admin/customers?q=82999")
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { customers: Customer[] };
    expect(body.customers).toHaveLength(1);
    expect(body.customers[0].full_name).toBe("Ana Costa");
    expect(mockRepoSearch).toHaveBeenCalledWith("82999", 8);
  });
});

describe("non-blocking customer upsert in order creation flows", () => {
  it("does not fail storefront order creation if customer upsert throws", async () => {
    const repo = createMockOrderRepository();
    repo.upsertCustomer = vi
      .fn()
      .mockRejectedValue(new Error("customers table missing"));

    const res = await createOrderServerSide(
      {
        customerName: "Cliente Teste",
        customerPhone: "(82) 99911-2233",
        deliveryType: "PICKUP",
        paymentMethod: "PIX",
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 1,
            selectedAddonItemIds: ["add-smash-ponto", "add-pao-brioche"],
          },
        ],
      },
      repo,
      new Date("2026-11-25T23:00:00.000Z")
    );

    expect(res.ok).toBe(true);
    expect(repo.upsertCustomer).toHaveBeenCalledTimes(1);
  });

  it("does not fail POS order creation if customer upsert throws", async () => {
    const posRepo: PosOrderRepository = {
      async getOpenCashRegisterId() {
        return "cash-open-1";
      },
      async getProductsWithAddonsByIds(
        ids: string[]
      ): Promise<ProductWithAddons[]> {
        return mockProducts
          .filter((p) => ids.includes(p.id))
          .map((product) => ({
            ...product,
            addon_groups: mockAddonGroups
              .filter((g) => g.product_id === product.id)
              .map((g) => ({
                ...g,
                items: mockAddonItems.filter((item) => item.group_id === g.id),
              })),
          }));
      },
      async getNeighborhoodById(id: string): Promise<Neighborhood | null> {
        return mockNeighborhoods.find((n) => n.id === id) ?? null;
      },
      async insertPosOrder() {
        return { orderId: "pos-1", displayNumber: 500 };
      },
      async getOrderPaymentSnapshot() {
        return null;
      },
      async markOrderPaid() {
        throw new Error("unused");
      },
      upsertCustomer: vi
        .fn()
        .mockRejectedValue(new Error("customers table missing")),
    };

    expect(mockStoreSettings.name).toBeTruthy();

    const res = await createPosOrderServerSide(
      {
        deliveryType: "COUNTER",
        customerName: "Marcos WhatsApp",
        customerPhone: "(82) 99988-7766",
        paymentMethod: "PIX",
        paymentStatus: "PAID",
        items: [
          {
            productId: "prod-smash-classico",
            quantity: 1,
            selectedAddonItemIds: ["add-smash-ponto", "add-pao-brioche"],
          },
        ],
      },
      posRepo,
      new Date("2026-11-26T21:00:00.000Z")
    );

    expect(res.ok).toBe(true);
    expect(posRepo.upsertCustomer).toHaveBeenCalledTimes(1);
  });
});
