/**
 * What IVY has done and what she is doing now, in plain sentences for the operator.
 * Read-only: it gathers what the other IVY services already wrote down.
 */
import { and, asc, desc, eq, gte, inArray, isNotNull, lt, ne, or, sql } from "drizzle-orm";
import type { AnyColumn, SQL } from "drizzle-orm";
import { db } from "../db";
import {
  maintenanceRequests,
  organizations,
  properties,
  users,
  workOrderAssignmentAttempts,
  workOrderEvents,
  workOrders,
} from "@shared/schema";
import {
  ivyActionProposals,
  ivyAuditEvents,
  ivyBriefings,
  ivyDecisions,
  ivyEmergencyEscalations,
  ivyJobs,
  ivyMonitorAlerts,
  ivyMonitorRuns,
  ivyProviderEffects,
  ivyStageInstances,
  operationalCases,
} from "@shared/ivySchema";
import { getCurrentPolicy } from "./policyService";
import { getIvyRoutineStates } from "./jobWorker";

export type IvyActivityArea =
  | "repairs"
  | "compliance"
  | "rent"
  | "inspections"
  | "stock"
  | "alerts"
  | "decisions"
  | "briefing"
  | "messages"
  | "emergency"
  | "settings"
  | "other";

export type IvyActivityItem = {
  id: string;
  at: string;
  area: IvyActivityArea;
  actor: "ivy" | "person";
  actorName: string | null;
  text: string;
  detail: string | null;
  href: string | null;
  tone: "info" | "good" | "warn" | "bad";
};

type Draft = Omit<IvyActivityItem, "at"> & { ms: number };

/** Narrows the feed to one record (a repair, a work order, an inspection, a property...). */
type Scope = {
  type: string;
  id: string;
  label: string;
  href: string | null;
  caseIds: string[];
  recordIds: string[];
  workOrderIds: string[];
  propertyId: string | null;
};

const PAGE = 60;
const anyOf = (column: AnyColumn, ids: string[]): SQL => (ids.length ? inArray(column, ids) : sql`false`);
const WAITING_EMERGENCY = ["pending", "delivered", "failed", "unacknowledged"];

/** Audit entries worth showing. Everything else (previews, queue bookkeeping, chat) stays hidden. */
const SHOWN_AUDIT_ACTIONS = [
  "ivy.act.executed",
  "ivy.decision.approve",
  "ivy.decision.reject",
  "ivy.decision.request_info",
  "ivy.decision.refer",
  "ivy.decision.expired",
  "ivy.proposal.confirm",
  "ivy.job.retry",
  "ivy.monitor.acknowledge",
  "ivy.monitor.snooze",
  "ivy.monitor.dismiss",
  "ivy.monitor.scan",
  "ivy.policy.updated",
  "ivy.case.created",
  "ivy.case.closed",
  "ivy.case.reopened",
  "ivy.stage.transitioned",
  "shared_asset.case.created",
  "compliance.obligation.registered",
  "compliance.obligation.expired",
  "compliance.evidence.received",
  "compliance.evidence.verified",
  "compliance.evidence.rejected",
  "rent.reminder.suppressed",
  "ivy.emergency.acknowledged",
  "ivy.recommendation.promoted",
  "ivy.report.generated",
  "ivy.email.test_sent",
  "ivy.email.digest_sent",
  "ivy.operator.maintenance.created",
];

export function safeTimeZone(candidate: unknown, fallback: string): string {
  for (const tz of [candidate, fallback, "Europe/London"]) {
    if (typeof tz !== "string" || !tz) continue;
    try {
      new Intl.DateTimeFormat("en-GB", { timeZone: tz });
      return tz;
    } catch {
      /* try the next one */
    }
  }
  return "UTC";
}

function localMinutes(now: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value || 0);
  const minute = Number(parts.find((p) => p.type === "minute")?.value || 0);
  return hour * 60 + minute;
}

/** Midnight today in the viewer's timezone (good to the minute; ignores a clock change during the day). */
function startOfLocalDay(now: Date, timeZone: string): Date {
  const start = new Date(now.getTime() - localMinutes(now, timeZone) * 60_000);
  start.setUTCSeconds(0, 0);
  return start;
}

/** Columns hold UTC; this gives milliseconds since 1970 whatever the server's own timezone is. */
const epochMs = (expr: SQL | AnyColumn) => sql<string>`(extract(epoch from ${expr}) * 1000)::bigint`;

/** A moment as a UTC timestamp parameter, matching how the columns are stored. */
const utc = (d: Date) => sql`${d.toISOString()}::timestamp`;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const words = (value: unknown) => String(value || "").replace(/[_.]+/g, " ").trim();
const stripApprove = (title: string | null | undefined) => String(title || "").replace(/^Approve:\s*/i, "");

function sample(titles: unknown, total: number): string | null {
  const list = (Array.isArray(titles) ? titles : []).map((t) => String(t)).filter(Boolean);
  if (!list.length) return null;
  const more = total - list.length;
  return list.join(" · ") + (more > 0 ? ` · and ${more} more` : "");
}

function personName(u: { firstName: string | null; lastName: string | null; email: string | null } | undefined) {
  if (!u) return null;
  return [u.firstName, u.lastName].filter(Boolean).join(" ").trim() || u.email || null;
}

async function namesFor(ids: Array<string | null | undefined>): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  const out = new Map<string, string>();
  if (!wanted.length) return out;
  const rows = await db
    .select({ id: users.id, firstName: users.firstName, lastName: users.lastName, email: users.email })
    .from(users)
    .where(inArray(users.id, wanted));
  for (const row of rows) {
    const name = personName(row);
    if (name) out.set(row.id, name);
  }
  return out;
}

const CASE_LABEL: Record<string, string> = {
  maintenance: "repair",
  inspection: "inspection",
  compliance: "compliance",
  rent_arrears: "rent arrears",
  complaint: "complaint",
  checkout: "check-out",
  communications: "inbox",
};

const CASE_AREA: Record<string, IvyActivityArea> = {
  maintenance: "repairs",
  inspection: "inspections",
  compliance: "compliance",
  rent_arrears: "rent",
};

function caseHref(c: typeof operationalCases.$inferSelect): string | null {
  if (c.linkedMaintenanceId) return `/maintenance/${c.linkedMaintenanceId}`;
  if (c.linkedWorkOrderId) return `/work-orders/${c.linkedWorkOrderId}`;
  if (c.linkedInspectionId) return `/inspections/${c.linkedInspectionId}/capture`;
  if (c.linkedComplianceId) return "/compliance";
  if (c.propertyId) return `/properties/${c.propertyId}`;
  return null;
}

function areaForAction(actionType: string): IvyActivityArea {
  if (/rent|arrears/.test(actionType)) return "rent";
  if (/compliance|certificate/.test(actionType)) return "compliance";
  if (/inspection/.test(actionType)) return "inspections";
  if (/maintenance|work_order|contractor|repair/.test(actionType)) return "repairs";
  if (/stock|inventory|replenish/.test(actionType)) return "stock";
  if (/briefing/.test(actionType)) return "briefing";
  if (/message|email|sms|tenant/.test(actionType)) return "messages";
  return "other";
}

