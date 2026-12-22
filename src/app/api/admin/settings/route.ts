import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import type { z } from "zod";
import { parseAdminJson } from "@/lib/auth/admin-crud";
import { requireAdminApi } from "@/lib/auth/server-admin";
import {
  storeSettingsPatchSchema,
  storeSettingsUpdateSchema,
} from "@/lib/domain/admin-schemas";
import {
  mergeStoreSettings,
  normalizeStoreSettings,
  type StoreSettingsPartialPatch,
} from "@/lib/domain/store-settings";
import { getIfoodConfigStatus } from "@/lib/ifood/config";
import { getNinetyNineFoodConfigStatus } from "@/lib/integrations/99food/config";
import { createAdminClient } from "@/lib/supabase/admin";
import { safeDeleteReplacedStorageObject } from "@/lib/supabase/storage-cleanup";
import { queryCanonicalStoreSettingsRow } from "@/lib/supabase/store-settings";
import { getContrastTextColor } from "@/lib/utils/theme";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

const FIELD_LABELS: Record<string, string> = {
  name: "Nome da Loja",
  description: "Bio / Descrição Curta",
  logo_url: "Logo da Loja",
  banner_url: "Banner de Capa",
  favicon_url: "Favicon",
  whatsapp: "WhatsApp de Pedidos",
  instagram_url: "Instagram",
  address_text: "Endereço Físico",
  min_order_value: "Pedido Mínimo",
  free_delivery_min_value: "Frete Grátis Acima de",
  opening_hours_json: "Grade de Horários",
  "theme_json.primary_color": "Cor Primária",
  "theme_json.secondary_color": "Cor Secundária",
  "theme_json.background_color": "Cor de Fundo",
  "theme_json.text_color": "Cor do Texto",
  "theme_json.promo_banners": "Banners Promocionais",
  "features_json.enable_delivery": "Modalidade de Pedido",
  "features_json.payment_methods": "Formas de Pagamento",
  "features_json.pix_key": "Chave PIX",
  "features_json.closed_message": "Mensagem de Loja Fechada",
  "features_json.footer_message": "Mensagem de Rodapé",
  "features_json.receipt_footer_text": "Rodapé do Cupom 80mm",
};

function formatZodIssues(issues: z.ZodIssue[]): {
  error: string;
  fieldErrors: Record<string, string>;
} {
  const fieldErrors: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.join(".") || "_root";
    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  const first = issues[0];
  const firstKey = first?.path.join(".") ?? "";
  const label = FIELD_LABELS[firstKey];
  const baseMessage = first?.message ?? "Configurações inválidas.";
  const error = label ? `${label}: ${baseMessage}` : baseMessage;
  return { error, fieldErrors };
}

function revalidateCustomizationPaths() {
  try {
    revalidatePath("/", "layout");
    revalidatePath("/");
    revalidatePath("/cardapio");
    revalidatePath("/pedido/[token]", "page");
    revalidatePath("/admin/personalizacao");
    revalidatePath("/admin/configuracoes");
    revalidatePath("/admin");
    revalidatePath("/garcom");
  } catch (err) {
    console.warn("[admin/settings] revalidatePath fallback:", err);
  }
}

