import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "../db";
import {
  ivyBriefings,
  ivyDecisions,
  ivyJobs,
  operationalCases,
} from "@shared/ivySchema";
import { loadIvyOrgContext } from "./contextLoader";
import { getCurrentPolicy } from "./policyService";
import { formatIvyBriefingMarkdown } from "./responseFormat";

function dedupeById<T extends { id?: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const id = String(item.id || "");
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(item);
  }
  return out;
}

export type BriefingRange = "today" | "tomorrow" | "7" | "14" | "30" | "custom";

export type BriefingFilters = {
  range?: BriefingRange;
  from?: string;
  to?: string;
  propertyId?: string;
  blockId?: string;
  assigneeUserId?: string;
  severity?: string;
  portfolioId?: string;
};

function resolveBriefingWindow(filters: BriefingFilters | undefined, now: Date): { from: Date; to: Date; range: string } {
  const range = filters?.range || "today";
  const startOfDay = new Date(now);
  startOfDay.setUTCHours(0, 0, 0, 0);
  const endOfDay = new Date(now);
  endOfDay.setUTCHours(23, 59, 59, 999);

  if (range === "custom" && filters?.from && filters?.to) {
    return { from: new Date(filters.from), to: new Date(filters.to), range };
  }
  if (range === "tomorrow") {
    const from = new Date(startOfDay.getTime() + 24 * 60 * 60 * 1000);
    const to = new Date(endOfDay.getTime() + 24 * 60 * 60 * 1000);
    return { from, to, range };
  }
  if (range === "7" || range === "14" || range === "30") {
    const days = Number(range);
    return {
      from: startOfDay,
      to: new Date(endOfDay.getTime() + days * 24 * 60 * 60 * 1000),
      range,
    };
  }
  return { from: startOfDay, to: endOfDay, range: "today" };
}

function matchesBriefingFilters(
  item: Record<string, unknown>,
  filters: BriefingFilters | undefined,
): boolean {
  if (!filters) return true;
  if (filters.propertyId && String(item.propertyId || "") !== filters.propertyId) return false;
  if (filters.blockId && String(item.blockId || "") !== filters.blockId) return false;
  if (filters.assigneeUserId && String(item.assigneeUserId || item.ownerUserId || "") !== filters.assigneeUserId) {
    return false;
  }
  if (filters.severity && String(item.severity || "") !== filters.severity) return false;
  return true;
}