async function auditItems(organizationId: string, before: Date, scope?: Scope | null): Promise<Draft[]> {
  const rows = await db
    .select()
    .from(ivyAuditEvents)
    .where(
      and(
        eq(ivyAuditEvents.organizationId, organizationId),
        lt(ivyAuditEvents.createdAt, before),
        inArray(ivyAuditEvents.action, SHOWN_AUDIT_ACTIONS),
        // Automatic scans are shown as one line per day instead.
        or(ne(ivyAuditEvents.action, "ivy.monitor.scan"), eq(ivyAuditEvents.actorType, "user")),
        scope
          ? or(
              anyOf(ivyAuditEvents.caseId, scope.caseIds),
              anyOf(ivyAuditEvents.entityId, [...scope.caseIds, ...scope.recordIds]),
            )
          : undefined,
      ),
    )
    .orderBy(desc(ivyAuditEvents.createdAt))
    .limit(PAGE);
  if (!rows.length) return [];

  const idsOf = (entityType: string) => [
    ...new Set(rows.filter((r) => r.entityType === entityType && r.entityId).map((r) => r.entityId as string)),
  ];
  const decisionIds = idsOf("ivy_decision");
  const proposalIds = idsOf("ivy_action_proposal");
  const alertIds = idsOf("ivy_monitor_alert");
  const stageIds = idsOf("ivy_stage_instance");
  const caseIds = [
    ...new Set([
      ...idsOf("operational_case"),
      ...rows.filter((r) => r.action === "ivy.stage.transitioned" && r.caseId).map((r) => r.caseId as string),
    ]),
  ];
  const stages = stageIds.length
    ? await db
        .select({ id: ivyStageInstances.id, label: ivyStageInstances.stageLabel })
        .from(ivyStageInstances)
        .where(inArray(ivyStageInstances.id, stageIds))
    : [];
  const stageById = new Map(stages.map((st) => [st.id, st]));

  const [names, decisions, proposals, alerts, cases] = await Promise.all([
    namesFor(rows.flatMap((r) => [r.actorId, (r.afterJson as any)?.userId])),
    decisionIds.length
      ? db
          .select({ id: ivyDecisions.id, title: ivyDecisions.title })
          .from(ivyDecisions)
          .where(inArray(ivyDecisions.id, decisionIds))
      : [],
    proposalIds.length
      ? db
          .select({ id: ivyActionProposals.id, title: ivyActionProposals.title, actionType: ivyActionProposals.actionType })
          .from(ivyActionProposals)
          .where(inArray(ivyActionProposals.id, proposalIds))
      : [],
    alertIds.length
      ? db
          .select({ id: ivyMonitorAlerts.id, title: ivyMonitorAlerts.title, href: ivyMonitorAlerts.href })
          .from(ivyMonitorAlerts)
          .where(inArray(ivyMonitorAlerts.id, alertIds))
      : [],
    caseIds.length ? db.select().from(operationalCases).where(inArray(operationalCases.id, caseIds)) : [],
  ]);
  const decisionById = new Map(decisions.map((d) => [d.id, d]));
  const proposalById = new Map(proposals.map((p) => [p.id, p]));
  const alertById = new Map(alerts.map((a) => [a.id, a]));
  const caseById = new Map(cases.map((c) => [c.id, c]));

  const out: Draft[] = [];
  for (const row of rows) {
    const after = (row.afterJson || {}) as Record<string, any>;
    const byPerson = row.actorType === "user";
    let area: IvyActivityArea = "other";
    let text = "";
    let detail: string | null = null;
    let href: string | null = null;
    let tone: Draft["tone"] = "info";
    let actor: Draft["actor"] = byPerson ? "person" : "ivy";

    switch (row.action) {
      case "ivy.act.executed": {
        const proposal = proposalById.get(row.entityId || "");
        actor = "ivy";
        area = areaForAction(String(after.actionType || proposal?.actionType || ""));
        text = `Completed: ${proposal?.title || words(after.actionType) || "an approved action"}`;
        detail = after.message ? String(after.message) : null;
        tone = "good";
        break;
      }
      case "ivy.decision.approve":
      case "ivy.decision.reject":
      case "ivy.decision.request_info":
      case "ivy.decision.refer": {
        const verb = {
          "ivy.decision.approve": "Approved",
          "ivy.decision.reject": "Rejected",
          "ivy.decision.request_info": "Asked for more information on",
          "ivy.decision.refer": "Referred to someone else",
        }[row.action];
        area = "decisions";
        text = `${verb}: ${stripApprove(decisionById.get(row.entityId || "")?.title) || "a decision"}`;
        detail = row.rationale || null;
        href = row.entityId ? `/ivy/decisions?decisionId=${row.entityId}` : "/ivy/decisions";
        tone = row.action === "ivy.decision.approve" ? "good" : "info";
        break;
      }
      case "ivy.decision.expired": {
        const n = Number(after.count || 0) || 1;
        actor = "ivy";
        area = "decisions";
        text = `Removed ${plural(n, "expired request")} from the Decision Centre`;
        detail = "Nobody decided within the approval window, so they can no longer be approved.";
        href = "/ivy/decisions";
        break;
      }
      case "ivy.proposal.confirm": {
        const proposal = proposalById.get(row.entityId || "");
        area = areaForAction(String(proposal?.actionType || ""));
        text = `Asked IVY to: ${proposal?.title || "carry out an action"}`;
        detail = after.requiresApproval
          ? "Sent to the Decision Centre for approval first."
          : "No approval needed, so IVY started on it.";
        break;
      }
      case "ivy.job.retry":
        text = "Asked IVY to try an action again";
        break;
      case "ivy.monitor.acknowledge":
      case "ivy.monitor.snooze":
      case "ivy.monitor.dismiss": {
        const alert = alertById.get(row.entityId || "");
        const verb = { acknowledge: "Acknowledged", snooze: "Snoozed", dismiss: "Dismissed" }[
          row.action.split(".").pop() as "acknowledge" | "snooze" | "dismiss"
        ];
        area = "alerts";
        text = `${verb} the alert: ${alert?.title || "an alert"}`;
        detail = row.rationale || null;
        href = alert?.href || "/ivy?view=watch";
        break;
      }
      case "ivy.monitor.scan":
        area = "alerts";
        text = "Ran a portfolio scan by hand";
        detail = `${plural(Number(after.alertCount || 0), "open issue")} found, ${Number(after.opened || 0)} of them new.`;
        href = "/ivy?view=watch";
        break;
      case "ivy.policy.updated":
        area = "settings";
        text = "Changed IVY's settings";
        href = "/settings?tab=ivy";
        break;
      case "ivy.case.created":
      case "ivy.case.closed":
      case "ivy.case.reopened": {
        const c = caseById.get(row.entityId || "");
        if (!c) continue;
        area = CASE_AREA[c.caseType] || "other";
        href = caseHref(c);
        if (row.action === "ivy.case.created") {
          text = `Opened a ${CASE_LABEL[c.caseType] || words(c.caseType)} case: ${c.title}`;
          tone = c.severity === "safety" || c.severity === "urgent" ? "bad" : c.severity === "high" ? "warn" : "info";
        } else if (row.action === "ivy.case.closed") {
          text = `Closed the case: ${c.title}`;
          tone = "good";
        } else {
          text = `Reopened the case: ${c.title}`;
          detail = row.rationale || null;
          tone = "warn";
        }
        break;
      }
      case "ivy.stage.transitioned": {
        const stage = stageById.get(row.entityId || "");
        if (!stage) continue;
        const c = caseById.get(row.caseId || "");
        const status = String(after.status || "");
        const verb =
          (
            {
              current: "Started",
              completed: "Finished",
              blocked: "Blocked",
              skipped: "Skipped",
              reopened: "Reopened",
              failed: "Marked as failed",
            } as Record<string, string>
          )[status] || `Set to ${words(status)}`;
        area = c ? CASE_AREA[c.caseType] || "other" : "other";
        text = `${verb} the "${stage.label}" step${c && !scope ? ` for: ${c.title}` : ""}`;
        detail = after.waitingOn ? `Waiting on: ${after.waitingOn}` : null;
        href = c ? caseHref(c) : null;
        tone = status === "completed" ? "good" : status === "blocked" || status === "failed" ? "warn" : "info";
        break;
      }
      case "shared_asset.case.created":
        actor = "ivy";
        area = "repairs";
        text = `Linked a shared-area problem to ${plural(Number(after.affectedAssignmentCount || 0), "tenancy", "tenancies")}`;
        break;
      case "compliance.obligation.registered":
        actor = "ivy";
        area = "compliance";
        text = "Started tracking a compliance requirement";
        detail = after.dueAt ? `Due ${new Date(after.dueAt).toISOString().slice(0, 10)}` : null;
        href = "/compliance";
        break;
      case "compliance.obligation.expired":
        actor = "ivy";
        area = "compliance";
        text = `Marked a compliance requirement as expired${after.obligationType ? `: ${words(after.obligationType)}` : ""}`;
        detail = "Its due date passed without verified evidence.";
        href = "/compliance";
        tone = "warn";
        break;
      case "compliance.evidence.received":
        area = "compliance";
        text = "Received compliance evidence";
        detail = after.evidenceType ? words(after.evidenceType) : null;
        href = "/compliance";
        break;
      case "compliance.evidence.verified":
      case "compliance.evidence.rejected":
        area = "compliance";
        text = row.action.endsWith("verified") ? "Verified compliance evidence" : "Rejected compliance evidence";
        detail = after.reason ? String(after.reason) : null;
        href = "/compliance";
        tone = row.action.endsWith("verified") ? "good" : "warn";
        break;
      case "rent.reminder.suppressed":
        area = "rent";
        text = `Paused rent reminders for a tenancy (${words(after.kind) || "on hold"})`;
        break;
      case "ivy.emergency.acknowledged":
        area = "emergency";
        text = "Acknowledged an emergency alert";
        tone = "good";
        break;
      case "ivy.recommendation.promoted":
        area = "decisions";
        text = `Sent an IVY recommendation to the Decision Centre${
          decisionById.get(row.entityId || "")?.title ? `: ${decisionById.get(row.entityId || "")!.title}` : ""
        }`;
        href = row.entityId ? `/ivy/decisions?decisionId=${row.entityId}` : "/ivy/decisions";
        break;
      case "ivy.report.generated":
        text = "Generated the IVY report";
        href = "/ivy/reports";
        break;
      case "ivy.email.test_sent":
        area = "messages";
        text = "Sent a test IVY email";
        break;
      case "ivy.email.digest_sent": {
        actor = "ivy";
        area = "messages";
        const who = names.get(String(after.userId || "")) || "a team member";
        text = `Emailed the ${after.kind === "urgent" ? "urgent" : "morning"} summary to ${who}`;
        detail = `${plural(Number(after.itemCount || 0), "item")} included.`;
        break;
      }
      case "ivy.operator.maintenance.created":
        area = "repairs";
        text = "Logged a repair through IVY chat";
        break;
      default:
        continue;
    }

    out.push({
      id: `audit:${row.id}`,
      ms: row.createdAt ? row.createdAt.getTime() : 0,
      area,
      actor,
      actorName: actor === "person" ? names.get(row.actorId || "") || null : null,
      text,
      detail,
      href,
      tone,
    });
  }
  return out;
}

