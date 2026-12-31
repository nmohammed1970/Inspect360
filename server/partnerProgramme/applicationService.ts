import { and, desc, eq, inArray } from "drizzle-orm";
import { uniqueAdminEmails } from "@shared/creditRequests";
import { organizations, users } from "@shared/schema";
import { partnerApplications, partners } from "@shared/partnerProgrammeSchema";
import { db } from "../db";
import { sendEmail } from "../resend";
import { storage } from "../storage";
import { writePartnerAudit } from "./audit";
import { createPartner } from "./partnerService";

function baseUrl() {
  return (
    process.env.APP_BASE_URL ||
    process.env.PUBLIC_APP_URL ||
    process.env.BASE_URL ||
    "https://app.inspect360.co.uk"
  ).replace(/\/$/, "");
}

function escapeHtml(s: string) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function getLatestApplicationForOrg(organizationId: string) {
  const [row] = await db
    .select()
    .from(partnerApplications)
    .where(eq(partnerApplications.organizationId, organizationId))
    .orderBy(desc(partnerApplications.createdAt))
    .limit(1);
  return row || null;
}

export async function applyToPartnerProgramme(input: {
  organizationId: string;
  userId: string;
  legalName?: string;
  contactEmail?: string;
  message?: string;
}) {
  const existingPartner = await db
    .select()
    .from(partners)
    .where(eq(partners.organizationId, input.organizationId))
    .limit(1);
  if (existingPartner[0]) {
    const err: any = new Error("Your organisation is already a partner");
    err.status = 400;
    throw err;
  }

  const [pending] = await db
    .select()
    .from(partnerApplications)
    .where(
      and(
        eq(partnerApplications.organizationId, input.organizationId),
        eq(partnerApplications.status, "pending"),
      ),
    )
    .limit(1);
  if (pending) {
    const err: any = new Error("You already have a pending application");
    err.status = 409;
    err.application = pending;
    throw err;
  }

  const [org] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.id, input.organizationId))
    .limit(1);
  const [user] = await db.select().from(users).where(eq(users.id, input.userId)).limit(1);

  const legalName =
    String(input.legalName || "").trim() ||
    org?.brandingName?.trim() ||
    org?.name?.trim() ||
    "Organisation";
  const contactEmail =
    String(input.contactEmail || "").trim().toLowerCase() ||
    user?.email?.trim().toLowerCase() ||
    "";
  if (!contactEmail) {
    const err: any = new Error("A contact email is required to apply");
    err.status = 400;
    throw err;
  }

  const [created] = await db
    .insert(partnerApplications)
    .values({
      organizationId: input.organizationId,
      applicantUserId: input.userId,
      legalName,
      contactEmail,
      message: String(input.message || "").trim() || null,
      status: "pending",
    })
    .returning();

  await writePartnerAudit({
    actorType: "user",
    actorId: input.userId,
    action: "partner_application.submitted",
    entityType: "partner_application",
    entityId: created.id,
    after: created,
  });

  void notifyAdminsOfPartnerApplication({
    application: created,
    organizationName: org?.name || legalName,
    applicantName: [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim() || contactEmail,
  }).catch((e) => console.warn("[partner] admin apply email failed:", e));

  return created;
}

export async function listPartnerApplications(status?: string) {
  const rows =
    status && status !== "all"
      ? await db
          .select()
          .from(partnerApplications)
          .where(eq(partnerApplications.status, status))
          .orderBy(desc(partnerApplications.createdAt))
      : await db
          .select()
          .from(partnerApplications)
          .orderBy(desc(partnerApplications.createdAt))
          .limit(200);

  const orgIds = [...new Set(rows.map((r) => r.organizationId))];
  const userIds = [...new Set(rows.map((r) => r.applicantUserId))];
  const orgRows =
    orgIds.length === 0
      ? []
      : await db.select().from(organizations).where(inArray(organizations.id, orgIds));
  const userRows =
    userIds.length === 0 ? [] : await db.select().from(users).where(inArray(users.id, userIds));

  const orgById = new Map(orgRows.map((o) => [o.id, o]));
  const userById = new Map(userRows.map((u) => [u.id, u]));

  return rows.map((r) => {
    const org = orgById.get(r.organizationId);
    const user = userById.get(r.applicantUserId);
    return {
      ...r,
      organization: org
        ? {
            id: org.id,
            name: org.name,
            brandingName: org.brandingName,
            countryCode: org.countryCode,
            preferredCurrency: org.preferredCurrency,
            subscriptionStatus: org.subscriptionStatus,
            createdAt: org.createdAt,
          }
        : null,
      applicant: user
        ? {
            id: user.id,
            email: user.email,
            firstName: user.firstName,
            lastName: user.lastName,
            role: user.role,
          }
        : null,
    };
  });
}

