import { cache } from "react";
import {
  applyLinkedProductAvailability,
  evaluateMenuStockAvailability,
} from "@/lib/domain/inventory";
import {
  getProductsWithAddons,
  mockCategories,
  mockCoupons,
  mockNeighborhoods,
  mockStoreSettings,
} from "@/lib/mock-data";
import { isMissingTableError } from "@/lib/orders/supabase-order-repository";
import { getOpenCashRegisterStatusServer } from "@/lib/orders/supabase-cash-register-repository";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasAdminSupabaseEnv, hasPublicSupabaseEnv } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import type {
  AddonGroup,
  AddonInventoryRecipe,
  AddonItem,
  Category,
  Coupon,
  InventoryItem,
  Neighborhood,
  Product,
  ProductInventoryRecipe,
  ProductWithAddons,
  StoreSettings,
} from "@/types/database";

export interface StorefrontDataResult {
  settings: StoreSettings;
  categories: Category[];
  products: ProductWithAddons[];
  neighborhoods: Neighborhood[];
  coupons: Coupon[];
  hasOpenCashRegister: boolean;
  dataSource: "supabase" | "mock";
  fallbackReason?: string;
}

function getMockFallback(reason: string): StorefrontDataResult {
  return {
    settings: mockStoreSettings,
    categories: mockCategories,
    products: getProductsWithAddons(),
    neighborhoods: mockNeighborhoods,
    coupons: mockCoupons,
    // Fail-closed if Supabase public env is configured (query failed); open only in local env-less dev mode
    hasOpenCashRegister: !hasPublicSupabaseEnv(),
    dataSource: "mock",
    fallbackReason: reason,
  };
}