/** New and cleared alerts, one line per minute so a big scan does not flood the list. */
async function alertItems(organizationId: string, before: Date, scope?: Scope | null): Promise<Draft[]> {
  const spottedBucket = sql`date_trunc('minute', ${ivyMonitorAlerts.firstSeenAt})`;
  const clearedBucket = sql`date_trunc('minute', ${ivyMonitorAlerts.resolvedAt})`;
  // Which part of the business the alert belongs to, so each page can show its own.
  const alertArea = sql<IvyActivityArea>`case
    when ${ivyMonitorAlerts.category} in ('compliance', 'hmo') then 'compliance'
    when ${ivyMonitorAlerts.category} in ('maintenance', 'work_orders') then 'repairs'
    when ${ivyMonitorAlerts.category} in ('inspections', 'comparisons') then 'inspections'
    when ${ivyMonitorAlerts.category} in ('rent', 'finance', 'billing') then 'rent'
    when ${ivyMonitorAlerts.category} in ('inventory', 'assets') then 'stock'
    when ${ivyMonitorAlerts.category} = 'communications' then 'messages'
    when ${ivyMonitorAlerts.category} = 'approvals' then 'decisions'
    else 'alerts' end`;
  const inScope = scope
    ? or(
        anyOf(ivyMonitorAlerts.recordId, scope.recordIds),
        scope.propertyId ? eq(ivyMonitorAlerts.propertyId, scope.propertyId) : sql`false`,
      )
    : undefined;
  const [spotted, cleared] = await Promise.all([
    db
      .select({
        ms: epochMs(sql`max(${ivyMonitorAlerts.firstSeenAt})`),
        n: sql<number>`count(*)::int`,
        titles: sql<string[]>`to_json((array_agg(${ivyMonitorAlerts.title} order by ${ivyMonitorAlerts.firstSeenAt} desc))[1:3])`,
        rank: sql<number>`max(case ${ivyMonitorAlerts.severity} when 'safety' then 4 when 'urgent' then 3 when 'high' then 2 else 1 end)::int`,
        href: sql<string | null>`min(${ivyMonitorAlerts.href})`,
        key: sql<string>`min(${ivyMonitorAlerts.id})`,
        area: alertArea,
      })
      .from(ivyMonitorAlerts)
      .where(and(eq(ivyMonitorAlerts.organizationId, organizationId), inScope))
      .groupBy(spottedBucket, alertArea)
      .having(sql`max(${ivyMonitorAlerts.firstSeenAt}) < ${utc(before)}`)
      .orderBy(sql`max(${ivyMonitorAlerts.firstSeenAt}) desc`)
      .limit(PAGE),
    db
      .select({
        ms: epochMs(sql`max(${ivyMonitorAlerts.resolvedAt})`),
        n: sql<number>`count(*)::int`,
        titles: sql<string[]>`to_json((array_agg(${ivyMonitorAlerts.title} order by ${ivyMonitorAlerts.resolvedAt} desc))[1:3])`,
        key: sql<string>`min(${ivyMonitorAlerts.id})`,
        area: alertArea,
      })
      .from(ivyMonitorAlerts)
      .where(
        and(
          eq(ivyMonitorAlerts.organizationId, organizationId),
          eq(ivyMonitorAlerts.status, "resolved"),
          isNotNull(ivyMonitorAlerts.resolvedAt),
          inScope,
        ),
      )
      .groupBy(clearedBucket, alertArea)
      .having(sql`max(${ivyMonitorAlerts.resolvedAt}) < ${utc(before)}`)
      .orderBy(sql`max(${ivyMonitorAlerts.resolvedAt}) desc`)
      .limit(PAGE),
  ]);

  const out: Draft[] = [];
  for (const row of spotted) {
    const one = row.n === 1;
    out.push({
      id: `spotted:${row.key}:${row.ms}`,
      ms: Number(row.ms),
      area: row.area,
      actor: "ivy",
      actorName: null,
      text: one ? `Spotted a problem: ${row.titles?.[0] || "new alert"}` : `Spotted ${row.n} new problems`,
      detail: one ? null : sample(row.titles, row.n),
      href: one && row.href ? row.href : "/ivy?view=watch",
      tone: row.rank >= 3 ? "bad" : row.rank === 2 ? "warn" : "info",
    });
  }
  for (const row of cleared) {
    const one = row.n === 1;
    out.push({
      id: `cleared:${row.key}:${row.ms}`,
      ms: Number(row.ms),
      area: row.area,
      actor: "ivy",
      actorName: null,
      text: one
        ? `Cleared an alert that is no longer a problem: ${row.titles?.[0] || "alert"}`
        : `Cleared ${row.n} alerts that are no longer a problem`,
      detail: one ? null : sample(row.titles, row.n),
      href: "/ivy?view=watch",
      tone: "good",
    });
  }
  return out;
}

