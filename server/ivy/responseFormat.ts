import type { IvyOrgContext, IvyOrgSummary } from "./contextLoader";

/**
 * Shared layout rules — kept short to minimise prompt tokens.
 * Ask/briefing LLM calls must stay terse; UI already shows evidence links separately.
 */
export const IVY_RESPONSE_FORMAT_RULES = `Format (terse, markdown):
1 short answer line (plain text — do not label it Summary)
## Key findings
- **26 overdue inspections:** Oak House, Flat 2 (27 Dec); Elm House (26 Dec)
## What to do next
- Plain action, most urgent first (max 3)
Rules: one findings bullet per topic, bold count and topic, max 3 examples. Facts and advice never mixed. Omit empty sections. Dates like 27 Dec, year only if not this year. No [Fact]-style labels, ids, field names, last-updated dates or snapshot section. No invented numbers. Mention gaps only if something is unknown.`;

export type SnapshotMarkdownOptions = {
  /** Lead-in when AI is offline / unavailable */
  reason?: string;
};

const DEFAULT_OFFLINE_REASON = "AI offline — deterministic snapshot.";

/** Deterministic Ask / offline / error fallback — headings + bullets. */
export function formatIvySnapshotMarkdown(
  context: Pick<IvyOrgContext, "summary" | "snapshotAt" | "gaps">,
  options: SnapshotMarkdownOptions = {},
): string {
  const s = context.summary;
  const reason = options.reason || DEFAULT_OFFLINE_REASON;
  const gapLines =
    context.gaps.length > 0
      ? ["", "## Gaps / unknowns", ...context.gaps.map((g) => `- ${g}`)]
      : [];

  return [
    reason,
    "",
    "## Key findings",
    `- Properties: ${s.totalProperties} (${s.occupiedProperties ?? 0} occupied, ${s.vacantProperties ?? 0} vacant)`,
    `- Blocks: ${s.totalBlocks}`,
    `- Active tenants: ${s.activeTenants}`,
    `- Overdue inspections: ${s.overdueInspections}`,
    `- Unassigned inspections: ${s.unassignedInspections ?? 0}`,
    `- Expired compliance: ${s.expiredCompliance}`,
    `- Expiring compliance (30d): ${s.expiringCompliance}`,
    `- Urgent maintenance: ${s.urgentMaintenance}`,
    `- Unassigned maintenance: ${s.unassignedMaintenance}`,
    `- Open work orders: ${s.openWorkOrders}`,
    `- Open inbox cases: ${s.openCommunicationCases ?? 0}`,
    `- Open tasks: ${s.openOperationalTasks ?? 0} · pending decisions: ${s.pendingDecisions ?? 0}`,
    `- Overdue rent periods: ${s.overdueRentPeriods ?? 0}${s.tenantsInArrears ? ` (${s.tenantsInArrears} tenants)` : ""}`,
    `- Documents: compliance ${s.totalComplianceDocuments} · building ${s.totalBuildingDocuments ?? 0}`,
    `- Organisation: ${s.orgUsers ?? 0} staff · ${s.orgTeams ?? 0} teams`,
    ...gapLines,
  ].join("\n");
}

export type BriefingMetricsLike = Partial<IvyOrgSummary> & {
  pendingDecisions?: number;
  urgentExceptions?: number;
  ivyCompletedToday?: number;
  casesInProgress?: number;
  avgResolutionDays?: number | null;
  avgResolutionNote?: string | null;
};

/** Deterministic morning briefing narrative — headings + bullets. */
export function formatIvyBriefingMarkdown(
  metrics: BriefingMetricsLike,
  generatedLabel: string,
): string {
  const avg =
    metrics.avgResolutionDays != null
      ? String(metrics.avgResolutionDays)
      : metrics.avgResolutionNote || "N/A";

  return [
    "## Morning briefing",
    generatedLabel,
    "",
    "## Attention",
    `- Decisions: ${metrics.pendingDecisions ?? 0}`,
    `- Urgent exceptions: ${metrics.urgentExceptions ?? 0}`,
    "",
    "## Progress",
    `- IVY done today: ${metrics.ivyCompletedToday ?? 0}`,
    `- Cases in progress: ${metrics.casesInProgress ?? 0}`,
    `- Avg resolution: ${avg}`,
    "",
    "## Portfolio",
    `- Properties: ${metrics.totalProperties ?? 0}`,
    `- Overdue inspections: ${metrics.overdueInspections ?? 0}`,
    `- Expired compliance: ${metrics.expiredCompliance ?? 0}`,
    `- Urgent maintenance: ${metrics.urgentMaintenance ?? 0}`,
    `- Open WOs: ${metrics.openWorkOrders ?? 0}`,
  ].join("\n");
}

