import { NextResponse } from "next/server";
import { handleStaffCreate } from "@/lib/auth/admin-crud";
import { requireStaffApi } from "@/lib/auth/server-admin";
import { normalizeAddonGroupPricingRule } from "@/lib/domain/addons";
import { addonGroupSchema } from "@/lib/domain/admin-schemas";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET() {
  const auth = await requireStaffApi();
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("addon_groups")
    .select("*")
    .order("sort_order", { ascending: true });

  if (error) {
    return NextResponse.json(
      { error: "Erro ao carregar grupos de adicionais." },
      { status: 500 }
    );
  }

  return NextResponse.json({
    addonGroups: (data ?? []).map((g) => ({
      ...g,
      min_select: Number(g.min_select),
      max_select: Number(g.max_select),
      sort_order: Number(g.sort_order),
      pricing_rule: normalizeAddonGroupPricingRule(g.pricing_rule),
    })),
  });
}

export async function POST(request: Request) {
  return handleStaffCreate(
    request,
    "addon_groups",
    addonGroupSchema,
    "addonGroup"
  );
}
