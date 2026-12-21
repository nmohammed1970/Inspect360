import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import {
  ivyJobs,
  ivyMonitorAlerts,
  ivyMonitorRuns,
  operationalCases,
} from "@shared/ivySchema";
import { writeIvyAudit } from "./audit";
import { getCurrentPolicy } from "./policyService";
import { resolveMonitorRules } from "./policyRules";
import { matchDeadlineWindow, matchStaleWindow } from "./retrieval/windows";
import { collectRegistryCandidates } from "./monitoring/registry";
import { enqueueIvyEvent, outboxIdempotency } from "./outboxService";
import { isIvyEnabledForOrg } from "./policyService";
import { organizations } from "@shared/schema";

export type MonitorCandidate = {
  recordType: string;
  recordId: string;
  alertKind: string;
  windowKey: string;
  category: string;
  severity: string;
  title: string;
  detail?: string;
  href?: string;
  dueAt?: Date | null;
  propertyId?: string | null;
  blockId?: string | null;
  assigneeUserId?: string | null;
  sourceRefs?: Array<{ type: string; id: string; label?: string; href?: string; updatedAt?: string }>;
  metadata?: Record<string, unknown>;
};

function candidateKey(c: MonitorCandidate): string {
  return `${c.recordType}|${c.recordId}|${c.alertKind}|${c.windowKey}`;
}

/** Build scan candidates from the monitoring registry + operational cases. */
export async function collectMonitorCandidates(
  organizationId: string,
): Promise<{ candidates: MonitorCandidate[]; snapshotAt: string; summary: Record<string, unknown> }> {
  const policy = await getCurrentPolicy(organizationId);
  const rules = resolveMonitorRules(policy.rulesJson as Record<string, unknown>);
  const tz = policy.briefingTimezone || "Europe/London";
  const now = new Date();
  const candidates: MonitorCandidate[] = await collectRegistryCandidates(organizationId);
  const push = (c: MonitorCandidate) => candidates.push(c);

  // Stale operational cases
  try {
    const cases = await db
      .select()
      .from(operationalCases)
      .where(
        and(
          eq(operationalCases.organizationId, organizationId),
          sql`${operationalCases.state} NOT IN ('closed', 'cancelled')`,
        ),
      );

    for (const c of cases) {
      const waiting = c.state === "waiting" || c.state === "blocked";
      const stale = matchStaleWindow(
        c.lastEventAt || c.openedAt,
        now,
        waiting ? Math.max(3, Math.floor(rules.staleTaskDays / 2)) : rules.staleTaskDays,
      );
      if (!stale && !waiting) continue;
      if (c.dueAt) {
        const dueMatch = matchDeadlineWindow(c.dueAt, now, rules.reminderWindowsDays, tz);
        if (dueMatch) {
          push({
            recordType: "operational_case",
            recordId: c.id,
            alertKind: "case_deadline",
            windowKey: dueMatch.windowKey,
            category: "tasks",
            severity: c.severity === "safety" ? "safety" : dueMatch.severity,
            title: c.title,
            detail: `Case deadline · ${dueMatch.windowKey}`,
            href: `/ivy?case=${c.id}`,
            dueAt: c.dueAt,
            propertyId: c.propertyId,
            blockId: c.blockId,
            assigneeUserId: c.ownerUserId,
          });
        }
      }
      if (stale) {
        push({
          recordType: "operational_case",
          recordId: c.id,
          alertKind: waiting ? "case_waiting" : "case_stale",
          windowKey: "stale",
          category: "stale_task",
          severity: c.severity === "safety" ? "safety" : stale.severity,
          title: c.title,
          detail: waiting ? `Waiting/blocked · stale` : `No progress · stale`,
          href: `/ivy?case=${c.id}`,
          propertyId: c.propertyId,
          blockId: c.blockId,
          assigneeUserId: c.ownerUserId,
        });
      }
    }
  } catch {
    /* optional */
  }

  // Dedupe by composite key — keep highest severity
  const severityRank: Record<string, number> = {
    info: 0,
    medium: 1,
    high: 2,
    urgent: 3,
    safety: 4,
  };
  const byKey = new Map<string, MonitorCandidate>();
  for (const c of candidates) {
    const k = candidateKey(c);
    const prev = byKey.get(k);
    if (!prev || (severityRank[c.severity] || 0) > (severityRank[prev.severity] || 0)) {
      byKey.set(k, c);
    }
  }

  const unique = [...byKey.values()];
  return {
    candidates: unique,
    snapshotAt: now.toISOString(),
    summary: { alertCount: unique.length },
  };
}

