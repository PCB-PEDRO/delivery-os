import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { parseAdminJson } from "@/lib/auth/admin-crud";
import { requireAdminApi } from "@/lib/auth/server-admin";
import { storeSettingsUpdateSchema } from "@/lib/domain/admin-schemas";
import { normalizeStoreSettings } from "@/lib/domain/store-settings";
import { getIfoodConfigStatus } from "@/lib/ifood/config";
import { getNinetyNineFoodConfigStatus } from "@/lib/integrations/99food/config";
import { createAdminClient } from "@/lib/supabase/admin";
import { getContrastTextColor } from "@/lib/utils/theme";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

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
    // Non-blocking in contexts without Next static generation store
    console.warn("[admin/settings] revalidatePath fallback:", err);
  }
}

export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("store_settings")
    .select("*")
    .limit(1)
    .maybeSingle();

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
      settings: normalizeStoreSettings(
        (data ?? null) as Record<string, unknown> | null
      ),
    },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

async function handleSaveSettings(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const json = await parseAdminJson(request);
  if (!json.ok) return json.response;

  const parsed = storeSettingsUpdateSchema.safeParse(json.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Configurações inválidas." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const admin = createAdminClient();
  const { data: existing, error: existingError } = await admin
    .from("store_settings")
    .select("id")
    .limit(1)
    .maybeSingle();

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

  const normalizedTheme = {
    ...parsed.data.theme_json,
    primary_contrast_color: getContrastTextColor(
      parsed.data.theme_json.primary_color
    ),
  };

  const payload = {
    ...parsed.data,
    theme_json: normalizedTheme,
    updated_at: new Date().toISOString(),
  };

  if (existing?.id) {
    let updateRes = await admin
      .from("store_settings")
      .update(payload)
      .eq("id", existing.id)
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
        .eq("id", existing.id)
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

    revalidateCustomizationPaths();
    return NextResponse.json(
      {
        settings: normalizeStoreSettings(
          updateRes.data as Record<string, unknown>
        ),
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
  return handleSaveSettings(request);
}

export async function PATCH(request: Request) {
  return handleSaveSettings(request);
}
