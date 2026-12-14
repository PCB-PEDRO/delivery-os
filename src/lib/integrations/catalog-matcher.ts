import type { AddonItem, Product, SelectedAddon } from "@/types/database";

export function normalizeCatalogCode(code?: string | null): string {
  return String(code ?? "").trim().toLowerCase();
}

export function normalizeCatalogName(name?: string | null): string {
  return String(name ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export type CatalogMatchProduct = Pick<Product, "id" | "name" | "external_code">;
export type CatalogMatchAddon = Pick<AddonItem, "id" | "name" | "external_code">;

function matchCatalogEntry<
  T extends { id: string; name: string; external_code?: string | null },
>(
  input: { externalCode?: string | null; name?: string | null },
  entries: T[]
): T | null {
  const targetCode = normalizeCatalogCode(input.externalCode);
  if (targetCode.length > 0) {
    const byCode = entries.find(
      (entry) => normalizeCatalogCode(entry.external_code) === targetCode
    );
    if (byCode) {
      return byCode;
    }
  }

  const targetName = normalizeCatalogName(input.name);
  if (targetName.length > 0) {
    const byName = entries.find(
      (entry) => normalizeCatalogName(entry.name) === targetName
    );
    if (byName) {
      return byName;
    }
  }

  return null;
}

export function matchExternalProduct(
  input: { externalCode?: string | null; name?: string | null },
  products: CatalogMatchProduct[]
): CatalogMatchProduct | null {
  return matchCatalogEntry(input, products);
}

export function matchExternalAddon(
  input: { externalCode?: string | null; name?: string | null },
  addonItems: CatalogMatchAddon[]
): CatalogMatchAddon | null {
  return matchCatalogEntry(input, addonItems);
}

export interface ExternalMappedItemInput {
  external_code?: string | null;
  product_name: string;
  quantity: number;
  unit_price: number;
  addons_json: SelectedAddon[];
  addon_external_codes?: Array<string | null | undefined>;
  notes: string | null;
}

export interface ResolvedExternalOrderItem {
  product_id: string | null;
  product_name: string;
  quantity: number;
  unit_price: number;
  addons_json: SelectedAddon[];
  notes: string | null;
}

/**
 * Resolves external items and options against internal products and addon_items
 * using SKU (`external_code`) first, then normalized name fallback.
 */
export function resolveExternalItemsCatalogMatches(
  items: ExternalMappedItemInput[],
  products: CatalogMatchProduct[],
  addonItems: CatalogMatchAddon[]
): ResolvedExternalOrderItem[] {
  return items.map((item) => {
    const matchedProd = matchExternalProduct(
      { externalCode: item.external_code, name: item.product_name },
      products
    );

    const resolvedAddons: SelectedAddon[] = item.addons_json.map(
      (addon, idx) => {
        const extCode = item.addon_external_codes?.[idx] ?? null;
        const matchedAddon = matchExternalAddon(
          { externalCode: extCode, name: addon.item_name },
          addonItems
        );
        return matchedAddon
          ? { ...addon, item_id: matchedAddon.id }
          : addon;
      }
    );

    return {
      product_id: matchedProd?.id ?? null,
      product_name: item.product_name,
      quantity: item.quantity,
      unit_price: item.unit_price,
      addons_json: resolvedAddons,
      notes: item.notes,
    };
  });
}