export const getStorefrontData = cache(
  async (): Promise<StorefrontDataResult> => {
    if (!hasPublicSupabaseEnv()) {
      return getMockFallback(
        "Variáveis do Supabase não configuradas (.env.local). Exibindo dados mockados."
      );
    }

    try {
      const supabase = await createClient();

      const [
        settingsRes,
        neighborhoodsRes,
        categoriesRes,
        productsRes,
        addonGroupsRes,
        addonItemsRes,
        couponsRes,
      ] = await Promise.all([
        supabase.from("store_settings").select("*").limit(1).maybeSingle(),
        supabase
          .from("neighborhoods")
          .select("*")
          .eq("active", true)
          .order("name", { ascending: true }),
        supabase
          .from("categories")
          .select("*")
          .eq("active", true)
          .order("sort_order", { ascending: true }),
        supabase.from("products").select("*").eq("available", true),
        supabase
          .from("addon_groups")
          .select("*")
          .order("sort_order", { ascending: true }),
        supabase.from("addon_items").select("*").eq("available", true),
        supabase.from("coupons").select("*").eq("active", true),
      ]);

      const firstError =
        settingsRes.error ??
        neighborhoodsRes.error ??
        categoriesRes.error ??
        productsRes.error ??
        addonGroupsRes.error ??
        addonItemsRes.error ??
        couponsRes.error;

      if (firstError) {
        return getMockFallback(
          `Falha ao consultar o Supabase (${firstError.message}). Exibindo dados mockados.`
        );
      }

      if (!settingsRes.data) {
        return getMockFallback(
          "Tabela store_settings ainda está vazia no Supabase (execute supabase/seed.sql). Exibindo dados mockados."
        );
      }

      const rawSettings = settingsRes.data;
      const settings: StoreSettings = {
        ...mockStoreSettings,
        ...rawSettings,
        min_order_value: Number(rawSettings.min_order_value ?? 0),
        free_delivery_min_value:
          rawSettings.free_delivery_min_value !== null &&
          rawSettings.free_delivery_min_value !== undefined
            ? Number(rawSettings.free_delivery_min_value)
            : null,
        opening_hours_json: Array.isArray(rawSettings.opening_hours_json)
          ? rawSettings.opening_hours_json
          : mockStoreSettings.opening_hours_json,
        theme_json: {
          ...mockStoreSettings.theme_json,
          ...(rawSettings.theme_json ?? {}),
        },
        features_json: {
          ...mockStoreSettings.features_json,
          ...(rawSettings.features_json ?? {}),
        },
      };

      const neighborhoods: Neighborhood[] = (neighborhoodsRes.data ?? []).map(
        (nb) => ({
          ...nb,
          delivery_fee: Number(nb.delivery_fee),
          courier_fee: Number(nb.courier_fee),
          estimated_minutes: Number(nb.estimated_minutes),
        })
      );

      const categories: Category[] = (categoriesRes.data ?? []).map((cat) => ({
        ...cat,
        sort_order: Number(cat.sort_order),
      }));

      const addonGroups: AddonGroup[] = (addonGroupsRes.data ?? []).map(
        (grp) => ({
          ...grp,
          min_select: Number(grp.min_select),
          max_select: Number(grp.max_select),
          sort_order: Number(grp.sort_order),
        })
      );

      const rawProducts = (productsRes.data ?? []) as Product[];
      const availableProductMap = new Map(
        rawProducts.map((p) => [p.id, Boolean(p.available)])
      );

      const rawAddonItems: AddonItem[] = (addonItemsRes.data ?? []).map(
        (item) => ({
          ...item,
          price: Number(item.price),
          linked_product_id: item.linked_product_id
            ? String(item.linked_product_id)
            : null,
        })
      );

      let visibleAddonItems: AddonItem[] = applyLinkedProductAvailability(
        rawAddonItems,
        availableProductMap
      ).filter(
        (item) =>
          item.available &&
          (!item.linked_product_id ||
            availableProductMap.get(item.linked_product_id) === true)
      );

      let visibleProductsBase: Product[] = rawProducts;

      if (hasAdminSupabaseEnv()) {
        try {
          const admin = createAdminClient();
          const [allProdsRes, invRes, prodRecRes, addonRecRes] =
            await Promise.all([
              admin.from("products").select("id, name, available"),
              admin.from("inventory_items").select("*"),
              admin
                .from("product_inventory_recipes")
                .select("product_id, inventory_item_id, quantity_consumed"),
              admin
                .from("addon_inventory_recipes")
                .select("addon_item_id, inventory_item_id, quantity_consumed"),
            ]);

          const missingStockTable =
            isMissingTableError(invRes.error) ||
            isMissingTableError(prodRecRes.error) ||
            isMissingTableError(addonRecRes.error);

          if (!missingStockTable && !invRes.error) {
            const evalProducts = (
              allProdsRes.error ? rawProducts : (allProdsRes.data ?? rawProducts)
            ) as Pick<Product, "id" | "name" | "available">[];

            const invItems = (invRes.data ?? []).map((inv) => ({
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
            }));

            const { productAvailability, addonAvailability } =
              evaluateMenuStockAvailability({
                products: evalProducts,
                addonGroups,
                addonItems: rawAddonItems,
                productRecipes: (prodRecRes.data ?? []).map((r) => ({
                  ...(r as ProductInventoryRecipe),
                  quantity_consumed: Number(r.quantity_consumed),
                })),
                addonRecipes: (addonRecRes.data ?? []).map((r) => ({
                  ...(r as AddonInventoryRecipe),
                  quantity_consumed: Number(r.quantity_consumed),
                })),
                inventoryItems: invItems,
              });

            visibleAddonItems = rawAddonItems.filter(
              (item) => addonAvailability.get(item.id)?.isVisibleToCustomer === true
            );

            visibleProductsBase = rawProducts.filter(
              (prod) =>
                productAvailability.get(prod.id)?.isVisibleToCustomer === true
            );
          }
        } catch (stockErr) {
          if (!isMissingTableError(stockErr)) {
            console.warn(
              "[getStorefrontData] Non-blocking stock filter fallback:",
              stockErr
            );
          }
        }
      }

      const products: ProductWithAddons[] = visibleProductsBase.map((prod) => {
        const groups = addonGroups
          .filter((g) => g.product_id === prod.id)
          .sort((a, b) => a.sort_order - b.sort_order)
          .map((g) => ({
            ...g,
            items: visibleAddonItems.filter((item) => item.group_id === g.id),
          }));

        return {
          ...prod,
          base_price: Number(prod.base_price),
          addon_groups: groups,
        };
      });

      const visibleCategoryIds = new Set(products.map((p) => p.category_id));
      const visibleCategories = categories.filter((cat) =>
        visibleCategoryIds.has(cat.id)
      );

      const coupons: Coupon[] = (couponsRes.data ?? []).map((coupon) => ({
        ...coupon,
        discount_value: Number(coupon.discount_value),
        min_order_value: Number(coupon.min_order_value),
        max_uses:
          coupon.max_uses !== null && coupon.max_uses !== undefined
            ? Number(coupon.max_uses)
            : null,
        current_uses: Number(coupon.current_uses ?? 0),
      }));

      const cashRegisterStatus = hasAdminSupabaseEnv()
        ? await getOpenCashRegisterStatusServer()
        : { isOpen: false, openCashRegisterId: null };

      // Strictly FAIL-CLOSED: store is open ONLY if an OPEN cash register is confirmed
      const hasOpenCashRegister = Boolean(
        cashRegisterStatus.isOpen && cashRegisterStatus.openCashRegisterId
      );

      return {
        settings,
        categories: visibleCategories,
        products,
        neighborhoods,
        coupons,
        hasOpenCashRegister,
        dataSource: "supabase",
      };
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : "Erro desconhecido";
      return getMockFallback(
        `Erro ao conectar no Supabase (${reason}). Exibindo dados mockados.`
      );
    }
  }
);
