import {
  getProductsWithAddons,
  mockCoupons,
  mockNeighborhoods,
  mockStoreSettings,
} from "@/lib/mock-data";
import type { OrderRepository, PersistOrderInput } from "@/lib/orders/types";
import type {
  Coupon,
  Neighborhood,
  ProductWithAddons,
  StoreSettings,
} from "@/types/database";

let mockDisplayCounter = 1000;

export function createMockOrderRepository(overrides?: {
  settings?: StoreSettings;
  coupons?: Coupon[];
  neighborhoods?: Neighborhood[];
  products?: ProductWithAddons[];
  openCashRegisterId?: string | null;
  cashRegisterEnforced?: boolean;
}): OrderRepository & {
  insertedOrders: Array<{
    orderId: string;
    displayNumber: number;
    input: PersistOrderInput;
  }>;
} {
  const settings = overrides?.settings ?? mockStoreSettings;
  const openCashRegisterId =
    overrides && "openCashRegisterId" in overrides
      ? (overrides.openCashRegisterId ?? null)
      : "mock-cash-open";
  const cashRegisterEnforced = overrides?.cashRegisterEnforced ?? true;
  const coupons = (overrides?.coupons ?? mockCoupons).map((c) => ({ ...c }));
  const neighborhoods = overrides?.neighborhoods ?? mockNeighborhoods;
  const products = overrides?.products ?? getProductsWithAddons();
  const insertedOrders: Array<{
    orderId: string;
    displayNumber: number;
    input: PersistOrderInput;
  }> = [];

  return {
    insertedOrders,

    async getStoreSettings() {
      return settings;
    },

    async getCashRegisterStatus() {
      return {
        enforced: cashRegisterEnforced,
        openCashRegisterId,
      };
    },

    async getProductsWithAddonsByIds(ids: string[]) {
      return products.filter((p) => ids.includes(p.id));
    },

    async getNeighborhoodById(id: string) {
      return neighborhoods.find((n) => n.id === id) ?? null;
    },

    async getCouponByCode(code: string) {
      const normalized = code.trim().toUpperCase();
      return (
        coupons.find((c) => c.code.trim().toUpperCase() === normalized) ?? null
      );
    },

    async insertOrder(input: PersistOrderInput) {
      mockDisplayCounter += 1;
      const orderId = `mock-order-${mockDisplayCounter}`;
      const displayNumber = mockDisplayCounter;
      insertedOrders.push({ orderId, displayNumber, input });
      return { orderId, displayNumber };
    },

    async incrementCouponUses(couponId: string) {
      const found = coupons.find((c) => c.id === couponId);
      if (found) {
        found.current_uses += 1;
      }
    },
  };
}
