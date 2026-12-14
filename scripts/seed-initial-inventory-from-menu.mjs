import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    let val = trimmed.slice(eqIndex + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

function normalizeKey(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[()[\]{}.,;:!?/\\+*"'`´~^]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function toTitleCase(value) {
  const lowerWords = new Set(["de", "da", "do", "das", "dos", "e", "com", "ao", "à"]);
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((word, idx) => {
      const lower = word.toLowerCase();
      if (idx > 0 && lowerWords.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

const RULES = [
  { patterns: [/\bpao\b.*\bbrioche\b/, /^brioche$/], name: "Pão Brioche", unitType: "UNIT", portion: null },
  { patterns: [/\bpao\b.*\baustraliano\b/], name: "Pão Australiano", unitType: "UNIT", portion: null },
  { patterns: [/\bpao\b.*\b(baguete|frances)\b/, /^baguete$/], name: "Pão Baguete", unitType: "UNIT", portion: null },
  { patterns: [/\bpao\b.*\bgergelim\b/, /\bpao\b.*\b(hamburguer|tradicional|smash|artesanal)\b/, /^pao$/], name: "Pão de Hambúrguer", unitType: "UNIT", portion: null },
  { patterns: [/\bblend\b/, /\bcarne bovina\b/, /\bhamburguer(?:es)?(?: bovino| artesanal)?\b/, /\bbife\b/, /\bcarne\b/], name: "Carne Bovina (Blend)", unitType: "WEIGHT_PORTION", portion: 150, protein: true },
  { patterns: [/\bfrango\b/, /\bfile de frango\b/, /\bpeito de frango\b/], name: "Frango", unitType: "WEIGHT_PORTION", portion: 150, protein: true },
  { patterns: [/\bcalabresa\b/], name: "Calabresa", unitType: "WEIGHT_PORTION", portion: 80, protein: true },
  { patterns: [/\b(queijo )?cheddar\b/], name: "Queijo Cheddar", unitType: "WEIGHT_PORTION", portion: 40 },
  { patterns: [/\b(queijo )?(mussarela|mucarela)\b/], name: "Queijo Mussarela", unitType: "WEIGHT_PORTION", portion: 40 },
  { patterns: [/\b(queijo )?prato\b/], name: "Queijo Prato", unitType: "WEIGHT_PORTION", portion: 40 },
  { patterns: [/\bcream cheese\b/], name: "Cream Cheese", unitType: "WEIGHT_PORTION", portion: 30 },
  { patterns: [/\b(catupiry|requeijao)\b/], name: "Requeijão / Catupiry", unitType: "WEIGHT_PORTION", portion: 30 },
  { patterns: [/\bbacon\b/], name: "Bacon", unitType: "WEIGHT_PORTION", portion: 40 },
  { patterns: [/\b(batata frita|batatas fritas|fritas|batata)\b/], name: "Batata Frita", unitType: "WEIGHT_PORTION", portion: 150 },
  { patterns: [/\b(onion rings|aneis de cebola|anel de cebola)\b/], name: "Onion Rings", unitType: "WEIGHT_PORTION", portion: 120 },
  { patterns: [/\bovo(?:s)?\b/], name: "Ovo", unitType: "UNIT", portion: null },
  { patterns: [/\balface\b/], name: "Alface", unitType: "WEIGHT_PORTION", portion: 30 },
  { patterns: [/\btomate\b/], name: "Tomate", unitType: "WEIGHT_PORTION", portion: 30 },
  { patterns: [/\bcebola caramelizada\b/], name: "Cebola Caramelizada", unitType: "WEIGHT_PORTION", portion: 30 },
  { patterns: [/\bcebola roxa\b/], name: "Cebola Roxa", unitType: "WEIGHT_PORTION", portion: 30 },
  { patterns: [/\bcebola\b/], name: "Cebola", unitType: "WEIGHT_PORTION", portion: 30 },
  { patterns: [/\bpicles\b/], name: "Picles", unitType: "WEIGHT_PORTION", portion: 20 },
  { patterns: [/\b(molho )?barbecue\b/, /\bbbq\b/], name: "Molho Barbecue", unitType: "WEIGHT_PORTION", portion: 30 },
  { patterns: [/\bmaionese verde\b/], name: "Maionese Verde", unitType: "WEIGHT_PORTION", portion: 30 },
  { patterns: [/\bmaionese\b/], name: "Maionese", unitType: "WEIGHT_PORTION", portion: 30 },
  { patterns: [/\b(refrigerante|bebida(?: a escolher)?|refri)\b/], name: "Refrigerante", unitType: "UNIT", portion: null, genericDrink: true },
];

const UNIT_DRINK_RE = /\b(lata|350ml|310ml|220ml|500ml|600ml|1l|1\.5l|2l|ml|litro|litros|agua|suco|refrigerante|coca|guarana|fanta|sprite|pepsi|cerveja|chopp|energetico)\b/;
const PROTEIN_RE = /\b(carne|blend|hamburguer|bife|frango|picanha|costela|cupim|calabresa|bacon)\b/;
const CHEESE_RE = /\b(queijo|cheddar|mussarela|mucarela|parmesao|provolone|catupiry|requeijao)\b/;
const SIDE_RE = /\b(batata|fritas|onion|mandioca|macaxeira)\b/;
const SAUCE_VEG_RE = /\b(molho|maionese|ketchup|mostarda|barbecue|geleia|alface|tomate|cebola|picles)\b/;
const NOISE_RE = /\b(delicioso|deliciosa|suculento|suculenta|artesanal|artesanais|especial da casa|da casa|fresquinho|fresquinha|fresco|fresca|crocante|crocantes|quentinho|quentinha|na brasa|grelhado|grelhada|no ponto|super|caseiro|caseira|derretido|derretida)\b/gi;

function parseClause(clause) {
  let working = clause.trim();
  let weightGrams = null;
  const kgMatch = working.match(/(\d+(?:[.,]\d+)?)\s*kg\b/i);
  if (kgMatch) {
    weightGrams = Math.round(Number(kgMatch[1].replace(",", ".")) * 1000 * 1000) / 1000;
    working = working.replace(kgMatch[0], " ");
  } else {
    const gMatch = working.match(/(\d+(?:[.,]\d+)?)\s*(?:g|gr|gramas)\b/i);
    if (gMatch) {
      weightGrams = Number(gMatch[1].replace(",", "."));
      working = working.replace(gMatch[0], " ");
    }
  }

  let qty = 1;
  const xMatch = working.match(/\b(\d+)\s*x\b/i);
  if (xMatch) {
    qty = Math.min(20, Math.max(1, Number(xMatch[1])));
    working = working.replace(xMatch[0], " ");
  } else {
    const leadMatch = working.match(/^(\d+)\s+(?!g\b|gr\b|kg\b|ml\b|l\b)/i);
    if (leadMatch) {
      qty = Math.min(20, Math.max(1, Number(leadMatch[1])));
      working = working.replace(leadMatch[0], " ");
    } else if (/\b(triplo|tripla|tres)\b/i.test(normalizeKey(working))) {
      qty = 3;
      working = working.replace(/\b(triplo|tripla|três|tres)\b/gi, " ");
    } else if (/\b(duplo|dupla|dois|duas)\b/i.test(normalizeKey(working))) {
      qty = 2;
      working = working.replace(/\b(duplo|dupla|dois|duas)\b/gi, " ");
    }
  }

  working = working
    .replace(/[().]/g, " ")
    .replace(/^(acompanha|servido com|feito com|recheado com|coberto com)\s+/i, "")
    .replace(/^(com|de|do|da|dos|das|um|uma)\s+/i, "")
    .trim();
  const withoutAdj = working.replace(NOISE_RE, " ").replace(/\s+/g, " ").trim();
  if (withoutAdj.length >= 2) working = withoutAdj;
  working = working.replace(/^(com|de|do|da|um|uma)\s+/i, "").trim();

  const norm = normalizeKey(working);
  if (!norm || norm.length < 2) return null;

  for (const r of RULES) {
    if (r.patterns.some((p) => p.test(norm))) {
      return {
        name: r.name,
        key: normalizeKey(r.name),
        unitType: r.unitType,
        portion: r.unitType === "WEIGHT_PORTION" ? (weightGrams ?? r.portion ?? 100) : null,
        qty,
        extractedWeight: weightGrams,
        protein: Boolean(r.protein),
        genericDrink: Boolean(r.genericDrink),
      };
    }
  }

  if (UNIT_DRINK_RE.test(norm) || /\b(pao|ovo|ovos)\b/.test(norm)) {
    return { name: toTitleCase(working), key: norm, unitType: "UNIT", portion: null, qty, extractedWeight: null, protein: false, genericDrink: false };
  }

  let unitType = "UNIT";
  let portion = null;
  let protein = false;
  if (weightGrams) {
    unitType = "WEIGHT_PORTION";
    portion = weightGrams;
    protein = PROTEIN_RE.test(norm);
  } else if (PROTEIN_RE.test(norm)) {
    unitType = "WEIGHT_PORTION";
    portion = 150;
    protein = true;
  } else if (SIDE_RE.test(norm)) {
    unitType = "WEIGHT_PORTION";
    portion = 150;
  } else if (CHEESE_RE.test(norm)) {
    unitType = "WEIGHT_PORTION";
    portion = 40;
  } else if (SAUCE_VEG_RE.test(norm)) {
    unitType = "WEIGHT_PORTION";
    portion = 30;
  }

  return { name: toTitleCase(working), key: norm, unitType, portion, qty, extractedWeight: weightGrams, protein, genericDrink: false };
}

async function main() {
  loadEnvLocal();
  const useTestInitialStock = process.argv.includes("--initial-stock=test");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    console.error("Missing Supabase environment variables in .env.local.");
    process.exit(1);
  }

  const supabase = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const [prodRes, grpRes, addonRes, invRes] = await Promise.all([
    supabase.from("products").select("*"),
    supabase.from("addon_groups").select("id, product_id, name"),
    supabase.from("addon_items").select("id, group_id, name, linked_product_id"),
    supabase.from("inventory_items").select("id, name, unit_type, portion_weight_grams"),
  ]);

  if (invRes.error) {
    console.error("Failed to read inventory_items (verify migration 0009 was applied):", invRes.error.message);
    process.exit(1);
  }
  if (prodRes.error || grpRes.error || addonRes.error) {
    console.error("Failed to load menu tables.");
    process.exit(1);
  }

  const products = prodRes.data ?? [];
  const groupsById = new Map((grpRes.data ?? []).map((g) => [g.id, g]));
  const addons = addonRes.data ?? [];
  const existingInvByKey = new Map(
    (invRes.data ?? []).map((i) => [normalizeKey(i.name), i])
  );

const PACKAGING_WORDS = new Set([
  "lata", "latinha", "pet", "garrafa", "long", "neck",
  "350ml", "310ml", "220ml", "500ml", "600ml", "1l", "2l", "ml", "litro", "litros",
  "de", "da", "do",
]);

function stripPackaging(norm) {
  return norm.split(" ").filter((t) => t.length >= 2 && !PACKAGING_WORDS.has(t));
}

function hasVariantMismatch(aNorm, bNorm) {
  const re = /\b(zero|sem acucar|diet|light)\b/;
  return re.test(aNorm) !== re.test(bNorm);
}

function findBestCandidate(addonName, candidates) {
  const addonNorm = normalizeKey(addonName);
  if (!addonNorm || addonNorm.length < 3) return null;

  const exact = candidates.find((c) => normalizeKey(c.name) === addonNorm);
  if (exact) return exact;

  const addonTokens = stripPackaging(addonNorm);
  const addonCore = addonTokens.join(" ");
  let best = null;

  for (const cand of candidates) {
    const candNorm = normalizeKey(cand.name);
    if (hasVariantMismatch(addonNorm, candNorm)) continue;
    const candTokens = stripPackaging(candNorm);
    const candCore = candTokens.join(" ");

    if (addonCore && candCore && addonCore === candCore) {
      return cand;
    }

    if (
      candNorm.includes(addonNorm) ||
      addonNorm.includes(candNorm) ||
      (addonCore.length >= 4 && (candCore.includes(addonCore) || addonCore.includes(candCore)))
    ) {
      const score = Math.min(addonCore.length, candCore.length) * 2;
      if (!best || score > best.score) best = { item: cand, score };
      continue;
    }

    const shared = addonTokens.filter((t) => candTokens.includes(t));
    if (shared.length >= 2 && shared.length >= Math.ceil(addonTokens.length * 0.8)) {
      const score = shared.length;
      if (!best || score > best.score) best = { item: cand, score };
    }
  }

  return best ? best.item : null;
}

  let linkedAddonsCount = 0;
  let linkedAddonRecipesCount = 0;
  const productsWithDrinkAddon = new Set();
  const invList = invRes.data ?? [];

  for (const addon of addons) {
    const grp = groupsById.get(addon.group_id);
    if (!grp) continue;
    if (addon.linked_product_id) {
      productsWithDrinkAddon.add(grp.product_id);
      continue;
    }
    const candidates = products.filter((p) => p.id !== grp.product_id);
    const match = findBestCandidate(addon.name, candidates);
    if (match) {
      productsWithDrinkAddon.add(grp.product_id);
      const { error } = await supabase
        .from("addon_items")
        .update({ linked_product_id: match.id })
        .eq("id", addon.id)
        .is("linked_product_id", null);
      if (!error) linkedAddonsCount += 1;
    } else {
      const invMatch = findBestCandidate(addon.name, invList);
      if (invMatch) {
        const { error: recErr } = await supabase
          .from("addon_inventory_recipes")
          .upsert(
            {
              addon_item_id: addon.id,
              inventory_item_id: invMatch.id,
              quantity_consumed: 1,
            },
            { onConflict: "addon_item_id,inventory_item_id" }
          );
        if (!recErr) linkedAddonRecipesCount += 1;
      }
    }
  }

  let createdItemsCount = 0;
  let reusedItemsCount = 0;
  const recipeUpserts = new Map();

  for (const prod of products) {
    const desc = String(prod.description ?? "").trim();
    const titleMult = /\b(triplo|3x)\b/.test(normalizeKey(prod.name))
      ? 3
      : /\b(duplo|2x)\b/.test(normalizeKey(prod.name))
        ? 2
        : 1;

    let ingredients = [];
    if (desc) {
      const clauses = desc
        .replace(/\bp[aã]o\s+com\s+gergelim\b/gi, "__PAO_COM_GERGELIM__")
        .split(/[,;+\n/]|\s+(?:e|com)\s+/gi)
        .map((s) => s.replace(/__PAO_COM_GERGELIM__/g, "Pão com gergelim").trim())
        .filter(Boolean);
      for (const c of clauses) {
        const parsed = parseClause(c);
        if (!parsed) continue;
        if (parsed.genericDrink && productsWithDrinkAddon.has(prod.id)) continue;
        ingredients.push(parsed);
      }
    }

    if (ingredients.length === 0) {
      ingredients = [
        {
          name: prod.name.trim(),
          key: normalizeKey(prod.name),
          unitType: "UNIT",
          portion: null,
          qty: 1,
          extractedWeight: null,
          protein: false,
        },
      ];
    } else if (titleMult > 1) {
      ingredients = ingredients.map((ing) =>
        ing.protein && ing.qty === 1 ? { ...ing, qty: titleMult } : ing
      );
    }

    for (const ing of ingredients) {
      let inv = existingInvByKey.get(ing.key);
      if (!inv) {
        const minQty = ing.unitType === "UNIT" ? 5 : Math.round((ing.portion ?? 100) * 5);
        const initialQty = useTestInitialStock
          ? ing.unitType === "UNIT"
            ? 20
            : Math.round((ing.portion ?? 100) * 20)
          : 0;
        const { data: created, error } = await supabase
          .from("inventory_items")
          .insert({
            name: ing.name,
            unit_type: ing.unitType,
            current_quantity: initialQty,
            portion_weight_grams: ing.portion,
            min_quantity: minQty,
            active: true,
          })
          .select("id, name, unit_type, portion_weight_grams")
          .single();
        if (error || !created) {
          console.error(`Error creating item ${ing.name}:`, error?.message);
          continue;
        }
        inv = created;
        existingInvByKey.set(ing.key, inv);
        createdItemsCount += 1;
      } else {
        reusedItemsCount += 1;
      }

      let effectiveQty = ing.qty;
      if (
        inv.unit_type === "WEIGHT_PORTION" &&
        inv.portion_weight_grams &&
        ing.extractedWeight
      ) {
        effectiveQty =
          Math.round((ing.qty * (ing.extractedWeight / Number(inv.portion_weight_grams))) * 1000) /
          1000;
      }

      const pairKey = `${prod.id}::${inv.id}`;
      recipeUpserts.set(pairKey, (recipeUpserts.get(pairKey) ?? 0) + effectiveQty);
    }
  }

  const rows = Array.from(recipeUpserts.entries()).map(([pairKey, qty]) => {
    const [product_id, inventory_item_id] = pairKey.split("::");
    return { product_id, inventory_item_id, quantity_consumed: qty };
  });

  if (rows.length > 0) {
    const { error } = await supabase
      .from("product_inventory_recipes")
      .upsert(rows, { onConflict: "product_id,inventory_item_id" });
    if (error) {
      console.error("Error upserting product recipes:", error.message);
      process.exit(1);
    }
  }

  console.log(
    JSON.stringify({
      productsAnalyzed: products.length,
      createdItemsCount,
      reusedItemsCount,
      linkedRecipesCount: rows.length,
      linkedAddonsCount,
      linkedAddonRecipesCount,
    })
  );
}

main().catch((err) => {
  console.error("Unexpected seed script failure:", err);
  process.exit(1);
});
