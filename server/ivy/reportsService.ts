import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { db } from "../db";
import {
  ivyActionProposals,
  ivyAuditEvents,
  ivyExecutions,
  ivyJobs,
  ivyMetricSnapshots,
  ivyMonitorAlerts,
  operationalCases,
} from "@shared/ivySchema";
import { getCurrentPolicy } from "./policyService";
import { writeIvyAudit } from "./audit";
import { loadIvyOrgContext } from "./contextLoader";
import { reconcileAggregateCount } from "./portfolioIntelligenceRules";

function median(nums: number[]): number | null {
  if (!nums.length) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 10) / 10
    : Math.round(sorted[mid] * 10) / 10;
}

export async function buildIvyReport(input: {
  organizationId: string;
  from: Date;
  to: Date;
  userId?: string;
}) {
  const policy = await getCurrentPolicy(input.organizationId);
  const cases = await db
    .select()
    .from(operationalCases)
    .where(eq(operationalCases.organizationId, input.organizationId));
  const periodCases = cases.filter((c) => {
    const t = c.openedAt ? new Date(c.openedAt).getTime() : 0;
    return t >= input.from.getTime() && t <= input.to.getTime();
  });
  const closed = periodCases.filter((c) => c.state === "closed");
  // Bounded scan: zero-touch only inspects user-authored audit events for the
  // closed cases in this period, within each case's open→close window. Scope the
  // query to those case ids and the aggregate window instead of the whole org.
  const closedIds = closed.map((c) => c.id);
  const closedOpenedTimes = closed
    .map((c) => (c.openedAt ? new Date(c.openedAt).getTime() : NaN))
    .filter((t) => Number.isFinite(t));
  const closedClosedTimes = closed
    .map((c) => (c.closedAt ? new Date(c.closedAt).getTime() : NaN))
    .filter((t) => Number.isFinite(t));
  const caseAudits = closedIds.length
    ? await db
        .select({
          caseId: ivyAuditEvents.caseId,
          actorType: ivyAuditEvents.actorType,
          createdAt: ivyAuditEvents.createdAt,
        })
        .from(ivyAuditEvents)
        .where(
          and(
            eq(ivyAuditEvents.organizationId, input.organizationId),
            eq(ivyAuditEvents.actorType, "user"),
            inArray(ivyAuditEvents.caseId, closedIds),
            closedOpenedTimes.length
              ? gte(ivyAuditEvents.createdAt, new Date(Math.min(...closedOpenedTimes)))
              : undefined,
            closedClosedTimes.length
              ? lte(ivyAuditEvents.createdAt, new Date(Math.max(...closedClosedTimes)))
              : undefined,
          ),
        )
    : [];
  const reopened = periodCases.filter(
    (c) => (c.summary || "").toLowerCase().includes("reopened") || c.state === "reopened",
  );
  const proposals = await db
    .select()
    .from(ivyActionProposals)
    .where(eq(ivyActionProposals.organizationId, input.organizationId));
  const periodProposals = proposals.filter((p) => {
    const t = p.createdAt ? new Date(p.createdAt).getTime() : 0;
    return t >= input.from.getTime() && t <= input.to.getTime();
  });
  const jobs = await db
    .select()
    .from(ivyJobs)
    .where(eq(ivyJobs.organizationId, input.organizationId));
  const periodJobs = jobs.filter((j) => {
    const t = (j.completedAt || j.createdAt) ? new Date((j.completedAt || j.createdAt)!).getTime() : 0;
    return t >= input.from.getTime() && t <= input.to.getTime();
  });
  const completedJobs = periodJobs.filter((j) => j.status === "completed");
  const failedJobs = periodJobs.filter((j) => j.status === "failed" || j.status === "dead_letter");
  const executions = await db
    .select()
    .from(ivyExecutions)
    .where(eq(ivyExecutions.organizationId, input.organizationId));
  const failedExec = executions.filter((e) => e.status === "failed");

  const eligibleCases = periodCases.length;
  const zeroTouchClosed = closed.filter(
    (caseRow) =>
      !caseAudits.some(
        (audit) =>
          audit.caseId === caseRow.id &&
          audit.actorType === "user" &&
          audit.createdAt &&
          caseRow.openedAt &&
          new Date(audit.createdAt) >= new Date(caseRow.openedAt) &&
          (!caseRow.closedAt ||
            new Date(audit.createdAt) <= new Date(caseRow.closedAt)),
      ),
  ).length;

  // Synthetic labelled estimate — never claim verified 50% without pilot baselines
  const adminMinutesBaseline = eligibleCases * 15;
  const adminMinutesActual = Math.max(0, eligibleCases * 8 - completedJobs.length * 2);
  const adminMinutesReleased = Math.max(0, adminMinutesBaseline - adminMinutesActual);
  const hourly = policy.hourlyCostMinor;
  const capacityValueMinor =
    hourly != null ? Math.round((adminMinutesReleased / 60) * hourly) : null;

  const slaDays: number[] = [];
  for (const c of closed) {
    if (c.openedAt && c.closedAt) {
      const days =
        (new Date(c.closedAt).getTime() - new Date(c.openedAt).getTime()) / (24 * 60 * 60 * 1000);
      if (Number.isFinite(days) && days >= 0) slaDays.push(days);
    }
  }
  const slaMedian = median(slaDays);

  const metrics = [
    {
      key: "eligible_cases",
      label: "Eligible cases",
      numerator: eligibleCases,
      denominator: eligibleCases,
      definition:
        "Distinct operational cases opened in period that are in IVY automation scope.",
      exclusions: ["Cases outside date range"],
    },
    {
      key: "zero_touch_resolution",
      label: "Zero-touch resolution",
      numerator: zeroTouchClosed,
      denominator: closed.length || 0,
      definition:
        "Closed cases with no user-authored case audit event between open and close ÷ eligible closed cases.",
      exclusions: ["Open cases", "Case activity not represented in IVY audit events"],
      note: closed.length === 0 ? "N/A — no closures in period" : undefined,
    },
    {
      key: "admin_time_released",
      label: "Admin time released (minutes) — synthetic estimate",
      numerator: adminMinutesReleased,
      denominator: adminMinutesBaseline || 1,
      definition:
        "LABELLED SYNTHETIC: baseline manual minutes minus measured human touch proxy until timed pilot baselines exist. Not a verified 50% claim.",
      exclusions: ["Review/rework not yet instrumented", "Unverified ROI percentages"],
    },
    {
      key: "financial_capacity_value",
      label: "Financial capacity value",
      numerator: capacityValueMinor ?? 0,
      denominator: 1,
      definition:
        "Released hours × org-supplied fully loaded hourly cost. Distinguishes capacity from cash savings.",
      exclusions: ["Software/AI costs not deducted in this snapshot"],
      note:
        hourly == null
          ? "N/A — set hourlyCostMinor in Manage IVY before publishing capacity value"
          : undefined,
      valueMinor: capacityValueMinor,
    },
    {
      key: "sla_median_days",
      label: "SLA median (days to close)",
      numerator: slaMedian ?? 0,
      denominator: slaDays.length || 0,
      definition: "Median days from openedAt to closedAt for closed cases in period.",
      exclusions: ["Cases missing timestamps"],
      note: slaMedian == null ? "N/A — no timed closures in period" : undefined,
      rawValue: slaMedian,
    },
    {
      key: "reopened_cases",
      label: "Reopened / quality risk cases",
      numerator: reopened.length,
      denominator: periodCases.length || 1,
      definition: "Cases marked reopened or with reopen marker in summary.",
      exclusions: [],
    },
    {
      key: "failed_jobs",
      label: "Failed / DLQ jobs",
      numerator: failedJobs.length,
      denominator: periodJobs.length || 1,
      definition: "IVY jobs failed or dead-lettered in period.",
      exclusions: [],
    },
    {
      key: "failed_actions",
      label: "Failed actions",
      numerator: failedExec.length,
      denominator: executions.length || 1,
      definition: "Failed IVY executions in organisation (quality/risk).",
      exclusions: [],
    },
    {
      key: "contractor_metric",
      label: "Contractor performance",
      numerator: 0,
      denominator: 0,
      definition: "Contractor SLA / quote turnaround — N/A until contractor outcome data is wired.",
      exclusions: ["No contractor outcome feed"],
      note: "N/A — contractor metrics deferred until data exists",
    },
    {
      key: "completed_ivy_jobs",
      label: "Completed IVY jobs",
      numerator: completedJobs.length,
      denominator: jobs.length || 1,
      definition: "Jobs completed in period.",
      exclusions: [],
    },
    {
      key: "proposals_created",
      label: "Proposals created",
      numerator: periodProposals.length,
      denominator: periodProposals.length || 1,
      definition: "Act proposals created in period.",
      exclusions: [],
    },
  ];

  // Ops intelligence extras — monitor alerts + org snapshot (deterministic)
  let openAlerts = 0;
  let criticalAlerts = 0;
  try {
    const alertRows = await db
      .select()
      .from(ivyMonitorAlerts)
      .where(eq(ivyMonitorAlerts.organizationId, input.organizationId))
      .limit(500);
    const inPeriod = alertRows.filter((a) => {
      const t = a.firstSeenAt ? new Date(a.firstSeenAt).getTime() : 0;
      return t >= input.from.getTime() && t <= input.to.getTime();
    });
    openAlerts = alertRows.filter((a) =>
      ["open", "acknowledged", "snoozed"].includes(a.status),
    ).length;
    criticalAlerts = alertRows.filter(
      (a) =>
        (a.severity === "safety" || a.severity === "urgent") &&
        ["open", "acknowledged", "snoozed"].includes(a.status),
    ).length;
    metrics.push({
      key: "monitor_alerts_opened",
      label: "Monitor alerts first-seen in period",
      numerator: inPeriod.length,
      denominator: alertRows.length || 1,
      definition: "Durable ivy_monitor_alerts with firstSeenAt in report window.",
      exclusions: [],
    });
    metrics.push({
      key: "monitor_alerts_open_now",
      label: "Open monitor alerts (current)",
      numerator: openAlerts,
      denominator: alertRows.length || 1,
      definition: "Alerts currently open, acknowledged, or snoozed (ack ≠ complete).",
      exclusions: ["Resolved and dismissed"],
    });
    metrics.push({
      key: "monitor_alerts_critical",
      label: "Critical / safety alerts open",
      numerator: criticalAlerts,
      denominator: openAlerts || 1,
      definition: "Open alerts with severity safety or urgent.",
      exclusions: [],
    });
  } catch {
    metrics.push({
      key: "monitor_alerts_opened",
      label: "Monitor alerts first-seen in period",
      numerator: 0,
      denominator: 0,
      definition: "Durable ivy_monitor_alerts — table may be pending migration.",
      exclusions: ["ivy_monitor_alerts unavailable"],
      note: "N/A — apply addIvyMonitorAlerts.sql on Contabo",
    } as any);
  }

  try {
    const ctx = await loadIvyOrgContext(input.organizationId);
    metrics.push({
      key: "ops_overdue_inspections",
      label: "Overdue inspections (snapshot)",
      numerator: ctx.summary.overdueInspections,
      denominator: ctx.summary.totalInspections || 1,
      definition: "Current overdue inspections from org retrieval layer.",
      exclusions: [],
    });
    metrics.push({
      key: "ops_quotes_awaiting",
      label: "Quotes awaiting approval (snapshot)",
      numerator: ctx.summary.quotesAwaitingApproval,
      denominator: Math.max(1, ctx.summary.quotesAwaitingApproval),
      definition: "Maintenance quotes in awaiting-approval statuses.",
      exclusions: [],
    });
  } catch {
    /* optional */
  }

  for (const m of metrics) {
    await db.insert(ivyMetricSnapshots).values({
      organizationId: input.organizationId,
      periodStart: input.from,
      periodEnd: input.to,
      metricKey: m.key,
      numerator: m.numerator,
      denominator: m.denominator,
      valueNumeric: (m as any).valueMinor ?? (m as any).rawValue ?? m.numerator,
      exclusionsJson: m.exclusions,
      definition: m.definition,
    });
  }

  if (input.userId) {
    await writeIvyAudit({
      organizationId: input.organizationId,
      actorType: "user",
      actorId: input.userId,
      action: "ivy.report.generated",
      entityType: "ivy_metric_snapshot",
      after: { from: input.from.toISOString(), to: input.to.toISOString() },
    });
  }

  const freshness = new Date().toISOString();
  const drillFor = (key: string) => {
    if (key.includes("job") || key.includes("failed")) return "/ivy";
    if (key.includes("case") || key.includes("reopened") || key.includes("zero_touch")) return "/ivy";
    if (key.includes("decision")) return "/ivy/decisions";
    if (key.includes("contractor")) return "/maintenance";
    return "/ivy/reports";
  };

  const mapped = metrics.map((m) => ({
    ...m,
    value:
      (m as any).note?.startsWith("N/A")
        ? null
        : (m as any).rawValue != null
          ? (m as any).rawValue
          : (m as any).valueMinor != null
            ? (m as any).valueMinor
            : m.denominator
              ? Number(((m.numerator / (m.denominator || 1)) * 100).toFixed(1))
              : m.numerator,
    freshness,
    observedAt: freshness,
    freshnessState: (m as any).note?.startsWith("N/A") ? "unknown" : "fresh",
    window: { from: input.from.toISOString(), to: input.to.toISOString() },
    exclusions: Array.isArray(m.exclusions) ? m.exclusions.join("; ") : m.exclusions,
    drillHref: drillFor(m.key),
    sourceLinks: [drillFor(m.key)],
  }));
  const countReconciliation = {
    eligibleCases: reconcileAggregateCount({
      aggregateCount: eligibleCases,
      filteredRecordIds: periodCases.map((caseRow) => caseRow.id),
    }),
    closedCases: reconcileAggregateCount({
      aggregateCount: closed.length,
      filteredRecordIds: closed.map((caseRow) => caseRow.id),
    }),
  };

  const topRisks = [
    failedJobs.length > 0 ? `${failedJobs.length} failed/DLQ jobs in period` : null,
    reopened.length > 0 ? `${reopened.length} reopened / quality-risk cases` : null,
    failedExec.length > 0 ? `${failedExec.length} failed executions (org lifetime sample)` : null,
    zeroTouchClosed === 0 && closed.length > 0
      ? "No verified zero-touch closures — Employee-directed mode"
      : null,
  ].filter(Boolean) as string[];

  return {
    generatedAt: freshness,
    period: { from: input.from.toISOString(), to: input.to.toISOString() },
    metrics: mapped,
    dataFreshness: freshness,
    countReconciliation,
    topRisks,
    executiveSummary: [
      `${eligibleCases} eligible cases in period; ${closed.length} closed.`,
      hourly == null
        ? "Capacity value N/A until hourlyCostMinor is set in Manage IVY."
        : `Capacity value estimate ${capacityValueMinor} minor units (synthetic admin-time basis).`,
      "Admin time released is a labelled synthetic estimate — not a verified 50% effort reduction.",
      topRisks[0] || "No critical risk counters elevated.",
    ].join(" "),
    note:
      hourly == null
        ? "Financial capacity value is N/A until hourly cost is set in Manage IVY. Synthetic admin-time metrics are labelled estimates only."
        : "Synthetic admin-time metrics are labelled estimates only — not verified pilot ROI.",
  };
}