/** Upsert candidates; resolve alerts no longer present (unless dismissed). */
export async function upsertMonitorAlerts(
  organizationId: string,
  candidates: MonitorCandidate[],
): Promise<{ opened: number; refreshed: number; resolved: number; alerts: (typeof ivyMonitorAlerts.$inferSelect)[] }> {
  const now = new Date();
  const activeKeys = new Set(candidates.map(candidateKey));
  let opened = 0;
  let refreshed = 0;

  const upserted: (typeof ivyMonitorAlerts.$inferSelect)[] = [];

  for (const c of candidates) {
    const existing = await db
      .select()
      .from(ivyMonitorAlerts)
      .where(
        and(
          eq(ivyMonitorAlerts.organizationId, organizationId),
          eq(ivyMonitorAlerts.recordType, c.recordType),
          eq(ivyMonitorAlerts.recordId, c.recordId),
          eq(ivyMonitorAlerts.alertKind, c.alertKind),
          eq(ivyMonitorAlerts.windowKey, c.windowKey),
        ),
      )
      .limit(1);

    if (existing[0]) {
      const row = existing[0];
      const { alertContentFingerprint } = await import("./snoozeRules");
      const nextFingerprint = alertContentFingerprint({
        severity: c.severity,
        title: c.title,
        href: c.href,
      });
      const prevFingerprint =
        typeof (row.metadataJson as Record<string, unknown> | null)?.fingerprint === "string"
          ? String((row.metadataJson as Record<string, unknown>).fingerprint)
          : null;

      // Re-open resolved if issue returned; keep dismissed unless severity is safety
      let nextStatus = row.status;
      if (row.status === "resolved") nextStatus = "open";
      if (row.status === "snoozed" && row.snoozedUntil && row.snoozedUntil <= now) {
        nextStatus = "open";
      }
      // Fingerprint early-return: content changed while snoozed → resurface
      if (
        row.status === "snoozed" &&
        prevFingerprint &&
        prevFingerprint !== nextFingerprint
      ) {
        nextStatus = "open";
      }
      if (row.status === "dismissed" && c.severity === "safety") {
        nextStatus = "open";
      }

      const nextMeta = {
        ...(c.metadata || {}),
        fingerprint: nextFingerprint,
      };

      const [updated] = await db
        .update(ivyMonitorAlerts)
        .set({
          category: c.category,
          severity: c.severity,
          title: c.title,
          detail: c.detail || null,
          href: c.href || null,
          dueAt: c.dueAt || null,
          propertyId: c.propertyId || null,
          blockId: c.blockId || null,
          assigneeUserId: c.assigneeUserId || null,
          status: nextStatus,
          lastSeenAt: now,
          sourceRefsJson: c.sourceRefs || [],
          metadataJson: nextMeta,
          updatedAt: now,
          ...(nextStatus === "open" && (row.status === "resolved" || row.status === "snoozed")
            ? { resolvedAt: null, snoozedUntil: null }
            : {}),
        })
        .where(eq(ivyMonitorAlerts.id, row.id))
        .returning();
      upserted.push(updated);
      refreshed += 1;

      if (row.status !== "open" && nextStatus === "open") {
        try {
          await enqueueIvyEvent({
            organizationId,
            eventType: "ivy.monitor.alert_reopened",
            source: "monitor_service",
            sourceRecordId: updated.id,
            idempotencyKey: outboxIdempotency([
              "monitor.reopen",
              organizationId,
              updated.id,
              now.toISOString().slice(0, 13),
            ]),
            payload: { alertId: updated.id, alertKind: c.alertKind, severity: c.severity },
          });
        } catch {
          /* optional */
        }
      }
    } else {
      const { alertContentFingerprint } = await import("./snoozeRules");
      const fingerprint = alertContentFingerprint({
        severity: c.severity,
        title: c.title,
        href: c.href,
      });
      const [created] = await db
        .insert(ivyMonitorAlerts)
        .values({
          organizationId,
          recordType: c.recordType,
          recordId: c.recordId,
          alertKind: c.alertKind,
          windowKey: c.windowKey,
          category: c.category,
          severity: c.severity,
          title: c.title,
          detail: c.detail || null,
          href: c.href || null,
          dueAt: c.dueAt || null,
          propertyId: c.propertyId || null,
          blockId: c.blockId || null,
          assigneeUserId: c.assigneeUserId || null,
          status: "open",
          sourceRefsJson: c.sourceRefs || [],
          metadataJson: { ...(c.metadata || {}), fingerprint },
          firstSeenAt: now,
          lastSeenAt: now,
        })
        .returning();
      upserted.push(created);
      opened += 1;

      try {
        await enqueueIvyEvent({
          organizationId,
          eventType: "ivy.monitor.alert_opened",
          source: "monitor_service",
          sourceRecordId: created.id,
          idempotencyKey: outboxIdempotency([
            "monitor.open",
            organizationId,
            created.recordType,
            created.recordId,
            created.alertKind,
            created.windowKey,
          ]),
          payload: {
            alertId: created.id,
            alertKind: c.alertKind,
            severity: c.severity,
            title: c.title,
          },
        });
      } catch {
        /* optional */
      }
    }
  }

  // Resolve open/acked/snoozed alerts whose underlying issue disappeared
  const openish = await db
    .select()
    .from(ivyMonitorAlerts)
    .where(
      and(
        eq(ivyMonitorAlerts.organizationId, organizationId),
        inArray(ivyMonitorAlerts.status, ["open", "acknowledged", "snoozed"]),
      ),
    );

  let resolved = 0;
  for (const row of openish) {
    const k = `${row.recordType}|${row.recordId}|${row.alertKind}|${row.windowKey}`;
    if (activeKeys.has(k)) continue;
    await db
      .update(ivyMonitorAlerts)
      .set({
        status: "resolved",
        resolvedAt: now,
        updatedAt: now,
      })
      .where(eq(ivyMonitorAlerts.id, row.id));
    resolved += 1;
  }

  return { opened, refreshed, resolved, alerts: upserted };
}