export async function generateBriefing(input: {
  organizationId: string;
  openai?: { chat: { completions: { create: (a: any) => Promise<any> } } } | null;
  filters?: BriefingFilters;
  viewerRole?: string | null;
}) {
  const context = await loadIvyOrgContext(input.organizationId, {
    viewerRole: input.viewerRole,
  });
  const policy = await getCurrentPolicy(input.organizationId);
  const window = resolveBriefingWindow(input.filters, new Date());

  let changeDigest: Awaited<ReturnType<typeof import("./retrieval/changeDigest").buildChangeDigest>> | null =
    null;
  try {
    const { buildChangeDigest } = await import("./retrieval/changeDigest");
    changeDigest = await buildChangeDigest(input.organizationId);
  } catch {
    changeDigest = null;
  }

  try {
    const { expireStaleDecisions } = await import("./decisionService");
    await expireStaleDecisions(input.organizationId);
  } catch (error) {
    console.error("[ivy] failed to expire stale decisions", error);
  }

  const pendingDecisions = await db
    .select()
    .from(ivyDecisions)
    .where(eq(ivyDecisions.organizationId, input.organizationId))
    .orderBy(desc(ivyDecisions.createdAt))
    .limit(100);
  const openDecisions = pendingDecisions.filter(
    (d) => d.status === "pending" || d.status === "info_requested",
  );

  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);

  const [completedTodayJobs, openCases] = await Promise.all([
    db
      .select({ id: ivyJobs.id })
      .from(ivyJobs)
      .where(
        and(
          eq(ivyJobs.organizationId, input.organizationId),
          eq(ivyJobs.status, "completed"),
          gte(ivyJobs.completedAt, startOfDay),
        ),
      )
      .limit(500),
    db
      .select()
      .from(operationalCases)
      .where(
        and(
          eq(operationalCases.organizationId, input.organizationId),
          sql`${operationalCases.state} NOT IN ('closed', 'cancelled')`,
        ),
      )
      .limit(200),
  ]);

  // Entity-key dedupe across headline cards (decision:id, maint:id, case:id, …)
  const claimedEntities = new Set<string>();
  function claim(entityKey: string): boolean {
    if (!entityKey || claimedEntities.has(entityKey)) return false;
    claimedEntities.add(entityKey);
    return true;
  }

  const decisionPriorities = openDecisions
    .slice(0, 10)
    .filter((d) => claim(`decision:${d.id}`))
    .map((d) => ({
      type: "decision",
      id: d.id,
      entityKey: `decision:${d.id}`,
      title: d.title,
      property: null as string | null,
      label: d.title,
      href: `/ivy/decisions?decisionId=${d.id}`,
      severity: d.severity || "medium",
    }));

  const urgentPriorities = context.urgentMaintenanceList
    .filter((m) => matchesBriefingFilters(m, input.filters))
    .slice(0, 10)
    .filter((m) => claim(`maint:${m.id}`))
    .map((m) => ({
      type: "urgent_exception",
      id: String(m.id ?? ""),
      entityKey: `maint:${m.id}`,
      title: String(m.title ?? "Urgent maintenance"),
      property: String(m.property ?? "Unknown property"),
      label: `Urgent: ${m.title} (${m.property})`,
      href: String(m.href || `/maintenance?tab=requests&requestId=${m.id}`),
      severity: "safety",
    }));

  // Count completed jobs only (not union with executions — avoids inflation)
  const ivyCompletedToday = completedTodayJobs.length;

  const completedPriorities = completedTodayJobs.slice(0, 5).map((j) => ({
    type: "ivy_completed",
    id: j.id,
    entityKey: `job:${j.id}`,
    title: "IVY job completed",
    property: null as string | null,
    label: "Completed job",
    href: "/ivy",
    severity: "info",
  }));

  const casePriorities = openCases
    .slice(0, 10)
    .filter((c) => {
      if (c.linkedMaintenanceId && claimedEntities.has(`maint:${c.linkedMaintenanceId}`)) {
        return false;
      }
      return claim(`case:${c.id}`);
    })
    .map((c) => ({
      type: "case_in_progress",
      id: c.id,
      entityKey: `case:${c.id}`,
      title: c.title,
      property: null as string | null,
      label: c.title,
      href: "/ivy",
      severity: c.severity || "medium",
    }));

  const casesInProgress = openCases.filter((c) => {
    if (c.linkedMaintenanceId && claimedEntities.has(`maint:${c.linkedMaintenanceId}`)) {
      return true; // still in progress, but counted once via urgency card when present
    }
    return true;
  }).length;

  const overduePriorities = [
    ...context.expiredComplianceList
      .filter((d) => matchesBriefingFilters(d, input.filters))
      .slice(0, 5)
      .map((d) => ({
        type: "overdue_obligation",
        id: String(d.id ?? ""),
        entityKey: `comp:${d.id}`,
        title: String(d.documentType ?? "Compliance document"),
        property: String(d.property ?? "Unknown property"),
        label: `Expired: ${d.documentType}`,
        href: String(d.href || "/compliance"),
        severity: "high",
      })),
    ...context.overdueInspectionsList
      .filter((i) => matchesBriefingFilters(i, input.filters))
      .slice(0, 5)
      .map((i) => ({
        type: "overdue_obligation",
        id: String(i.id ?? ""),
        entityKey: `insp:${i.id}`,
        title: `Overdue inspection${i.type ? `: ${i.type}` : ""}`,
        property: String(i.property ?? "Unknown property"),
        label: `Overdue inspection: ${i.property}`,
        href: String(i.href || "/inspections"),
        severity: "high",
      })),
  ].filter((p) => claim(p.entityKey));

  const changePriorities = (changeDigest?.items || []).slice(0, 8).map((item, idx) => ({
    type: "change_since_briefing",
    id: `change-${idx}`,
    entityKey: `change:${item.eventType}:${item.sourceRecordId || idx}`,
    title: item.summary,
    property: null as string | null,
    label: item.summary,
    href: "/ivy/watch",
    severity: "info",
  }));

  const priorities = [
    ...dedupeById(decisionPriorities),
    ...dedupeById(urgentPriorities),
    ...dedupeById(completedPriorities),
    ...dedupeById(casePriorities),
    ...dedupeById(overduePriorities),
    ...dedupeById(changePriorities),
  ];

  // Material-change cue for outbox (does not auto-regenerate; signals refresh needed)
  try {
    const { enqueueIvyEvent, outboxIdempotency } = await import("./outboxService");
    const dayKey = new Date().toISOString().slice(0, 10);
    await enqueueIvyEvent({
      organizationId: input.organizationId,
      eventType: "ivy.briefing.material_change",
      source: "briefing_service",
      idempotencyKey: outboxIdempotency([
        "briefing.material",
        input.organizationId,
        dayKey,
        String(openDecisions.length),
        String(urgentPriorities.length),
      ]),
      payload: {
        dayKey,
        pendingDecisions: openDecisions.length,
        urgentExceptions: urgentPriorities.length,
      },
    });
  } catch {
    /* optional until outbox migrated */
  }

  const metrics = {
    ...context.summary,
    pendingDecisions: decisionPriorities.length,
    urgentExceptions: urgentPriorities.length,
    ivyCompletedToday,
    casesInProgress,
    avgResolutionDays: null as number | null,
    avgResolutionNote: "N/A — no closure cohort in this briefing snapshot",
    changesSincePreviousBriefing: changeDigest
      ? {
          since: changeDigest.since,
          previousBriefingId: changeDigest.previousBriefingId,
          totalEvents: changeDigest.totalEvents,
          byType: changeDigest.byType,
          items: changeDigest.items.slice(0, 20),
        }
      : null,
    range: window.range,
    rangeFrom: window.from.toISOString(),
    rangeTo: window.to.toISOString(),
    filters: input.filters || {},
  };

  const generatedLabel = `Generated · ${new Date().toLocaleString("en-GB", {
    timeZone: policy.briefingTimezone || "Europe/London",
  })}`;
  // Token budget: briefing cards already show metrics — skip LLM (0 tokens).
  // `openai` remains on the signature for callers; unused for summary text.
  void input.openai;
  const summaryText = formatIvyBriefingMarkdown(metrics, generatedLabel);
  const deterministicOnly = true;

  const [row] = await db
    .insert(ivyBriefings)
    .values({
      organizationId: input.organizationId,
      scopeJson: {
        organizationId: input.organizationId,
        range: window.range,
        from: window.from.toISOString(),
        to: window.to.toISOString(),
        filters: input.filters || {},
      },
      timezone: policy.briefingTimezone || "Europe/London",
      summaryText,
      metricsJson: metrics,
      prioritiesJson: priorities,
      sourceRefsJson: context.sources.slice(0, 40),
      deterministicOnly,
    })
    .returning();

  try {
    const { notifyBriefingReady } = await import("./notificationBridge");
    await notifyBriefingReady(
      input.organizationId,
      row.id,
      `Briefing ready · ${urgentPriorities.length} urgent · ${decisionPriorities.length} decisions`,
    );
  } catch {
    /* optional */
  }

  return row;
}

