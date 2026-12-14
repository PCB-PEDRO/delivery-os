import { describe, expect, it } from "vitest";
import { checkAdminAccess, isAdminProfile } from "@/lib/auth/admin-guard";
import {
  addonGroupSchema,
  couponSchema,
  neighborhoodSchema,
  productSchema,
  storeSettingsUpdateSchema,
} from "@/lib/domain/admin-schemas";
import {
  canTransitionOrderStatus,
  getAllowedNextStatuses,
  getMaceioTodayRange,
  getNextPrimaryStatus,
  isOrderOpenForItemAppend,
} from "@/lib/domain/order-status";
import { mockStoreSettings } from "@/lib/mock-data";

describe("order status state machine", () => {
  it("allows valid forward and cancel transitions for DELIVERY", () => {
    expect(canTransitionOrderStatus("PENDING", "PREPARING", "DELIVERY")).toBe(true);
    expect(canTransitionOrderStatus("PREPARING", "DISPATCHED", "DELIVERY")).toBe(true);
    expect(canTransitionOrderStatus("DISPATCHED", "CONCLUDED", "DELIVERY")).toBe(true);
    expect(canTransitionOrderStatus("PENDING", "CANCELLED", "DELIVERY")).toBe(true);
    expect(getNextPrimaryStatus("PREPARING", "DELIVERY")).toBe("DISPATCHED");
  });

  it("allows PREPARING -> CONCLUDED directly for PICKUP and COUNTER, plus legacy READY -> CONCLUDED", () => {
    expect(getAllowedNextStatuses("PREPARING", "PICKUP")).toEqual([
      "CONCLUDED",
      "READY",
      "CANCELLED",
    ]);
    expect(getNextPrimaryStatus("PREPARING", "PICKUP")).toBe("CONCLUDED");
    expect(getNextPrimaryStatus("PREPARING", "COUNTER")).toBe("CONCLUDED");
    expect(getNextPrimaryStatus("READY", "COUNTER")).toBe("CONCLUDED");
    expect(getNextPrimaryStatus("PREPARING", "DELIVERY")).toBe("DISPATCHED");
    expect(canTransitionOrderStatus("PREPARING", "CONCLUDED", "COUNTER")).toBe(
      true
    );
    expect(canTransitionOrderStatus("READY", "CONCLUDED", "COUNTER")).toBe(
      true
    );

    expect(
      isOrderOpenForItemAppend({ status: "READY", payment_status: "PAID" })
    ).toBe(true);
    expect(
      isOrderOpenForItemAppend({
        status: "CONCLUDED",
        payment_status: "PAY_LATER",
      })
    ).toBe(true);
    expect(
      isOrderOpenForItemAppend({ status: "CONCLUDED", payment_status: "PAID" })
    ).toBe(false);
    expect(
      isOrderOpenForItemAppend({
        status: "CANCELLED",
        payment_status: "PAY_LATER",
      })
    ).toBe(false);
  });

  it("blocks invalid backward or terminal transitions", () => {
    expect(canTransitionOrderStatus("CONCLUDED", "PREPARING", "DELIVERY")).toBe(false);
    expect(canTransitionOrderStatus("CANCELLED", "PENDING", "DELIVERY")).toBe(false);
    expect(canTransitionOrderStatus("PENDING", "DISPATCHED", "DELIVERY")).toBe(false);
    expect(canTransitionOrderStatus("DISPATCHED", "PREPARING", "DELIVERY")).toBe(false);
  });

  it("computes America/Maceio day boundaries accurately", () => {
    // 2026-11-26 22:30 Maceio (UTC-3) = 2026-11-27 01:30 UTC
    const date = new Date("2026-11-27T01:30:00.000Z");
    const range = getMaceioTodayRange(date);
    expect(range.dateLabel).toBe("26/11/2026");
    expect(range.startIso).toBe("2026-11-26T03:00:00.000Z");
    expect(range.endIso).toBe("2026-11-27T02:59:59.999Z");
  });
});

