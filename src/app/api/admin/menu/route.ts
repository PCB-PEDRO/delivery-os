import { NextResponse } from "next/server";
import { requireStaffApi } from "@/lib/auth/server-admin";
import { applyLinkedProductAvailability } from "@/lib/domain/inventory";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET() {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();

  const [catRes, prodRes, grpRes, itemRes] = await Promise.all([
    admin.from("categories").select("*").order("sort_order", { ascending: true }),
    admin.from("products").select("*").order("name", { ascending: true }),
    admin
      .from("addon_groups")
      .select("*")
      .order("sort_order", { ascending: true }),
    admin.from("addon_items").select("*").order("name", { ascending: true }),
  ]);

  const firstError =
    catRes.error ?? prodRes.error ?? grpRes.error ?? itemRes.error;
  if (firstError) {
    return NextResponse.json(
      { error: "Erro ao carregar cardápio." },
      { status: 500 }
    );
  }

  const products = (prodRes.data ?? []).map((p) => ({
    ...p,
    base_price: Number(p.base_price),
  }));
  const productAvailabilityMap = new Map<string, boolean>(
    products.map((p) => [String(p.id), Boolean(p.available)])
  );
  const rawAddonItems = (itemRes.data ?? []).map((i) => ({
    ...i,
    price: Number(i.price),
    linked_product_id: i.linked_product_id ? String(i.linked_product_id) : null,
  }));
  const addonItems = applyLinkedProductAvailability(
    rawAddonItems,
    productAvailabilityMap
  );

  return NextResponse.json({
    categories: (catRes.data ?? []).map((c) => ({
      ...c,
      sort_order: Number(c.sort_order),
    })),
    products,
    addonGroups: (grpRes.data ?? []).map((g) => ({
      ...g,
      min_select: Number(g.min_select),
      max_select: Number(g.max_select),
      sort_order: Number(g.sort_order),
    })),
    addonItems,
  });
}
