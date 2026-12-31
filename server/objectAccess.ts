/** Who may open an uploaded file, and the expiring links used where nobody is signed in. */
import { createHmac, timingSafeEqual } from "crypto";
import { eq, sql } from "drizzle-orm";
import { organizations, users } from "@shared/schema";
import { db } from "./db";
import type { ObjectAclPolicy } from "./objectAcl";

/** Long enough for the server's own browser to render a report. */
export const REPORT_LINK_MS = 15 * 60 * 1000;
/** Same life as a contractor job offer. */
export const JOB_OFFER_LINK_MS = 14 * 24 * 60 * 60 * 1000;

/** `/objects/...` part of a stored path or web address, or null when it is not an upload. */
export function objectPathOf(value: string | null | undefined): string | null {
  return value?.trim().match(/^(?:https?:\/\/[^/?#]+)?(\/objects\/[^?#]+)/i)?.[1] ?? null;
}

function signature(path: string, expires: number): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET must be set to sign file links");
  return createHmac("sha256", secret).update(`object-link:${path}:${expires}`).digest("base64url");
}

/**
 * Add an expiring signature to an uploaded file's address. Full addresses are signed only
 * when they are on our own site (`ownBase`), so a signature is never sent to another host.
 */
export function signObjectUrl(url: string, lifetimeMs: number, ownBase?: string): string {
  const path = objectPathOf(url);
  if (!path) return url;
  const origin = /^https?:/i.test(url.trim()) ? new URL(url.trim()).origin : "";
  if (origin && (!ownBase || new URL(ownBase).origin !== origin)) return url;
  const expires = Date.now() + lifetimeMs;
  return `${origin}${path}?expires=${expires}&signature=${signature(path, expires)}`;
}

export function hasValidObjectSignature(path: string, query: Record<string, unknown> | undefined): boolean {
  const expires = Number(query?.expires);
  if (typeof query?.signature !== "string" || !Number.isSafeInteger(expires) || expires < Date.now()) return false;
  const given = Buffer.from(query.signature);
  const expected = Buffer.from(signature(path, expires));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function organizationOfUser(userId: string | undefined): Promise<string | null> {
  if (!userId) return null;
  const [row] = await db.select({ id: users.organizationId }).from(users).where(eq(users.id, userId));
  return row?.id ?? null;
}

/** Logos appear in emails and on public pages, but only a company's own file counts as its logo. */
async function isCompanyLogo(path: string, organizationId: string | null): Promise<boolean> {
  const rows = await db
    .select({ id: organizations.id, logoUrl: organizations.logoUrl })
    .from(organizations)
    .where(sql`position(${path} in ${organizations.logoUrl}) > 0`);
  return rows.some((org) => objectPathOf(org.logoUrl) === path && (!organizationId || org.id === organizationId));
}

export async function canOpenObject(input: {
  path: string;
  policy: ObjectAclPolicy | null;
  query?: Record<string, unknown>;
  user?: { id: string; organizationId?: string | null } | null;
  isAdmin?: boolean;
}): Promise<boolean> {
  const { path, policy, user } = input;
  if (policy?.visibility === "private") return !!user && policy.owner === user.id;
  if (path.startsWith("/objects/community-banners/")) return true;
  if (input.isAdmin || (user && policy?.owner === user.id)) return true;
  if (hasValidObjectSignature(path, input.query)) return true;

  const organizationId = policy?.organizationId ?? (await organizationOfUser(policy?.owner));
  // Older files with no recorded company still need a sign-in.
  if (user && (!organizationId || organizationId === user.organizationId)) return true;
  return isCompanyLogo(path, organizationId);
}
