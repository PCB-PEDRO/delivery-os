export interface IfoodServerConfig {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  merchantId: string;
  cronSecret: string;
}

export interface IfoodConfigStatus {
  hasClientId: boolean;
  hasClientSecret: boolean;
  hasMerchantId: boolean;
  hasCronSecret: boolean;
  isConfigured: boolean;
}

export function getIfoodConfig(): IfoodServerConfig {
  if (typeof window !== "undefined") {
    throw new Error(
      "getIfoodConfig nunca pode ser executado em código client-side."
    );
  }

  return {
    baseUrl:
      process.env.IFOOD_API_BASE_URL?.trim() ||
      "https://merchant-api.ifood.com.br",
    clientId: process.env.IFOOD_CLIENT_ID?.trim() || "",
    clientSecret: process.env.IFOOD_CLIENT_SECRET?.trim() || "",
    merchantId: process.env.IFOOD_MERCHANT_ID?.trim() || "",
    cronSecret: process.env.IFOOD_CRON_SECRET?.trim() || "",
  };
}

export function hasIfoodCredentials(): boolean {
  const cfg = getIfoodConfig();
  return Boolean(cfg.clientId && cfg.clientSecret);
}

export function getIfoodConfigStatus(): IfoodConfigStatus {
  const cfg = getIfoodConfig();
  const hasClientId = Boolean(cfg.clientId);
  const hasClientSecret = Boolean(cfg.clientSecret);
  const hasMerchantId = Boolean(cfg.merchantId);
  const hasCronSecret = Boolean(cfg.cronSecret);

  return {
    hasClientId,
    hasClientSecret,
    hasMerchantId,
    hasCronSecret,
    isConfigured: hasClientId && hasClientSecret,
  };
}
