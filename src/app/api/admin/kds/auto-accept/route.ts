import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";
import { parseAdminJson } from "@/lib/auth/admin-crud";
import { requireStaffApi } from "@/lib/auth/server-admin";
import {
  mergeStoreSettings,
  normalizeStoreSettings,
} from "@/lib/domain/store-settings";
import { createAdminClient } from "@/lib/supabase/admin";
import { queryCanonicalStoreSettingsRow } from "@/lib/supabase/store-settings";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

const toggleAutoAcceptSchema = z
  .object({
    enabled: z.boolean(),
  })
  .strict();

export async function PATCH(request: Request) {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;

  const json = await parseAdminJson(request);
  if (!json.ok) return json.response;

  const parsed = toggleAutoAcceptSchema.safeParse(json.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Informe { enabled: boolean } válido." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const admin = createAdminClient();
  const { data: existing, error: existingError } =
    await queryCanonicalStoreSettingsRow(
      admin as unknown as Parameters<typeof queryCanonicalStoreSettingsRow>[0],
      "*"
    );

  if (existingError) {
    console.error(
      "[PATCH /api/admin/kds/auto-accept] Erro ao consultar store_settings:",
      existingError
    );
    return NextResponse.json(
      { error: "Erro ao consultar configurações da loja." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const existingNormalized = normalizeStoreSettings(existing);
  const merged = mergeStoreSettings(existingNormalized, {
    features_json: {
      auto_accept_orders: parsed.data.enabled,
    },
  });

  const existingId =
    existing && typeof existing.id === "string" && existing.id.trim().length > 0
      ? existing.id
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
      console.error(
        "[PATCH /api/admin/kds/auto-accept] Erro ao atualizar store_settings:",
        updateError
      );
      return NextResponse.json(
        { error: "Erro ao salvar aceite automático." },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }

    try {
      revalidatePath("/admin");
      revalidatePath("/admin/personalizacao");
      revalidatePath("/admin/configuracoes");
    } catch {
      // Ignore revalidation errors outside Next.js request context (e.g., tests)
    }

    const updatedNormalized = normalizeStoreSettings({
      features_json: updated?.features_json,
    });
    return NextResponse.json(
      { autoAcceptOrders: updatedNormalized.features_json.auto_accept_orders },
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
    console.error(
      "[PATCH /api/admin/kds/auto-accept] Erro ao criar store_settings:",
      insertError
    );
    return NextResponse.json(
      { error: "Erro ao salvar aceite automático." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  try {
    revalidatePath("/admin");
    revalidatePath("/admin/personalizacao");
    revalidatePath("/admin/configuracoes");
  } catch {
    // Ignore revalidation errors outside Next.js request context (e.g., tests)
  }

  const insertedNormalized = normalizeStoreSettings({
    features_json: inserted?.features_json,
  });
  return NextResponse.json(
    { autoAcceptOrders: insertedNormalized.features_json.auto_accept_orders },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
