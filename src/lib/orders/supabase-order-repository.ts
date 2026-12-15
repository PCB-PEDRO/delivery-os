import type { CustomerUpsertInput } from "@/lib/domain/customers";
import {
  applyLinkedProductAvailability,
  validateCartInventoryAvailability,
  type CartInventoryCheckItem,
  type OrderItemForInventory,
} from "@/lib/domain/inventory";
import { mockStoreSettings } from "@/lib/mock-data";
import { safeDeductInventoryForOrderItems } from "@/lib/orders/inventory-service";
import { getOpenCashRegisterStatusServer } from "@/lib/orders/supabase-cash-register-repository";
import { safeUpsertCustomerFromOrder } from "@/lib/orders/supabase-customer-repository";
import type { OrderRepository, PersistOrderInput } from "@/lib/orders/types";
import { createAdminClient } from "@/lib/supabase/admin";
import { escapeLikePattern } from "@/lib/utils/security";
import type {
  AddonGroup,
  AddonInventoryRecipe,
  AddonItem,
  Coupon,
  InventoryItem,
  Neighborhood,
  Product,
  ProductInventoryRecipe,
  ProductWithAddons,
  SelectedAddon,
  StoreSettings,
} from "@/types/database";

export function isMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error ? String(error.code) : "";
  const message = "message" in error ? String(error.message) : "";
  return (
    code === "PGRST205" ||
    code === "42P01" ||
    message.includes("Could not find the table") ||
    message.includes("does not exist")
  );
}

export class SupabaseOrderRepository implements OrderRepository {
  private get client() {
    return createAdminClient();
  }

  async getCashRegisterStatus() {
    return getOpenCashRegisterStatusServer();
  }

  async getStoreSettings(): Promise<StoreSettings | null> {
    const { data, error } = await this.client
      .from("store_settings")
      .select("*")
      .limit(1)
      .maybeSingle();

    if (error) throw error;
    if (!data) return null;

    return {
      ...mockStoreSettings,
      ...data,
      min_order_value: Number(data.min_order_value ?? 0),
      free_delivery_min_value:
        data.free_delivery_min_value !== null &&
        data.free_delivery_min_value !== undefined
          ? Number(data.free_delivery_min_value)
          : null,
      opening_hours_json: Array.isArray(data.opening_hours_json)
        ? data.opening_hours_json
        : mockStoreSettings.opening_hours_json,
      theme_json: {
        ...mockStoreSettings.theme_json,
        ...(data.theme_json ?? {}),
      },
      features_json: {
        ...mockStoreSettings.features_json,
        ...(data.features_json ?? {}),
      },
    };
  }

  async getProductsWithAddonsByIds(ids: string[]): Promise<ProductWithAddons[]> {
    if (ids.length === 0) return [];

    const { data: productsData, error: prodError } = await this.client
      .from("products")
      .select("*")
      .in("id", ids);

    if (prodError) throw prodError;
    const products = (productsData ?? []) as Product[];
    if (products.length === 0) return [];

    const { data: groupsData, error: grpError } = await this.client
      .from("addon_groups")
      .select("*")
      .in("product_id", ids)
      .order("sort_order", { ascending: true });

    if (grpError) throw grpError;
    const groups = (groupsData ?? []) as AddonGroup[];
    const groupIds = groups.map((g) => g.id);

    let items: AddonItem[] = [];
    if (groupIds.length > 0) {
      const { data: itemsData, error: itemError } = await this.client
        .from("addon_items")
        .select("*")
        .in("group_id", groupIds);
      if (itemError) throw itemError;
      items = (itemsData ?? []).map((item) => ({
        ...item,
        price: Number(item.price),
        linked_product_id: item.linked_product_id
          ? String(item.linked_product_id)
          : null,
      }));

      const linkedIds = Array.from(
        new Set(
          items
            .map((it) => it.linked_product_id)
            .filter((lid): lid is string => Boolean(lid))
        )
      );
      if (linkedIds.length > 0) {
        const { data: linkedProds } = await this.client
          .from("products")
          .select("id, available")
          .in("id", linkedIds);
        if (linkedProds) {
          const availMap = new Map(
            linkedProds.map((lp) => [String(lp.id), Boolean(lp.available)])
          );
          items = applyLinkedProductAvailability(items, availMap);
        }
      }
    }

    return products.map((product) => ({
      ...product,
      base_price: Number(product.base_price),
      addon_groups: groups
        .filter((g) => g.product_id === product.id)
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((g) => ({
          ...g,
          min_select: Number(g.min_select),
          max_select: Number(g.max_select),
          sort_order: Number(g.sort_order),
          items: items.filter((item) => item.group_id === g.id),
        })),
    }));
  }