type SlimRow = Record<string, unknown>;

/** Drop hrefs / long fields and cap list length for LLM input. */
function slimRows(rows: Array<Record<string, unknown>>, limit: number): SlimRow[] {
  return rows.slice(0, limit).map((row) => {
    const out: SlimRow = {};
    for (const [k, v] of Object.entries(row)) {
      if (k === "href" || k === "address" || k === "createdAt" || k === "id" || k.endsWith("Id") || k === "linkedIssueIds" || k === "email" || k === "phone") continue;
      if (v == null || v === "") continue;
      if (v instanceof Date) {
        out[k] = Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
        continue;
      }
      out[k] = typeof v === "string" && v.length > 80 ? `${v.slice(0, 77)}…` : v;
    }
    return out;
  });
}

/**
 * Compact CURRENT DATA for Ask prompts — compact JSON, short lists, no pretty-print.
 * Evidence links stay in API `sources`; do not waste prompt tokens on hrefs.
 */
export function buildCompactAskPayload(
  context: IvyOrgContext,
  listLimit = 5,
  /** Lists the question is about – these get more rows. */
  detail: { slices: string[]; limit: number } = { slices: [], limit: 15 },
) {
  const wanted = new Set(detail.slices);
  const rows = (list: Array<Record<string, unknown>> | undefined, slice: string) =>
    slimRows(list || [], wanted.has(slice) ? detail.limit : listLimit);
  return {
    ...(context.focus?.records.length
      ? {
          focus: {
            from: context.focus.from,
            note: "Complete records for the property/block asked about or open on screen.",
            records: context.focus.records,
          },
        }
      : {}),
    ...(context.focus?.candidates.length
      ? { nameMatches: { note: "Several records match the name used.", records: context.focus.candidates } }
      : {}),
    summary: context.summary,
    listsNote:
      "Lists below are only the most pressing rows. Totals are in summary. A record missing from a list may still exist.",
    at: context.snapshotAt,
    gaps: context.gaps.slice(0, 8),
    knowledgeDomains: [
      "properties",
      "tenants",
      "inspections",
      "compliance",
      "maintenance",
      "finance",
      "communications",
      "tasks",
      "documents",
      "organisation",
    ],
    overdue: rows(context.overdueInspectionsList, "overdueInspections"),
    unassignedInspections: rows(context.unassignedInspectionsList, "unassignedInspections"),
    expiredCompliance: rows(context.expiredComplianceList, "expiredCompliance"),
    expiringCompliance: rows(context.expiringComplianceList, "expiringCompliance"),
    urgentMaint: rows(context.urgentMaintenanceList, "urgentMaintenance"),
    unassignedMaint: rows(context.unassignedMaintenanceList, "unassignedMaintenance"),
    openWOs: rows(context.openWorkOrdersList, "openWorkOrders"),
    // Names only — addresses are expensive and rarely needed for Ask
    properties: context.propertiesList.slice(0, wanted.has("properties") ? detail.limit : listLimit).map((p) => ({
      id: p.id,
      name: p.name,
      occupied: p.occupied ?? null,
    })),
    blocks: rows(context.blocksList, "properties"),
    tenants: rows(context.tenantsList, "tenants"),
    financeArrears: rows(context.arrearsByTenantList || context.financeArrearsList, "financeArrears"),
    delayedMaintenance: rows(context.delayedMaintenanceList, "delayedMaintenance"),
    quotesAwaiting: rows(context.quotesAwaitingList, "quotesAwaiting"),
    awaitingResponse: rows(context.awaitingResponseList, "awaitingResponse"),
    communications: rows(context.communicationsList, "communications"),
    tasks: rows(context.tasksList, "tasks"),
    documents: rows(context.documentsList, "documents"),
    organisation: rows(context.organisationList, "organisation"),
  };
}

/** Cap chat history tokens before sending to the model. */
export function compactChatHistory(
  history: Array<{ role: string; content: string }> | undefined,
  opts: { maxMessages?: number; maxChars?: number } = {},
): Array<{ role: string; content: string }> {
  const maxMessages = opts.maxMessages ?? 4;
  const maxChars = opts.maxChars ?? 400;
  return (history || []).slice(-maxMessages).map((m) => ({
    role: m.role,
    content: String(m.content || "").slice(0, maxChars),
  }));
}
