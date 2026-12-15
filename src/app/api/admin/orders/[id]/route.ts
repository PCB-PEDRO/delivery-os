import { NextResponse } from "next/server";
import { requireStaffApi } from "@/lib/auth/server-admin";
import { updateOrderAdminSchema } from "@/lib/domain/admin-schemas";
import { canTransitionOrderStatus } from "@/lib/domain/order-status";
import { syncStatusToIfood } from "@/lib/ifood/sync";
import { syncStatusToNinetyNineFood } from "@/lib/integrations/99food/service";
import { safeRestoreInventoryForCanceledOrder } from "@/lib/orders/inventory-service";
import { safeNotifyOrderStatusChange } from "@/lib/orders/tracking-service";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSafeUuid } from "@/lib/utils/security";
import type {
  DeliveryType,
  OrderDeliveryType,
  OrderStatus,
} from "@/types/database";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isSafeUuid(id)) {
    return NextResponse.json(
      { error: "ID de pedido inválido." },
      { status: 400 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const parsed = updateOrderAdminSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Dados inválidos." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  const { data: currentOrder, error: fetchError } = await admin
    .from("orders")
    .select(
      "id, status, delivery_type, courier_id, delivered_at, origin, external_id, payment_status"
    )
    .eq("id", id)
    .maybeSingle();

  if (fetchError || !currentOrder) {
    return NextResponse.json(
      { error: "Pedido não encontrado." },
      { status: 404 }
    );
  }

  const updatePayload: Record<string, unknown> = {};

  if (parsed.data.status !== undefined) {
    const valid = canTransitionOrderStatus(
      currentOrder.status as OrderStatus,
      parsed.data.status,
      currentOrder.delivery_type as OrderDeliveryType
    );

    if (!valid) {
      return NextResponse.json(
        {
          error: `Transição de status inválida (${currentOrder.status} -> ${parsed.data.status}).`,
        },
        { status: 400 }
      );
    }

    updatePayload.status = parsed.data.status;
    if (parsed.data.status === "CONCLUDED") {
      const nowIso = new Date().toISOString();
      updatePayload.delivered_at = nowIso;
      const currentPaymentStatus =
        "payment_status" in currentOrder ? currentOrder.payment_status : null;
      if (
        currentPaymentStatus !== "PAID" &&
        currentPaymentStatus !== "PAY_LATER"
      ) {
        updatePayload.payment_status = "PAID";
        updatePayload.paid_at = nowIso;
      }
    }
  }

  if (parsed.data.courier_id !== undefined) {
    if (parsed.data.courier_id !== null) {
      const { data: courier } = await admin
        .from("profiles")
        .select("id, role, active")
        .eq("id", parsed.data.courier_id)
        .maybeSingle();

      if (!courier || courier.role !== "COURIER" || !courier.active) {
        return NextResponse.json(
          { error: "Entregador inválido ou inativo." },
          { status: 400 }
        );
      }
    }
    updatePayload.courier_id = parsed.data.courier_id;
  }

  if (Object.keys(updatePayload).length === 0) {
    return NextResponse.json(
      { error: "Nenhuma alteração informada." },
      { status: 400 }
    );
  }

  let updateQuery = admin.from("orders").update(updatePayload).eq("id", id);
  if (parsed.data.status !== undefined) {
    updateQuery = updateQuery.eq("status", currentOrder.status);
  }

  const { data: updated, error: updateError } = await updateQuery
    .select("*")
    .single();

  if (updateError || !updated) {
    if (updateError?.code === "PGRST116" || (!updateError && !updated)) {
      return NextResponse.json(
        {
          error:
            "O status do pedido foi alterado por outra ação. Atualize a tela.",
        },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: "Erro ao atualizar pedido." },
      { status: 500 }
    );
  }

  if (
    parsed.data.status === "CANCELLED" &&
    currentOrder.status !== "CANCELLED"
  ) {
    await safeRestoreInventoryForCanceledOrder(id, auth.user.id);
  }

  let ifoodSync = null;
  let ninetyNineFoodSync = null;
  if (parsed.data.status !== undefined) {
    const orderContext = {
      origin: String(updated.origin ?? currentOrder.origin),
      external_id: updated.external_id ?? currentOrder.external_id ?? null,
      delivery_type: updated.delivery_type as DeliveryType,
    };

    ifoodSync = await syncStatusToIfood(orderContext, parsed.data.status);
    try {
      ninetyNineFoodSync = await syncStatusToNinetyNineFood(
        orderContext,
        parsed.data.status
      );
    } catch (err) {
      console.warn("[PATCH /api/admin/orders/[id]] Non-blocking 99Food sync error:", err);
    }

    await safeNotifyOrderStatusChange({
      id: String(updated.id ?? id),
      status: parsed.data.status,
      tracking_token:
        typeof updated.tracking_token === "string"
          ? updated.tracking_token
          : null,
    });
  }

  return NextResponse.json({ order: updated, ifoodSync, ninetyNineFoodSync });
}
