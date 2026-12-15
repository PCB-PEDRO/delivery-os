import { notFound, redirect } from "next/navigation";
import { ThermalReceipt } from "@/components/admin/thermal-receipt";
import { getStaffSession } from "@/lib/auth/server-admin";
import {
  parseReceiptItemIds,
  parseReceiptMode,
  parseReceiptType,
} from "@/lib/domain/receipt";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPublicStoreSettings } from "@/lib/supabase/store-settings";
import type { Order, OrderItem } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function OrderThermalReceiptPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    autoprint?: string;
    type?: string;
    itemIds?: string;
    mode?: string;
  }>;
}) {
  const session = await getStaffSession();
  if (!session.allowed) {
    redirect("/admin/login");
  }

  const { id } = await params;
  const { autoprint, type, itemIds, mode } = await searchParams;
  const receiptType = parseReceiptType(type);
  const requestedItemIds = parseReceiptItemIds(itemIds);
  const receiptMode = parseReceiptMode(mode, requestedItemIds.length > 0);
  const admin = createAdminClient();

  const [orderRes, itemsRes, storeSettings] = await Promise.all([
    admin.from("orders").select("*").eq("id", id).maybeSingle(),
    admin.from("order_items").select("*").eq("order_id", id),
    getPublicStoreSettings(),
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

  let items: OrderItem[] = (itemsRes.data ?? [])
    .map((it) => ({
      ...(it as OrderItem),
      quantity: Number(it.quantity),
      unit_price: Number(it.unit_price),
      addons_json: Array.isArray(it.addons_json) ? it.addons_json : [],
    }))
    .sort((a, b) => {
      const timeA = a.added_at ? new Date(a.added_at).getTime() : 0;
      const timeB = b.added_at ? new Date(b.added_at).getTime() : 0;
      return timeA - timeB;
    });

  const isAddition = receiptType === "kitchen" && receiptMode === "addition";
  const isEdit = receiptType === "kitchen" && receiptMode === "edit";

  if (receiptType === "kitchen" && requestedItemIds.length > 0) {
    const idSet = new Set(requestedItemIds);
    const filtered = items.filter((item) => idSet.has(item.id));
    if (filtered.length > 0) {
      items = filtered;
    }
  }

  return (
    <ThermalReceipt
      order={order}
      items={items}
      settings={storeSettings}
      autoPrint={autoprint === "1"}
      receiptType={receiptType}
      receiptMode={isEdit ? "edit" : isAddition ? "addition" : "normal"}
      isAddition={isAddition}
    />
  );
}
