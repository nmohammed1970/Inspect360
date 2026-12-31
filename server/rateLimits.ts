/** Request limits. Counts live in the database, so a restart or a second server does not reset them. */
import type { RequestHandler } from "express";
import { sql } from "drizzle-orm";
import { db } from "./db";

export type LimitResult = { allowed: boolean; retryAfterSec: number };

const HOUR_MS = 60 * 60 * 1000;
const OPEN: LimitResult = { allowed: true, retryAfterSec: 0 };

/**
 * Counts one use of `key` and says whether it is within `max` per window.
 * A database fault lets the request through: a limit must not take the service down with it.
 */
export async function takeLimit(key: string, max: number, windowMs: number): Promise<LimitResult> {
  try {
    const result: any = await db.execute(sql`
      INSERT INTO rate_limits (key, count, resets_at)
      VALUES (${key.slice(0, 300)}, 1, now() + ${windowMs} * interval '1 millisecond')
      ON CONFLICT (key) DO UPDATE SET
        count = CASE WHEN rate_limits.resets_at <= now() THEN 1 ELSE rate_limits.count + 1 END,
        resets_at = CASE WHEN rate_limits.resets_at <= now()
          THEN now() + ${windowMs} * interval '1 millisecond' ELSE rate_limits.resets_at END
      RETURNING count, ceil(extract(epoch FROM resets_at - now()))::int AS wait
    `);
    const row = (result.rows ?? result)[0];
    if (Math.random() < 0.01) void sweep();
    return Number(row.count) <= max ? OPEN : { allowed: false, retryAfterSec: Math.max(1, Number(row.wait)) };
  } catch (error) {
    console.error("[rate-limit] could not count", key, error);
    return OPEN;
  }
}

/** Takes one use back: the request turned out not to be the person's doing. */
export async function giveBackLimit(key: string): Promise<void> {
  await db
    .execute(sql`UPDATE rate_limits SET count = greatest(count - 1, 0) WHERE key = ${key.slice(0, 300)}`)
    .catch((error) => console.error("[rate-limit] could not give back", key, error));
}

export async function clearLimit(key: string): Promise<void> {
  await db
    .execute(sql`DELETE FROM rate_limits WHERE key = ${key.slice(0, 300)}`)
    .catch((error) => console.error("[rate-limit] could not clear", key, error));
}

const sweep = () =>
  db.execute(sql`DELETE FROM rate_limits WHERE resets_at < now() - interval '1 day'`).catch(() => undefined);

/** "in 1 minute", "in 12 minutes". */
export function waitText(retryAfterSec: number): string {
  const minutes = Math.max(1, Math.ceil(retryAfterSec / 60));
  return `in ${minutes} minute${minutes === 1 ? "" : "s"}`;
}

type RequestLimit = { name: string; max: number; windowMs: number; what: string; test: (method: string, path: string) => boolean };

/** Paths are as seen under /api. */
const REQUEST_LIMITS: RequestLimit[] = [
  {
    name: "sign-up",
    max: 5,
    windowMs: HOUR_MS,
    what: "new accounts",
    test: (method, path) => method === "POST" && path === "/register",
  },
  {
    name: "upload",
    max: 600,
    windowMs: HOUR_MS,
    what: "uploads",
    // The PUT that carries the file follows one of these, so it is not counted a second time.
    test: (method, path) =>
      method === "POST" &&
      (/^\/objects\/upload(-direct|-file|-audio-base64)?$/.test(path) ||
        path === "/upload/generate-upload-url" ||
        path === "/object-storage/upload" ||
        /^\/hmo\/(.+\/)?uploads(\/meta)?$/.test(path)),
  },
  {
    name: "export",
    max: 30,
    windowMs: 10 * 60 * 1000,
    what: "reports and exports",
    test: (_method, path) => /\/(pdf|export)$/.test(path),
  },
];

/** Mounted on /api after the session, so signed-in people are counted by account and others by address. */
export const requestLimits: RequestHandler = async (req: any, res, next) => {
  const rule = REQUEST_LIMITS.find((limit) => limit.test(req.method, req.path));
  if (!rule) return next();
  const signedIn = rule.name !== "sign-up" && (req.user?.id || req.session?.adminUser?.id);
  const who = signedIn ? `user:${signedIn}` : `address:${req.ip || "unknown"}`;
  const key = `${rule.name}:${who}`;
  const result = await takeLimit(key, rule.max, rule.windowMs);
  if (result.allowed) {
    // Only accounts actually created count: a typo in the form is not a sign-up.
    if (rule.name === "sign-up") res.on("finish", () => void (res.statusCode >= 400 && giveBackLimit(key)));
    return next();
  }
  res.setHeader("Retry-After", String(result.retryAfterSec));
  res.status(429).json({
    message: `Too many ${rule.what}. Please try again ${waitText(result.retryAfterSec)}.`,
    code: "RATE_LIMITED",
    retryAfterSec: result.retryAfterSec,
  });
};