export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  const { data, error } = await queryCanonicalStoreSettingsRow(
    admin as unknown as Parameters<typeof queryCanonicalStoreSettingsRow>[0],
    "*"
  );

  if (error) {
    console.error("[GET /api/admin/settings] Supabase error:", error);
    return NextResponse.json(
      { error: "Erro ao carregar configurações da loja." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const ifoodConfig = getIfoodConfigStatus();
  const ninetyNineFoodConfig = getNinetyNineFoodConfigStatus();

  return NextResponse.json(
    {
      ifoodConfig,
      ninetyNineFoodConfig,
      settings: normalizeStoreSettings(data),
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

async function handleSaveSettings(request: Request, isPartialPatch: boolean) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const json = await parseAdminJson(request);
  if (!json.ok) return json.response;

  const admin = createAdminClient();
  const { data: existing, error: existingError } =
    await queryCanonicalStoreSettingsRow(
      admin as unknown as Parameters<typeof queryCanonicalStoreSettingsRow>[0],
      "*"
    );

  if (existingError) {
    console.error(
      "[SAVE /api/admin/settings] Erro ao consultar store_settings:",
      existingError
    );
    return NextResponse.json(
      { error: "Erro ao consultar configurações existentes." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const existingNormalized = normalizeStoreSettings(existing);
  let validatedFull: z.infer<typeof storeSettingsUpdateSchema>;

  if (isPartialPatch) {
    const partialParsed = storeSettingsPatchSchema.safeParse(json.data);
    if (!partialParsed.success) {
      return NextResponse.json(formatZodIssues(partialParsed.error.issues), {
        status: 400,
        headers: NO_STORE_HEADERS,
      });
    }

    const merged = mergeStoreSettings(
      existingNormalized,
      partialParsed.data as StoreSettingsPartialPatch
    );

    const fullCheck = storeSettingsUpdateSchema.safeParse({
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
      ninety_nine_food_enabled: merged.ninety_nine_food_enabled,
      ninety_nine_food_store_id: merged.ninety_nine_food_store_id,
      ninety_nine_food_auto_accept: merged.ninety_nine_food_auto_accept,
      theme_json: merged.theme_json,
      features_json: merged.features_json,
    });

    if (!fullCheck.success) {
      return NextResponse.json(formatZodIssues(fullCheck.error.issues), {
        status: 400,
        headers: NO_STORE_HEADERS,
      });
    }
    validatedFull = fullCheck.data;
  } else {
    const parsed = storeSettingsUpdateSchema.safeParse(json.data);
    if (!parsed.success) {
      return NextResponse.json(formatZodIssues(parsed.error.issues), {
        status: 400,
        headers: NO_STORE_HEADERS,
      });
    }
    validatedFull = parsed.data;
  }

  const normalizedTheme = {
    ...validatedFull.theme_json,
    primary_contrast_color: getContrastTextColor(
      validatedFull.theme_json.primary_color
    ),
  };

  const payload = {
    ...validatedFull,
    theme_json: normalizedTheme,
    updated_at: new Date().toISOString(),
  };

  const existingId =
    existing && typeof existing.id === "string" && existing.id.trim().length > 0
      ? existing.id
      : null;

  if (existingId) {
    let updateRes = await admin
      .from("store_settings")
      .update(payload)
      .eq("id", existingId)
      .select("*")
      .single();

    if (updateRes.error && updateRes.error.code === "42703") {
      // Fallback before migration 0010 adds ninety_nine_food_* columns
      const legacyPayload: Record<string, unknown> = { ...payload };
      delete legacyPayload.ninety_nine_food_enabled;
      delete legacyPayload.ninety_nine_food_store_id;
      delete legacyPayload.ninety_nine_food_auto_accept;
      updateRes = await admin
        .from("store_settings")
        .update(legacyPayload)
        .eq("id", existingId)
        .select("*")
        .single();
    }

    if (updateRes.error) {
      console.error(
        "[SAVE /api/admin/settings] Erro ao atualizar store_settings:",
        updateRes.error
      );
      return NextResponse.json(
        { error: "Erro ao salvar configurações." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    const updatedRow = updateRes.data as Record<string, unknown>;
    if (existing) {
      await Promise.allSettled([
        safeDeleteReplacedStorageObject(
          typeof existing.logo_url === "string" ? existing.logo_url : null,
          typeof updatedRow.logo_url === "string" ? updatedRow.logo_url : null
        ),
        safeDeleteReplacedStorageObject(
          typeof existing.banner_url === "string" ? existing.banner_url : null,
          typeof updatedRow.banner_url === "string"
            ? updatedRow.banner_url
            : null
        ),
        safeDeleteReplacedStorageObject(
          typeof existing.favicon_url === "string"
            ? existing.favicon_url
            : null,
          typeof updatedRow.favicon_url === "string"
            ? updatedRow.favicon_url
            : null
        ),
      ]);
    }

    revalidateCustomizationPaths();
    return NextResponse.json(
      {
        settings: normalizeStoreSettings(updatedRow),
      },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  let insertRes = await admin
    .from("store_settings")
    .insert(payload)
    .select("*")
    .single();

  if (insertRes.error && insertRes.error.code === "42703") {
    const legacyPayload: Record<string, unknown> = { ...payload };
    delete legacyPayload.ninety_nine_food_enabled;
    delete legacyPayload.ninety_nine_food_store_id;
    delete legacyPayload.ninety_nine_food_auto_accept;
    insertRes = await admin
      .from("store_settings")
      .insert(legacyPayload)
      .select("*")
      .single();
  }

  if (insertRes.error) {
    console.error(
      "[SAVE /api/admin/settings] Erro ao criar store_settings:",
      insertRes.error
    );
    return NextResponse.json(
      { error: "Erro ao criar configurações." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  revalidateCustomizationPaths();
  return NextResponse.json(
    {
      settings: normalizeStoreSettings(
        insertRes.data as Record<string, unknown>
      ),
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

export async function PUT(request: Request) {
  return handleSaveSettings(request, false);
}

export async function PATCH(request: Request) {
  return handleSaveSettings(request, true);
}
