import { z } from "zod";
import { roundQuantity } from "@/lib/domain/inventory";
import type {
  AddonGroup,
  AddonItem,
  Category,
  InventoryItem,
  InventoryUnitType,
  Product,
  ProductInventoryRecipe,
} from "@/types/database";

export function normalizeIngredientKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[()[\]{}.,;:!?/\\+*"'`´~^]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function toTitleCase(value: string): string {
  const lowercaseWords = new Set(["de", "da", "do", "das", "dos", "e", "com", "ao", "à"]);
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((word, idx) => {
      const lower = word.toLowerCase();
      if (idx > 0 && lowercaseWords.has(lower)) {
        return lower;
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

interface CanonicalRule {
  patterns: RegExp[];
  canonicalName: string;
  unitType: InventoryUnitType;
  defaultPortionGrams: number | null;
  isPrimaryProtein?: boolean;
  isGenericDrinkPlaceholder?: boolean;
}

const CANONICAL_RULES: CanonicalRule[] = [
  {
    patterns: [/\bpao\b.*\bbrioche\b/, /^brioche$/],
    canonicalName: "Pão Brioche",
    unitType: "UNIT",
    defaultPortionGrams: null,
  },
  {
    patterns: [/\bpao\b.*\baustraliano\b/],
    canonicalName: "Pão Australiano",
    unitType: "UNIT",
    defaultPortionGrams: null,
  },
  {
    patterns: [/\bpao\b.*\b(baguete|frances)\b/, /^baguete$/],
    canonicalName: "Pão Baguete",
    unitType: "UNIT",
    defaultPortionGrams: null,
  },
  {
    patterns: [
      /\bpao\b.*\bgergelim\b/,
      /\bpao\b.*\b(hamburguer|tradicional|smash|artesanal|cervejinha)\b/,
      /^pao$/,
    ],
    canonicalName: "Pão de Hambúrguer",
    unitType: "UNIT",
    defaultPortionGrams: null,
  },
  {
    patterns: [
      /\bblend\b/,
      /\bcarne bovina\b/,
      /\bhamburguer(?:es)?(?: bovino| artesanal)?\b/,
      /\bbife\b/,
      /\bcarne\b/,
    ],
    canonicalName: "Carne Bovina (Blend)",
    unitType: "WEIGHT_PORTION",
    defaultPortionGrams: 150,
    isPrimaryProtein: true,
  },
  {
    patterns: [
      /\bfrango\b/,
      /\bfile de frango\b/,
      /\bpeito de frango\b/,
      /\bsupreme\b/,
    ],
    canonicalName: "Frango",
    unitType: "WEIGHT_PORTION",
    defaultPortionGrams: 150,
    isPrimaryProtein: true,
  },
  {
    patterns: [/\bcalabresa\b/],
    canonicalName: "Calabresa",
    unitType: "WEIGHT_PORTION",
    defaultPortionGrams: 80,
    isPrimaryProtein: true,
  },
  {
    patterns: [/\b(queijo )?cheddar\b/],
    canonicalName: "Queijo Cheddar",
    unitType: "WEIGHT_PORTION",
    defaultPortionGrams: 40,
  },
  {
    patterns: [/\b(queijo )?(mussarela|mucarela)\b/],
    canonicalName: "Queijo Mussarela",
    unitType: "WEIGHT_PORTION",
    defaultPortionGrams: 40,
  },
  {
    patterns: [/\b(queijo )?prato\b/],
    canonicalName: "Queijo Prato",
    unitType: "WEIGHT_PORTION",
    defaultPortionGrams: 40,
  },
  {
    patterns: [/\bcream cheese\b/],
    canonicalName: "Cream Cheese",
    unitType: "WEIGHT_PORTION",
    defaultPortionGrams: 30,
  },
  {
    patterns: [/\b(catupiry|requeijao)\b/],
    canonicalName: "Requeijão / Catupiry",
    unitType: "WEIGHT_PORTION",
    defaultPortionGrams: 30,
  },
  {
    patterns: [/\bbacon\b/],
    canonicalName: "Bacon",
    unitType: "WEIGHT_PORTION",
    defaultPortionGrams: 40,
  },
  {
    patterns: [/\b(batata frita|batatas fritas|fritas|batata)\b/],
    canonicalName: "Batata Frita",
    unitType: "WEIGHT_PORTION",
    defaultPortionGrams: 150,
  },
  {
    patterns: [/\b(onion rings|aneis de cebola|anel de cebola)\b/],
    canonicalName: "Onion Rings",
    unitType: "WEIGHT_PORTION",
    defaultPortionGrams: 120,
  },
  {
    patterns: [/\bovo(?:s)?\b/],
    canonicalName: "Ovo",
    unitType: "UNIT",
    defaultPortionGrams: null,
  },
  {
    patterns: [/\balface\b/],
    canonicalName: "Alface",
    unitType: "WEIGHT_PORTION",
    defaultPortionGrams: 30,
  },
  {
    patterns: [/\btomate\b/],
    canonicalName: "Tomate",
    unitType: "WEIGHT_PORTION",
    defaultPortionGrams: 30,
  },
  {
    patterns: [/\bcebola caramelizada\b/],
    canonicalName: "Cebola Caramelizada",
    unitType: "WEIGHT_PORTION",
    defaultPortionGrams: 30,
  },
  {
    patterns: [/\bcebola roxa\b/],
    canonicalName: "Cebola Roxa",
    unitType: "WEIGHT_PORTION",
    defaultPortionGrams: 30,
  },
  {
    patterns: [/\bcebola\b/],
    canonicalName: "Cebola",
    unitType: "WEIGHT_PORTION",
    defaultPortionGrams: 30,
  },
  {
    patterns: [/\bpicles\b/],
    canonicalName: "Picles",
    unitType: "WEIGHT_PORTION",
    defaultPortionGrams: 20,
  },
  {
    patterns: [/\b(molho )?barbecue\b/, /\bbbq\b/],
    canonicalName: "Molho Barbecue",
    unitType: "WEIGHT_PORTION",
    defaultPortionGrams: 30,
  },
  {
    patterns: [/\bmaionese verde\b/],
    canonicalName: "Maionese Verde",
    unitType: "WEIGHT_PORTION",
    defaultPortionGrams: 30,
  },
  {
    patterns: [/\bmaionese\b/],
    canonicalName: "Maionese",
    unitType: "WEIGHT_PORTION",
    defaultPortionGrams: 30,
  },
  {
    patterns: [/\b(refrigerante|bebida(?: a escolher)?|refri)\b/],
    canonicalName: "Refrigerante",
    unitType: "UNIT",
    defaultPortionGrams: null,
    isGenericDrinkPlaceholder: true,
  },
];

const UNIT_DRINK_KEYWORDS =
  /\b(lata|350ml|310ml|220ml|500ml|600ml|1l|1\.5l|2l|ml|litro|litros|agua|suco|refrigerante|coca|guarana|fanta|sprite|pepsi|schweppes|heineken|budweiser|brahma|skol|cerveja|chopp|energetico|red bull|monster|del valle|h2oh)\b/;

const WEIGHT_PROTEIN_KEYWORDS =
  /\b(carne|blend|hamburguer|bife|frango|picanha|costela|cupim|calabresa|salmao|peixe|camarao|alcatra|file|bacon|presunto|peito de peru)\b/;

const WEIGHT_CHEESE_TOPPING_KEYWORDS =
  /\b(queijo|cheddar|mussarela|mucarela|parmesao|gorgonzola|provolone|catupiry|requeijao|cream cheese)\b/;

const WEIGHT_SIDE_KEYWORDS = /\b(batata|fritas|onion|mandioca|macaxeira|polenta|arroz|farofa)\b/;

const WEIGHT_SAUCE_VEG_KEYWORDS =
  /\b(molho|maionese|ketchup|mostarda|barbecue|geleia|alface|tomate|cebola|picles|rucula|milho|ervilha|azeitona|vinagrete)\b/;

const UNIT_ITEM_KEYWORDS = /\b(pao|brioche|ovo|ovos|embalagem|sache|garrafa|latinha)\b/;

const NOISE_PREFIXES = [
  /^(acompanha|servido com|servida com|feito com|feita com|recheado com|recheada com|coberto com|coberta com)\s+/i,
  /^(com|de|do|da|dos|das|no|na|nos|nas)\s+/i,
  /^(um|uma|uns|umas)\s+/i,
];

const NOISE_ADJECTIVES_REGEX =
  /\b(delicioso|deliciosa|suculento|suculenta|artesanal|artesanais|especial da casa|da casa|fresquinho|fresquinha|fresco|fresca|crocante|crocantes|quentinho|quentinha|na brasa|grelhado|grelhada|no ponto|super|irresistivel|caseiro|caseira|derretido|derretida|bem servido|selecionado|selecionada|temperado|temperada)\b/gi;

function extractWeightGrams(rawClause: string): {
  weightGrams: number | null;
  cleanedClause: string;
} {
  // Ignore ml/l volumes so drinks stay UNIT
  const kgMatch = rawClause.match(/(\d+(?:[.,]\d+)?)\s*kg\b/i);
  if (kgMatch) {
    const kgVal = Number(kgMatch[1].replace(",", "."));
    const cleaned = rawClause.replace(kgMatch[0], " ").trim();
    return {
      weightGrams: Number.isFinite(kgVal) && kgVal > 0 ? roundQuantity(kgVal * 1000) : null,
      cleanedClause: cleaned,
    };
  }

  const gramsMatch = rawClause.match(/(\d+(?:[.,]\d+)?)\s*(?:g|gr|gramas)\b/i);
  if (gramsMatch) {
    const gVal = Number(gramsMatch[1].replace(",", "."));
    const cleaned = rawClause.replace(gramsMatch[0], " ").trim();
    return {
      weightGrams: Number.isFinite(gVal) && gVal > 0 ? roundQuantity(gVal) : null,
      cleanedClause: cleaned,
    };
  }

  return { weightGrams: null, cleanedClause: rawClause };
}

function extractMultiplier(rawClause: string): {
  quantity: number;
  hasExplicitMultiplier: boolean;
  cleanedClause: string;
} {
  let working = rawClause.trim();
  let quantity = 1;
  let hasExplicitMultiplier = false;

  const timesMatch = working.match(/\b(\d+)\s*x\b/i);
  if (timesMatch) {
    const val = Number(timesMatch[1]);
    if (val >= 1 && val <= 20) {
      quantity = val;
      hasExplicitMultiplier = true;
      working = working.replace(timesMatch[0], " ");
    }
  } else {
    const leadingNumMatch = working.match(
      /^(\d+)\s+(?!g\b|gr\b|kg\b|ml\b|l\b|litros?\b)/i
    );
    if (leadingNumMatch) {
      const val = Number(leadingNumMatch[1]);
      if (val >= 1 && val <= 20) {
        quantity = val;
        hasExplicitMultiplier = true;
        working = working.replace(leadingNumMatch[0], " ");
      }
    }
  }

  if (!hasExplicitMultiplier) {
    const norm = normalizeIngredientKey(working);
    if (/\b(triplo|tripla|tres)\b/.test(norm)) {
      quantity = 3;
      hasExplicitMultiplier = true;
      working = working.replace(/\b(triplo|tripla|três|tres)\b/gi, " ");
    } else if (/\b(duplo|dupla|dois|duas)\b/.test(norm)) {
      quantity = 2;
      hasExplicitMultiplier = true;
      working = working.replace(/\b(duplo|dupla|dois|duas)\b/gi, " ");
    }
  }

  return {
    quantity,
    hasExplicitMultiplier,
    cleanedClause: working.replace(/\s+/g, " ").trim(),
  };
}

function detectTitleProteinMultiplier(productName: string): number {
  const norm = normalizeIngredientKey(productName);
  if (/\b(triplo|3x)\b/.test(norm)) return 3;
  if (/\b(duplo|2x)\b/.test(norm)) return 2;
  return 1;
}

function splitDescriptionClauses(description: string): string[] {
  // Protect known compound terms that contain "com" or "de"
  const protectedText = description
    .replace(/\bp[aã]o\s+com\s+gergelim\b/gi, "__PAO_COM_GERGELIM__")
    .replace(/\bmolho\s+de\s+/gi, "molho_de_");

  // Split by delimiters
  const rawParts = protectedText
    .split(/[,;+\n/]|\s+(?:e|com)\s+/gi)
    .map((part) =>
      part
        .replace(/__PAO_COM_GERGELIM__/g, "Pão com gergelim")
        .replace(/molho_de_/g, "molho de ")
        .trim()
    )
    .filter(Boolean);

  return rawParts;
}

function cleanClauseNoise(clause: string): string {
  let working = clause.replace(/[().]/g, " ").replace(/\s+/g, " ").trim();
  for (let i = 0; i < 3; i++) {
    for (const rx of NOISE_PREFIXES) {
      working = working.replace(rx, "").trim();
    }
  }
  // Remove marketing adjectives only when other words remain
  const withoutAdj = working
    .replace(NOISE_ADJECTIVES_REGEX, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (withoutAdj.length >= 2) {
    working = withoutAdj;
  }
  for (const rx of NOISE_PREFIXES) {
    working = working.replace(rx, "").trim();
  }
  return working;
}

interface ParsedIngredient {
  canonicalName: string;
  normalizedKey: string;
  unitType: InventoryUnitType;
  portionWeightGrams: number | null;
  quantityConsumed: number;
  extractedWeightGrams: number | null;
  isPrimaryProtein: boolean;
  isGenericDrinkPlaceholder: boolean;
}

function classifyIngredientClause(rawClause: string): ParsedIngredient | null {
  const { weightGrams, cleanedClause: noWeight } = extractWeightGrams(rawClause);
  const { quantity, cleanedClause: noMult } = extractMultiplier(noWeight);
  const cleaned = cleanClauseNoise(noMult);
  const norm = normalizeIngredientKey(cleaned);

  if (!norm || norm.length < 2) {
    return null;
  }

  for (const rule of CANONICAL_RULES) {
    if (rule.patterns.some((p) => p.test(norm))) {
      const unitType = rule.unitType;
      const portionWeightGrams =
        unitType === "WEIGHT_PORTION"
          ? (weightGrams ?? rule.defaultPortionGrams ?? 100)
          : null;

      return {
        canonicalName: rule.canonicalName,
        normalizedKey: normalizeIngredientKey(rule.canonicalName),
        unitType,
        portionWeightGrams,
        quantityConsumed: quantity,
        extractedWeightGrams: weightGrams,
        isPrimaryProtein: Boolean(rule.isPrimaryProtein),
        isGenericDrinkPlaceholder: Boolean(rule.isGenericDrinkPlaceholder),
      };
    }
  }

  // Heuristic classification for non-aliased ingredients
  if (UNIT_DRINK_KEYWORDS.test(norm) || UNIT_ITEM_KEYWORDS.test(norm)) {
    return {
      canonicalName: toTitleCase(cleaned),
      normalizedKey: norm,
      unitType: "UNIT",
      portionWeightGrams: null,
      quantityConsumed: quantity,
      extractedWeightGrams: null,
      isPrimaryProtein: false,
      isGenericDrinkPlaceholder: false,
    };
  }

  let unitType: InventoryUnitType = "UNIT";
  let defaultPortionGrams: number | null = null;
  let isPrimaryProtein = false;

  if (weightGrams !== null) {
    unitType = "WEIGHT_PORTION";
    defaultPortionGrams = weightGrams;
    isPrimaryProtein = WEIGHT_PROTEIN_KEYWORDS.test(norm);
  } else if (WEIGHT_PROTEIN_KEYWORDS.test(norm)) {
    unitType = "WEIGHT_PORTION";
    defaultPortionGrams = 150;
    isPrimaryProtein = true;
  } else if (WEIGHT_SIDE_KEYWORDS.test(norm)) {
    unitType = "WEIGHT_PORTION";
    defaultPortionGrams = 150;
  } else if (WEIGHT_CHEESE_TOPPING_KEYWORDS.test(norm)) {
    unitType = "WEIGHT_PORTION";
    defaultPortionGrams = 40;
  } else if (WEIGHT_SAUCE_VEG_KEYWORDS.test(norm)) {
    unitType = "WEIGHT_PORTION";
    defaultPortionGrams = 30;
  }

  return {
    canonicalName: toTitleCase(cleaned),
    normalizedKey: norm,
    unitType,
    portionWeightGrams:
      unitType === "WEIGHT_PORTION" ? (weightGrams ?? defaultPortionGrams) : null,
    quantityConsumed: quantity,
    extractedWeightGrams: weightGrams,
    isPrimaryProtein,
    isGenericDrinkPlaceholder: false,
  };
}

function classifyStandaloneProduct(product: Pick<Product, "name" | "description">): ParsedIngredient {
  const { weightGrams, cleanedClause } = extractWeightGrams(product.name);
  const norm = normalizeIngredientKey(product.name);

  if (UNIT_DRINK_KEYWORDS.test(norm)) {
    return {
      canonicalName: product.name.trim(),
      normalizedKey: norm,
      unitType: "UNIT",
      portionWeightGrams: null,
      quantityConsumed: 1,
      extractedWeightGrams: null,
      isPrimaryProtein: false,
      isGenericDrinkPlaceholder: false,
    };
  }

  if (weightGrams !== null) {
    const cleanName = cleanedClause.trim() || product.name.trim();
    return {
      canonicalName: cleanName,
      normalizedKey: normalizeIngredientKey(cleanName),
      unitType: "WEIGHT_PORTION",
      portionWeightGrams: weightGrams,
      quantityConsumed: 1,
      extractedWeightGrams: weightGrams,
      isPrimaryProtein: false,
      isGenericDrinkPlaceholder: false,
    };
  }

  if (WEIGHT_SIDE_KEYWORDS.test(norm) && !/\bporcao\b/.test(norm)) {
    return {
      canonicalName: product.name.trim(),
      normalizedKey: norm,
      unitType: "WEIGHT_PORTION",
      portionWeightGrams: 150,
      quantityConsumed: 1,
      extractedWeightGrams: null,
      isPrimaryProtein: false,
      isGenericDrinkPlaceholder: false,
    };
  }

  return {
    canonicalName: product.name.trim(),
    normalizedKey: norm,
    unitType: "UNIT",
    portionWeightGrams: null,
    quantityConsumed: 1,
    extractedWeightGrams: null,
    isPrimaryProtein: false,
    isGenericDrinkPlaceholder: false,
  };
}

export interface PlannedInventoryItem {
  temp_key: string;
  name: string;
  normalized_key: string;
  unit_type: InventoryUnitType;
  portion_weight_grams: number | null;
  action: "CREATE" | "REUSE";
  existing_inventory_item_id: string | null;
  source_products: string[];
}

export interface PlannedProductRecipeLine {
  temp_key: string;
  inventory_name: string;
  existing_inventory_item_id: string | null;
  quantity_consumed: number;
  unit_type: InventoryUnitType;
  portion_weight_grams: number | null;
  already_linked: boolean;
}

export interface PlannedProductRecipes {
  product_id: string;
  product_name: string;
  category_name: string | null;
  description: string;
  lines: PlannedProductRecipeLine[];
}

export interface PlannedAddonLink {
  addon_item_id: string;
  addon_item_name: string;
  group_id: string;
  group_name: string;
  parent_product_id: string;
  parent_product_name: string;
  suggested_product_id: string;
  suggested_product_name: string;
  already_linked: boolean;
}

export interface InventorySyncPlan {
  inventoryItems: PlannedInventoryItem[];
  productRecipes: PlannedProductRecipes[];
  addonLinks: PlannedAddonLink[];
  summary: {
    totalProductsAnalyzed: number;
    itemsToCreate: number;
    itemsToReuse: number;
    newRecipeLinks: number;
    existingRecipeLinks: number;
    addonLinksSuggested: number;
  };
}

const PACKAGING_TOKENS = new Set([
  "lata",
  "latinha",
  "pet",
  "garrafa",
  "long",
  "neck",
  "350ml",
  "310ml",
  "220ml",
  "500ml",
  "600ml",
  "1l",
  "2l",
  "ml",
  "litro",
  "litros",
  "de",
  "da",
  "do",
]);

function stripPackagingTokens(normText: string): string[] {
  return normText
    .split(" ")
    .filter((t) => t.length >= 2 && !PACKAGING_TOKENS.has(t));
}

function hasZeroDietVariantMismatch(aNorm: string, bNorm: string): boolean {
  const variantRegex = /\b(zero|sem acucar|diet|light)\b/;
  return variantRegex.test(aNorm) !== variantRegex.test(bNorm);
}

function findMatchingProductForAddon(
  addonName: string,
  parentProductId: string,
  products: Pick<Product, "id" | "name">[]
): Pick<Product, "id" | "name"> | null {
  const addonNorm = normalizeIngredientKey(addonName);
  if (!addonNorm || addonNorm.length < 3) return null;

  const candidates = products.filter((p) => p.id !== parentProductId);
  // 1. Exact normalized match
  const exact = candidates.find(
    (p) => normalizeIngredientKey(p.name) === addonNorm
  );
  if (exact) return exact;

  // 2. Core token / containment match ignoring packaging words (respecting Zero/Diet variants)
  const addonTokens = stripPackagingTokens(addonNorm);
  if (addonTokens.length === 0) return null;
  const addonCore = addonTokens.join(" ");

  let bestMatch: { product: Pick<Product, "id" | "name">; score: number } | null =
    null;

  for (const prod of candidates) {
    const prodNorm = normalizeIngredientKey(prod.name);
    if (hasZeroDietVariantMismatch(addonNorm, prodNorm)) continue;

    const prodTokens = stripPackagingTokens(prodNorm);
    const prodCore = prodTokens.join(" ");

    if (addonCore && prodCore && addonCore === prodCore) {
      return prod;
    }

    if (
      prodNorm.includes(addonNorm) ||
      addonNorm.includes(prodNorm) ||
      (addonCore.length >= 4 &&
        (prodCore.includes(addonCore) || addonCore.includes(prodCore)))
    ) {
      const score = Math.min(addonCore.length, prodCore.length) * 2;
      if (!bestMatch || score > bestMatch.score) {
        bestMatch = { product: prod, score };
      }
      continue;
    }

    const shared = addonTokens.filter((t) => prodTokens.includes(t));
    if (
      shared.length >= 2 &&
      shared.length >= Math.ceil(addonTokens.length * 0.8)
    ) {
      const score = shared.length;
      if (!bestMatch || score > bestMatch.score) {
        bestMatch = { product: prod, score };
      }
    }
  }

  return bestMatch ? bestMatch.product : null;
}

export function extractInventoryPlanFromMenu(input: {
  products: Pick<Product, "id" | "category_id" | "name" | "description" | "available">[];
  categories?: Pick<Category, "id" | "name">[];
  addonGroups?: Pick<AddonGroup, "id" | "product_id" | "name">[];
  addonItems: Pick<AddonItem, "id" | "group_id" | "name" | "linked_product_id">[];
  existingInventoryItems: Pick<
    InventoryItem,
    "id" | "name" | "unit_type" | "portion_weight_grams"
  >[];
  existingProductRecipes: Pick<
    ProductInventoryRecipe,
    "product_id" | "inventory_item_id"
  >[];
}): InventorySyncPlan {
  const categoryNameById = new Map(
    (input.categories ?? []).map((c) => [c.id, c.name])
  );
  const existingByKey = new Map(
    input.existingInventoryItems.map((inv) => [
      normalizeIngredientKey(inv.name),
      inv,
    ])
  );
  const existingRecipeSet = new Set(
    input.existingProductRecipes.map(
      (r) => `${r.product_id}::${r.inventory_item_id}`
    )
  );

  // Build addon links first so we know which products already delegate drinks to linked addons
  const groupById = new Map((input.addonGroups ?? []).map((g) => [g.id, g]));
  const productById = new Map(input.products.map((p) => [p.id, p]));
  const productsWithLinkedDrinkAddons = new Set<string>();
  const addonLinks: PlannedAddonLink[] = [];

  for (const addon of input.addonItems) {
    const grp = groupById.get(addon.group_id);
    if (!grp) continue;
    const parentProd = productById.get(grp.product_id);
    if (!parentProd) continue;

    if (addon.linked_product_id) {
      const linkedProd = productById.get(addon.linked_product_id);
      if (linkedProd) {
        productsWithLinkedDrinkAddons.add(parentProd.id);
        addonLinks.push({
          addon_item_id: addon.id,
          addon_item_name: addon.name,
          group_id: grp.id,
          group_name: grp.name,
          parent_product_id: parentProd.id,
          parent_product_name: parentProd.name,
          suggested_product_id: linkedProd.id,
          suggested_product_name: linkedProd.name,
          already_linked: true,
        });
      }
      continue;
    }

    const matchedProd = findMatchingProductForAddon(
      addon.name,
      parentProd.id,
      input.products
    );
    if (matchedProd) {
      productsWithLinkedDrinkAddons.add(parentProd.id);
      addonLinks.push({
        addon_item_id: addon.id,
        addon_item_name: addon.name,
        group_id: grp.id,
        group_name: grp.name,
        parent_product_id: parentProd.id,
        parent_product_name: parentProd.name,
        suggested_product_id: matchedProd.id,
        suggested_product_name: matchedProd.name,
        already_linked: false,
      });
    }
  }

  const plannedItemsMap = new Map<string, PlannedInventoryItem>();
  const productRecipes: PlannedProductRecipes[] = [];

  const registerItem = (
    parsed: ParsedIngredient,
    productName: string
  ): PlannedInventoryItem => {
    const existingInv = existingByKey.get(parsed.normalizedKey);
    const current = plannedItemsMap.get(parsed.normalizedKey);

    if (current) {
      if (!current.source_products.includes(productName)) {
        current.source_products.push(productName);
      }
      return current;
    }

    const item: PlannedInventoryItem = {
      temp_key: parsed.normalizedKey,
      name: existingInv ? existingInv.name : parsed.canonicalName,
      normalized_key: parsed.normalizedKey,
      unit_type: existingInv ? existingInv.unit_type : parsed.unitType,
      portion_weight_grams: existingInv
        ? existingInv.portion_weight_grams
        : parsed.portionWeightGrams,
      action: existingInv ? "REUSE" : "CREATE",
      existing_inventory_item_id: existingInv ? existingInv.id : null,
      source_products: [productName],
    };

    plannedItemsMap.set(parsed.normalizedKey, item);
    return item;
  };

  for (const product of input.products) {
    const trimmedDesc = (product.description ?? "").trim();
    const titleMultiplier = detectTitleProteinMultiplier(product.name);
    let parsedList: ParsedIngredient[] = [];

    if (trimmedDesc.length > 0) {
      const clauses = splitDescriptionClauses(trimmedDesc);
      for (const clause of clauses) {
        const parsed = classifyIngredientClause(clause);
        if (!parsed) continue;
        if (
          parsed.isGenericDrinkPlaceholder &&
          productsWithLinkedDrinkAddons.has(product.id)
        ) {
          continue;
        }
        parsedList.push(parsed);
      }
    }

    // Fallback: standalone product without description or no parsed clauses
    if (parsedList.length === 0) {
      parsedList = [classifyStandaloneProduct(product)];
    } else if (titleMultiplier > 1) {
      // Apply title multiplier (e.g., "Duplo Cheddar") to primary protein if description says quantity 1
      parsedList = parsedList.map((ing) => {
        if (ing.isPrimaryProtein && ing.quantityConsumed === 1) {
          return { ...ing, quantityConsumed: titleMultiplier };
        }
        return ing;
      });
    }

    // Consolidate duplicate ingredients inside the same product
    const linesByKey = new Map<string, PlannedProductRecipeLine>();

    for (const parsed of parsedList) {
      const invItem = registerItem(parsed, product.name);
      let effectiveQty = parsed.quantityConsumed;

      // If inventory item is WEIGHT_PORTION and clause specified explicit weight differing from base portion, scale portions proportionally
      if (
        invItem.unit_type === "WEIGHT_PORTION" &&
        invItem.portion_weight_grams &&
        invItem.portion_weight_grams > 0 &&
        parsed.extractedWeightGrams &&
        parsed.extractedWeightGrams > 0
      ) {
        const ratio = parsed.extractedWeightGrams / invItem.portion_weight_grams;
        effectiveQty = roundQuantity(parsed.quantityConsumed * ratio);
      }

      const existingLine = linesByKey.get(invItem.temp_key);
      if (existingLine) {
        existingLine.quantity_consumed = roundQuantity(
          existingLine.quantity_consumed + effectiveQty
        );
      } else {
        const alreadyLinked = Boolean(
          invItem.existing_inventory_item_id &&
            existingRecipeSet.has(
              `${product.id}::${invItem.existing_inventory_item_id}`
            )
        );

        linesByKey.set(invItem.temp_key, {
          temp_key: invItem.temp_key,
          inventory_name: invItem.name,
          existing_inventory_item_id: invItem.existing_inventory_item_id,
          quantity_consumed: effectiveQty,
          unit_type: invItem.unit_type,
          portion_weight_grams: invItem.portion_weight_grams,
          already_linked: alreadyLinked,
        });
      }
    }

    productRecipes.push({
      product_id: product.id,
      product_name: product.name,
      category_name: categoryNameById.get(product.category_id) ?? null,
      description: trimmedDesc,
      lines: Array.from(linesByKey.values()),
    });
  }

  const inventoryItems = Array.from(plannedItemsMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name, "pt-BR")
  );

  let itemsToCreate = 0;
  let itemsToReuse = 0;
  for (const item of inventoryItems) {
    if (item.action === "CREATE") itemsToCreate += 1;
    else itemsToReuse += 1;
  }

  let newRecipeLinks = 0;
  let existingRecipeLinks = 0;
  for (const pr of productRecipes) {
    for (const line of pr.lines) {
      if (line.already_linked) existingRecipeLinks += 1;
      else newRecipeLinks += 1;
    }
  }

  const addonLinksSuggested = addonLinks.filter((a) => !a.already_linked).length;

  return {
    inventoryItems,
    productRecipes,
    addonLinks,
    summary: {
      totalProductsAnalyzed: input.products.length,
      itemsToCreate,
      itemsToReuse,
      newRecipeLinks,
      existingRecipeLinks,
      addonLinksSuggested,
    },
  };
}

export const applyInventorySyncPlanSchema = z.object({
  inventoryItems: z
    .array(
      z.object({
        temp_key: z.string().min(1),
        name: z.string().trim().min(2, "Nome do insumo inválido.").max(120),
        unit_type: z.enum(["UNIT", "WEIGHT_PORTION"]),
        portion_weight_grams: z.number().positive().nullable().optional(),
        existing_inventory_item_id: z.string().uuid().nullable().optional(),
        included: z.boolean().default(true),
      })
    )
    .default([]),
  productRecipes: z
    .array(
      z.object({
        product_id: z.string().uuid(),
        lines: z
          .array(
            z.object({
              temp_key: z.string().min(1),
              quantity_consumed: z.number().positive(),
              included: z.boolean().default(true),
            })
          )
          .default([]),
      })
    )
    .default([]),
  addonLinks: z
    .array(
      z.object({
        addon_item_id: z.string().uuid(),
        suggested_product_id: z.string().uuid(),
        included: z.boolean().default(true),
      })
    )
    .default([]),
});

export type ApplyInventorySyncPlanInput = z.infer<
  typeof applyInventorySyncPlanSchema
>;
