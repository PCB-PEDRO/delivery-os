import crypto from "crypto";

export function verifyIfoodWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  clientSecret: string
): boolean {
  if (!signatureHeader || !clientSecret) {
    return false;
  }

  const normalizedSig = signatureHeader
    .trim()
    .replace(/^sha256=/i, "")
    .toLowerCase();

  if (!/^[0-9a-f]{64}$/.test(normalizedSig)) {
    return false;
  }

  const expectedHex = crypto
    .createHmac("sha256", clientSecret)
    .update(rawBody, "utf8")
    .digest("hex");

  const actualBuf = Buffer.from(normalizedSig, "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");

  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function safeCompareSecret(
  provided: string | null | undefined,
  expected: string
): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