export async function acceptPartnerApplication(
  applicationId: string,
  adminId?: string,
  reviewNote?: string,
) {
  const [app] = await db
    .select()
    .from(partnerApplications)
    .where(eq(partnerApplications.id, applicationId))
    .limit(1);
  if (!app) {
    const err: any = new Error("Application not found");
    err.status = 404;
    throw err;
  }
  if (app.status !== "pending") {
    const err: any = new Error("Only pending applications can be accepted");
    err.status = 400;
    throw err;
  }

  const partner = await createPartner({
    organizationId: app.organizationId,
    legalName: app.legalName,
    email: app.contactEmail,
    partnerType: "influencer",
    adminId: adminId || null,
  });

  const [updated] = await db
    .update(partnerApplications)
    .set({
      status: "accepted",
      reviewedByAdminId: adminId || null,
      reviewedAt: new Date(),
      reviewNote: String(reviewNote || "").trim() || null,
      partnerId: partner.id,
      updatedAt: new Date(),
    })
    .where(eq(partnerApplications.id, applicationId))
    .returning();

  await writePartnerAudit({
    actorType: "admin",
    actorId: adminId,
    partnerId: partner.id,
    action: "partner_application.accepted",
    entityType: "partner_application",
    entityId: applicationId,
    before: app,
    after: updated,
  });

  void notifyApplicantOfDecision({
    to: app.contactEmail,
    legalName: app.legalName,
    accepted: true,
    reviewNote: updated.reviewNote,
    publicCode: partner.publicCode,
  }).catch((e) => console.warn("[partner] applicant accept email failed:", e));

  return { application: updated, partner };
}

export async function rejectPartnerApplication(
  applicationId: string,
  adminId?: string,
  reviewNote?: string,
) {
  const [app] = await db
    .select()
    .from(partnerApplications)
    .where(eq(partnerApplications.id, applicationId))
    .limit(1);
  if (!app) {
    const err: any = new Error("Application not found");
    err.status = 404;
    throw err;
  }
  if (app.status !== "pending") {
    const err: any = new Error("Only pending applications can be rejected");
    err.status = 400;
    throw err;
  }

  const [updated] = await db
    .update(partnerApplications)
    .set({
      status: "rejected",
      reviewedByAdminId: adminId || null,
      reviewedAt: new Date(),
      reviewNote: String(reviewNote || "").trim() || null,
      updatedAt: new Date(),
    })
    .where(eq(partnerApplications.id, applicationId))
    .returning();

  await writePartnerAudit({
    actorType: "admin",
    actorId: adminId,
    action: "partner_application.rejected",
    entityType: "partner_application",
    entityId: applicationId,
    before: app,
    after: updated,
  });

  void notifyApplicantOfDecision({
    to: app.contactEmail,
    legalName: app.legalName,
    accepted: false,
    reviewNote: updated.reviewNote,
  }).catch((e) => console.warn("[partner] applicant reject email failed:", e));

  return updated;
}

