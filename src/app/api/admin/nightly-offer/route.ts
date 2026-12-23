import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { parseAdminJson } from "@/lib/auth/admin-crud";
import { requireAdminApi } from "@/lib/auth/server-admin";
import { nightlyOfferMutationSchema } from "@/lib/domain/admin-schemas";
import {
  DEFAULT_NIGHTLY_OFFER_BADGE,
  getNightlyOfferProductIds,
} from "@/lib/domain/nightly-offer";
import {
  mergeStoreSettings,
  normalizeStoreSettings,
} from "@/lib/domain/store-settings";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeDeleteReplacedStorageObject } from "@/lib/supabase/storage-cleanup";
import { queryCanonicalStoreSettingsRow } from "@/lib/supabase/store-settings";
import { roundCurrency } from "@/lib/utils/currency";
import { isSafeUuid } from "@/lib/utils/security";
import type { NightlyOfferConfig } from "@/types/database";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

function revalidateNightlyOfferPaths() {
  try {
    revalidatePath("/");
    revalidatePath("/cardapio");
    revalidatePath("/garcom");
    revalidatePath("/admin/cardapio");
  } catch (err) {
    console.warn("[nightly-offer] revalidatePath fallback:", err);
  }
}

export async function PATCH(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const json = await parseAdminJson(request);
  if (!json.ok) return json.response;

  const parsed = nightlyOfferMutationSchema.safeParse(json.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Dados da oferta inválidos." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const admin = createAdminClient();
  const { data: existingSettings, error: settingsError } =
    await queryCanonicalStoreSettingsRow(
      admin as unknown as Parameters<typeof queryCanonicalStoreSettingsRow>[0],
      "*"
    );

  if (settingsError) {
    console.error("[PATCH /api/admin/nightly-offer] settings error:", settingsError);
    return NextResponse.json(
      { error: "Erro ao consultar configurações da loja." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const normalizedExisting = normalizeStoreSettings(existingSettings);
  const previousPromoImageUrl =
    normalizedExisting.features_json.nightly_offer?.promo_image_url ?? null;

  const badgeText =
    parsed.data.badge_text?.trim().slice(0, 32) || DEFAULT_NIGHTLY_OFFER_BADGE;

  let nextOffer: NightlyOfferConfig = {
    enabled: false,
    product_id: null,
    product_ids: [],
    title: null,
    description: null,
    promo_price: null,
    promo_image_url: null,
    badge_text: badgeText,
  };

  if (parsed.data.enabled) {
    const candidateIds = getNightlyOfferProductIds({
      product_id: parsed.data.product_id,
      product_ids: parsed.data.product_ids,
    });

    if (candidateIds.length === 0) {
      return NextResponse.json(
        { error: "Selecione pelo menos 1 produto válido para a Oferta da Noite." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    for (const pid of candidateIds) {
      if (!isSafeUuid(pid)) {
        return NextResponse.json(
          { error: "Um ou mais produtos selecionados são inválidos." },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
    }

    const { data: productsData, error: prodError } = await admin
      .from("products")
      .select("id, name, base_price, image_url, available")
      .in("id", candidateIds);

    if (prodError) {
      console.error("[PATCH /api/admin/nightly-offer] product error:", prodError);
      return NextResponse.json(
        { error: "Erro ao validar os produtos selecionados." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const productRows = Array.isArray(productsData) ? productsData : [];
    const byId = new Map(productRows.map((row) => [String(row.id), row]));
    const orderedProducts = candidateIds
      .map((id) => byId.get(id))
      .filter((row): row is NonNullable<typeof row> => Boolean(row));

    if (orderedProducts.length !== candidateIds.length) {
      return NextResponse.json(
        { error: "Um ou mais produtos selecionados não foram encontrados no cardápio." },
        { status: 404, headers: NO_STORE_HEADERS }
      );
    }

    const rawPromoPrice = parsed.data.promo_price;
    const promoPrice =
      typeof rawPromoPrice === "number" && Number.isFinite(rawPromoPrice)
        ? roundCurrency(rawPromoPrice)
        : 0;

    if (promoPrice <= 0) {
      return NextResponse.json(
        { error: "Informe um valor promocional maior que zero." },
        { status: 400, headers: NO_STORE_HEADERS }
      );
    }

    for (const product of orderedProducts) {
      const originalPrice = roundCurrency(Number(product.base_price ?? 0));
      if (originalPrice <= 0) {
        return NextResponse.json(
          {
            error: `O produto "${product.name}" tem preço base R$ 0,00 (precificado por sabor/opção) e não suporta Oferta da Noite por valor fixo.`,
          },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }

      if (promoPrice >= originalPrice) {
        return NextResponse.json(
          {
            error: `O valor promocional deve ser menor que o preço original de "${product.name}" (R$ ${originalPrice.toFixed(2).replace(".", ",")}).`,
          },
          { status: 400, headers: NO_STORE_HEADERS }
        );
      }
    }

    const nextPromoImage = parsed.data.promo_image_url?.trim() || null;
    const title = parsed.data.title?.trim().slice(0, 60) || null;
    const description = parsed.data.description?.trim().slice(0, 140) || null;
    const orderedIds = orderedProducts.map((p) => String(p.id));

    nextOffer = {
      enabled: true,
      product_id: orderedIds[0] ?? null,
      product_ids: orderedIds,
      title,
      description,
      promo_price: promoPrice,
      promo_image_url: nextPromoImage,
      badge_text: badgeText,
    };
  }

  const merged = mergeStoreSettings(normalizedExisting, {
    features_json: {
      nightly_offer: nextOffer,
    },
  });

  const existingId =
    existingSettings &&
    typeof existingSettings.id === "string" &&
    existingSettings.id.trim().length > 0
      ? existingSettings.id
      : null;

  const nowIso = new Date().toISOString();

  if (existingId) {
    const { data: updated, error: updateError } = await admin
      .from("store_settings")
      .update({
        features_json: merged.features_json,
        updated_at: nowIso,
      })
      .eq("id", existingId)
      .select("features_json")
      .single();

    if (updateError) {
      console.error("[PATCH /api/admin/nightly-offer] update error:", updateError);
      return NextResponse.json(
        { error: "Erro ao salvar a Oferta da Noite." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const persistedOffer =
      normalizeStoreSettings({ features_json: updated?.features_json })
        .features_json.nightly_offer ?? nextOffer;

    if (
      previousPromoImageUrl &&
      previousPromoImageUrl !== persistedOffer.promo_image_url
    ) {
      await safeDeleteReplacedStorageObject(
        previousPromoImageUrl,
        persistedOffer.promo_image_url
      );
    }

    revalidateNightlyOfferPaths();
    return NextResponse.json(
      { nightlyOffer: persistedOffer },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  const insertPayload = {
    name: merged.name,
    description: merged.description,
    logo_url: merged.logo_url,
    banner_url: merged.banner_url,
    favicon_url: merged.favicon_url,
    whatsapp: merged.whatsapp,
    instagram_url: merged.instagram_url,
    address_text: merged.address_text,
    is_open: merged.is_open,
    manual_override: merged.manual_override ?? "AUTO",
    opening_hours_json: merged.opening_hours_json,
    min_order_value: merged.min_order_value,
    free_delivery_min_value: merged.free_delivery_min_value,
    auto_accept_ifood: merged.auto_accept_ifood,
    theme_json: merged.theme_json,
    features_json: merged.features_json,
    updated_at: nowIso,
  };

  const { data: inserted, error: insertError } = await admin
    .from("store_settings")
    .insert(insertPayload)
    .select("features_json")
    .single();

  if (insertError) {
    console.error("[PATCH /api/admin/nightly-offer] insert error:", insertError);
    return NextResponse.json(
      { error: "Erro ao salvar a Oferta da Noite." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const persistedOffer =
    normalizeStoreSettings({ features_json: inserted?.features_json })
      .features_json.nightly_offer ?? nextOffer;

  revalidateNightlyOfferPaths();
  return NextResponse.json(
    { nightlyOffer: persistedOffer },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
