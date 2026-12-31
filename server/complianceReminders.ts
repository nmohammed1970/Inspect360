/**
 * Reminders for property and block certificates: 60, 30 and 7 days before expiry, and once expired.
 * Each person gets one message a day with everything that is due for them.
 * The certificate's provider, when one is recorded, is asked to renew it 30 and 7 days before and once expired.
 */
import { and, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { blocks, complianceDocuments, complianceReminders, organizations, properties, users } from "@shared/schema";
import { isCompanyModuleEnabled } from "@shared/companyModules";
import { parseCertificateExpiryDate } from "@shared/workOrderCertificates";
import { getCompanyModulePlanContext } from "./billing/companyModulePlanLocks";
import { compliancePeople } from "./complianceReview";
import { db } from "./db";
import { baseAppUrl, escapeHtml } from "./maintenance/notifyMaintenanceAdmins";
import { storage } from "./storage";
import { formatExpiryLongDate } from "./teamDocumentExpiryLogic";

const DAY_MS = 86_400_000;
const EXPIRED = 0;

const londonDay = (now: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(now);
const londonHour = (now: Date) =>
  Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "numeric", hourCycle: "h23" }).format(now));
const dayOf = (date: Date | null) => (date ? parseCertificateExpiryDate(date.toISOString()) : null);
export const daysLeft = (expiry: string, now: Date) => Math.round((Date.parse(expiry) - Date.parse(londonDay(now))) / DAY_MS);

/** The reminder a certificate is due for, or null when it is further away. */
export function reminderStage(days: number): number | null {
  if (days < 0) return EXPIRED;
  return [7, 30, 60].find((window) => days <= window) ?? null;
}

type Doc = typeof complianceDocuments.$inferSelect;
type Due = {
  id: string; type: string; place: string; expiry: string; days: number; stage: number; responsibleUserId: string | null;
  address: string | null; uploadedBy: string; providerName: string | null; providerEmail: string | null;
};

const sameThing = (a: Doc, b: Doc) =>
  a.documentType.trim().toLowerCase() === b.documentType.trim().toLowerCase() && a.propertyId === b.propertyId && a.blockId === b.blockId;

/** A newer certificate of the same type for the same place replaces the old one. */
function isReplaced(doc: Doc, all: Doc[]) {
  return all.some(
    (other) =>
      other.id !== doc.id &&
      sameThing(doc, other) &&
      other.evidenceReviewStatus !== "rejected" &&
      (other.expiryDate === null
        ? other.createdAt! > doc.createdAt!
        : other.expiryDate > doc.expiryDate! || (other.expiryDate.getTime() === doc.expiryDate!.getTime() && other.id > doc.id)),
  );
}

export async function certificatesDue(organizationId: string, now = new Date()): Promise<Due[]> {
  const docs = await db.select().from(complianceDocuments).where(eq(complianceDocuments.organizationId, organizationId));
  const places = {
    property: new Map(
      (await db.select().from(properties).where(and(eq(properties.organizationId, organizationId), isNull(properties.billingOffboardedAt)))).map((p) => [p.id, p] as const),
    ),
    block: new Map(
      (await db.select().from(blocks).where(eq(blocks.organizationId, organizationId))).filter((b) => b.status !== "archived").map((b) => [b.id, b] as const),
    ),
  };
  const notNeeded = new Map<string, string[]>();
  const due: Due[] = [];
  for (const doc of docs) {
    const expiry = dayOf(doc.expiryDate);
    if (!expiry || doc.evidenceReviewStatus === "rejected") continue;
    const days = daysLeft(expiry, now);
    const stage = reminderStage(days);
    if (stage === null || isReplaced(doc, docs)) continue;

    const kind = doc.propertyId ? "property" : "block";
    const placeId = doc.propertyId ?? doc.blockId;
    const found = placeId ? places[kind].get(placeId) : null;
    if (placeId && !found) continue; // no longer managed
    const place = found?.name ?? "Your company";
    if (placeId) {
      if (!notNeeded.has(placeId)) notNeeded.set(placeId, await storage.getComplianceNotApplicableTypes(organizationId, kind, placeId));
      if (notNeeded.get(placeId)!.includes(doc.documentType)) continue;
    }
    due.push({
      id: doc.id, type: doc.documentType, place, expiry, days, stage, responsibleUserId: doc.responsibleUserId,
      address: found?.address?.trim() || null, uploadedBy: doc.uploadedBy, providerName: doc.providerName, providerEmail: doc.providerEmail,
    });
  }
  return due.sort((a, b) => a.days - b.days);
}

