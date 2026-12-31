import type { ComparisonReport } from "@shared/schema";
import { decisionOf, liabilityTotals } from "@shared/comparisonLiability";
import { COMPARISON_IN_PROGRESS } from "@shared/interruptedWork";
import { storage } from "./storage";

const DAY_MS = 86_400_000;
/** People often move out some days before the check-out inspection is done. */
const MOVED_OUT_DAYS = 31;

export class SharingError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Living at a property is not enough: a later tenant must not see an earlier tenant's report. */
export function tenantCanSee(
  report: Pick<ComparisonReport, "sharedWithTenantAt" | "sharedTenantIds">,
  tenantId: string,
): boolean {
  return Boolean(report.sharedWithTenantAt && report.sharedTenantIds?.includes(tenantId));
}

type Assigned = { id: string; assignment?: { leaseStartDate?: Date | null; leaseEndDate?: Date | null; isActive?: boolean } };

/** Tenants whose lease covers the check-out. */
export function tenantsAtCheckOut<T extends Assigned>(assigned: T[], checkOut: Date): T[] {
  return assigned.filter(({ assignment }) => {
    if (!assignment?.leaseStartDate) return false;
    const end = assignment.leaseEndDate ? new Date(assignment.leaseEndDate).getTime() : Infinity;
    return new Date(assignment.leaseStartDate) < checkOut && end >= checkOut.getTime() - MOVED_OUT_DAYS * DAY_MS;
  });
}

const checkOutDate = (inspection: { completedDate?: Date | null; scheduledDate?: Date | null } | undefined) =>
  new Date(inspection?.completedDate ?? inspection?.scheduledDate ?? Date.now());

/** The tenant to name on a new report. Nobody when the only tenant known moved in after the check-out. */
export async function tenantForReport(assigned: Assigned[], checkOutInspectionId: string): Promise<string | null> {
  const covered = tenantsAtCheckOut(assigned, checkOutDate(await storage.getInspection(checkOutInspectionId)));
  if (covered.length) return (covered.find((t) => t.assignment?.isActive) ?? covered[0]).id;
  return assigned.find((t) => t.assignment?.isActive && !t.assignment.leaseStartDate)?.id ?? null;
}

async function candidates(report: ComparisonReport) {
  const assigned: any[] = await storage.getTenantAssignmentsByProperty(report.propertyId, report.organizationId);
  const covered = new Set(
    tenantsAtCheckOut(assigned, checkOutDate(await storage.getInspection(report.checkOutInspectionId))).map((t) => t.id),
  );
  if (!covered.size && report.tenantId) covered.add(report.tenantId);
  const byId = new Map<string, any>();
  for (const tenant of assigned) if (!byId.has(tenant.id) || tenant.assignment?.isActive) byId.set(tenant.id, tenant);
  // The tenancy may have been removed since the report was made.
  if (report.tenantId && !byId.has(report.tenantId)) {
    const former = await storage.getUser(report.tenantId);
    if (former?.organizationId === report.organizationId) byId.set(former.id, former);
  }
  return { tenants: [...byId.values()], covered };
}

const nameOf = (user: any) => [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email;

/** Why the report cannot be shared yet, or null when it can. */
async function blocker(report: ComparisonReport): Promise<string | null> {
  const analysis = report.aiAnalysisJson as { failed?: boolean; summary?: string } | null;
  if (analysis?.failed) return "This report is not complete, so it cannot be shared. Press Try again on the report first.";
  if (analysis?.summary === COMPARISON_IN_PROGRESS) return "The comparison is still being prepared.";
  const items = await storage.getComparisonReportItems(report.id);
  if (!items.length) return "This report has no items to share.";
  const undecided = items.filter((item: any) => !decisionOf(item)).length;
  return undecided ? `Choose who pays for ${undecided === 1 ? "1 item" : `${undecided} items`} first.` : null;
}

export async function getSharing(report: ComparisonReport) {
  const { tenants, covered } = await candidates(report);
  const shared = report.sharedTenantIds ?? [];
  return {
    sharedAt: report.sharedWithTenantAt,
    blocker: await blocker(report),
    tenants: tenants.map((tenant) => ({
      id: tenant.id,
      name: nameOf(tenant),
      leaseStartDate: tenant.assignment?.leaseStartDate ?? null,
      leaseEndDate: tenant.assignment?.leaseEndDate ?? null,
      suggested: covered.has(tenant.id),
      shared: Boolean(report.sharedWithTenantAt) && shared.includes(tenant.id),
    })),
  };
}

/** Makes the report visible to the chosen tenants. Returns those who could not see it before. */
export async function shareReport(report: ComparisonReport, tenantIds: unknown, actorId: string) {
  if (report.tenantSignature || report.status === "signed" || report.status === "filed") {
    // A signed report with no tenant on record can still be given to the tenant who signed it.
    if (report.sharedWithTenantAt) throw new SharingError(409, "This report is signed, so sharing cannot be changed.");
  }
  const chosen = Array.isArray(tenantIds) ? [...new Set(tenantIds.map(String))] : [];
  if (!chosen.length) throw new SharingError(400, "Choose at least one tenant.");
  const { tenants } = await candidates(report);
  const people = chosen.map((id) => tenants.find((tenant) => tenant.id === id));
  if (people.some((tenant) => !tenant)) throw new SharingError(400, "Choose a tenant of this property.");
  const reason = await blocker(report);
  if (reason && !report.tenantSignature) throw new SharingError(409, reason);

  const before = report.sharedWithTenantAt ? (report.sharedTenantIds ?? []) : [];
  const updated = await storage.updateComparisonReport(report.id, {
    sharedTenantIds: chosen,
    sharedWithTenantAt: report.sharedWithTenantAt ?? new Date(),
    sharedByUserId: actorId,
    tenantId: report.tenantId && chosen.includes(report.tenantId) ? report.tenantId : chosen[0],
    ...(report.status === "draft" || report.status === "under_review" ? { status: "awaiting_signatures" as const } : {}),
  });
  return { report: updated, added: people.filter((tenant) => !before.includes(tenant.id)) };
}

export async function stopSharing(report: ComparisonReport) {
  if (report.tenantSignature) throw new SharingError(409, "The tenant has signed this report, so they keep access to it.");
  return storage.updateComparisonReport(report.id, {
    sharedTenantIds: null,
    sharedWithTenantAt: null,
    sharedByUserId: null,
    ...(report.status === "awaiting_signatures" ? { status: "under_review" as const } : {}),
  });
}

/** What a tenant is shown as the total: only the items decided as theirs, not the cost of every item. */
export async function reportForTenant(report: ComparisonReport) {
  const { tenant, shared } = liabilityTotals(await storage.getComparisonReportItems(report.id));
  return { ...report, totalEstimatedCost: tenant.amount.toFixed(2), sharedCost: shared.amount.toFixed(2) };
}
