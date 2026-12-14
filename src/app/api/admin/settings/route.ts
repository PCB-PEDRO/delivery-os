import { NextResponse } from "next/server";
import { parseAdminJson } from "@/lib/auth/admin-crud";
import { requireAdminApi } from "@/lib/auth/server-admin";
import { storeSettingsUpdateSchema } from "@/lib/domain/admin-schemas";
import { getIfoodConfigStatus } from "@/lib/ifood/config";
import { getNinetyNineFoodConfigStatus } from "@/lib/integrations/99food/config";
import { mockStoreSettings } from "@/lib/mock-data";
import { createAdminClient } from "@/lib/supabase/admin";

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
    return NextResponse.json(
      { error: "Erro ao carregar configurações da loja." },
      { status: 500 }
    );
  }

  const ifoodConfig = getIfoodConfigStatus();
  const ninetyNineFoodConfig = getNinetyNineFoodConfigStatus();

  if (!data) {
    return NextResponse.json({
      settings: mockStoreSettings,
      ifoodConfig,
      ninetyNineFoodConfig,
    });
  }

  return NextResponse.json({
    ifoodConfig,
    ninetyNineFoodConfig,
    settings: {
      ...mockStoreSettings,
      ...data,
      min_order_value: Number(data.min_order_value ?? 0),
      free_delivery_min_value:
        data.free_delivery_min_value !== null &&
        data.free_delivery_min_value !== undefined
          ? Number(data.free_delivery_min_value)
          : null,
      ninety_nine_food_enabled: Boolean(data.ninety_nine_food_enabled ?? false),
      ninety_nine_food_store_id: data.ninety_nine_food_store_id
        ? String(data.ninety_nine_food_store_id)
        : null,
      ninety_nine_food_auto_accept: Boolean(
        data.ninety_nine_food_auto_accept ?? false
      ),
    },
  });
}

export async function PUT(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const json = await parseAdminJson(request);
  if (!json.ok) return json.response;

  const parsed = storeSettingsUpdateSchema.safeParse(json.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Configurações inválidas." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: existing } = await admin
    .from("store_settings")
    .select("id")
    .limit(1)
    .maybeSingle();

  const payload = {
    ...parsed.data,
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
      return NextResponse.json(
        { error: "Erro ao salvar configurações." },
        { status: 500 }
      );
    }

    return NextResponse.json({ settings: updateRes.data });
  }

  const { data, error } = await admin
    .from("store_settings")
    .insert(payload)
    .select("*")
    .single();

  if (error) {
    return NextResponse.json(
      { error: "Erro ao criar configurações." },
      { status: 500 }
    );
  }

  return NextResponse.json({ settings: data });
}
