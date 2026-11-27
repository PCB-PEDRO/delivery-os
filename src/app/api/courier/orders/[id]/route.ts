import { NextResponse } from "next/server";
import { requireCourierApi } from "@/lib/auth/server-courier";
import {
  canCourierTransitionOrder,
  courierOrderPatchSchema,
} from "@/lib/domain/courier";
import { syncStatusToIfood } from "@/lib/ifood/sync";
import { createAdminClient } from "@/lib/supabase/admin";
import type { DeliveryType, OrderStatus } from "@/types/database";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireCourierApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const parsed = courierOrderPatchSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Status inválido." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: order, error: fetchError } = await admin
    .from("orders")
    .select("id, status, courier_id, delivered_at")
    .eq("id", id)
    .maybeSingle();

  if (fetchError || !order) {
    return NextResponse.json(
      { error: "Pedido não encontrado." },
      { status: 404 }
    );
  }

  const check = canCourierTransitionOrder({
    orderCourierId: order.courier_id,
    actingUserId: auth.user.id,
    currentStatus: order.status as OrderStatus,
    nextStatus: parsed.data.status,
  });

  if (!check.allowed) {
    return NextResponse.json(
      { error: check.error ?? "Ação não permitida." },
      { status: check.httpStatus }
    );
  }

  const updateData: Record<string, unknown> = {
    status: parsed.data.status,
  };
  if (parsed.data.status === "CONCLUDED") {
    updateData.delivered_at = new Date().toISOString();
  }

  const { data: updated, error: updateError } = await admin
    .from("orders")
    .update(updateData)
    .eq("id", id)
    .eq("courier_id", auth.user.id)
    .select("*")
    .single();

  if (updateError) {
    return NextResponse.json(
      { error: "Erro ao atualizar entrega." },
      { status: 500 }
    );
  }

  const ifoodSync = await syncStatusToIfood(
    {
      origin: String(updated.origin ?? "OWN_MENU"),
      external_id: updated.external_id ?? null,
      delivery_type: updated.delivery_type as DeliveryType,
    },
    parsed.data.status
  );

  return NextResponse.json({ order: updated, ifoodSync });
}