describe("admin Zod validation schemas", () => {
  it("validates storeSettingsUpdateSchema and rejects invalid hex colors", () => {
    const valid = storeSettingsUpdateSchema.safeParse({
      name: mockStoreSettings.name,
      description: mockStoreSettings.description,
      logo_url: mockStoreSettings.logo_url,
      banner_url: mockStoreSettings.banner_url,
      favicon_url: mockStoreSettings.favicon_url,
      whatsapp: mockStoreSettings.whatsapp,
      instagram_url: mockStoreSettings.instagram_url,
      address_text: mockStoreSettings.address_text,
      is_open: true,
      manual_override: "AUTO",
      opening_hours_json: mockStoreSettings.opening_hours_json,
      min_order_value: 25,
      free_delivery_min_value: 80,
      auto_accept_ifood: true,
      theme_json: mockStoreSettings.theme_json,
      features_json: mockStoreSettings.features_json,
    });
    expect(valid.success).toBe(true);

    const badColor = storeSettingsUpdateSchema.safeParse({
      name: mockStoreSettings.name,
      whatsapp: mockStoreSettings.whatsapp,
      is_open: true,
      manual_override: "AUTO",
      opening_hours_json: mockStoreSettings.opening_hours_json,
      min_order_value: 25,
      free_delivery_min_value: null,
      auto_accept_ifood: false,
      theme_json: {
        ...mockStoreSettings.theme_json,
        primary_color: "yellow",
      },
      features_json: mockStoreSettings.features_json,
    });
    expect(badColor.success).toBe(false);
  });

  it("validates couponSchema (uppercase transform and <= 100% check)", () => {
    const valid = couponSchema.safeParse({
      code: " delis20 ",
      discount_type: "PERCENTAGE",
      discount_value: 20,
      min_order_value: 30,
      active: true,
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.code).toBe("DELIS20");
    }

    const over100 = couponSchema.safeParse({
      code: "MEGA200",
      discount_type: "PERCENTAGE",
      discount_value: 150,
      min_order_value: 0,
      active: true,
    });
    expect(over100.success).toBe(false);
  });

  it("validates productSchema, addonGroupSchema (max >= min), and neighborhoodSchema", () => {
    const validProduct = productSchema.safeParse({
      category_id: "00000000-0000-4000-8000-000000000201",
      name: "Burger Teste",
      base_price: 29.9,
      available: true,
    });
    expect(validProduct.success).toBe(true);

    const invalidAddonGroup = addonGroupSchema.safeParse({
      product_id: "00000000-0000-4000-8000-000000000301",
      name: "Ponto",
      min_select: 3,
      max_select: 1,
      sort_order: 1,
    });
    expect(invalidAddonGroup.success).toBe(false);

    const invalidNeighborhood = neighborhoodSchema.safeParse({
      name: "Centro",
      delivery_fee: -5,
      courier_fee: 4,
      estimated_minutes: 30,
      active: true,
    });
    expect(invalidNeighborhood.success).toBe(false);
  });
});

describe("admin authorization guards", () => {
  it("blocks unauthenticated users, couriers, and inactive admins", () => {
    expect(checkAdminAccess(null, null)).toEqual({
      allowed: false,
      reason: "UNAUTHENTICATED",
    });

    expect(
      checkAdminAccess("user-1", { role: "COURIER", active: true })
    ).toEqual({
      allowed: false,
      reason: "FORBIDDEN",
    });

    expect(
      checkAdminAccess("user-2", { role: "ADMIN", active: false })
    ).toEqual({
      allowed: false,
      reason: "FORBIDDEN",
    });

    expect(isAdminProfile(null)).toBe(false);
  });

  it("allows active ADMIN profiles", () => {
    expect(
      checkAdminAccess("admin-1", { role: "ADMIN", active: true })
    ).toEqual({
      allowed: true,
      reason: "OK",
    });
  });
});