async function notifyAdminsOfPartnerApplication(params: {
  application: typeof partnerApplications.$inferSelect;
  organizationName: string;
  applicantName: string;
}) {
  const admins = await storage.getAllAdmins();
  const recipients = uniqueAdminEmails(admins);
  if (!recipients.length) {
    console.warn("[partner] no admins to notify of application");
    return;
  }

  const url = `${baseUrl()}/admin/partner-programme`;
  const subject = `Partner Programme application: ${params.organizationName}`;
  const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;line-height:1.5;color:#0f172a">
      <h2 style="margin:0 0 12px">New Partner Programme application</h2>
      <p>An organisation has applied to join the Inspect360 Partner Programme.</p>
      <table style="border-collapse:collapse;width:100%;max-width:560px">
        <tr><td style="padding:6px 0;color:#64748b">Organisation</td><td style="padding:6px 0"><strong>${escapeHtml(params.organizationName)}</strong></td></tr>
        <tr><td style="padding:6px 0;color:#64748b">Legal name</td><td style="padding:6px 0">${escapeHtml(params.application.legalName)}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b">Applicant</td><td style="padding:6px 0">${escapeHtml(params.applicantName)}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b">Contact email</td><td style="padding:6px 0">${escapeHtml(params.application.contactEmail)}</td></tr>
        ${
          params.application.message
            ? `<tr><td style="padding:6px 0;color:#64748b;vertical-align:top">Message</td><td style="padding:6px 0">${escapeHtml(params.application.message)}</td></tr>`
            : ""
        }
      </table>
      <p style="margin:20px 0 8px">
        <a href="${url}" style="display:inline-block;background:#0d9488;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:600">
          Review in Admin → Requests
        </a>
      </p>
      <p style="color:#64748b;font-size:12px">You can accept or reject this application from the Partner Programme Requests tab.</p>
    </div>
  `;
  const text = `New Partner Programme application from ${params.organizationName} (${params.application.contactEmail}). Review: ${url}`;

  for (const email of recipients) {
    try {
      await sendEmail({ to: email, subject, html, text });
    } catch (e) {
      console.warn("[partner] failed to email admin", email, e);
    }
  }
}

async function notifyApplicantOfDecision(params: {
  to: string;
  legalName: string;
  accepted: boolean;
  reviewNote?: string | null;
  publicCode?: string;
}) {
  const portalUrl = `${baseUrl()}/settings/partner-programme`;
  if (params.accepted) {
    const subject = "You're approved for the Inspect360 Partner Programme";
    const html = `
      <div style="font-family:Segoe UI,Arial,sans-serif;line-height:1.5;color:#0f172a">
        <h2 style="margin:0 0 12px">Welcome to the Partner Programme</h2>
        <p>Hi ${escapeHtml(params.legalName)},</p>
        <p>Great news — your application has been <strong>approved</strong>. Your organisation is now an active Inspect360 partner.</p>
        <ul>
          <li><strong>20% off</strong> your own Inspect360 licence</li>
          <li>Share your referral link and earn commission when referred customers pay</li>
          <li>Track referrals, earnings, and payouts in Settings → Partner Programme</li>
        </ul>
        ${
          params.publicCode
            ? `<p>Your referral code: <code style="background:#f1f5f9;padding:2px 6px;border-radius:4px">${escapeHtml(params.publicCode)}</code></p>`
            : ""
        }
        ${
          params.reviewNote
            ? `<p><em>Note from Inspect360:</em> ${escapeHtml(params.reviewNote)}</p>`
            : ""
        }
        <p style="margin:20px 0 8px">
          <a href="${portalUrl}" style="display:inline-block;background:#0d9488;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:600">
            Open Partner Programme
          </a>
        </p>
      </div>
    `;
    const text = `Your Partner Programme application was approved. Open ${portalUrl} to get your referral link and benefits.`;
    await sendEmail({ to: params.to, subject, html, text });
    return;
  }

  const subject = "Update on your Inspect360 Partner Programme application";
  const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;line-height:1.5;color:#0f172a">
      <h2 style="margin:0 0 12px">Application update</h2>
      <p>Hi ${escapeHtml(params.legalName)},</p>
      <p>Thank you for applying to the Inspect360 Partner Programme. After review, we are unable to approve your application at this time.</p>
      ${
        params.reviewNote
          ? `<p><em>Note from Inspect360:</em> ${escapeHtml(params.reviewNote)}</p>`
          : ""
      }
      <p>You may apply again later from <a href="${portalUrl}">Settings → Partner Programme</a> if your situation changes.</p>
      <p style="color:#64748b;font-size:12px">If you have questions, reply to this email or contact Inspect360 support.</p>
    </div>
  `;
  const text = `Your Partner Programme application was not approved.${params.reviewNote ? ` Note: ${params.reviewNote}` : ""} You can re-apply later at ${portalUrl}.`;
  await sendEmail({ to: params.to, subject, html, text });
}