async function decisionItems(organizationId: string, before: Date, scope?: Scope | null): Promise<Draft[]> {
  const rows = await db
    .select({
      ms: epochMs(sql`max(${ivyDecisions.createdAt})`),
      n: sql<number>`count(*)::int`,
      titles: sql<string[]>`to_json((array_agg(distinct ${ivyDecisions.title}))[1:3])`,
      key: sql<string>`min(${ivyDecisions.id})`,
      stock: sql<boolean>`bool_and(${ivyDecisions.decisionType} = 'stock_replenishment')`,
    })
    .from(ivyDecisions)
    .where(
      and(
        eq(ivyDecisions.organizationId, organizationId),
        scope ? anyOf(ivyDecisions.caseId, scope.caseIds) : undefined,
      ),
    )
    .groupBy(sql`date_trunc('minute', ${ivyDecisions.createdAt})`)
    .having(sql`max(${ivyDecisions.createdAt}) < ${utc(before)}`)
    .orderBy(sql`max(${ivyDecisions.createdAt}) desc`)
    .limit(PAGE);
  return rows.map((row) => {
    const one = row.n === 1;
    const titles = (row.titles || []).map(stripApprove);
    return {
      id: `asked:${row.key}:${row.ms}`,
      ms: Number(row.ms),
      area: row.stock ? "stock" : "decisions",
      actor: "ivy",
      actorName: null,
      text: one ? `Asked for your OK: ${titles[0] || "a decision"}` : `Asked for your OK on ${row.n} items`,
      detail: one ? null : sample(titles, Math.max(row.n, titles.length)),
      href: one ? `/ivy/decisions?decisionId=${row.key}` : "/ivy/decisions",
      tone: "info",
    } satisfies Draft;
  });
}

/** Rent reminder drafts, one line per hour. */
async function rentDraftItems(organizationId: string, before: Date): Promise<Draft[]> {
  const rows = await db
    .select({
      ms: epochMs(sql`max(${ivyActionProposals.createdAt})`),
      n: sql<number>`count(*)::int`,
    })
    .from(ivyActionProposals)
    .where(
      and(
        eq(ivyActionProposals.organizationId, organizationId),
        eq(ivyActionProposals.actionType, "propose_rent_reminder"),
      ),
    )
    .groupBy(sql`date_trunc('hour', ${ivyActionProposals.createdAt})`)
    .having(sql`max(${ivyActionProposals.createdAt}) < ${utc(before)}`)
    .orderBy(sql`max(${ivyActionProposals.createdAt}) desc`)
    .limit(PAGE);
  return rows.map((row) => ({
    id: `rent-drafts:${row.ms}`,
    ms: Number(row.ms),
    area: "rent",
    actor: "ivy",
    actorName: null,
    text: `Prepared ${plural(row.n, "rent reminder draft")} for overdue rent`,
    detail: "Drafts only. Nothing was sent to tenants.",
    href: null,
    tone: "info",
  }));
}

/** Automatic scans, one line per day in the viewer's timezone. */
async function scanItems(organizationId: string, before: Date, timeZone: string): Promise<Draft[]> {
  const rows = await db
    .select({
      ms: epochMs(sql`max(${ivyMonitorRuns.completedAt})`),
      n: sql<number>`count(*)::int`,
      opened: sql<number>`coalesce(sum(${ivyMonitorRuns.openedCount}), 0)::int`,
      resolved: sql<number>`coalesce(sum(${ivyMonitorRuns.resolvedCount}), 0)::int`,
    })
    .from(ivyMonitorRuns)
    .where(and(eq(ivyMonitorRuns.organizationId, organizationId), eq(ivyMonitorRuns.triggeredBy, "system"), isNotNull(ivyMonitorRuns.completedAt)))
    .groupBy(sql`date_trunc('day', ${ivyMonitorRuns.completedAt} at time zone 'UTC' at time zone ${timeZone})`)
    .having(sql`max(${ivyMonitorRuns.completedAt}) < ${utc(before)}`)
    .orderBy(sql`max(${ivyMonitorRuns.completedAt}) desc`)
    .limit(PAGE);
  return rows.map((row) => ({
    id: `scans:${row.ms}`,
    ms: Number(row.ms),
    area: "alerts",
    actor: "ivy",
    actorName: null,
    text: `Scanned your portfolio ${plural(row.n, "time")}`,
    detail:
      row.opened || row.resolved
        ? `${plural(row.opened, "new problem")} found, ${row.resolved} cleared.`
        : "Nothing new found.",
    href: "/ivy?view=watch",
    tone: "info",
  }));
}

async function messageItems(organizationId: string, before: Date, scope?: Scope | null): Promise<Draft[]> {
  const rows = await db
    .select()
    .from(ivyProviderEffects)
    .where(
      and(
        eq(ivyProviderEffects.organizationId, organizationId),
        ne(ivyProviderEffects.effectType, "test"),
        lt(ivyProviderEffects.createdAt, before),
        scope ? anyOf(ivyProviderEffects.caseId, scope.caseIds) : undefined,
      ),
    )
    .orderBy(desc(ivyProviderEffects.createdAt))
    .limit(PAGE);
  const names = await namesFor(rows.map((r) => r.recipientRef));
  return rows.map((row) => {
    const payload = (row.payloadJson || {}) as Record<string, any>;
    const who = names.get(row.recipientRef);
    const failed = row.status === "failed";
    let text = `Sent a message (${words(row.effectType)})`;
    let area: IvyActivityArea = "messages";
    let href: string | null = null;
    if (row.effectType === "tenant_acknowledgement") {
      text = "Told the tenant their repair report was received";
      area = "repairs";
      href = payload.maintenanceRequestId ? `/maintenance/${payload.maintenanceRequestId}` : null;
    } else if (row.effectType === "maintenance_follow_up") {
      text = "Reminded the maintenance team to follow up a repair";
      area = "repairs";
      href = payload.maintenanceRequestId ? `/maintenance/${payload.maintenanceRequestId}` : null;
    } else if (row.effectType === "emergency_cover_notification") {
      text = failed
        ? `Tried to alert ${who || "the person on cover"} about an emergency`
        : `Alerted ${who || "the person on cover"} about an emergency`;
      area = "emergency";
      href = payload.sourceType === "maintenance_request" ? `/maintenance/${payload.sourceRecordId}` : null;
    }
    return {
      id: `message:${row.id}`,
      ms: row.createdAt.getTime(),
      area,
      actor: "ivy",
      actorName: null,
      text,
      detail: failed
        ? `Could not be delivered${row.lastError ? `: ${row.lastError}` : "."}`
        : row.deliveryMode === "live"
          ? `Sent by ${words(row.channel).replace(/\+/g, " and ")}.`
          : "Recorded in the app only. Live sending is switched off.",
      href,
      tone: failed ? "bad" : area === "emergency" ? "warn" : "info",
    } satisfies Draft;
  });
}

