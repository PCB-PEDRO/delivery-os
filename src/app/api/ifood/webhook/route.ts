import { NextResponse } from "next/server";
import { createIfoodHttpClient } from "@/lib/ifood/client";
import { getIfoodConfig, hasIfoodCredentials } from "@/lib/ifood/config";
import {
  ingestIfoodOrder,
  SupabaseIfoodSyncRepository,
} from "@/lib/ifood/sync";
import type { IfoodEvent, IfoodOrderDetails } from "@/lib/ifood/types";
import { verifyIfoodWebhookSignature } from "@/lib/ifood/webhook";

interface WebhookPayload {
  id?: string;
  code?: string;
  fullCode?: string;
  orderId?: string;
  order?: IfoodOrderDetails;
}

export async function POST(request: Request) {
  const cfg = getIfoodConfig();
  if (!cfg.clientSecret) {
    return NextResponse.json(
      { error: "IFOOD_CLIENT_SECRET não configurado no servidor." },
      { status: 503 }
    );
  }

  const rawBody = await request.text();
  const signature = request.headers.get("x-ifood-signature");

  if (!verifyIfoodWebhookSignature(rawBody, signature, cfg.clientSecret)) {
    return NextResponse.json(
      { error: "Assinatura x-ifood-signature inválida." },
      { status: 401 }
    );
  }

  let parsed: WebhookPayload | WebhookPayload[];
  try {
    parsed = JSON.parse(rawBody) as WebhookPayload | WebhookPayload[];
  } catch {
    return NextResponse.json({ error: "Payload JSON inválido." }, { status: 400 });
  }

  const events = Array.isArray(parsed) ? parsed : [parsed];
  const repo = new SupabaseIfoodSyncRepository();
  const client = hasIfoodCredentials() ? createIfoodHttpClient() : undefined;

  let createdCount = 0;
  let duplicateCount = 0;

  for (const evt of events as Array<WebhookPayload & Partial<IfoodEvent>>) {
    const code = (evt.code || evt.fullCode || "").toUpperCase();
    const orderId = evt.orderId || evt.order?.id;
    if (!orderId) continue;

    if (code === "PLC" || code === "PLACED" || evt.order) {
      const details =
        evt.order ?? (client ? await client.getOrderDetails(orderId) : null);
      if (!details) continue;

      const result = await ingestIfoodOrder(details, repo, client);
      if (result.action === "created") {
        createdCount += 1;
      } else {
        duplicateCount += 1;
      }
    } else if (code === "CAN" || code === "CANCELLED") {
      await repo.updateOrderStatusByExternalId(orderId, "CANCELLED");
    } else if (code === "CON" || code === "CONCLUDED") {
      await repo.updateOrderStatusByExternalId(orderId, "CONCLUDED");
    }
  }

  return NextResponse.json(
    {
      received: events.length,
      createdCount,
      duplicateCount,
    },
    { status: 202 }
  );
}