/** Export briefing as markdown / CSV-friendly rows. */
export function exportBriefingMarkdown(briefing: typeof ivyBriefings.$inferSelect): string {
  const metrics = (briefing.metricsJson || {}) as Record<string, unknown>;
  const priorities = (briefing.prioritiesJson || []) as Array<Record<string, unknown>>;
  const lines = [
    `# IVY Briefing`,
    `Generated: ${briefing.generatedAt?.toISOString?.() || briefing.generatedAt}`,
    `Timezone: ${briefing.timezone}`,
    ``,
    briefing.summaryText || "",
    ``,
    `## Priorities`,
    ...priorities.map(
      (p) => `- [${p.severity || "info"}] ${p.title || p.label}${p.href ? ` · ${p.href}` : ""}`,
    ),
    ``,
    `## Metrics`,
    "```json",
    JSON.stringify(metrics, null, 2),
    "```",
  ];
  return lines.join("\n");
}

export function exportBriefingCsv(briefing: typeof ivyBriefings.$inferSelect): string {
  const priorities = (briefing.prioritiesJson || []) as Array<Record<string, unknown>>;
  const header = "type,severity,title,property,href";
  const rows = priorities.map((p) =>
    [p.type, p.severity, p.title || p.label, p.property, p.href]
      .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`)
      .join(","),
  );
  return [header, ...rows].join("\n");
}

export async function getLatestBriefing(organizationId: string) {
  const [row] = await db
    .select()
    .from(ivyBriefings)
    .where(eq(ivyBriefings.organizationId, organizationId))
    .orderBy(desc(ivyBriefings.generatedAt))
    .limit(1);
  return row || null;
}
