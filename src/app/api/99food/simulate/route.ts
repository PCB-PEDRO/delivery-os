import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/server-admin";
import {
  processNinetyNineFoodWebhookEvent,
  SupabaseNinetyNineFoodRepository,
} from "@/lib/integrations/99food/service";
import { isMissingTableError } from "@/lib/orders/supabase-order-repository";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function POST() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const admin = createAdminClient();
    const [prodRes, recRes] = await Promise.all([
      admin
        .from("products")
        .select("id, name, base_price, external_code, available")
        .eq("available", true)
        .limit(30),
      admin.from("product_inventory_recipes").select("product_id"),
    ]);

    const products = prodRes.error
      ? []
      : (prodRes.data ?? []).map((p) => ({
          id: String(p.id),
          name: String(p.name),
          base_price: Number(p.base_price ?? 0),
          external_code: p.external_code ? String(p.external_code) : null,
        }));

    const recipeProductIds = new Set<string>(
      !recRes.error && Array.isArray(recRes.data) && !isMissingTableError(recRes.error)
        ? recRes.data.map((r) => String(r.product_id))
        : []
    );

    const sortedProducts = [...products].sort((a, b) => {
      const scoreA =
        (a.external_code ? 2 : 0) + (recipeProductIds.has(a.id) ? 1 : 0);
      const scoreB =
        (b.external_code ? 2 : 0) + (recipeProductIds.has(b.id) ? 1 : 0);
      return scoreB - scoreA;
    });

    const chosen = sortedProducts.slice(0, 2);
    const items =
      chosen.length > 0
        ? chosen.map((p, idx) => ({
            external_code: p.external_code ?? undefined,
            name: p.name,
            quantity: idx === 0 ? 1 : 1,
            unit_price: p.base_price,
            notes: idx === 0 ? "Pedido simulado 99Food" : null,
            options: [],
          }))
        : [
            {
              name: "Combo Burger 99Food (Simulado)",
              quantity: 1,
              unit_price: 34.9,
              notes: "Pedido simulado 99Food",
              options: [],
            },
          ];

    const subtotal = items.reduce(
      (sum, it) => sum + it.unit_price * it.quantity,
      0
    );
    const deliveryFee = 6;
    const randSuffix = Math.floor(1000 + Math.random() * 9000);
    const externalOrderId = `sim-99food-${Date.now()}-${randSuffix}`;

    const eventPayload = {
      event_type: "ORDER_CREATED" as const,
      order: {
        external_order_id: externalOrderId,
        display_code: String(randSuffix),
        delivery_mode: "OWN_DELIVERY" as const,
        customer: {
          name: "Mariana Oliveira",
          phone: "82998765432",
        },
        address: {
          street: "Av. Sílvio Carlos Viana",
          number: "1840",
          complement: "Apto 302",
          reference: "Próximo ao calçadão",
          neighborhood: "Ponta Verde",
        },
        payment: {
          method: "ONLINE" as const,
          is_prepaid: true,
        },
        items,
        subtotal,
        delivery_fee: deliveryFee,
        discount_amount: 0,
        total: Math.round((subtotal + deliveryFee) * 100) / 100,
        notes: "Simulação de pedido via painel 99Food",
      },
    };

    const result = await processNinetyNineFoodWebhookEvent(
      eventPayload,
      new SupabaseNinetyNineFoodRepository()
    );

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json(
      {
        orderId: result.orderId,
        displayNumber: result.displayNumber,
        externalOrderId,
        action: result.action,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[POST /api/99food/simulate] Error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erro ao simular pedido 99Food.",
      },
      { status: 500 }
    );
  }
}
