/**
 * IVY morning / urgent email digests — claim-then-send via Resend.
 * Gated by policy.rulesJson.emailDigestsEnabled (default false) AND per-user opt-in.
 */
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { db } from "../db";
import { ivyEmailSettings } from "@shared/ivySchema";
import { storage } from "../storage";
import { getCurrentPolicy } from "./policyService";
import { resolveMonitorRules } from "./policyRules";
import { isInQuietHours } from "./retrieval/windows";
import { getIvyAttention } from "./attentionService";
import {
  buildDigestHtml,
  isMorningDue,
  isUrgentDue,
  localParts,
  morningItems,
  urgentItems,
} from "./emailDigestRules";
import { signIvyEmailOffToken } from "./emailOffToken";
import { sendEmail } from "../resend";
import { writeIvyAudit } from "./audit";

const EMAIL_ROLES = new Set(["owner", "compliance", "maintenance_admin"]);

export async function getOrCreateEmailSettings(input: {
  organizationId: string;
  userId: string;
}) {
  const [existing] = await db
    .select()
    .from(ivyEmailSettings)
    .where(
      and(
        eq(ivyEmailSettings.organizationId, input.organizationId),
        eq(ivyEmailSettings.userId, input.userId),
      ),
    )
    .limit(1);
  if (existing) return existing;
  const [created] = await db
    .insert(ivyEmailSettings)
    .values({
      organizationId: input.organizationId,
      userId: input.userId,
    })
    .returning();
  return created;
}

export async function updateEmailSettings(input: {
  organizationId: string;
  userId: string;
  patch: Partial<{
    morningEnabled: boolean;
    morningHour: number;
    morningMinute: number;
    daysMask: number;
    urgentEnabled: boolean;
    offeredAt: Date | null;
    timezone: string;
  }>;
}) {
  const current = await getOrCreateEmailSettings(input);
  const [updated] = await db
    .update(ivyEmailSettings)
    .set({
      morningEnabled: input.patch.morningEnabled ?? current.morningEnabled,
      morningHour:
        input.patch.morningHour != null
          ? Math.min(12, Math.max(5, Math.floor(input.patch.morningHour)))
          : current.morningHour,
      morningMinute:
        input.patch.morningMinute != null
          ? input.patch.morningMinute === 30
            ? 30
            : 0
          : current.morningMinute,
      daysMask:
        input.patch.daysMask != null
          ? Math.max(0, Math.min(127, Math.floor(input.patch.daysMask)))
          : current.daysMask,
      urgentEnabled: input.patch.urgentEnabled ?? current.urgentEnabled,
      offeredAt:
        input.patch.offeredAt !== undefined ? input.patch.offeredAt : current.offeredAt,
      timezone: input.patch.timezone || current.timezone,
      updatedAt: new Date(),
    })
    .where(eq(ivyEmailSettings.id, current.id))
    .returning();
  return updated;
}

function offUrl(organizationId: string, userId: string): string {
  const base = (process.env.BASE_URL || "https://portal.inspect360.ai").replace(/\/$/, "");
  const token = signIvyEmailOffToken({ organizationId, userId });
  return `${base}/api/ivy/emails/off?token=${encodeURIComponent(token)}`;
}

async function claimRow(id: string, now: Date): Promise<boolean> {
  // Atomic claim: only one worker wins if checkedAt is null or older than 4 minutes.
  const threshold = new Date(now.getTime() - 4 * 60 * 1000);
  const [claimed] = await db
    .update(ivyEmailSettings)
    .set({ checkedAt: now, updatedAt: now })
    .where(
      and(
        eq(ivyEmailSettings.id, id),
        or(isNull(ivyEmailSettings.checkedAt), lt(ivyEmailSettings.checkedAt, threshold)),
      ),
    )
    .returning({ id: ivyEmailSettings.id });
  return !!claimed;
}

export async function sendTestDigest(input: {
  organizationId: string;
  userId: string;
}): Promise<{ ok: true }> {
  const policy = await getCurrentPolicy(input.organizationId);
  const rules = resolveMonitorRules(policy.rulesJson as Record<string, unknown>);
  if (!rules.emailDigestsEnabled) {
    const err: any = new Error("Email digests are disabled for this organisation");
    err.status = 403;
    throw err;
  }
  const user = await storage.getUser(input.userId);
  if (!user?.email) throw new Error("User email missing");
  const attention = await getIvyAttention(input.organizationId, {
    viewerRole: user.role,
    bypassCache: true,
  });
  const items = morningItems(attention.items);
  const { subject, html } = buildDigestHtml({
    kind: "test",
    recipientName: user.firstName || user.email,
    items,
    offUrl: offUrl(input.organizationId, input.userId),
  });
  await sendEmail({ to: user.email, subject, html });
  await writeIvyAudit({
    organizationId: input.organizationId,
    actorType: "user",
    actorId: input.userId,
    action: "ivy.email.test_sent",
    entityType: "ivy_email_settings",
    after: { itemCount: items.length },
  });
  return { ok: true };
}

