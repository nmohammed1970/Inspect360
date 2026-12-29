import { randomInt } from "node:crypto";
import { and, desc, eq, gte, ilike, or } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import {
  ENQUIRY_SECTORS,
  ENQUIRY_STATUSES,
  enterpriseEnquiries,
  enterpriseEnquiryEvents,
  type EnquiryStatus,
  type EnterpriseEnquiry,
} from "@shared/billingCatalogSchema";
import { ENTERPRISE_MIN_CREDITS, ENTERPRISE_MIN_UNITS, MAX_UNIT_INPUT } from "@shared/managedUnitPricing";
import { adminUsers } from "@shared/schema";
import { escapeHtml } from "../creditRequestEmailEscape";
import { takeRateLimit } from "../messaging/rateLimit";
import { getUncachableResendClient } from "../resend";
import { BillingError } from "./billingErrors";
import { raiseBillingException } from "./billingExceptions";
import * as catalog from "./catalogService";

const HOUR_MS = 60 * 60 * 1000;
/** A single-line field. Header and layout characters have no place in one. */
const line = (max: number) => z.string().trim().max(max).regex(/^[^\r\n\u0000]*$/, "Enter a single line");

const enquirySchema = z
  .object({
    submissionKey: z.string().regex(/^[A-Za-z0-9-]{16,64}$/),
    kind: z.enum(["units", "inspection_credits"]).default("units"),
    name: line(160).min(1, "Enter your name"),
    company: line(200).min(1, "Enter your company"),
    email: line(254).email("Enter a valid work email").transform((v) => v.toLowerCase()),
    phone: line(40).optional().nullable(),
    jobTitle: line(120).optional().nullable(),
    units: z.number().int("Enter a whole number").max(MAX_UNIT_INPUT),
    sector: z.enum(ENQUIRY_SECTORS, { errorMap: () => ({ message: "Choose a sector" }) }),
    challenges: z.string().trim().max(4000).optional().nullable(),
    marketingConsent: z.boolean().default(false),
    /** Hidden from people; only automated submissions fill it in. */
    website: z.string().optional().nullable(),
  })
  .superRefine((value, ctx) => {
    const min = value.kind === "units" ? ENTERPRISE_MIN_UNITS : ENTERPRISE_MIN_CREDITS;
    if (value.units < min) {
      ctx.addIssue({ code: "custom", path: ["units"], message: `Enter ${min.toLocaleString("en-GB")} or more` });
    }
  });

function newReference(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const code = Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join("");
  return `ENQ-${code}`;
}

export async function submitEnquiry(
  body: unknown,
  context: { ip: string; userId?: string | null; organizationId?: string | null },
): Promise<{ reference: string }> {
  const parsed = enquirySchema.safeParse(body);
  if (!parsed.success) {
    const fields = Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0] ?? "form"), i.message]));
    throw new BillingError(400, parsed.error.issues[0].message, "INVALID_ENQUIRY", { fields });
  }
  const { website, ...enquiry } = parsed.data;
  if (website) throw new BillingError(400, "This enquiry could not be sent. Please email us instead.");

  // A retry of the same submission gets its original reference, and does not use up the limit.
  const [retry] = await db
    .select({ reference: enterpriseEnquiries.reference })
    .from(enterpriseEnquiries)
    .where(eq(enterpriseEnquiries.submissionKey, enquiry.submissionKey))
    .limit(1);
  if (retry) return retry;

  for (const [key, limit] of [
    [`enquiry:ip:${context.ip}`, 10],
    [`enquiry:email:${enquiry.email}`, 3],
  ] as const) {
    if (!(await takeRateLimit(key, limit, HOUR_MS)).allowed) {
      throw new BillingError(429, "Too many enquiries. Please try again in an hour.", "RATE_LIMITED");
    }
  }

  const saved = await db.transaction(async (tx) => {
    // The same person asking again for the same thing within a day is one lead.
    const [recent] = await tx
      .select()
      .from(enterpriseEnquiries)
      .where(
        and(
          eq(enterpriseEnquiries.email, enquiry.email),
          eq(enterpriseEnquiries.units, enquiry.units),
          eq(enterpriseEnquiries.kind, enquiry.kind),
          eq(enterpriseEnquiries.status, "new"),
          gte(enterpriseEnquiries.createdAt, new Date(Date.now() - 24 * HOUR_MS)),
        ),
      )
      .limit(1);
    if (recent) return { row: recent, created: false };
    const [row] = await tx
      .insert(enterpriseEnquiries)
      .values({
        ...enquiry,
        phone: enquiry.phone || null,
        jobTitle: enquiry.jobTitle || null,
        challenges: enquiry.challenges || null,
        reference: newReference(),
        organizationId: context.organizationId ?? null,
        userId: context.userId ?? null,
        marketingConsentAt: enquiry.marketingConsent ? new Date() : null,
      })
      .onConflictDoNothing({ target: enterpriseEnquiries.submissionKey })
      .returning();
    if (!row) {
      const [winner] = await tx
        .select()
        .from(enterpriseEnquiries)
        .where(eq(enterpriseEnquiries.submissionKey, enquiry.submissionKey));
      return { row: winner, created: false };
    }
    await tx.insert(enterpriseEnquiryEvents).values({
      enquiryId: row.id,
      eventType: "created",
      toStatus: "new",
      actorId: context.userId ?? null,
    });
    return { row, created: true };
  });
  if (saved.created) void notifySales(saved.row);
  return { reference: saved.row.reference };
}

