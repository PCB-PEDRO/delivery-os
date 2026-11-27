import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/server-admin";
import { createSimulatedIfoodOrderPayload } from "@/lib/ifood/mapper";
import {
  ingestIfoodOrder,
  SupabaseIfoodSyncRepository,
} from "@/lib/ifood/sync";

export async function POST() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const simulatedPayload = createSimulatedIfoodOrderPayload();
    const repo = new SupabaseIfoodSyncRepository();

    const result = await ingestIfoodOrder(simulatedPayload, repo, undefined, {
      confirmWithIfood: false,
    });

    return NextResponse.json(
      {
        orderId: result.orderId,
        displayNumber: result.displayNumber,
        externalId: simulatedPayload.id,
        status: result.status,
        autoAccepted: result.autoAccepted,
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erro ao simular pedido do iFood.",
      },
      { status: 500 }
    );
  }
}
