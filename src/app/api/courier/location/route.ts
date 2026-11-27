import { NextResponse } from "next/server";
import { requireCourierApi } from "@/lib/auth/server-courier";
import { courierLocationSchema } from "@/lib/domain/courier";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  const auth = await requireCourierApi();
  if (!auth.ok) return auth.response;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const parsed = courierLocationSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Coordenadas inválidas." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const payload = {
    courier_id: auth.user.id,
    lat: parsed.data.lat,
    lng: parsed.data.lng,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await admin
    .from("courier_locations")
    .upsert(payload, { onConflict: "courier_id" })
    .select("*")
    .single();

  if (error) {
    return NextResponse.json(
      { error: "Falha ao atualizar localização GPS." },
      { status: 500 }
    );
  }

  return NextResponse.json({ location: data });
}