async function salesRecipients(): Promise<string[]> {
  const configured = (await catalog.getConfigValue("enterprise_sales_email", "")).trim();
  if (configured) return [configured];
  const rows = await db
    .select({ email: adminUsers.email })
    .from(adminUsers)
    .where(eq(adminUsers.canManageSales, true));
  return rows.map((r) => r.email);
}

/** Tells sales about a new lead. The lead is already saved, so a failed email is only flagged. */
export async function notifySales(enquiry: EnterpriseEnquiry): Promise<boolean> {
  try {
    const to = await salesRecipients();
    if (!to.length) throw new Error("No sales recipients are configured");
    const { client, fromEmail } = await getUncachableResendClient();
    const amount = `${enquiry.units.toLocaleString("en-GB")} ${enquiry.kind === "units" ? "units" : "AI inspection credits"}`;
    const rows: Array<[string, string | null]> = [
      ["Reference", enquiry.reference],
      ["Name", enquiry.name],
      ["Company", enquiry.company],
      ["Email", enquiry.email],
      ["Phone", enquiry.phone],
      ["Job title", enquiry.jobTitle],
      ["Requested", amount],
      ["Sector", enquiry.sector.replace(/_/g, " ")],
      ["Challenges", enquiry.challenges],
    ];
    const { error } = await client.emails.send({
      from: fromEmail,
      to,
      replyTo: enquiry.email,
      subject: `Enterprise enquiry ${enquiry.reference}: ${enquiry.company}, ${amount}`,
      html: `<div style="font-family:Arial,sans-serif;color:#333;max-width:600px"><h2>New enterprise enquiry</h2><table cellpadding="6">${rows
        .filter(([, value]) => value)
        .map(([label, value]) => `<tr><td valign="top"><strong>${label}</strong></td><td>${escapeHtml(value!)}</td></tr>`)
        .join("")}</table></div>`,
    });
    if (error) throw new Error(error.message);
    await db.update(enterpriseEnquiries).set({ notifiedAt: new Date() }).where(eq(enterpriseEnquiries.id, enquiry.id));
    await db.insert(enterpriseEnquiryEvents).values({ enquiryId: enquiry.id, eventType: "notified" });
    return true;
  } catch (error: any) {
    console.error(`[billing] sales email for ${enquiry.reference} failed:`, error?.message || error);
    await raiseBillingException({
      type: "sales_email_failed",
      dedupeKey: `sales_email_failed:${enquiry.id}`,
      message: `The email about enquiry ${enquiry.reference} was not sent. Follow it up from the enquiries list.`,
      details: { enquiryId: enquiry.id },
    }).catch(() => undefined);
    return false;
  }
}

