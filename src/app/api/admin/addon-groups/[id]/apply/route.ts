import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/server-admin";
import {
  applyAddonGroupToProductsService,
  SupabaseAddonGroupReplicationRepository,
} from "@/lib/domain/addon-group-replication";
import { isSafeUuid } from "@/lib/utils/security";

export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
};

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!isSafeUuid(id)) {
    return NextResponse.json(
      { error: "ID do grupo de adicionais inválido." },
      { status: 400, headers: NO_STORE }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Payload JSON inválido." },
      { status: 400, headers: NO_STORE }
    );
  }

  try {
    const repo = new SupabaseAddonGroupReplicationRepository();
    const result = await applyAddonGroupToProductsService(id, rawBody, repo);

    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status, headers: NO_STORE }
      );
    }

    revalidatePath("/");
    revalidatePath("/cardapio");
    revalidatePath("/admin/cardapio");

    return NextResponse.json(result.data, { status: 200, headers: NO_STORE });
  } catch (err) {
    console.error("[api/admin/addon-groups/[id]/apply] POST error:", err);
    return NextResponse.json(
      { error: "Não foi possível aplicar o grupo aos produtos selecionados." },
      { status: 500, headers: NO_STORE }
    );
  }
}
