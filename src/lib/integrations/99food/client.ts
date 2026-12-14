import {
  getNinetyNineFoodConfig,
  hasNinetyNineFoodCredentials,
} from "@/lib/integrations/99food/config";

export interface NinetyNineFoodClientResult {
  ok: boolean;
  dryRun: boolean;
  message?: string;
}

export interface NinetyNineFoodClient {
  confirmOrder(externalOrderId: string): Promise<NinetyNineFoodClientResult>;
  markOrderReady(externalOrderId: string): Promise<NinetyNineFoodClientResult>;
  dispatchOrder(externalOrderId: string): Promise<NinetyNineFoodClientResult>;
  cancelOrder(
    externalOrderId: string,
    reason?: string
  ): Promise<NinetyNineFoodClientResult>;
}

async function sendNinetyNineFoodCommand(
  path: string,
  externalOrderId: string,
  payload?: Record<string, unknown>
): Promise<NinetyNineFoodClientResult> {
  if (!hasNinetyNineFoodCredentials()) {
    console.info(
      `[99Food dry-run] Command ${path} for order ${externalOrderId}`,
      payload ?? {}
    );
    return {
      ok: true,
      dryRun: true,
      message: "Dry-run (credenciais 99Food não configuradas).",
    };
  }

  const cfg = getNinetyNineFoodConfig();
  const baseUrl = cfg.baseUrl.replace(/\/+$/, "");
  const url = `${baseUrl}${path}`;

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-App-Id": cfg.appId,
        "X-App-Secret": cfg.appSecret,
      },
      body: JSON.stringify(payload ?? {}),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return {
        ok: false,
        dryRun: false,
        message: `99Food HTTP ${res.status}: ${text.slice(0, 200)}`,
      };
    }

    return { ok: true, dryRun: false };
  } catch (err) {
    return {
      ok: false,
      dryRun: false,
      message: err instanceof Error ? err.message : "Erro de rede 99Food.",
    };
  }
}

export function createNinetyNineFoodClient(): NinetyNineFoodClient {
  return {
    confirmOrder(externalOrderId: string) {
      return sendNinetyNineFoodCommand(
        `/v1/orders/${encodeURIComponent(externalOrderId)}/confirm`,
        externalOrderId
      );
    },
    markOrderReady(externalOrderId: string) {
      return sendNinetyNineFoodCommand(
        `/v1/orders/${encodeURIComponent(externalOrderId)}/ready`,
        externalOrderId
      );
    },
    dispatchOrder(externalOrderId: string) {
      return sendNinetyNineFoodCommand(
        `/v1/orders/${encodeURIComponent(externalOrderId)}/dispatch`,
        externalOrderId
      );
    },
    cancelOrder(externalOrderId: string, reason?: string) {
      return sendNinetyNineFoodCommand(
        `/v1/orders/${encodeURIComponent(externalOrderId)}/cancel`,
        externalOrderId,
        { reason: reason || "Cancelado pelo estabelecimento" }
      );
    },
  };
}
