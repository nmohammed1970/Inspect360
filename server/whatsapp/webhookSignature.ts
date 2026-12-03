import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Meta Cloud API webhook HMAC-SHA256 verification.
 * Header format: `sha256=<hex digest>`
 */
export function verifyMetaSignature256(
  rawBody: Buffer | string,
  signatureHeader: string | string[] | undefined,
  appSecret: string,
): boolean {
  if (!appSecret) return false;
  const header = Array.isArray(signatureHeader)
    ? signatureHeader[0]
    : signatureHeader;
  if (!header || typeof header !== "string") return false;

  const match = /^sha256=([0-9a-fA-F]+)$/.exec(header.trim());
  if (!match) return false;

  const expectedHex = createHmac("sha256", appSecret)
    .update(typeof rawBody === "string" ? rawBody : rawBody)
    .digest("hex");

  try {
    const received = Buffer.from(match[1], "hex");
    const expected = Buffer.from(expectedHex, "hex");
    if (received.length !== expected.length) return false;
    return timingSafeEqual(received, expected);
  } catch {
    return false;
  }
}

export function verifySubscribeChallenge(params: {
  mode: string | undefined;
  verifyToken: string | undefined;
  challenge: string | undefined;
  expectedToken: string;
}): { ok: true; challenge: string } | { ok: false } {
  const { mode, verifyToken, challenge, expectedToken } = params;
  if (!expectedToken) return { ok: false };
  if (mode !== "subscribe") return { ok: false };
  if (!verifyToken || verifyToken !== expectedToken) return { ok: false };
  if (challenge == null || challenge === "") return { ok: false };
  return { ok: true, challenge: String(challenge) };
}