  async getNeighborhoodById(id: string): Promise<Neighborhood | null> {
    const { data, error } = await this.client
      .from("neighborhoods")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (error) throw error;
    if (!data) return null;

    return {
      ...data,
      delivery_fee: Number(data.delivery_fee),
      courier_fee: Number(data.courier_fee),
      estimated_minutes: Number(data.estimated_minutes),
    };
  }

  async getCouponByCode(code: string): Promise<Coupon | null> {
    const normalized = escapeLikePattern(code.trim().toUpperCase());
    const { data, error } = await this.client
      .from("coupons")
      .select("*")
      .ilike("code", normalized)
      .limit(1)
      .maybeSingle();

    if (error) throw error;
    if (!data) return null;

    return {
      ...data,
      discount_value: Number(data.discount_value),
      min_order_value: Number(data.min_order_value),
      max_uses:
        data.max_uses !== null && data.max_uses !== undefined
          ? Number(data.max_uses)
          : null,
      current_uses: Number(data.current_uses ?? 0),
    };
  }

  async insertOrder(input: PersistOrderInput): Promise<{
    orderId: string;
    displayNumber: number;
    trackingToken?: string;
    insertedItems: OrderItemForInventory[];
  }> {
    const insertPayload: Record<string, unknown> = {
      origin: "OWN_MENU",
      status: "PENDING",
      customer_name: input.customer_name,
      customer_phone: input.customer_phone,
      delivery_type: input.delivery_type,
      address_json: input.address_json,
      neighborhood_id: input.neighborhood_id,
      coupon_code: input.coupon_code,
      discount_amount: input.discount_amount,
      subtotal: input.subtotal,
      delivery_fee: input.delivery_fee,
      total: input.total,
      payment_method: input.payment_method,
      change_for: input.change_for,
      courier_fee: input.courier_fee,
    };

    if (input.cash_register_id) {
      insertPayload.cash_register_id = input.cash_register_id;
    }

    const initialOrderRes = await this.client
      .from("orders")
      .insert(insertPayload)
      .select("id, display_number, tracking_token")
      .single();

    let orderData: {
      id: string;
      display_number: number;
      tracking_token?: string | null;
    } | null = initialOrderRes.data;
    let orderError = initialOrderRes.error;

    if (orderError && orderError.code === "42703") {
      // Fallback before migration 0011 adds orders.tracking_token
      const legacyOrderRes = await this.client
        .from("orders")
        .insert(insertPayload)
        .select("id, display_number")
        .single();
      orderData = legacyOrderRes.data;
      orderError = legacyOrderRes.error;
    }

    if (orderError || !orderData) {
      throw orderError ?? new Error("Erro ao criar pedido no banco.");
    }

    const withProductIdRows = input.items.map((item) => ({
      order_id: orderData.id,
      product_id: item.product_id ?? null,
      product_name: item.product_name,
      quantity: item.quantity,
      unit_price: item.unit_price,
      addons_json: item.addons_json,
      notes: item.notes,
    }));

    let itemsRes = await this.client
      .from("order_items")
      .insert(withProductIdRows)
      .select("id, product_name, quantity, addons_json");

    if (itemsRes.error && itemsRes.error.code === "42703") {
      // Fallback before migration 0009 adds order_items.product_id
      const legacyRows = input.items.map((item) => ({
        order_id: orderData.id,
        product_name: item.product_name,
        quantity: item.quantity,
        unit_price: item.unit_price,
        addons_json: item.addons_json,
        notes: item.notes,
      }));
      itemsRes = await this.client
        .from("order_items")
        .insert(legacyRows)
        .select("id, product_name, quantity, addons_json");
    }

    if (itemsRes.error) {
      await this.client.from("orders").delete().eq("id", orderData.id);
      throw itemsRes.error;
    }

    const insertedItems: OrderItemForInventory[] = (itemsRes.data ?? []).map(
      (row, idx) => ({
        id: String(row.id),
        product_id: input.items[idx]?.product_id ?? null,
        product_name: String(row.product_name),
        quantity: Number(row.quantity),
        addons_json: Array.isArray(row.addons_json)
          ? (row.addons_json as SelectedAddon[])
          : [],
      })
    );

    const rawTrackingToken =
      "tracking_token" in orderData && typeof orderData.tracking_token === "string"
        ? orderData.tracking_token
        : crypto.randomUUID();

    return {
      orderId: String(orderData.id),
      displayNumber: Number(orderData.display_number),
      trackingToken: rawTrackingToken,
      insertedItems,
    };
  }

