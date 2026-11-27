import { notFound, redirect } from "next/navigation";
import { ThermalReceipt } from "@/components/admin/thermal-receipt";
import { getAdminSession } from "@/lib/auth/server-admin";
import { parseReceiptType } from "@/lib/domain/receipt";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStorefrontData } from "@/lib/supabase/storefront";
import type { Order, OrderItem } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function OrderThermalReceiptPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ autoprint?: string; type?: string }>;
}) {
  const session = await getAdminSession();
  if (!session.allowed) {
    redirect("/admin/login");
  }

  const { id } = await params;
  const { autoprint, type } = await searchParams;
  const receiptType = parseReceiptType(type);
  const admin = createAdminClient();

  const [orderRes, itemsRes, storefront] = await Promise.all([
    admin.from("orders").select("*").eq("id", id).maybeSingle(),
    admin.from("order_items").select("*").eq("order_id", id),
    getStorefrontData(),
  ]);

  if (orderRes.error || !orderRes.data) {
    notFound();
  }

  const order: Order = {
    ...(orderRes.data as Order),
    display_number: Number(orderRes.data.display_number),
    discount_amount: Number(orderRes.data.discount_amount ?? 0),
    subtotal: Number(orderRes.data.subtotal),
    delivery_fee: Number(orderRes.data.delivery_fee ?? 0),
    total: Number(orderRes.data.total),
    table_number: orderRes.data.table_number ?? null,
    payment_status: orderRes.data.payment_status ?? "PENDING",
    paid_at: orderRes.data.paid_at ?? null,
    payment_notes: orderRes.data.payment_notes ?? null,
    change_for:
      orderRes.data.change_for !== null &&
      orderRes.data.change_for !== undefined
        ? Number(orderRes.data.change_for)
        : null,
  };

  const items: OrderItem[] = (itemsRes.data ?? []).map((it) => ({
    ...(it as OrderItem),
    quantity: Number(it.quantity),
    unit_price: Number(it.unit_price),
    addons_json: Array.isArray(it.addons_json) ? it.addons_json : [],
  }));

  return (
    <ThermalReceipt
      order={order}
      items={items}
      settings={storefront.settings}
      autoPrint={autoprint === "1"}
      receiptType={receiptType}
    />
  );
}