async function briefingItems(organizationId: string, before: Date): Promise<Draft[]> {
  const rows = await db
    .select({ id: ivyBriefings.id, generatedAt: ivyBriefings.generatedAt })
    .from(ivyBriefings)
    .where(and(eq(ivyBriefings.organizationId, organizationId), lt(ivyBriefings.generatedAt, before)))
    .orderBy(desc(ivyBriefings.generatedAt))
    .limit(PAGE);
  return rows.map((row) => ({
    id: `briefing:${row.id}`,
    ms: row.generatedAt.getTime(),
    area: "briefing",
    actor: "ivy",
    actorName: null,
    text: "Prepared your briefing",
    detail: null,
    href: "/dashboard",
    tone: "info",
  }));
}

async function emergencyItems(organizationId: string, before: Date, scope?: Scope | null): Promise<Draft[]> {
  const rows = await db
    .select()
    .from(ivyEmergencyEscalations)
    .where(
      and(
        eq(ivyEmergencyEscalations.organizationId, organizationId),
        lt(ivyEmergencyEscalations.createdAt, before),
        scope
          ? or(
              anyOf(ivyEmergencyEscalations.caseId, scope.caseIds),
              anyOf(ivyEmergencyEscalations.sourceRecordId, scope.recordIds),
            )
          : undefined,
      ),
    )
    .orderBy(desc(ivyEmergencyEscalations.createdAt))
    .limit(PAGE);
  const out: Draft[] = [];
  for (const row of rows) {
    const matches = (row.metadataJson as Record<string, any>)?.safetyMatches;
    const href = row.sourceType === "maintenance_request" ? `/maintenance/${row.sourceRecordId}` : null;
    out.push({
      id: `emergency:${row.id}`,
      ms: row.createdAt.getTime(),
      area: "emergency",
      actor: "ivy",
      actorName: null,
      text: "Raised an emergency alert",
      detail: Array.isArray(matches) && matches.length ? `Safety words found: ${matches.slice(0, 4).join(", ")}` : null,
      href,
      tone: "bad",
    });
    if (row.status === "unacknowledged" && row.updatedAt.getTime() < before.getTime()) {
      out.push({
        id: `emergency-unanswered:${row.id}`,
        ms: row.updatedAt.getTime(),
        area: "emergency",
        actor: "ivy",
        actorName: null,
        text: "Nobody on the cover list answered an emergency alert",
        detail: "Everyone was tried in turn. It needs a person now.",
        href,
        tone: "bad",
      });
    }
  }
  return out;
}

async function failedJobItems(organizationId: string, before: Date, scope?: Scope | null): Promise<Draft[]> {
  const rows = await db
    .select()
    .from(ivyJobs)
    .where(
      and(
        eq(ivyJobs.organizationId, organizationId),
        inArray(ivyJobs.status, ["failed", "dead_letter"]),
        lt(ivyJobs.updatedAt, before),
        scope ? anyOf(ivyJobs.caseId, scope.caseIds) : undefined,
      ),
    )
    .orderBy(desc(ivyJobs.updatedAt))
    .limit(PAGE);
  return rows.map((row) => ({
    id: `failed:${row.id}:${row.updatedAt?.getTime() || 0}`,
    ms: row.updatedAt?.getTime() || 0,
    area: "other",
    actor: "ivy",
    actorName: null,
    text: `Could not finish: ${jobLabel(row)}`,
    detail: row.errorMessage || null,
    href: null,
    tone: "bad",
  }));
}

