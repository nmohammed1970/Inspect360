import type { IvyOrgContext, IvyOrgSummary } from "./contextLoader";

/**
 * Shared layout rules — kept short to minimise prompt tokens.
 * Ask/briefing LLM calls must stay terse; UI already shows evidence links separately.
 */
export const IVY_RESPONSE_FORMAT_RULES = `Format (terse):
- Keep answers short. No filler.
- For ops/data answers use:
1 short answer line (plain text — do not label it Summary)
## Key findings — bullets only (answer-relevant only)
- Omit Gaps unless something is actually unknown.
- Never add a Snapshot section (UI handles that).
- No invented numbers. Prefer counts over prose.`;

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
    `- Overdue rent periods: ${s.overdueRentPeriods ?? 0}`,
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
      if (k === "href" || k === "address" || k === "createdAt") continue;
      if (v == null || v === "") continue;
      out[k] = typeof v === "string" && v.length > 80 ? `${v.slice(0, 77)}…` : v;
    }
    return out;
  });
}

/**
 * Compact CURRENT DATA for Ask prompts — compact JSON, short lists, no pretty-print.
 * Evidence links stay in API `sources`; do not waste prompt tokens on hrefs.
 */
export function buildCompactAskPayload(context: IvyOrgContext, listLimit = 5) {
  return {
    summary: context.summary,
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
    overdue: slimRows(context.overdueInspectionsList, listLimit),
    unassignedInspections: slimRows(context.unassignedInspectionsList || [], listLimit),
    expiredCompliance: slimRows(context.expiredComplianceList, listLimit),
    expiringCompliance: slimRows(context.expiringComplianceList, listLimit),
    urgentMaint: slimRows(context.urgentMaintenanceList, listLimit),
    unassignedMaint: slimRows(context.unassignedMaintenanceList, listLimit),
    openWOs: slimRows(context.openWorkOrdersList, listLimit),
    // Names only — addresses are expensive and rarely needed for Ask
    properties: context.propertiesList.slice(0, listLimit).map((p) => ({
      id: p.id,
      name: p.name,
      occupied: p.occupied ?? null,
    })),
    blocks: slimRows(context.blocksList || [], listLimit),
    tenants: slimRows(context.tenantsList || [], listLimit),
    financeArrears: slimRows(context.financeArrearsList || [], listLimit),
    communications: slimRows(context.communicationsList || [], listLimit),
    tasks: slimRows(context.tasksList || [], listLimit),
    documents: slimRows(context.documentsList || [], listLimit),
    organisation: slimRows(context.organisationList || [], listLimit),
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
