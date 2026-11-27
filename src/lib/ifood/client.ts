import { getIfoodConfig, hasIfoodCredentials } from "@/lib/ifood/config";
import type { IfoodEvent, IfoodOrderDetails } from "@/lib/ifood/types";

interface CachedToken {
  accessToken: string;
  expiresAtMs: number;
  cacheKey: string;
}

let cachedToken: CachedToken | null = null;

export function clearIfoodTokenCache(): void {
  cachedToken = null;
}

export interface IfoodHttpClient {
  pollEvents(): Promise<IfoodEvent[]>;
  acknowledgeEvents(eventIds: string[]): Promise<void>;
  getOrderDetails(orderId: string): Promise<IfoodOrderDetails>;
  confirmOrder(orderId: string): Promise<void>;
  dispatchOrder(orderId: string): Promise<void>;
  readyToPickup(orderId: string): Promise<void>;
  requestCancellation(
    orderId: string,
    reason?: string,
    cancellationCode?: string
  ): Promise<void>;
}

async function fetchAccessToken(
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  if (typeof window !== "undefined") {
    throw new Error("iFood client é exclusivo para execução server-side.");
  }

  const cfg = getIfoodConfig();
  if (!cfg.clientId || !cfg.clientSecret) {
    throw new Error(
      "Credenciais IFOOD_CLIENT_ID e IFOOD_CLIENT_SECRET não configuradas."
    );
  }

  const cacheKey = `${cfg.baseUrl}::${cfg.clientId}`;
  const nowMs = Date.now();
  // Renew 60 seconds before token expiration
  if (
    cachedToken &&
    cachedToken.cacheKey === cacheKey &&
    cachedToken.expiresAtMs - 60_000 > nowMs
  ) {
    return cachedToken.accessToken;
  }

  const form = new URLSearchParams({
    grantType: "client_credentials",
    clientId: cfg.clientId,
    clientSecret: cfg.clientSecret,
  });

  const tokenRes = await fetchImpl(
    `${cfg.baseUrl}/authentication/v1.0/oauth/token`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
      cache: "no-store",
    }
  );

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => "");
    throw new Error(
      `Falha na autenticação OAuth2 iFood (${tokenRes.status}): ${errText}`
    );
  }

  const tokenData = (await tokenRes.json()) as {
    accessToken?: string;
    access_token?: string;
    expiresIn?: number;
    expires_in?: number;
  };

  const accessToken = tokenData.accessToken ?? tokenData.access_token;
  const expiresInSec = Number(
    tokenData.expiresIn ?? tokenData.expires_in ?? 3600
  );

  if (!accessToken) {
    throw new Error("Resposta OAuth2 iFood sem accessToken.");
  }

  cachedToken = {
    accessToken,
    expiresAtMs: nowMs + expiresInSec * 1000,
    cacheKey,
  };

  return accessToken;
}

export function createIfoodHttpClient(
  fetchImpl: typeof fetch = fetch
): IfoodHttpClient {
  if (typeof window !== "undefined") {
    throw new Error("iFood client é exclusivo para execução server-side.");
  }

  if (!hasIfoodCredentials()) {
    throw new Error(
      "Credenciais IFOOD_CLIENT_ID e IFOOD_CLIENT_SECRET não configuradas."
    );
  }

  const cfg = getIfoodConfig();

  async function request<T>(
    path: string,
    init?: RequestInit & { allow204?: boolean }
  ): Promise<T> {
    const token = await fetchAccessToken(fetchImpl);
    const headers = new Headers(init?.headers);
    headers.set("Authorization", `Bearer ${token}`);
    if (cfg.merchantId) {
      headers.set("x-polling-merchants", cfg.merchantId);
    }

    const res = await fetchImpl(`${cfg.baseUrl}${path}`, {
      ...init,
      headers,
      cache: "no-store",
    });

    if (init?.allow204 && res.status === 204) {
      return [] as unknown as T;
    }

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(
        `Erro na API iFood (${res.status} em ${path}): ${errBody}`
      );
    }

    if (res.status === 204 || res.status === 202) {
      return undefined as unknown as T;
    }

    const text = await res.text();
    if (!text) return undefined as unknown as T;
    return JSON.parse(text) as T;
  }

  return {
    async pollEvents(): Promise<IfoodEvent[]> {
      const query = cfg.merchantId
        ? `?merchants=${encodeURIComponent(cfg.merchantId)}`
        : "";
      const events = await request<IfoodEvent[]>(
        `/order/v1.0/events:polling${query}`,
        { method: "GET", allow204: true }
      );
      return Array.isArray(events) ? events : [];
    },

    async acknowledgeEvents(eventIds: string[]): Promise<void> {
      if (eventIds.length === 0) return;
      await request<void>("/order/v1.0/events/acknowledgment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(eventIds.map((id) => ({ id }))),
      });
    },

    async getOrderDetails(orderId: string): Promise<IfoodOrderDetails> {
      return request<IfoodOrderDetails>(
        `/order/v1.0/orders/${encodeURIComponent(orderId)}`,
        { method: "GET" }
      );
    },

    async confirmOrder(orderId: string): Promise<void> {
      await request<void>(
        `/order/v1.0/orders/${encodeURIComponent(orderId)}/confirm`,
        { method: "POST" }
      );
    },

    async dispatchOrder(orderId: string): Promise<void> {
      await request<void>(
        `/order/v1.0/orders/${encodeURIComponent(orderId)}/dispatch`,
        { method: "POST" }
      );
    },

    async readyToPickup(orderId: string): Promise<void> {
      await request<void>(
        `/order/v1.0/orders/${encodeURIComponent(orderId)}/readyToPickup`,
        { method: "POST" }
      );
    },

    async requestCancellation(
      orderId: string,
      reason = "Cancelado pelo estabelecimento",
      cancellationCode = "501"
    ): Promise<void> {
      await request<void>(
        `/order/v1.0/orders/${encodeURIComponent(orderId)}/requestCancellation`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason, cancellationCode }),
        }
      );
    },
  };
}
