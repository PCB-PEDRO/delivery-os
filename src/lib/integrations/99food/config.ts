import crypto from "node:crypto";

export interface NinetyNineFoodServerConfig {
  baseUrl: string;
  appId: string;
  appSecret: string;
  webhookSecret: string;
}

export interface NinetyNineFoodConfigStatus {
  hasBaseUrl: boolean;
  hasAppId: boolean;
  hasAppSecret: boolean;
  hasWebhookSecret: boolean;
  isConfigured: boolean;
}

export function getNinetyNineFoodConfig(): NinetyNineFoodServerConfig {
  if (typeof window !== "undefined") {
    throw new Error(
      "getNinetyNineFoodConfig nunca pode ser executado em código client-side."
    );
  }

  return {
    baseUrl: process.env.NINETY_NINE_FOOD_API_BASE_URL?.trim() || "",
    appId: process.env.NINETY_NINE_FOOD_APP_ID?.trim() || "",
    appSecret: process.env.NINETY_NINE_FOOD_APP_SECRET?.trim() || "",
    webhookSecret: process.env.NINETY_NINE_FOOD_WEBHOOK_SECRET?.trim() || "",
  };
}

export function hasNinetyNineFoodCredentials(): boolean {
  const cfg = getNinetyNineFoodConfig();
  return Boolean(cfg.baseUrl && cfg.appId && cfg.appSecret);
}

export function getNinetyNineFoodConfigStatus(): NinetyNineFoodConfigStatus {
  const cfg = getNinetyNineFoodConfig();
  const hasBaseUrl = Boolean(cfg.baseUrl);
  const hasAppId = Boolean(cfg.appId);
  const hasAppSecret = Boolean(cfg.appSecret);
  const hasWebhookSecret = Boolean(cfg.webhookSecret);

  return {
    hasBaseUrl,
    hasAppId,
    hasAppSecret,
    hasWebhookSecret,
    isConfigured: hasBaseUrl && hasAppId && hasAppSecret,
  };
}

function timingSafeCompareStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length === 0 || bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function computeNinetyNineFoodHmacSignature(
  rawBody: string,
  secret: string
): string {
  return crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

/**
 * Validates incoming 99Food webhook request using constant-time comparison.
 * Accepts either HMAC-SHA256 hex in `x-99food-signature` (with optional `sha256=` prefix)
 * or shared secret in `x-99food-secret` / `authorization: Bearer <secret>`.
 */
export function verifyNinetyNineFoodWebhookSignature(
  request: Request,
  rawBody: string
): boolean {
  const { webhookSecret } = getNinetyNineFoodConfig();
  if (!webhookSecret) {
    return false;
  }

  const signatureHeader = request.headers.get("x-99food-signature")?.trim();
  if (signatureHeader) {
    const normalizedSig = signatureHeader
      .replace(/^sha256=/i, "")
      .toLowerCase();
    const expectedHmac = computeNinetyNineFoodHmacSignature(
      rawBody,
      webhookSecret
    ).toLowerCase();
    if (timingSafeCompareStrings(normalizedSig, expectedHmac)) {
      return true;
    }
  }

  const secretHeader = request.headers.get("x-99food-secret")?.trim();
  if (secretHeader && timingSafeCompareStrings(secretHeader, webhookSecret)) {
    return true;
  }

  const authHeader = request.headers.get("authorization")?.trim();
  if (authHeader?.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (timingSafeCompareStrings(token, webhookSecret)) {
      return true;
    }
  }

  return false;
}