  async deductInventory(input: {
    orderId: string;
    items: OrderItemForInventory[];
  }): Promise<void> {
    await safeDeductInventoryForOrderItems(input);
  }

  async validateCartInventory(
    cartItems: CartInventoryCheckItem[]
  ): Promise<{ ok: boolean; message?: string }> {
    if (cartItems.length === 0) return { ok: true };

    const [prodRes, addonRes, prodRecRes, addonRecRes, invRes] =
      await Promise.all([
        this.client.from("products").select("id, name, available"),
        this.client
          .from("addon_items")
          .select("id, name, available, linked_product_id"),
        this.client
          .from("product_inventory_recipes")
          .select("product_id, inventory_item_id, quantity_consumed"),
        this.client
          .from("addon_inventory_recipes")
          .select("addon_item_id, inventory_item_id, quantity_consumed"),
        this.client.from("inventory_items").select("*"),
      ]);

    const firstError =
      prodRes.error ??
      addonRes.error ??
      prodRecRes.error ??
      addonRecRes.error ??
      invRes.error;

    if (firstError) {
      if (isMissingTableError(firstError)) {
        return { ok: true };
      }
      throw firstError;
    }

    const result = validateCartInventoryAvailability({
      cartItems,
      products: (prodRes.data ?? []) as Pick<
        Product,
        "id" | "name" | "available"
      >[],
      addonItems: (addonRes.data ?? []).map((a) => ({
        ...(a as Pick<
          AddonItem,
          "id" | "name" | "available" | "linked_product_id"
        >),
        linked_product_id: a.linked_product_id
          ? String(a.linked_product_id)
          : null,
      })),
      productRecipes: (prodRecRes.data ?? []).map((r) => ({
        ...(r as ProductInventoryRecipe),
        quantity_consumed: Number(r.quantity_consumed),
      })),
      addonRecipes: (addonRecRes.data ?? []).map((r) => ({
        ...(r as AddonInventoryRecipe),
        quantity_consumed: Number(r.quantity_consumed),
      })),
      inventoryItems: (invRes.data ?? []).map((inv) => ({
        id: String(inv.id),
        name: String(inv.name),
        unit_type: inv.unit_type as InventoryItem["unit_type"],
        current_quantity: Number(inv.current_quantity ?? 0),
        portion_weight_grams:
          inv.portion_weight_grams !== null &&
          inv.portion_weight_grams !== undefined
            ? Number(inv.portion_weight_grams)
            : null,
        active: Boolean(inv.active),
      })),
    });

    return {
      ok: result.ok,
      message: result.message ?? undefined,
    };
  }

  async incrementCouponUses(couponId: string): Promise<void> {
    const { data } = await this.client
      .from("coupons")
      .select("current_uses")
      .eq("id", couponId)
      .maybeSingle();

    const nextUses = Number(data?.current_uses ?? 0) + 1;
    await this.client
      .from("coupons")
      .update({ current_uses: nextUses })
      .eq("id", couponId);
  }

  async upsertCustomer(input: CustomerUpsertInput): Promise<void> {
    await safeUpsertCustomerFromOrder(input);
  }
}
