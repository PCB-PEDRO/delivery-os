import { NextResponse } from "next/server";
import { verifyNinetyNineFoodWebhookSignature } from "@/lib/integrations/99food/config";
import { processNinetyNineFoodWebhookEvent } from "@/lib/integrations/99food/service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let rawBody = "";
  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json(
      { error: "Corpo da requisição inválido." },
      { status: 400 }
    );
  }

  if (!verifyNinetyNineFoodWebhookSignature(request, rawBody)) {
    return NextResponse.json(
      { error: "Assinatura webhook 99Food inválida ou não autorizada." },
      { status: 401 }
    );
  }

  let jsonBody: unknown;
  try {
    jsonBody = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  try {
    const result = await processNinetyNineFoodWebhookEvent(jsonBody);
    if (!result.ok) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }

    return NextResponse.json(result, { status: result.status });
  } catch (err) {
    console.error("[POST /api/99food/webhook] Error:", err);
    return NextResponse.json(
      { error: "Erro interno ao processar webhook 99Food." },
      { status: 500 }
    );
  }
}
