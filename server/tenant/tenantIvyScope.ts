export const TENANT_IVY_REFUSAL =
  "I can only discuss your assigned property and tenancy. I cannot share information about other properties, other tenants, or the organisation portfolio.";

const OUT_OF_SCOPE_PATTERNS: RegExp[] = [
  /\bother propert(?:y|ies)\b/i,
  /\banother propert(?:y|ies)\b/i,
  /\ball propert(?:y|ies)\b/i,
  /\bhow many properties\b/i,
  /\bportfolio\b/i,
  /\bother tenants?\b/i,
  /\bstaff operations\b/i,
  /\bivy autopilot\b/i,
  /\bautopilot\b/i,
  /\bdecision cent(?:re|er)\b/i,
  /\borganisation[- ]wide\b/i,
  /\borganization[- ]wide\b/i,
  /\borganisation portfolio\b/i,
  /\borganization portfolio\b/i,
];

export type TenantIvyTenancyLike = {
  id?: string;
  propertyId?: string | null;
  organizationId?: string | null;
  blockId?: string | null;
  isActive?: boolean | null;
  createdAt?: Date | string | null;
  leaseStartDate?: Date | string | null;
  leaseEndDate?: Date | string | null;
  monthlyRent?: string | null;
};

export type TenantIvyMaintenanceLike = {
  id?: string;
  reportedBy?: string | null;
  propertyId?: string | null;
  blockId?: string | null;
  title?: string | null;
  status?: string | null;
  priority?: string | null;
};

export type TenantIvyComparisonLike = {
  id?: string;
  tenantId?: string | null;
  sharedTenantIds?: string[] | null;
  propertyId?: string | null;
  propertyName?: string | null;
  status?: string | null;
  totalEstimatedCost?: string | null;
};

export type TenantIvyScope = {
  tenantId: string;
  propertyId: string;
  blockId?: string | null;
};

export type TenantIvyContextInput = {
  propertyName?: string | null;
  propertyAddress?: string | null;
  blockName?: string | null;
  blockAddress?: string | null;
  isActive?: boolean | null;
  leaseStartDate?: Date | string | null;
  leaseEndDate?: Date | string | null;
  monthlyRent?: string | null;
  maintenanceRequests: Array<{
    title?: string | null;
    status?: string | null;
    priority?: string | null;
  }>;
  comparisonReports: Array<{
    propertyName?: string | null;
    status?: string | null;
    totalEstimatedCost?: string | null;
  }>;
};

function createdTime(value: Date | string | null | undefined): number {
  if (!value) return 0;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
}

function formatDate(value: Date | string | null | undefined): string {
  if (!value) return "N/A";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "N/A" : date.toISOString().slice(0, 10);
}

function formatRent(value: string | null | undefined): string {
  if (!value) return "N/A";
  const amount = Number.parseFloat(value);
  if (Number.isNaN(amount)) return "N/A";
  return `£${amount.toLocaleString("en-GB")}`;
}

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

function mentionsName(question: string, name: string): boolean {
  const needle = normalize(name);
  if (needle.length < 4) return false;
  return normalize(question).includes(needle);
}

export function pickPreferredTenancy<T extends TenantIvyTenancyLike>(assignments: T[]): T | null {
  if (!assignments.length) return null;
  const active = assignments.filter((assignment) => assignment.isActive !== false);
  const pool = active.length > 0 ? active : assignments;
  return [...pool].sort((a, b) => createdTime(b.createdAt) - createdTime(a.createdAt))[0] ?? null;
}

export function filterMaintenanceForTenantProperty<T extends TenantIvyMaintenanceLike>(
  requests: T[],
  scope: TenantIvyScope,
): T[] {
  return requests.filter((request) => {
    if (request.reportedBy !== scope.tenantId) return false;
    if (request.propertyId) return request.propertyId === scope.propertyId;
    return Boolean(scope.blockId && request.blockId === scope.blockId);
  });
}

export function filterComparisonReportsForTenantProperty<T extends TenantIvyComparisonLike>(
  reports: T[],
  scope: { tenantId: string; propertyId: string },
): T[] {
  return reports.filter((report) => {
    if (report.propertyId !== scope.propertyId) return false;
    return report.tenantId === scope.tenantId || Boolean(report.sharedTenantIds?.includes(scope.tenantId));
  });
}

export function tenantIvyShouldSearchKnowledgeBase(role: string | null | undefined): boolean {
  return role !== "tenant";
}

export function detectTenantIvyOutOfScope(
  question: string,
  allowedNames: string[],
  otherPropertyNames: string[],
): string | null {
  const text = question.trim();
  if (!text) return null;

  const mentionsAllowed = allowedNames.some((name) => mentionsName(text, name));
  const mentionsOther = otherPropertyNames.some((name) => {
    if (allowedNames.some((allowed) => normalize(allowed) === normalize(name))) return false;
    return mentionsName(text, name);
  });
  if (mentionsOther && !mentionsAllowed) {
    return TENANT_IVY_REFUSAL;
  }

  if (OUT_OF_SCOPE_PATTERNS.some((pattern) => pattern.test(text))) {
    return TENANT_IVY_REFUSAL;
  }

  return null;
}

export function buildTenantIvyContextText(input: TenantIvyContextInput): string {
  const maintenance = input.maintenanceRequests;
  const reports = input.comparisonReports;
  const openCount = maintenance.filter((request) => request.status === "open").length;
  const inProgressCount = maintenance.filter((request) => request.status === "in_progress").length;
  const completedCount = maintenance.filter((request) => request.status === "completed").length;
  const pendingReports = reports.filter(
    (report) => report.status === "under_review" || report.status === "awaiting_signatures",
  );

  return `TENANT CONTEXT:
- Property: ${input.propertyName || "N/A"} (${input.propertyAddress || "N/A"})
- Block: ${input.blockName || "N/A"} (${input.blockAddress || "N/A"})
- Lease Status: ${input.isActive ? "Active" : "Inactive"}
- Lease Period: ${formatDate(input.leaseStartDate)} to ${formatDate(input.leaseEndDate)}
- Monthly Rent: ${formatRent(input.monthlyRent)}
- Maintenance Requests: ${maintenance.length} total (${openCount} open, ${inProgressCount} in progress, ${completedCount} completed)
- Comparison Reports: ${reports.length} total (${pendingReports.length} pending signature)

Recent Maintenance Requests:
${maintenance
  .slice(0, 5)
  .map((request) => `- ${request.title || "Untitled"} (${request.status || "unknown"}, ${request.priority || "medium"} priority)`)
  .join("\n") || "None"}

Pending Comparison Reports:
${pendingReports
  .map(
    (report) =>
      `- Report for ${report.propertyName || input.propertyName || "your property"} (${report.status}, £${Number.parseFloat(report.totalEstimatedCost || "0").toFixed(2)})`,
  )
  .join("\n") || "None"}

You can help this tenant with:
- Questions about their assigned property and tenancy
- Information about their own maintenance requests
- Help with their comparison reports and signing
- How to use the Inspect360 tenant portal for their tenancy`;
}

export function buildTenantIvySystemPrompt(contextText: string): string {
  return `You are IVY, helping a tenant with their own tenancy. Answer only about their assigned property, block, maintenance requests, comparison reports, and rent already shown on their tenant portal. If they ask about another property, another tenant, staff operations, IVY Autopilot, or the organisation portfolio, refuse and say you can only discuss their property.
${contextText}`;
}