export async function disableEmailsFromToken(token: string) {
  const { verifyIvyEmailOffToken } = await import("./emailOffToken");
  const payload = verifyIvyEmailOffToken(token);
  if (!payload) {
    const err: any = new Error("Invalid or expired token");
    err.status = 400;
    throw err;
  }
  await updateEmailSettings({
    organizationId: payload.organizationId,
    userId: payload.userId,
    patch: { morningEnabled: false, urgentEnabled: false },
  });
  return { ok: true, organizationId: payload.organizationId, userId: payload.userId };
}

/** Notes a sent summary for the Activity page. Never throws: a failed note must not cause a re-send. */
async function noteDigestSent(
  organizationId: string,
  userId: string,
  kind: "morning" | "urgent",
  itemCount: number,
) {
  try {
    await writeIvyAudit({
      organizationId,
      actorType: "ivy",
      action: "ivy.email.digest_sent",
      entityType: "ivy_email_settings",
      after: { kind, userId, itemCount },
    });
  } catch (error) {
    console.error("[ivy] could not note the sent email summary", error);
  }
}

export async function processIvyEmails(now = new Date()) {
  const rows = await db
    .select()
    .from(ivyEmailSettings)
    .where(
      or(
        eq(ivyEmailSettings.morningEnabled, true),
        eq(ivyEmailSettings.urgentEnabled, true),
      ),
    )
    .limit(500);

  let sent = 0;
  let skipped = 0;
  let failed = 0;

  for (const row of rows) {
    try {
      const policy = await getCurrentPolicy(row.organizationId);
      const rules = resolveMonitorRules(policy.rulesJson as Record<string, unknown>);
      if (!rules.emailDigestsEnabled) {
        skipped += 1;
        continue;
      }
      const tz = row.timezone || policy.briefingTimezone || "Europe/London";
      if (isInQuietHours(now, tz, rules.quietHoursStart, rules.quietHoursEnd)) {
        // Still allow morning digests that fall inside the configured morning window
        // only if morning is due; otherwise skip urgent during quiet hours.
        if (!isMorningDue({ ...row, timezone: tz }, now)) {
          skipped += 1;
          continue;
        }
      }

      const user = await storage.getUser(row.userId);
      if (!user?.email) {
        skipped += 1;
        continue;
      }
      const role = String(user.role || "").toLowerCase();
      if (!EMAIL_ROLES.has(role)) {
        skipped += 1;
        continue;
      }

      const attention = await getIvyAttention(row.organizationId, {
        viewerRole: user.role,
      });

      const morningOk = isMorningDue({ ...row, timezone: tz }, now);
      const urgentOk = isUrgentDue(
        { ...row, timezone: tz },
        now,
        attention.items,
        false,
      );

      if (!morningOk && !urgentOk) {
        skipped += 1;
        continue;
      }

      const claimed = await claimRow(row.id, now);
      if (!claimed) {
        skipped += 1;
        continue;
      }

      if (morningOk) {
        const items = morningItems(attention.items);
        const local = localParts(now, tz);
        const { subject, html } = buildDigestHtml({
          kind: "morning",
          recipientName: user.firstName || user.email,
          items,
          offUrl: offUrl(row.organizationId, row.userId),
        });
        try {
          await db
            .update(ivyEmailSettings)
            .set({ lastMorningSentOn: local.dateKey as any, updatedAt: now })
            .where(eq(ivyEmailSettings.id, row.id));
          await sendEmail({ to: user.email, subject, html });
          sent += 1;
          await noteDigestSent(row.organizationId, row.userId, "morning", items.length);
        } catch (e) {
          await db
            .update(ivyEmailSettings)
            .set({ lastMorningSentOn: null, updatedAt: new Date() })
            .where(eq(ivyEmailSettings.id, row.id));
          throw e;
        }
      }

      if (urgentOk) {
        const items = urgentItems(attention.items);
        const { subject, html } = buildDigestHtml({
          kind: "urgent",
          recipientName: user.firstName || user.email,
          items,
          offUrl: offUrl(row.organizationId, row.userId),
        });
        try {
          await db
            .update(ivyEmailSettings)
            .set({ lastUrgentSentAt: now, updatedAt: now })
            .where(eq(ivyEmailSettings.id, row.id));
          await sendEmail({ to: user.email, subject, html });
          sent += 1;
          await noteDigestSent(row.organizationId, row.userId, "urgent", items.length);
        } catch (e) {
          await db
            .update(ivyEmailSettings)
            .set({ lastUrgentSentAt: null, updatedAt: new Date() })
            .where(eq(ivyEmailSettings.id, row.id));
          throw e;
        }
      }
    } catch (e) {
      failed += 1;
      console.error(`[ivy] email digest failed for settings ${row.id}`, e);
    }
  }

  return { sent, skipped, failed, candidates: rows.length };
}
