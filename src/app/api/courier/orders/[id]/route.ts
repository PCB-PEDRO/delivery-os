import { NextResponse } from "next/server";
import { requireCourierApi } from "@/lib/auth/server-courier";
import {
  buildCourierStatusUpdatePayload,
  canCourierTransitionOrder,
  courierOrderPatchSchema,
} from "@/lib/domain/courier";
import { syncStatusToIfood } from "@/lib/ifood/sync";
import { safeNotifyOrderStatusChange } from "@/lib/orders/tracking-service";
import { createAdminClient } from "@/lib/supabase/admin";
import type {
  DeliveryType,
  OrderPaymentMethod,
  OrderPaymentStatus,
  OrderStatus,
} from "@/types/database";

export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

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
    return NextResponse.json(
      { error: "JSON inválido." },
      { status: 400, headers: NO_STORE }
    );
  }

  const parsed = courierOrderPatchSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Status inválido." },
      { status: 400, headers: NO_STORE }
    );
  }

  const admin = createAdminClient();
  const { data: order, error: fetchError } = await admin
    .from("orders")
    .select(
      "id, status, courier_id, delivered_at, payment_status, payment_method"
    )
    .eq("id", id)
    .maybeSingle();

  if (fetchError || !order) {
    return NextResponse.json(
      { error: "Pedido não encontrado." },
      { status: 404, headers: NO_STORE }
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
      { status: check.httpStatus, headers: NO_STORE }
    );
  }

  const updateData = buildCourierStatusUpdatePayload(
    {
      payment_status:
        (order.payment_status as OrderPaymentStatus | null) ?? null,
      payment_method: order.payment_method as OrderPaymentMethod,
    },
    parsed.data.status
  );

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
      { status: 500, headers: NO_STORE }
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

  await safeNotifyOrderStatusChange({
    id: String(updated.id ?? id),
    status: parsed.data.status,
    tracking_token:
      typeof updated.tracking_token === "string" ? updated.tracking_token : null,
  });

  return NextResponse.json(
    { order: updated, ifoodSync },
    { headers: NO_STORE }
  );
}