const when = (item: Pick<Due, "days" | "expiry">) => {
  const date = formatExpiryLongDate(item.expiry);
  if (item.days < 0) return `expired on ${date}`;
  if (item.days === 0) return `expires today`;
  return `expires on ${date} (${item.days} ${item.days === 1 ? "day" : "days"} left)`;
};
const certificates = (n: number) => `${n} ${n === 1 ? "certificate" : "certificates"}`;

export function reminderMessage(items: Due[]) {
  const expired = items.filter((item) => item.days < 0).length;
  const soon = items.length - expired;
  const title = [expired && `${certificates(expired)} expired`, soon && `${expired ? soon : certificates(soon)} expiring soon`].filter(Boolean).join(", ");
  const shown = items.slice(0, 3).map((item) => `${item.type}, ${item.place}: ${when(item)}`);
  if (items.length > 3) shown.push(`and ${items.length - 3} more`);
  const link = `${baseAppUrl()}/compliance`;
  const listed = items.slice(0, 50);
  const more = items.length > listed.length ? `And ${items.length - listed.length} more on the Compliance page.` : "";
  const text = [
    "These certificates need attention:", "",
    ...listed.map((item) => `- ${item.type}, ${item.place}: ${when(item)}`),
    ...(more ? [more] : []), "",
    "Upload the new certificate to stop these reminders.", `Open Compliance: ${link}`,
  ].join("\n");
  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;color:#111827;line-height:1.5;max-width:600px">
      <p>These certificates need attention:</p>
      <ul style="padding-left:18px">${listed
        .map((item) => `<li style="margin-bottom:6px"><strong>${escapeHtml(item.type)}</strong>, ${escapeHtml(item.place)}: <span${item.days < 0 ? ' style="color:#b91c1c"' : ""}>${escapeHtml(when(item))}</span></li>`)
        .join("")}</ul>
      ${more ? `<p>${more}</p>` : ""}
      <p>Upload the new certificate to stop these reminders.</p>
      <p><a href="${escapeHtml(link)}" style="color:#0f766e;font-weight:600">Open Compliance</a></p>
    </div>`.trim();
  return { title, summary: shown.join("; "), subject: title, text, html };
}

/** Whoever looks after the certificate, or every owner and compliance user when nobody does. */
export async function remindOrganization(organizationId: string, now = new Date()) {
  const due = await certificatesDue(organizationId, now);
  if (!due.length) return { notified: 0, emailed: 0, failed: 0, providers: 0 };
  const people = await compliancePeople(organizationId);
  const known = new Set(people.map((person) => person.id));
  const result = { notified: 0, emailed: 0, failed: 0, providers: 0 };

  for (const person of people) {
    const mine = due.filter((item) => (item.responsibleUserId && known.has(item.responsibleUserId) ? item.responsibleUserId === person.id : true));
    if (!mine.length) continue;
    // One message a day, however often this runs or however many servers run it.
    const today = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`certificate-reminders:${person.id}`}))`);
      const [recent] = await tx
        .select({ id: complianceReminders.documentId })
        .from(complianceReminders)
        .where(and(eq(complianceReminders.userId, person.id), gte(complianceReminders.createdAt, new Date(now.getTime() - 20 * 3_600_000))))
        .limit(1);
      if (recent) return [];
      const added = await tx
        .insert(complianceReminders)
        .values(mine.map((item) => ({ documentId: item.id, userId: person.id, stage: item.stage, expiryDate: item.expiry, createdAt: now })))
        .onConflictDoNothing()
        .returning({ documentId: complianceReminders.documentId });
      const fresh = new Set(added.map((row) => row.documentId));
      return mine.filter((item) => fresh.has(item.id));
    });
    if (today.length) {
      const { title, summary } = reminderMessage(today);
      await storage.createNotification({
        userId: person.id, organizationId, type: "certificate_reminder", title, message: summary,
        data: { documentId: today.length === 1 ? today[0].id : null },
      });
      result.notified += 1;
    }
    const sent = await emailWaiting(person, mine, now);
    if (sent !== null) result[sent ? "emailed" : "failed"] += 1;
  }

  const asking = due.filter((item) => item.providerEmail && PROVIDER_STAGES.includes(item.stage));
  if (asking.length) {
    const [org] = await db.select().from(organizations).where(eq(organizations.id, organizationId));
    const company = org?.brandingName?.trim() || org?.name?.trim() || "our company";
    for (const item of asking) {
      const contact =
        people.find((person) => person.id === item.responsibleUserId) ??
        people.find((person) => person.id === item.uploadedBy) ??
        people.find((person) => person.role === "owner") ??
        people[0];
      if (!contact?.email) continue;
      const sent = await askProvider(item, company, contact, now);
      if (sent !== null) result[sent ? "providers" : "failed"] += 1;
    }
  }
  return result;
}

