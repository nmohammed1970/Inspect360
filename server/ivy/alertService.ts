/**
 * Alert lifecycle: list / acknowledge / snooze / dismiss.
 * Acknowledge ≠ complete — underlying issue must still resolve via scan.
 */
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { ivyMonitorAlerts } from "@shared/ivySchema";
import { writeIvyAudit } from "./audit";
import { enqueueIvyEvent, outboxIdempotency } from "./outboxService";

export type AlertListFilters = {
  status?: string | string[];
  severity?: string;
  category?: string;
  propertyId?: string;
  blockId?: string;
  assigneeUserId?: string;
  q?: string;
  includeHistory?: boolean;
  limit?: number;
};

export async function listMonitorAlerts(organizationId: string, filters: AlertListFilters = {}) {
  const limit = Math.min(filters.limit || 100, 300);
  const rows = await db
    .select()
    .from(ivyMonitorAlerts)
    .where(eq(ivyMonitorAlerts.organizationId, organizationId))
    .orderBy(desc(ivyMonitorAlerts.lastSeenAt))
    .limit(500);

  const statusSet = filters.status
    ? new Set(
        (Array.isArray(filters.status) ? filters.status : String(filters.status).split(",")).map(
          (s) => s.trim(),
        ),
      )
    : filters.includeHistory
      ? null
      : new Set(["open", "acknowledged", "snoozed"]);

  const q = filters.q?.toLowerCase().trim();

  return rows
    .filter((r) => {
      if (statusSet && !statusSet.has(r.status)) return false;
      if (filters.severity && r.severity !== filters.severity) return false;
      if (filters.category && r.category !== filters.category) return false;
      if (filters.propertyId && r.propertyId !== filters.propertyId) return false;
      if (filters.blockId && r.blockId !== filters.blockId) return false;
      if (filters.assigneeUserId && r.assigneeUserId !== filters.assigneeUserId) return false;
      if (q) {
        const hay = `${r.title} ${r.detail || ""} ${r.alertKind}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      // Critical/safety cannot stay hidden while still active after dismiss
      if (r.status === "dismissed" && (r.severity === "safety" || r.severity === "urgent")) {
        // still show in active lists so they are not permanently hidden
        if (statusSet && (statusSet.has("open") || statusSet.has("acknowledged"))) return true;
      }
      return true;
    })
    .slice(0, limit);
}

export async function acknowledgeAlert(input: {
  organizationId: string;
  alertId: string;
  userId: string;
}) {
  const [row] = await db
    .select()
    .from(ivyMonitorAlerts)
    .where(
      and(
        eq(ivyMonitorAlerts.id, input.alertId),
        eq(ivyMonitorAlerts.organizationId, input.organizationId),
      ),
    )
    .limit(1);
  if (!row) throw new Error("Alert not found");
  if (row.status === "resolved") throw new Error("Alert already resolved");

  const now = new Date();
  const [updated] = await db
    .update(ivyMonitorAlerts)
    .set({
      status: "acknowledged",
      acknowledgedAt: now,
      acknowledgedByUserId: input.userId,
      updatedAt: now,
    })
    .where(eq(ivyMonitorAlerts.id, row.id))
    .returning();

  await writeIvyAudit({
    organizationId: input.organizationId,
    actorType: "user",
    actorId: input.userId,
    action: "ivy.monitor.acknowledge",
    entityType: "ivy_monitor_alert",
    entityId: row.id,
    before: { status: row.status },
    after: { status: "acknowledged" },
  });

  return updated;
}

export async function snoozeAlert(input: {
  organizationId: string;
  alertId: string;
  userId: string;
  until: Date;
}) {
  if (!(input.until instanceof Date) || Number.isNaN(input.until.getTime())) {
    throw new Error("Invalid snooze until date");
  }
  if (input.until.getTime() <= Date.now()) {
    throw new Error("Snooze until must be in the future");
  }

  const [row] = await db
    .select()
    .from(ivyMonitorAlerts)
    .where(
      and(
        eq(ivyMonitorAlerts.id, input.alertId),
        eq(ivyMonitorAlerts.organizationId, input.organizationId),
      ),
    )
    .limit(1);
  if (!row) throw new Error("Alert not found");
  if (row.status === "resolved") throw new Error("Alert already resolved");

  const now = new Date();
  const [updated] = await db
    .update(ivyMonitorAlerts)
    .set({
      status: "snoozed",
      snoozedUntil: input.until,
      updatedAt: now,
    })
    .where(eq(ivyMonitorAlerts.id, row.id))
    .returning();

  await writeIvyAudit({
    organizationId: input.organizationId,
    actorType: "user",
    actorId: input.userId,
    action: "ivy.monitor.snooze",
    entityType: "ivy_monitor_alert",
    entityId: row.id,
    after: { status: "snoozed", snoozedUntil: input.until.toISOString() },
  });

  return updated;
}

export async function dismissAlert(input: {
  organizationId: string;
  alertId: string;
  userId: string;
  reason: string;
}) {
  const reason = String(input.reason || "").trim();
  if (!reason) throw new Error("Dismiss reason required");

  const [row] = await db
    .select()
    .from(ivyMonitorAlerts)
    .where(
      and(
        eq(ivyMonitorAlerts.id, input.alertId),
        eq(ivyMonitorAlerts.organizationId, input.organizationId),
      ),
    )
    .limit(1);
  if (!row) throw new Error("Alert not found");

  // Safety/urgent: dismiss is temporary — scan will re-surface while issue active
  const now = new Date();
  const [updated] = await db
    .update(ivyMonitorAlerts)
    .set({
      status: "dismissed",
      dismissedAt: now,
      dismissedByUserId: input.userId,
      dismissReason: reason,
      updatedAt: now,
    })
    .where(eq(ivyMonitorAlerts.id, row.id))
    .returning();

  await writeIvyAudit({
    organizationId: input.organizationId,
    actorType: "user",
    actorId: input.userId,
    action: "ivy.monitor.dismiss",
    entityType: "ivy_monitor_alert",
    entityId: row.id,
    after: {
      status: "dismissed",
      reason,
      note:
        row.severity === "safety" || row.severity === "urgent"
          ? "Critical alerts reappear while underlying issue remains active"
          : undefined,
    },
  });

  try {
    await enqueueIvyEvent({
      organizationId: input.organizationId,
      eventType: "ivy.monitor.alert_dismissed",
      source: "alert_service",
      sourceRecordId: row.id,
      idempotencyKey: outboxIdempotency(["monitor.dismiss", row.id, now.toISOString()]),
      payload: { alertId: row.id, reason, severity: row.severity },
    });
  } catch {
    /* optional */
  }

  return updated;
}

export async function getAlertHistory(organizationId: string, limit = 50) {
  return db
    .select()
    .from(ivyMonitorAlerts)
    .where(
      and(
        eq(ivyMonitorAlerts.organizationId, organizationId),
        inArray(ivyMonitorAlerts.status, ["resolved", "dismissed"]),
      ),
    )
    .orderBy(desc(ivyMonitorAlerts.updatedAt))
    .limit(limit);
}

export async function countOpenAlerts(organizationId: string) {
  const rows = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(ivyMonitorAlerts)
    .where(
      and(
        eq(ivyMonitorAlerts.organizationId, organizationId),
        inArray(ivyMonitorAlerts.status, ["open", "acknowledged", "snoozed"]),
      ),
    );
  return Number(rows[0]?.c || 0);
}