export async function runMonitorScan(
  organizationId: string,
  userId?: string,
  options?: { persist?: boolean },
) {
  const persist = options?.persist !== false;
  const { candidates, snapshotAt, summary } = await collectMonitorCandidates(organizationId);

  let opened = 0;
  let refreshed = 0;
  let resolved = 0;
  let durableAlerts: (typeof ivyMonitorAlerts.$inferSelect)[] = [];

  if (persist) {
    const result = await upsertMonitorAlerts(organizationId, candidates);
    opened = result.opened;
    refreshed = result.refreshed;
    resolved = result.resolved;
    durableAlerts = result.alerts;

    await db.insert(ivyMonitorRuns).values({
      organizationId,
      completedAt: new Date(),
      alertCount: candidates.length,
      openedCount: opened,
      resolvedCount: resolved,
      triggeredBy: userId ? "user" : "system",
      triggeredByUserId: userId || null,
      summaryJson: { refreshed, snapshotAt },
    });
  }

  const legacyAlerts = candidates.map((c) => ({
    id: `${c.alertKind}-${c.recordId}-${c.windowKey}`,
    category: c.category,
    title: c.title,
    detail: c.detail || "",
    href: c.href || "/ivy/watch",
    recordType: c.recordType,
    recordId: c.recordId,
    severity: c.severity,
    windowKey: c.windowKey,
  }));

  const [job] = await db
    .insert(ivyJobs)
    .values({
      organizationId,
      jobType: "monitor",
      title: `Monitor scan · ${candidates.length} alerts`,
      status: "completed",
      payloadJson: { alertCount: candidates.length, opened, resolved },
      resultJson: { alerts: legacyAlerts.slice(0, 100), opened, refreshed, resolved },
      startedAt: new Date(),
      completedAt: new Date(),
      createdByUserId: userId || null,
    })
    .returning();

  await writeIvyAudit({
    organizationId,
    actorType: userId ? "user" : "system",
    actorId: userId || null,
    action: "ivy.monitor.scan",
    entityType: "ivy_job",
    entityId: job.id,
    after: { alertCount: candidates.length, opened, refreshed, resolved },
  });

  // Notification bridge for new critical/safety alerts
  if (opened > 0) {
    try {
      const { notifyCriticalMonitorAlerts } = await import("./notificationBridge");
      await notifyCriticalMonitorAlerts(
        organizationId,
        durableAlerts.filter((a) => a.severity === "safety" || a.severity === "urgent"),
      );
    } catch {
      /* optional */
    }
  }

  return {
    job,
    alerts: legacyAlerts,
    durableAlerts: durableAlerts.slice(0, 100),
    snapshotAt,
    summary,
    opened,
    refreshed,
    resolved,
  };
}

/** Scheduled tick — scan all ivy-enabled orgs (AI-offline safe). */
export async function tickIvyMonitor() {
  const orgs = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.ivyEnabled, true));

  for (const org of orgs) {
    const enabled = await isIvyEnabledForOrg(org.id);
    if (!enabled) continue;
    const policy = await getCurrentPolicy(org.id);
    if (policy.pauseAutomation) continue;

    // Dedupe: skip if a monitor job completed in the last 25 minutes
    const recent = await db
      .select()
      .from(ivyJobs)
      .where(and(eq(ivyJobs.organizationId, org.id), eq(ivyJobs.jobType, "monitor")))
      .limit(5);
    const cutoff = Date.now() - 25 * 60 * 1000;
    if (recent.some((j) => j.completedAt && j.completedAt.getTime() > cutoff)) continue;

    try {
      await runMonitorScan(org.id);
    } catch (e) {
      console.error(`[ivy] monitor tick failed for org ${org.id}`, e);
    }
  }
}
