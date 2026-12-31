/** Slows down password guessing on the company, tenant and admin logins. */
import { randomBytes } from "crypto";
import type { Request } from "express";
import { hashPassword } from "./auth";
import { clearLimit, giveBackLimit, takeLimit } from "./rateLimits";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_ACCOUNT = 10;
/** Higher, because a whole office can share one internet address. */
const MAX_PER_ADDRESS = 100;

export const TOO_MANY_LOGINS = "Too many wrong passwords. Please wait 15 minutes and try again.";

/** Company users and tenants live in one table, so they share one count. */
type LoginKind = "user" | "admin";

const accountKey = (kind: LoginKind, email: unknown) => `login:${kind}:${String(email ?? "").toLowerCase().trim()}`;

/**
 * Call before checking a password. Returns null when the login must wait.
 * The attempt is counted straight away, so sending many guesses at once does not get round the limit;
 * `passed` and `failedToCheck` take it back.
 */
export async function beginLogin(req: Request, kind: LoginKind, email: unknown) {
  const account = accountKey(kind, email);
  const address = `login:address:${req.ip || "unknown"}`;
  const [byAccount, byAddress] = await Promise.all([
    takeLimit(account, MAX_PER_ACCOUNT, WINDOW_MS),
    takeLimit(address, MAX_PER_ADDRESS, WINDOW_MS),
  ]);
  if (!byAccount.allowed || !byAddress.allowed) return null;
  return {
    /** The password was right: forget this account's earlier mistakes. */
    passed() {
      void clearLimit(account);
      void giveBackLimit(address);
    },
    /** We could not check it (for example the database was down): not the person's mistake. */
    failedToCheck() {
      void giveBackLimit(account);
      void giveBackLimit(address);
    },
  };
}

/** After a password reset the person can sign in without waiting. */
export function clearLoginAttempts(kind: LoginKind, email: unknown) {
  void clearLimit(accountKey(kind, email));
}

/** A password nobody knows, for sample people created with a new company. */
export function unknownPasswordHash(): Promise<string> {
  return hashPassword(randomBytes(32).toString("hex"));
}
