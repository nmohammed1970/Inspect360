/**
 * Email OTP step-up for sensitive partner actions (bank detail changes).
 * Reuses the same 6-digit / SHA-256 pattern as password reset.
 */
import { createHash, randomInt } from "crypto";
import { sendEmail } from "../resend";

const TTL_MS = 15 * 60 * 1000;

type Entry = { hash: string; expiresAt: number; attempts: number };

const store = new Map<string, Entry>();

function key(partnerId: string, userId: string) {
  return `${partnerId}:${userId}`;
}

function hashCode(code: string) {
  return createHash("sha256").update(code).digest("hex");
}

export async function sendBankChangeStepUpOtp(input: {
  partnerId: string;
  userId: string;
  email: string;
}): Promise<{ sent: true; expiresInSec: number }> {
  const code = String(randomInt(100000, 1000000));
  store.set(key(input.partnerId, input.userId), {
    hash: hashCode(code),
    expiresAt: Date.now() + TTL_MS,
    attempts: 0,
  });

  await sendEmail({
    to: input.email,
    subject: "Inspect360 Partner Programme — confirm bank change",
    html: `<p>Your verification code is <strong>${code}</strong>.</p>
<p>It expires in 15 minutes. If you did not request a bank detail change, ignore this email.</p>`,
  });

  return { sent: true, expiresInSec: Math.floor(TTL_MS / 1000) };
}

export function consumeBankChangeStepUpOtp(
  partnerId: string,
  userId: string,
  code: unknown,
): boolean {
  const k = key(partnerId, userId);
  const entry = store.get(k);
  if (!entry) return false;
  if (Date.now() > entry.expiresAt) {
    store.delete(k);
    return false;
  }
  entry.attempts += 1;
  if (entry.attempts > 5) {
    store.delete(k);
    return false;
  }
  const normalized = String(code || "")
    .replace(/\D/g, "")
    .trim();
  if (normalized.length !== 6 || entry.hash !== hashCode(normalized)) {
    return false;
  }
  store.delete(k);
  return true;
}
