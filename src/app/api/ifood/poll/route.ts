import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth/server-admin";
import { createIfoodHttpClient } from "@/lib/ifood/client";
import { getIfoodConfig, hasIfoodCredentials } from "@/lib/ifood/config";
import {
  pollIfoodEvents,
  SupabaseIfoodSyncRepository,
} from "@/lib/ifood/sync";
import { safeCompareSecret } from "@/lib/ifood/webhook";

export async function POST(request: Request) {
  const authHeader = request.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : null;

  const cfg = getIfoodConfig();
  const isCronAuthorized =
    Boolean(cfg.cronSecret) &&
    Boolean(bearerToken) &&
    safeCompareSecret(bearerToken, cfg.cronSecret);

  if (!isCronAuthorized) {
    const adminAuth = await requireAdminApi();
    if (!adminAuth.ok) return adminAuth.response;
  }

  if (!hasIfoodCredentials()) {
    return NextResponse.json(
      {
        error:
          "Credenciais IFOOD_CLIENT_ID e IFOOD_CLIENT_SECRET não configuradas no servidor. Use o botão 'Simular Pedido iFood' para testar sem credenciais.",
      },
      { status: 400 }
    );
  }

  try {
    const client = createIfoodHttpClient();
    const repo = new SupabaseIfoodSyncRepository();
    const summary = await pollIfoodEvents(client, repo);

    return NextResponse.json(summary, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Erro ao consultar eventos no iFood.",
      },
      { status: 502 }
    );
  }
}