export async function listEnquiries(filter: { status?: string; search?: string }) {
  const status = ENQUIRY_STATUSES.find((s) => s === filter.status);
  const search = filter.search?.trim().slice(0, 100).replace(/[\\%_]/g, "\\$&");
  return db
    .select()
    .from(enterpriseEnquiries)
    .where(
      and(
        status ? eq(enterpriseEnquiries.status, status) : undefined,
        search
          ? or(
              ilike(enterpriseEnquiries.company, `%${search}%`),
              ilike(enterpriseEnquiries.name, `%${search}%`),
              ilike(enterpriseEnquiries.email, `%${search}%`),
              ilike(enterpriseEnquiries.reference, `%${search}%`),
            )
          : undefined,
      ),
    )
    .orderBy(desc(enterpriseEnquiries.createdAt))
    .limit(200);
}

export async function getEnquiry(id: string) {
  const [enquiry] = await db.select().from(enterpriseEnquiries).where(eq(enterpriseEnquiries.id, id)).limit(1);
  if (!enquiry) throw new BillingError(404, "Enquiry not found");
  const events = await db
    .select({
      id: enterpriseEnquiryEvents.id,
      eventType: enterpriseEnquiryEvents.eventType,
      fromStatus: enterpriseEnquiryEvents.fromStatus,
      toStatus: enterpriseEnquiryEvents.toStatus,
      note: enterpriseEnquiryEvents.note,
      createdAt: enterpriseEnquiryEvents.createdAt,
      actor: adminUsers.email,
    })
    .from(enterpriseEnquiryEvents)
    .leftJoin(adminUsers, eq(adminUsers.id, enterpriseEnquiryEvents.actorId))
    .where(eq(enterpriseEnquiryEvents.enquiryId, id))
    .orderBy(enterpriseEnquiryEvents.createdAt);
  return { enquiry, events };
}

/** Leads only move forward; a closed lead can be reopened. */
export function canMoveEnquiry(from: EnquiryStatus, to: EnquiryStatus): boolean {
  if (from === to) return false;
  if (from === "closed") return to === "contacted";
  return to === "closed" || ENQUIRY_STATUSES.indexOf(to) > ENQUIRY_STATUSES.indexOf(from);
}

export async function updateEnquiry(input: { id: string; status?: unknown; note?: unknown; actorId: string }) {
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 4000) : "";
  const status = ENQUIRY_STATUSES.find((s) => s === input.status);
  if (input.status !== undefined && !status) throw new BillingError(400, "Choose a valid status");
  if (!status && !note) throw new BillingError(400, "Choose a new status or write a note");
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(enterpriseEnquiries).where(eq(enterpriseEnquiries.id, input.id)).for("update");
    if (!row) throw new BillingError(404, "Enquiry not found");
    if (status && !canMoveEnquiry(row.status, status)) {
      throw new BillingError(409, `An enquiry cannot move from ${row.status} to ${status}`);
    }
    await tx
      .update(enterpriseEnquiries)
      .set({ status: status ?? row.status, ownerAdminId: row.ownerAdminId ?? input.actorId, updatedAt: new Date() })
      .where(eq(enterpriseEnquiries.id, row.id));
    await tx.insert(enterpriseEnquiryEvents).values({
      enquiryId: row.id,
      eventType: status ? "status_changed" : "note",
      fromStatus: status ? row.status : null,
      toStatus: status ?? null,
      note: note || null,
      actorId: input.actorId,
    });
  });
  return getEnquiry(input.id);
}

/** Moves a lead on when its contract does, if that is a step forward. */
export async function advanceEnquiry(id: string | null, status: EnquiryStatus, actorId: string | null) {
  if (!id) return;
  const [row] = await db.select().from(enterpriseEnquiries).where(eq(enterpriseEnquiries.id, id)).limit(1);
  if (!row || row.status === "closed" || !canMoveEnquiry(row.status, status)) return;
  await db.update(enterpriseEnquiries).set({ status, updatedAt: new Date() }).where(eq(enterpriseEnquiries.id, id));
  await db.insert(enterpriseEnquiryEvents).values({
    enquiryId: id,
    eventType: "status_changed",
    fromStatus: row.status,
    toStatus: status,
    actorId,
  });
}