function when(value: unknown, timeZone: string): string | null {
  const d = value ? new Date(String(value)) : null;
  if (!d || Number.isNaN(d.getTime())) return null;
  return d.toLocaleString("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Follow-up reminders IVY sets herself when a tenant reports a repair. */
async function followUpItems(
  organizationId: string,
  before: Date,
  timeZone: string,
  scope?: Scope | null,
): Promise<Draft[]> {
  const rows = await db
    .select()
    .from(ivyJobs)
    .where(
      and(
        eq(ivyJobs.organizationId, organizationId),
        eq(ivyJobs.jobType, "maintenance_follow_up"),
        lt(ivyJobs.createdAt, before),
        scope ? anyOf(ivyJobs.caseId, scope.caseIds) : undefined,
      ),
    )
    .orderBy(desc(ivyJobs.createdAt))
    .limit(PAGE);
  return rows.map((row) => {
    const requestId = (row.payloadJson as Record<string, any>)?.maintenanceRequestId;
    const due = when(row.nextRunAt, timeZone);
    return {
      id: `follow-up:${row.id}`,
      ms: row.createdAt?.getTime() || 0,
      area: "repairs",
      actor: "ivy",
      actorName: null,
      text: "Set a reminder to check this repair is being dealt with",
      detail:
        row.status === "completed"
          ? "The reminder has gone out."
          : due
            ? `She will remind the maintenance team on ${due} if it is still open.`
            : null,
      href: requestId ? `/maintenance/${requestId}` : null,
      tone: "info",
    } satisfies Draft;
  });
}

/**
 * Every step of a repair job: work order raised, team matched, job offered, accepted or turned
 * down, quote, visit, invoice. Steps with no person behind them were done automatically.
 */
async function workOrderItems(
  organizationId: string,
  before: Date,
  timeZone: string,
  scope?: Scope | null,
): Promise<Draft[]> {
  const rows = await db
    .select({ ev: workOrderEvents, requestId: workOrders.maintenanceRequestId, title: maintenanceRequests.title })
    .from(workOrderEvents)
    .innerJoin(workOrders, eq(workOrders.id, workOrderEvents.workOrderId))
    .leftJoin(maintenanceRequests, eq(maintenanceRequests.id, workOrders.maintenanceRequestId))
    .where(
      and(
        eq(workOrderEvents.organizationId, organizationId),
        lt(workOrderEvents.createdAt, before),
        scope ? anyOf(workOrderEvents.workOrderId, scope.workOrderIds) : undefined,
      ),
    )
    .orderBy(desc(workOrderEvents.createdAt))
    .limit(PAGE);
  if (!rows.length) return [];

  const workOrderIds = [...new Set(rows.map((r) => r.ev.workOrderId))];
  const [names, attempts] = await Promise.all([
    namesFor(rows.map((r) => r.ev.actorUserId)),
    db
      .select({
        id: workOrderAssignmentAttempts.id,
        workOrderId: workOrderAssignmentAttempts.workOrderId,
        teamMemberId: workOrderAssignmentAttempts.teamMemberId,
        memberName: workOrderAssignmentAttempts.memberName,
        respondBy: workOrderAssignmentAttempts.respondBy,
      })
      .from(workOrderAssignmentAttempts)
      .where(inArray(workOrderAssignmentAttempts.workOrderId, workOrderIds)),
  ]);
  const attemptById = new Map(attempts.map((a) => [a.id, a]));
  const memberName = new Map(
    attempts.filter((a) => a.memberName).map((a) => [`${a.workOrderId}:${a.teamMemberId}`, a.memberName as string]),
  );

  const out: Draft[] = [];
  for (const { ev, requestId, title } of rows) {
    const payload = (ev.payloadJson || {}) as Record<string, any>;
    const attempt = attemptById.get(String(payload.attemptId || ""));
    const member =
      attempt?.memberName || memberName.get(`${ev.workOrderId}:${payload.teamMemberId}`) || "a team member";
    const actorName = names.get(ev.actorUserId || "") || null;
    // Nobody signed in did it: the system did, unless the step is a contractor's or customer's reply.
    let actor: Draft["actor"] = ev.actorUserId ? "person" : "ivy";
    let who: string | null = actorName;
    let text = "";
    let detail: string | null = null;
    let tone: Draft["tone"] = "info";

    switch (ev.eventType) {
      case "work_order_created_from_request":
        text = "Raised a work order for the repair";
        detail = payload.category ? `Repair type: ${words(payload.category)}.` : null;
        break;
      case "created":
        text = "Created a work order";
        break;
      case "team_matched_by_repair_type":
        text = "Matched the job to the right team for this repair type";
        detail = payload.category ? `Repair type: ${words(payload.category)}.` : null;
        break;
      case "assignment_offered":
      case "assignment_reassigned": {
        const by = when(attempt?.respondBy, timeZone);
        text =
          ev.eventType === "assignment_offered"
            ? `Offered the job to ${member}`
            : `Offered the job to the next person, ${member}`;
        detail = by ? `Waiting for a reply by ${by}.` : "Waiting for them to accept.";
        break;
      }
      case "assignment_accepted":
        actor = "person";
        who = who || (member !== "a team member" ? member : "Contractor");
        text = "Accepted the job";
        tone = "good";
        break;
      case "assignment_rejected":
        actor = "person";
        who = member !== "a team member" ? member : "Contractor";
        text = "Turned the job down";
        detail = payload.reason ? `Reason: ${payload.reason}` : null;
        tone = "warn";
        break;
      case "assignment_offer_undelivered":
        text = `Could not get the job offer to ${member}`;
        detail = payload.problem ? String(payload.problem) : null;
        tone = "bad";
        break;
      case "assignment_nobody_accepted":
        text = "Nobody accepted the job, so told the managers";
        detail = payload.round ? `After round ${payload.round} of offers.` : null;
        tone = "warn";
        break;
      case "manual_assignment_required":
        text = "Found nobody suitable for the job, so asked a manager to assign it";
        tone = "warn";
        break;
      case "assignment_changed":
        text = "Changed who the job is assigned to";
        break;
      case "quote_submitted":
        text = "Submitted a quote";
        break;
      case "quote_sent":
      case "quote_resent":
        text = ev.eventType === "quote_sent" ? "Sent the quote to the customer" : "Sent the quote to the customer again";
        detail = when(payload.expiresAt, timeZone) ? `Valid until ${when(payload.expiresAt, timeZone)}.` : null;
        break;
      case "quote_revised":
        text = "Revised the quote";
        break;
      case "quote_variation_created":
        text = "Added a variation to the quote";
        break;
      case "quote_owner_decision":
        text = `${payload.decision === "approve" ? "Approved" : "Decided on"} the quote internally`;
        detail = payload.decision && payload.decision !== "approve" ? `Decision: ${words(payload.decision)}` : null;
        break;
      case "quote_accepted":
        actor = "ivy";
        who = null;
        text = "Recorded the accepted quote, so the job can go ahead";
        detail =
          typeof payload.totalMinor === "number"
            ? `Authorised total: ${(payload.totalMinor / 100).toFixed(2)} ${payload.currency || ""}`.trim()
            : null;
        tone = "good";
        break;
      case "quote_send_email_failed":
        text = "The quote email could not be sent";
        detail = payload.error ? String(payload.error) : null;
        tone = "bad";
        break;
      case "quote_converted_to_invoice":
        text = "Turned the quote into an invoice";
        break;
      case "invoice_created_direct":
        text = "Created an invoice";
        break;
      case "invoice_sent":
        text = "Sent the invoice";
        break;
      case "invoice_payment_recorded":
        text = "Recorded a payment";
        tone = "good";
        break;
      case "invoice_voided":
        text = "Voided the invoice";
        detail = payload.reason ? `Reason: ${payload.reason}` : null;
        tone = "warn";
        break;
      case "job_scheduled":
        text = "Scheduled the visit";
        detail = when(payload.scheduledAt, timeZone) ? `Booked for ${when(payload.scheduledAt, timeZone)}.` : null;
        break;
      case "arrived_on_site":
        text = "Arrived on site";
        break;
      default:
        if (ev.eventType.startsWith("quote_customer_")) {
          const decision = ev.eventType.replace("quote_customer_", "");
          actor = "person";
          who = who || "Customer";
          text = `${decision === "accept" ? "Accepted" : decision === "reject" ? "Rejected" : `Replied (${words(decision)}) to`} the quote`;
          detail = payload.reason ? `Reason: ${payload.reason}` : null;
          tone = decision === "accept" ? "good" : decision === "reject" ? "warn" : "info";
        } else {
          const label = words(ev.eventType);
          text = label.charAt(0).toUpperCase() + label.slice(1);
        }
    }

    out.push({
      id: `work-order:${ev.id}`,
      ms: ev.createdAt?.getTime() || 0,
      area: "repairs",
      actor,
      actorName: actor === "person" ? who : null,
      text: !scope && title ? `${text}: ${title}` : text,
      detail,
      href: scope?.type === "work_order" && requestId ? `/maintenance/${requestId}` : `/work-orders/${ev.workOrderId}`,
      tone,
    });
  }
  return out;
}

/** Finds everything that belongs to one record, e.g. "maintenance:<id>". Null when it is not this company's. */
async function resolveScope(organizationId: string, record: string): Promise<Scope | null> {
  const cut = record.indexOf(":");
  if (cut < 1) return null;
  let type = record.slice(0, cut);
  let id = record.slice(cut + 1).trim();
  if (!id || id.length > 64) return null;

  let label = "this record";
  let href: string | null = null;
  let propertyId: string | null = null;
  let workOrderIds: string[] = [];
  const recordIds = [id];
  let caseMatch: SQL | undefined;

  if (type === "work_order") {
    const [wo] = await db
      .select({ id: workOrders.id, requestId: workOrders.maintenanceRequestId })
      .from(workOrders)
      .where(and(eq(workOrders.id, id), eq(workOrders.organizationId, organizationId)))
      .limit(1);
    if (!wo) return null;
    href = `/work-orders/${wo.id}`;
    // A work order and its repair request share one story.
    type = "maintenance";
    id = wo.requestId;
    recordIds.push(id);
  }

  if (type === "maintenance") {
    const [request] = await db
      .select({ id: maintenanceRequests.id, title: maintenanceRequests.title })
      .from(maintenanceRequests)
      .where(and(eq(maintenanceRequests.id, id), eq(maintenanceRequests.organizationId, organizationId)))
      .limit(1);
    if (!request) return null;
    label = request.title;
    href = href || `/maintenance/${request.id}`;
    const orders = await db
      .select({ id: workOrders.id })
      .from(workOrders)
      .where(and(eq(workOrders.maintenanceRequestId, id), eq(workOrders.organizationId, organizationId)));
    workOrderIds = orders.map((o) => o.id);
    recordIds.push(...workOrderIds);
    caseMatch = or(
      eq(operationalCases.linkedMaintenanceId, id),
      anyOf(operationalCases.linkedWorkOrderId, workOrderIds),
    );
  } else if (type === "inspection") {
    label = "this inspection";
    href = `/inspections/${id}/capture`;
    caseMatch = eq(operationalCases.linkedInspectionId, id);
  } else if (type === "compliance") {
    label = "this compliance item";
    href = "/compliance";
    caseMatch = eq(operationalCases.linkedComplianceId, id);
  } else if (type === "communications") {
    label = "this conversation";
    caseMatch = eq(operationalCases.linkedCommunicationCaseId, id);
  } else if (type === "property") {
    const [property] = await db
      .select({ id: properties.id, name: properties.name })
      .from(properties)
      .where(and(eq(properties.id, id), eq(properties.organizationId, organizationId)))
      .limit(1);
    if (!property) return null;
    label = property.name;
    href = `/properties/${property.id}`;
    propertyId = property.id;
    const orders = await db
      .select({ id: workOrders.id, requestId: workOrders.maintenanceRequestId })
      .from(workOrders)
      .innerJoin(maintenanceRequests, eq(maintenanceRequests.id, workOrders.maintenanceRequestId))
      .where(and(eq(workOrders.organizationId, organizationId), eq(maintenanceRequests.propertyId, id)))
      .limit(500);
    workOrderIds = orders.map((o) => o.id);
    caseMatch = eq(operationalCases.propertyId, id);
  } else {
    return null;
  }

  const cases = await db
    .select({ id: operationalCases.id })
    .from(operationalCases)
    .where(and(eq(operationalCases.organizationId, organizationId), caseMatch))
    .limit(200);

  return {
    type: record.slice(0, cut),
    id: record.slice(cut + 1).trim(),
    label,
    href,
    caseIds: cases.map((c) => c.id),
    recordIds: [...new Set(recordIds)],
    workOrderIds,
    propertyId,
  };
}

function jobLabel(job: { jobType: string; title: string }): string {
  if (job.jobType === "briefing") return "Preparing the morning briefing";
  if (job.jobType === "monitor") return "Scanning your portfolio";
  if (job.jobType === "maintenance_follow_up") return "Following up a repair with the maintenance team";
  return job.title;
}

export async function getIvyActivityFeed(
  organizationId: string,
  options: {
    before?: Date | null;
    area?: string | null;
    actor?: string | null;
    /** e.g. "maintenance:<id>": only the steps of that one record. */
    record?: string | null;
    timeZone: string;
  },
): Promise<{
  items: IvyActivityItem[];
  nextBefore: string | null;
  scope: { type: string; id: string; label: string; href: string | null } | null;
}> {
  const scope = options.record ? await resolveScope(organizationId, options.record) : null;
  if (options.record && !scope) return { items: [], nextBefore: null, scope: null };
  // No upper limit on the first page, so a clock difference with the database never hides the newest rows.
  let before = options.before && !Number.isNaN(options.before.getTime()) ? options.before : new Date("9999-01-01T00:00:00Z");
  const wanted: IvyActivityItem[] = [];
  let exhausted = false;

  // A filter can leave a page nearly empty, so keep reading older pages until there is enough to show.
  for (let round = 0; round < 6 && wanted.length < 30 && !exhausted; round += 1) {
    const sources = await Promise.all([
      auditItems(organizationId, before, scope),
      alertItems(organizationId, before, scope),
      decisionItems(organizationId, before, scope),
      messageItems(organizationId, before, scope),
      emergencyItems(organizationId, before, scope),
      failedJobItems(organizationId, before, scope),
      followUpItems(organizationId, before, options.timeZone, scope),
      workOrderItems(organizationId, before, options.timeZone, scope),
      // Portfolio-wide lines have no place in one record's story.
      ...(scope
        ? []
        : [
            rentDraftItems(organizationId, before),
            scanItems(organizationId, before, options.timeZone),
            briefingItems(organizationId, before),
          ]),
    ]);
    // Only what is newer than the oldest row of a full source is certain to be complete.
    const floor = Math.max(0, ...sources.filter((s) => s.length >= PAGE).map((s) => Math.min(...s.map((i) => i.ms))));
    const merged = sources
      .flat()
      .filter((item) => item.ms >= floor && item.ms < before.getTime())
      .sort((a, b) => b.ms - a.ms);
    const page = merged.slice(0, PAGE);
    exhausted = floor === 0 && merged.length <= PAGE;
    if (!page.length) {
      exhausted = true;
      break;
    }
    before = new Date(page[page.length - 1].ms);
    for (const { ms, ...item } of page) {
      if (options.area && item.area !== options.area) continue;
      if (options.actor && item.actor !== options.actor) continue;
      wanted.push({ ...item, at: new Date(ms).toISOString() });
    }
  }

  return {
    items: wanted,
    nextBefore: exhausted ? null : before.toISOString(),
    scope: scope ? { type: scope.type, id: scope.id, label: scope.label, href: scope.href } : null,
  };
}

export type IvyActivityToday = {
  scans: number;
  problemsSpotted: number;
  alertsCleared: number;
  casesOpened: number;
  askedForOk: number;
  actionsCompleted: number;
  messagesSent: number;
  rentDrafts: number;
  emergencies: number;
};

async function todayCounts(organizationId: string, since: Date): Promise<IvyActivityToday> {
  const n = async (table: any, ...conditions: Array<SQL | undefined>) => {
    const [row] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(table)
      .where(and(...conditions));
    return Number(row?.total || 0);
  };
  const [scans, problemsSpotted, alertsCleared, casesOpened, askedForOk, actionsCompleted, messagesSent, rentDrafts, emergencies] =
    await Promise.all([
      n(ivyMonitorRuns, eq(ivyMonitorRuns.organizationId, organizationId), gte(ivyMonitorRuns.completedAt, since)),
      n(ivyMonitorAlerts, eq(ivyMonitorAlerts.organizationId, organizationId), gte(ivyMonitorAlerts.firstSeenAt, since)),
      n(
        ivyMonitorAlerts,
        eq(ivyMonitorAlerts.organizationId, organizationId),
        eq(ivyMonitorAlerts.status, "resolved"),
        gte(ivyMonitorAlerts.resolvedAt, since),
      ),
      n(operationalCases, eq(operationalCases.organizationId, organizationId), gte(operationalCases.openedAt, since)),
      n(ivyDecisions, eq(ivyDecisions.organizationId, organizationId), gte(ivyDecisions.createdAt, since)),
      n(
        ivyAuditEvents,
        eq(ivyAuditEvents.organizationId, organizationId),
        eq(ivyAuditEvents.action, "ivy.act.executed"),
        gte(ivyAuditEvents.createdAt, since),
      ),
      n(
        ivyProviderEffects,
        eq(ivyProviderEffects.organizationId, organizationId),
        ne(ivyProviderEffects.effectType, "test"),
        gte(ivyProviderEffects.createdAt, since),
      ),
      n(
        ivyActionProposals,
        eq(ivyActionProposals.organizationId, organizationId),
        eq(ivyActionProposals.actionType, "propose_rent_reminder"),
        gte(ivyActionProposals.createdAt, since),
      ),
      n(
        ivyEmergencyEscalations,
        eq(ivyEmergencyEscalations.organizationId, organizationId),
        gte(ivyEmergencyEscalations.createdAt, since),
      ),
    ]);
  return {
    scans,
    problemsSpotted,
    alertsCleared,
    casesOpened,
    askedForOk,
    actionsCompleted,
    messagesSent,
    rentDrafts,
    emergencies,
  };
}

export type IvyRoutine = {
  key: string;
  label: string;
  cadence: string;
  lastRunAt: string | null;
  nextRunAt: string | null;
  running: boolean;
  paused: boolean;
  problem: string | null;
};

export async function getIvyActivityNow(organizationId: string, timeZone: string) {
  const now = new Date();
  const policy = await getCurrentPolicy(organizationId);
  const paused = !!policy.pauseAutomation;
  const routines = getIvyRoutineStates();

  const [org] = await db
    .select({ stock: organizations.bmInventoryEnabled })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);

  const [runningJobs, queuedJobs, stuck, openDecisions, emergencies, lastScan, lastBriefing, today] = await Promise.all([
    db
      .select()
      .from(ivyJobs)
      .where(and(eq(ivyJobs.organizationId, organizationId), eq(ivyJobs.status, "running")))
      .orderBy(desc(ivyJobs.startedAt))
      .limit(10),
    db
      .select()
      .from(ivyJobs)
      .where(and(eq(ivyJobs.organizationId, organizationId), eq(ivyJobs.status, "queued")))
      .orderBy(asc(ivyJobs.nextRunAt))
      .limit(10),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(ivyJobs)
      .where(
        and(
          eq(ivyJobs.organizationId, organizationId),
          eq(ivyJobs.jobType, "act"),
          inArray(ivyJobs.status, ["failed", "blocked", "dead_letter"]),
        ),
      ),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(ivyDecisions)
      .where(
        and(eq(ivyDecisions.organizationId, organizationId), inArray(ivyDecisions.status, ["pending", "info_requested"])),
      ),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(ivyEmergencyEscalations)
      .where(
        and(
          eq(ivyEmergencyEscalations.organizationId, organizationId),
          inArray(ivyEmergencyEscalations.status, WAITING_EMERGENCY),
        ),
      ),
    db
      .select({ at: ivyMonitorRuns.completedAt })
      .from(ivyMonitorRuns)
      .where(and(eq(ivyMonitorRuns.organizationId, organizationId), isNotNull(ivyMonitorRuns.completedAt)))
      .orderBy(desc(ivyMonitorRuns.completedAt))
      .limit(1),
    db
      .select({ at: ivyBriefings.generatedAt })
      .from(ivyBriefings)
      .where(eq(ivyBriefings.organizationId, organizationId))
      .orderBy(desc(ivyBriefings.generatedAt))
      .limit(1),
    todayCounts(organizationId, startOfLocalDay(now, timeZone)),
  ]);

  const iso = (value: Date | number | null | undefined) => (value ? new Date(value).toISOString() : null);
  const after = (value: Date | number | null | undefined, ms: number) =>
    value ? iso(Math.max(new Date(value).getTime() + ms, now.getTime())) : null;

  const briefingTz = safeTimeZone(policy.briefingTimezone, timeZone);
  let untilBriefing = policy.briefingHour * 60 + policy.briefingMinute - localMinutes(now, briefingTz);
  if (untilBriefing <= 0) untilBriefing += 24 * 60;
  const pad = (v: number) => String(v).padStart(2, "0");

  const schedule: IvyRoutine[] = [
    {
      key: "scan",
      label: "Portfolio scan",
      cadence: "About every 30 minutes",
      lastRunAt: iso(lastScan[0]?.at),
      nextRunAt: paused ? null : after(lastScan[0]?.at, 25 * 60_000) || iso(now),
      running: routines.monitor.running,
      paused,
      problem: routines.monitor.lastError,
    },
    {
      key: "briefing",
      label: "Morning briefing",
      cadence: `Every day at ${pad(policy.briefingHour)}:${pad(policy.briefingMinute)}`,
      lastRunAt: iso(lastBriefing[0]?.at),
      nextRunAt: iso(now.getTime() + untilBriefing * 60_000),
      running: runningJobs.some((j) => j.jobType === "briefing"),
      paused: false,
      problem: routines.briefings.lastError,
    },
    {
      key: "operations",
      label: "Compliance dates and overdue rent",
      cadence: "Every 5 minutes",
      lastRunAt: iso(routines.operations.lastFinishedAt),
      nextRunAt: after(routines.operations.lastStartedAt, 5 * 60_000),
      running: routines.operations.running,
      paused: false,
      problem: routines.operations.lastError,
    },
    {
      key: "emails",
      label: "Email summaries",
      cadence: "Checked every 5 minutes, sent when due",
      lastRunAt: iso(routines.emails.lastFinishedAt),
      nextRunAt: after(routines.emails.lastStartedAt, 5 * 60_000),
      running: routines.emails.running,
      paused: false,
      problem: routines.emails.lastError,
    },
    {
      key: "jobs",
      label: "Approved actions and follow-ups",
      cadence: "Every 15 seconds",
      lastRunAt: iso(routines.jobs.lastFinishedAt),
      nextRunAt: after(routines.jobs.lastStartedAt, 15_000),
      running: runningJobs.length > 0,
      paused,
      problem: routines.jobs.lastError,
    },
    {
      key: "emergency",
      label: "Emergency watch",
      cadence: "Every 15 seconds",
      lastRunAt: iso(routines.emergency.lastFinishedAt),
      nextRunAt: after(routines.emergency.lastStartedAt, 15_000),
      running: false,
      paused: false,
      problem: routines.emergency.lastError,
    },
  ];
  if (org?.stock) {
    schedule.push({
      key: "stock",
      label: "Stock levels",
      cadence: "Every hour",
      lastRunAt: null,
      nextRunAt: null,
      running: false,
      paused: false,
      problem: null,
    });
  }

  const running: Array<{ id: string; label: string; since: string | null }> = runningJobs.map((job) => ({
    id: job.id,
    label: jobLabel(job),
    since: iso(job.startedAt),
  }));
  if (routines.monitor.running && !paused) {
    running.push({ id: "routine:scan", label: "Scanning portfolios for problems", since: iso(routines.monitor.lastStartedAt) });
  }
  if (routines.operations.running) {
    running.push({
      id: "routine:operations",
      label: "Checking compliance dates and overdue rent",
      since: iso(routines.operations.lastStartedAt),
    });
  }
  if (routines.emails.running) {
    running.push({ id: "routine:emails", label: "Sending email summaries", since: iso(routines.emails.lastStartedAt) });
  }

  const state: "paused" | "working" | "idle" = paused ? "paused" : running.length ? "working" : "idle";
  const workerSeen = Math.max(routines.jobs.lastFinishedAt || 0, routines.emergency.lastFinishedAt || 0);

  return {
    state,
    headline:
      state === "paused"
        ? "IVY is paused"
        : state === "working"
          ? "IVY is working"
          : "IVY is on watch",
    note:
      state === "paused"
        ? "Scans and approved actions are on hold until you resume her. Emergency alerts still go out."
        : state === "working"
          ? null
          : "Nothing is running this second. She checks again on the schedule below.",
    // No tick for two minutes means the background workers are not running on this server.
    workersAlive: workerSeen > 0 && now.getTime() - workerSeen < 2 * 60_000,
    running,
    queued: queuedJobs.map((job) => ({ id: job.id, label: jobLabel(job), runAt: iso(job.nextRunAt) })),
    waiting: {
      decisions: Number(openDecisions[0]?.total || 0),
      stuckActions: Number(stuck[0]?.total || 0),
      emergencies: Number(emergencies[0]?.total || 0),
    },
    today,
    schedule,
    generatedAt: now.toISOString(),
  };
}