/** Providers are written to less often than staff: a month before, a week before, and once it has expired. */
const PROVIDER_STAGES = [30, 7, EXPIRED];
const PROVIDER = "provider";

const fullName = (person: typeof users.$inferSelect) =>
  [person.firstName, person.lastName].filter(Boolean).join(" ").trim() || person.email || "The compliance team";

export function providerMessage(item: Due, company: string, contact: { name: string; email: string }) {
  const date = formatExpiryLongDate(item.expiry);
  const expired = item.days < 0;
  const place = item.address && item.address.toLowerCase() !== item.place.toLowerCase() ? `${item.place}, ${item.address}` : item.place;
  const subject = expired ? `Certificate expired: ${item.type}, ${item.place}` : `Certificate renewal due: ${item.type}, ${item.place}`;
  const greeting = `Dear ${item.providerName?.trim() || "Sir or Madam"},`;
  const opening = `We are writing on behalf of ${company} about a certificate that our records show you issued.`;
  const status = expired
    ? `This certificate expired on ${date}.`
    : item.days === 0
      ? "This certificate expires today."
      : `This certificate is due to expire on ${date}, in ${item.days} ${item.days === 1 ? "day" : "days"}.`;
  const request = expired
    ? "We would be grateful if you could arrange for it to be renewed at your earliest convenience."
    : "We would be grateful if you could arrange for it to be renewed before that date, so that the property remains compliant.";
  const next = "To arrange access or to send the renewed certificate, please contact:";
  const already = "If the certificate has already been renewed, please send a copy to the contact above and accept our thanks.";
  const footer = `This is an automated reminder sent on behalf of ${company}. Replies go to ${contact.name}.`;
  const rows: Array<[string, string]> = [["Certificate", item.type], ["Property", place], [expired ? "Expired on" : "Expires on", date]];
  const text = [
    greeting, "", opening, "",
    ...rows.map(([label, value]) => `${label}: ${value}`), "",
    `${status} ${request}`, "",
    next, contact.name, contact.email, "",
    already, "", "Kind regards,", company, "", footer,
  ].join("\n");
  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;color:#111827;line-height:1.55;max-width:600px">
      <p>${escapeHtml(greeting)}</p>
      <p>${escapeHtml(opening)}</p>
      <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:16px 0;width:100%;border:1px solid #e5e7eb;border-radius:8px">
        ${rows
          .map(([label, value], index) => `<tr><td style="padding:10px 14px;color:#6b7280;width:130px;vertical-align:top${index ? ";border-top:1px solid #e5e7eb" : ""}">${escapeHtml(label)}</td><td style="padding:10px 14px;font-weight:600${index ? ";border-top:1px solid #e5e7eb" : ""}${index === 2 && expired ? ";color:#b91c1c" : ""}">${escapeHtml(value)}</td></tr>`)
          .join("")}
      </table>
      <p>${escapeHtml(status)} ${escapeHtml(request)}</p>
      <p style="margin-bottom:4px">${escapeHtml(next)}</p>
      <p style="margin-top:0"><strong>${escapeHtml(contact.name)}</strong><br><a href="mailto:${escapeHtml(contact.email)}" style="color:#0f766e">${escapeHtml(contact.email)}</a></p>
      <p>${escapeHtml(already)}</p>
      <p>Kind regards,<br>${escapeHtml(company)}</p>
      <p style="color:#6b7280;font-size:12px;border-top:1px solid #e5e7eb;padding-top:12px">${escapeHtml(footer)}</p>
    </div>`.trim();
  return { subject, text, html };
}

/** One request per certificate and stage. Null when it has already gone; a failed one is tried again next time. */
async function askProvider(item: Due, company: string, contact: typeof users.$inferSelect, now: Date): Promise<boolean | null> {
  const row = { documentId: item.id, userId: PROVIDER, stage: item.stage, expiryDate: item.expiry };
  const added = await db.insert(complianceReminders).values({ ...row, createdAt: now, emailedAt: now }).onConflictDoNothing().returning();
  if (!added.length) return null;
  try {
    const { sendEmail } = await import("./resend");
    const message = providerMessage(item, company, { name: fullName(contact), email: contact.email! });
    await sendEmail({ to: item.providerEmail!, replyTo: contact.email!, ...message });
    return true;
  } catch (error: any) {
    await db
      .delete(complianceReminders)
      .where(and(eq(complianceReminders.documentId, row.documentId), eq(complianceReminders.userId, PROVIDER), eq(complianceReminders.stage, row.stage), eq(complianceReminders.expiryDate, row.expiryDate)));
    console.error("[certificates] Provider email failed:", error?.message);
    return false;
  }
}

/** Sends what has not been emailed yet, including after an earlier email failed. Null when there is nothing to send. */
async function emailWaiting(person: typeof users.$inferSelect, mine: Due[], now: Date): Promise<boolean | null> {
  if (!person.email) return null;
  const waiting = and(
    eq(complianceReminders.userId, person.id),
    inArray(complianceReminders.documentId, mine.map((item) => item.id)),
    gte(complianceReminders.createdAt, new Date(now.getTime() - 3 * DAY_MS)),
  );
  const claimed = await db.update(complianceReminders).set({ emailedAt: now }).where(and(waiting, isNull(complianceReminders.emailedAt))).returning();
  // Something may have moved on since it was recorded.
  const items = mine.filter((item) => claimed.some((row) => row.documentId === item.id && row.stage === item.stage && row.expiryDate === item.expiry));
  if (!items.length) return null;
  const { subject, text, html } = reminderMessage(items);
  try {
    const { sendEmail } = await import("./resend");
    await sendEmail({ to: person.email, subject, text, html });
    return true;
  } catch (error: any) {
    await db.update(complianceReminders).set({ emailedAt: null }).where(and(waiting, eq(complianceReminders.emailedAt, now)));
    console.error("[certificates] Reminder email failed:", error?.message);
    return false;
  }
}

export async function processCertificateReminders(now = new Date()) {
  const total = { notified: 0, emailed: 0, failed: 0, providers: 0 };
  const orgs = await db
    .select()
    .from(organizations)
    .where(inArray(organizations.id, db.selectDistinct({ id: complianceDocuments.organizationId }).from(complianceDocuments).where(isNotNull(complianceDocuments.expiryDate))));
  for (const org of orgs) {
    try {
      if (org.isActive === false || !isCompanyModuleEnabled(org, "compliance", await getCompanyModulePlanContext(org.id))) continue;
      const result = await remindOrganization(org.id, now);
      for (const key of ["notified", "emailed", "failed", "providers"] as const) total[key] += result[key];
    } catch (error) {
      console.error(`[certificates] Reminders failed for ${org.id}:`, error);
    }
  }
  if (total.notified || total.emailed || total.failed || total.providers) console.log("[certificates] Reminders:", total);
  return total;
}

/** Checks every hour, and sends in working hours only. */
export function startCertificateReminders() {
  const run = () => {
    const hour = londonHour(new Date());
    if (hour < 8 || hour >= 18) return;
    processCertificateReminders().catch((error) => console.error("[certificates] Reminder check failed:", error));
  };
  setTimeout(run, 60_000).unref();
  setInterval(run, 3_600_000).unref();
}
