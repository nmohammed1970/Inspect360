/**
 * Signed turn-off tokens for IVY email digests (not JWTs).
 * Format: base64url(payload).base64url(hmac)
 */
import { createHmac, timingSafeEqual } from "crypto";

type Payload = {
  organizationId: string;
  userId: string;
  exp: number;
};

function secret(): string {
  const s = process.env.SESSION_SECRET || process.env.MOBILE_JWT_SECRET;
  if (!s) {
    throw new Error(
      "IVY email off-token secret not configured (set SESSION_SECRET or MOBILE_JWT_SECRET)",
    );
  }
  return s;
}

function b64url(buf: Buffer | string): string {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf, "utf8");
  return b.toString("base64url");
}

export function signIvyEmailOffToken(
  input: { organizationId: string; userId: string },
  ttlSeconds = 60 * 60 * 24 * 90,
): string {
  const payload: Payload = {
    organizationId: input.organizationId,
    userId: input.userId,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const body = b64url(JSON.stringify(payload));
  const sig = createHmac("sha256", secret()).update(body).digest();
  return `${body}.${b64url(sig)}`;
}

export function verifyIvyEmailOffToken(token: string): Payload | null {
  const parts = String(token || "").split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = createHmac("sha256", secret()).update(body).digest();
  let got: Buffer;
  try {
    got = Buffer.from(sig, "base64url");
  } catch {
    return null;
  }
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Payload;
    if (!payload?.organizationId || !payload?.userId || !payload?.exp) return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}
