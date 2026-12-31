import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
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
import { enqueueIvyEvents, outboxIdempotency, type OutboxEventInput } from "./outboxService";
import { alertContentFingerprint } from "./snoozeRules";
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

function candidateKey(
  c: Pick<MonitorCandidate, "recordType" | "recordId" | "alertKind" | "windowKey">,
): string {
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

type AlertRow = typeof ivyMonitorAlerts.$inferSelect;

const WRITE_BATCH = 500;

function chunks<T>(rows: T[], size = WRITE_BATCH): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

/** The stored columns that come from a scan. */
function alertValues(c: MonitorCandidate) {
  return {
    category: c.category,
    severity: c.severity,
    title: c.title,
    detail: c.detail || null,
    href: c.href || null,
    dueAt: c.dueAt || null,
    propertyId: c.propertyId || null,
    blockId: c.blockId || null,
    assigneeUserId: c.assigneeUserId || null,
    sourceRefsJson: c.sourceRefs || [],
    metadataJson: {
      ...(c.metadata || {}),
      fingerprint: alertContentFingerprint({ severity: c.severity, title: c.title, href: c.href }),
    } as Record<string, unknown>,
  };
}

/** Key order in stored JSON is not kept, so compare with sorted keys. */
function stable(value: unknown): string {
  return JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
      : v,
  );
}

function sameContent(row: AlertRow, next: ReturnType<typeof alertValues>): boolean {
  const { dueAt, ...rest } = next;
  const current = Object.fromEntries(Object.keys(rest).map((key) => [key, (row as any)[key]]));
  return (row.dueAt?.getTime() ?? null) === (dueAt?.getTime() ?? null) && stable(current) === stable(rest);
}

function nextAlertStatus(row: AlertRow, c: MonitorCandidate, fingerprint: string, now: Date): string {
  if (row.status === "resolved") return "open";
  if (row.status === "snoozed") {
    const before = (row.metadataJson as Record<string, unknown> | null)?.fingerprint;
    const ended = !!row.snoozedUntil && row.snoozedUntil <= now;
    // Content changed while snoozed → bring it back early
    const changed = typeof before === "string" && before !== fingerprint;
    if (ended || changed) return "open";
  }
  // Dismissed stays dismissed unless it is a safety issue
  if (row.status === "dismissed" && c.severity === "safety") return "open";
  return row.status;
}

/** Upsert candidates; resolve alerts no longer present (unless dismissed). */
export async function upsertMonitorAlerts(
  organizationId: string,
  candidates: MonitorCandidate[],
): Promise<{ opened: number; refreshed: number; resolved: number; alerts: AlertRow[]; newAlerts: AlertRow[] }> {
  const now = new Date();
  const stored = await db
    .select()
    .from(ivyMonitorAlerts)
    .where(eq(ivyMonitorAlerts.organizationId, organizationId));
  const storedByKey = new Map(stored.map((row) => [candidateKey(row), row]));

  const alerts: AlertRow[] = [];
  const created: AlertRow[] = [];
  const unchangedIds: string[] = [];
  const events: OutboxEventInput[] = [];
  const fresh: MonitorCandidate[] = [];

  for (const c of candidates) {
    const row = storedByKey.get(candidateKey(c));
    if (!row) {
      fresh.push(c);
      continue;
    }
    const values = alertValues(c);
    const status = nextAlertStatus(row, c, String(values.metadataJson.fingerprint), now);
    if (status === row.status && sameContent(row, values)) {
      unchangedIds.push(row.id);
      alerts.push(row);
      continue;
    }
    const [updated] = await db
      .update(ivyMonitorAlerts)
      .set({
        ...values,
        status,
        lastSeenAt: now,
        updatedAt: now,
        ...(status === "open" && (row.status === "resolved" || row.status === "snoozed")
          ? { resolvedAt: null, snoozedUntil: null }
          : {}),
      })
      .where(eq(ivyMonitorAlerts.id, row.id))
      .returning();
    alerts.push(updated);
    if (row.status !== "open" && status === "open") {
      events.push({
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
        payload: { alertId: updated.id, alertKind: c.alertKind, severity: c.severity, title: c.title },
      });
    }
  }

  for (const ids of chunks(unchangedIds)) {
    await db.update(ivyMonitorAlerts).set({ lastSeenAt: now }).where(inArray(ivyMonitorAlerts.id, ids));
  }

  for (const batch of chunks(fresh)) {
    const rows = await db
      .insert(ivyMonitorAlerts)
      .values(
        batch.map((c) => ({
          ...alertValues(c),
          organizationId,
          recordType: c.recordType,
          recordId: c.recordId,
          alertKind: c.alertKind,
          windowKey: c.windowKey,
          status: "open",
          firstSeenAt: now,
          lastSeenAt: now,
        })),
      )
      // Another scan may have added the same alert a moment ago.
      .onConflictDoNothing()
      .returning();
    created.push(...rows);
  }
  alerts.push(...created);
  for (const row of created) {
    events.push({
      organizationId,
      eventType: "ivy.monitor.alert_opened",
      source: "monitor_service",
      sourceRecordId: row.id,
      idempotencyKey: outboxIdempotency([
        "monitor.open",
        organizationId,
        row.recordType,
        row.recordId,
        row.alertKind,
        row.windowKey,
      ]),
      payload: { alertId: row.id, alertKind: row.alertKind, severity: row.severity, title: row.title },
    });
  }

  // Resolve open/acked/snoozed alerts whose underlying issue disappeared
  const activeKeys = new Set(candidates.map(candidateKey));
  const goneIds = stored
    .filter(
      (row) =>
        ["open", "acknowledged", "snoozed"].includes(row.status) && !activeKeys.has(candidateKey(row)),
    )
    .map((row) => row.id);
  for (const ids of chunks(goneIds)) {
    await db
      .update(ivyMonitorAlerts)
      .set({ status: "resolved", resolvedAt: now, updatedAt: now })
      .where(inArray(ivyMonitorAlerts.id, ids));
  }

  try {
    await enqueueIvyEvents(events);
  } catch (error) {
    console.error("[ivy] monitor events not queued", error);
  }

  return {
    opened: created.length,
    refreshed: candidates.length - fresh.length,
    resolved: goneIds.length,
    alerts,
    newAlerts: created,
  };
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
  let durableAlerts: AlertRow[] = [];
  let newAlerts: AlertRow[] = [];

  if (persist) {
    const result = await upsertMonitorAlerts(organizationId, candidates);
    opened = result.opened;
    refreshed = result.refreshed;
    resolved = result.resolved;
    durableAlerts = result.alerts;
    newAlerts = result.newAlerts;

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
        newAlerts.filter((a) => a.severity === "safety" || a.severity === "urgent"),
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
      .where(and(eq(ivyJobs.organizationId, org.id), eq(ivyJobs.jobType, "monitor"), isNotNull(ivyJobs.completedAt)))
      .orderBy(desc(ivyJobs.completedAt))
      .limit(1);
    const cutoff = Date.now() - 25 * 60 * 1000;
    if (recent.some((j) => j.completedAt && j.completedAt.getTime() > cutoff)) continue;

    try {
      await runMonitorScan(org.id);
    } catch (e) {
      console.error(`[ivy] monitor tick failed for org ${org.id}`, e);
    }
  }
}
