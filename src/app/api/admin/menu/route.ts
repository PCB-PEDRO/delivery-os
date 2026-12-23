import { NextResponse } from "next/server";
import { requireStaffApi } from "@/lib/auth/server-admin";
import { normalizeAddonGroupPricingRule } from "@/lib/domain/addons";
import {
  applyLinkedProductAvailability,
  evaluateMenuStockAvailability,
} from "@/lib/domain/inventory";
import { normalizeStoreSettings } from "@/lib/domain/store-settings";
import { isMissingTableError } from "@/lib/orders/supabase-order-repository";
import { createAdminClient } from "@/lib/supabase/admin";
import { queryCanonicalStoreSettingsRow } from "@/lib/supabase/store-settings";
import type {
  AddonGroup,
  AddonInventoryRecipe,
  AddonItem,
  InventoryItem,
  Product,
  ProductInventoryRecipe,
} from "@/types/database";

async function safeQuerySettingsRow(admin: ReturnType<typeof createAdminClient>) {
  try {
    return await queryCanonicalStoreSettingsRow(
      admin as unknown as Parameters<typeof queryCanonicalStoreSettingsRow>[0],
      "features_json"
    );
  } catch {
    return { data: null, error: null };
  }
}

export async function GET() {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();

  const [
    catRes,
    prodRes,
    grpRes,
    itemRes,
    invRes,
    prodRecRes,
    addonRecRes,
    settingsRes,
  ] = await Promise.all([
    admin
      .from("categories")
      .select("*")
      .order("sort_order", { ascending: true }),
    admin.from("products").select("*").order("name", { ascending: true }),
    admin
      .from("addon_groups")
      .select("*")
      .order("sort_order", { ascending: true }),
    admin.from("addon_items").select("*").order("name", { ascending: true }),
    admin.from("inventory_items").select("*"),
    admin
      .from("product_inventory_recipes")
      .select("product_id, inventory_item_id, quantity_consumed"),
    admin
      .from("addon_inventory_recipes")
      .select("addon_item_id, inventory_item_id, quantity_consumed"),
    safeQuerySettingsRow(admin),
  ]);

  const firstError =
    catRes.error ?? prodRes.error ?? grpRes.error ?? itemRes.error;
  if (firstError) {
    return NextResponse.json(
      { error: "Erro ao carregar cardápio." },
      { status: 500 }
    );
  }

  const rawProducts: Product[] = (prodRes.data ?? []).map((p) => ({
    ...(p as Product),
    base_price: Number(p.base_price),
    external_code: p.external_code ? String(p.external_code) : null,
  }));
  const productAvailabilityMap = new Map<string, boolean>(
    rawProducts.map((p) => [String(p.id), Boolean(p.available)])
  );

  const rawAddonItems: AddonItem[] = (itemRes.data ?? []).map((i) => ({
    ...(i as AddonItem),
    price: Number(i.price),
    description: i.description ? String(i.description) : null,
    is_featured: Boolean(i.is_featured),
    external_code: i.external_code ? String(i.external_code) : null,
    linked_product_id: i.linked_product_id
      ? String(i.linked_product_id)
      : null,
  }));
  const addonItemsWithLink = applyLinkedProductAvailability(
    rawAddonItems,
    productAvailabilityMap
  );

  const addonGroups: AddonGroup[] = (grpRes.data ?? []).map((g) => ({
    ...(g as AddonGroup),
    min_select: Number(g.min_select),
    max_select: Number(g.max_select),
    sort_order: Number(g.sort_order),
    pricing_rule: normalizeAddonGroupPricingRule(g.pricing_rule),
  }));

  const stockTableMissing =
    isMissingTableError(invRes?.error) ||
    isMissingTableError(prodRecRes?.error) ||
    isMissingTableError(addonRecRes?.error);

  let products: Product[] = rawProducts;
  let addonItems: AddonItem[] = addonItemsWithLink;

  if (!stockTableMissing && !invRes?.error && Array.isArray(invRes?.data)) {
    const invItems = invRes.data.map((inv) => ({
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

    const prodRecipes = Array.isArray(prodRecRes?.data)
      ? prodRecRes.data.map((r) => ({
          ...(r as ProductInventoryRecipe),
          quantity_consumed: Number(r.quantity_consumed),
        }))
      : [];

    const addonRecipes = Array.isArray(addonRecRes?.data)
      ? addonRecRes.data.map((r) => ({
          ...(r as AddonInventoryRecipe),
          quantity_consumed: Number(r.quantity_consumed),
        }))
      : [];

    const { productAvailability, addonAvailability } =
      evaluateMenuStockAvailability({
        products: rawProducts,
        addonGroups,
        addonItems: rawAddonItems,
        productRecipes: prodRecipes,
        addonRecipes,
        inventoryItems: invItems,
      });

    products = rawProducts.map((prod) => {
      const ev = productAvailability.get(prod.id);
      return {
        ...prod,
        in_stock: ev ? ev.inStock : true,
        has_stock_tracking: ev ? ev.hasStockTracking : false,
        available_units: ev ? ev.availableUnits : null,
      };
    });

    addonItems = addonItemsWithLink.map((item) => {
      const ev = addonAvailability.get(item.id);
      return {
        ...item,
        in_stock: ev ? ev.inStock : true,
        has_stock_tracking: ev ? ev.hasStockTracking : false,
        available_units: ev ? ev.availableUnits : null,
        stock_source_label: ev ? ev.stockSourceLabel : null,
      };
    });
  }

  const nightlyOffer =
    normalizeStoreSettings(settingsRes?.data).features_json.nightly_offer ?? null;

  return NextResponse.json(
    {
      categories: (catRes.data ?? []).map((c) => ({
        ...c,
        sort_order: Number(c.sort_order),
      })),
      products,
      addonGroups,
      addonItems,
      nightlyOffer,
    },
    {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
      },
    }
  );
}
