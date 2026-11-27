import { NextResponse } from "next/server";
import { handleAdminCreate } from "@/lib/auth/admin-crud";
import { requireAdminApi } from "@/lib/auth/server-admin";
import { neighborhoodSchema } from "@/lib/domain/admin-schemas";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("neighborhoods")
    .select("*")
    .order("name", { ascending: true });

  if (error) {
    return NextResponse.json(
      { error: "Erro ao carregar bairros." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    neighborhoods: (data ?? []).map((n) => ({
      ...n,
      delivery_fee: Number(n.delivery_fee),
      courier_fee: Number(n.courier_fee),
      estimated_minutes: Number(n.estimated_minutes),
    })),
  });
}

export async function POST(request: Request) {
  return handleAdminCreate(
    request,
    "neighborhoods",
    neighborhoodSchema,
    "neighborhood"
  );
}