export function buildBoardMarkdown(report: Awaited<ReturnType<typeof buildIvyReport>>): string {
  const lines = [
    `# IVY Board Report`,
    ``,
    `Generated: ${report.generatedAt}`,
    `Period: ${report.period.from} → ${report.period.to}`,
    ``,
    `## Executive summary`,
    report.executiveSummary || "",
    ``,
    `## Metrics`,
    ...report.metrics.map(
      (m) =>
        `- **${m.label}**: ${m.value == null ? "N/A" : m.value} (num ${m.numerator}${m.denominator != null ? ` / den ${m.denominator}` : ""}) — ${m.definition}`,
    ),
    ``,
    `## Top risks`,
    ...(report.topRisks?.length ? report.topRisks.map((r) => `- ${r}`) : ["- None flagged"]),
    ``,
    `## Honesty notes`,
    report.note || "",
    `- Contractor performance: N/A until data exists`,
    `- No unverified 50% effort-reduction claims`,
  ];
  return lines.join("\n");
}

export function buildBoardHtml(report: Awaited<ReturnType<typeof buildIvyReport>>): string {
  const md = buildBoardMarkdown(report);
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const body = esc(md).replace(/\n/g, "<br/>");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>IVY Board Report</title>
<style>body{font-family:system-ui,sans-serif;padding:24px;max-width:800px;line-height:1.45}</style>
</head><body>${body}<p><em>Print to PDF from the browser if needed.</em></p></body></html>`;
}

/** Retention purge stub — records intent; full GDPR DSAR product is out of wave. */
export async function runRetentionPurgeStub(organizationId: string, retentionDays: number) {
  await writeIvyAudit({
    organizationId,
    actorType: "system",
    actorId: null,
    action: "ivy.retention.purge_stub",
    entityType: "ivy_policy",
    after: {
      retentionDays,
      note: "Stub only — no rows deleted. Full DSAR/purge product deferred.",
    },
  });
  return { ok: true, deleted: 0, retentionDays, stub: true };
}
