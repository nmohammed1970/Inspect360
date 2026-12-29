/** Company checks shared by the record routes: a record is only reachable from its own company. */
import { tenantAssignments, type Inspection, type InspectionEntry, type User } from "@shared/schema";
import { and, eq } from "drizzle-orm";
import { canPerformInspection, canTenantReviewInspection, isInspectionPerformer } from "./inspectionAssignee";
import { db } from "./db";
import { storage } from "./storage";

type Owned = { organizationId: string | null } | undefined;
type Refusal = { status: 403 | 404; message: string };
type InspectionAccess = { ok: true; inspection: Inspection } | ({ ok: false } & Refusal);

const DENIED = { ok: false, status: 403, message: "Access denied" } as const;

/** Route guard: the record named by `param` must exist and belong to the signed-in user's company. */
export function requireOwnRecord(param: string, load: (id: string) => Promise<Owned>) {
  return async (req: any, res: any, next: any) => {
    try {
      const record = await load(req.params[param]);
      if (!record) return res.status(404).json({ error: "Not found", message: "Not found" });
      if (!req.user?.organizationId || record.organizationId !== req.user.organizationId) {
        return res.status(403).json({ error: "Access denied", message: "Access denied" });
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

/** "Not found" for a property or block that is missing or belongs to another company. */
export async function findForeignPlace(
  organizationId: string,
  place: { propertyId?: string | null; blockId?: string | null },
): Promise<string | null> {
  if (place.propertyId && (await storage.getProperty(place.propertyId))?.organizationId !== organizationId) {
    return "Property not found";
  }
  if (place.blockId && (await storage.getBlock(place.blockId))?.organizationId !== organizationId) {
    return "Block not found";
  }
  return null;
}

const DAY_MS = 86_400_000;
/** Check-ins are often done some days before a lease starts, and check-outs some days after it ends. */
const LEASE_MARGIN_DAYS = 31;

/** A check-in or check-out sent to a tenant is theirs only if it belongs to their own time in the home. */
export async function tenantReviewsInspection(
  user: Pick<User, "id" | "role">,
  inspection: Inspection,
): Promise<boolean> {
  if (!inspection.propertyId || !canTenantReviewInspection(user, inspection, inspection.propertyId)) return false;
  const leases = await db
    .select({ start: tenantAssignments.leaseStartDate, end: tenantAssignments.leaseEndDate })
    .from(tenantAssignments)
    .where(and(eq(tenantAssignments.tenantId, user.id), eq(tenantAssignments.propertyId, inspection.propertyId)));
  const when = new Date(inspection.completedDate ?? inspection.scheduledDate ?? Date.now()).getTime();
  const margin = LEASE_MARGIN_DAYS * DAY_MS;
  const checkIn = inspection.type === "check_in";
  return leases.some(
    ({ start, end }) =>
      (!start || when >= start.getTime() - (checkIn ? margin : 0)) &&
      (!end || when <= end.getTime() + (checkIn ? 0 : margin)),
  );
}

/**
 * view: staff of the company, a contractor it is assigned to, or a tenant who carries it out or reviews it.
 * perform: owner, compliance or the person assigned.
 * manage: owner, compliance, clerk or the person assigned.
 */
export async function inspectionAccess(
  user: User | undefined,
  inspectionId: string,
  need: "view" | "perform" | "manage",
): Promise<InspectionAccess> {
  if (!user) return DENIED;
  const inspection = await storage.getInspection(inspectionId);
  if (!inspection) return { ok: false, status: 404, message: "Inspection not found" };
  if (!user.organizationId || inspection.organizationId !== user.organizationId) return DENIED;

  let allowed: boolean;
  if (user.role === "tenant") {
    allowed = isInspectionPerformer(user, inspection);
    if (!allowed && need === "view") {
      allowed = await tenantReviewsInspection(user, inspection);
    }
  } else if (user.role === "contractor") {
    allowed = isInspectionPerformer(user, inspection);
  } else {
    allowed =
      need === "view" || canPerformInspection(user, inspection) || (need === "manage" && user.role === "clerk");
  }
  return allowed ? { ok: true, inspection } : DENIED;
}

const COMPLETED = { ok: false, status: 403, message: "Completed inspections cannot be edited" } as const;

/** Someone filling in answers: must be allowed to perform it, and it must still be open. */
export async function inspectionWriteAccess(user: User | undefined, inspectionId: string): Promise<InspectionAccess> {
  const access = await inspectionAccess(user, inspectionId, "perform");
  return access.ok && access.inspection.status === "completed" ? COMPLETED : access;
}

/**
 * The changes a user may make to one saved answer. After completion the answer itself is locked;
 * owners and compliance can still correct the written note and voice notes from the report page.
 */
export async function entryChanges(
  user: User | undefined,
  entry: InspectionEntry | undefined,
  body: Record<string, any>,
): Promise<{ ok: true; changes: Record<string, any> } | ({ ok: false } & Refusal)> {
  if (!entry) return { ok: false, status: 404, message: "Entry not found" };
  const access = await inspectionAccess(user, entry.inspectionId, "perform");
  if (!access.ok) return access;

  const { inspectionId: _inspection, offlineId: _offline, ...changes } = body ?? {};
  if (access.inspection.status !== "completed") return { ok: true, changes };

  if (user!.role !== "owner" && user!.role !== "compliance") return COMPLETED;
  if (Object.keys(changes).some((key) => key !== "note" && key !== "valueJson")) return COMPLETED;
  if (changes.valueJson === undefined) return { ok: true, changes };

  const saved = entry.valueJson as any;
  const valueJson: Record<string, any> =
    saved && typeof saved === "object" && !Array.isArray(saved) ? { ...saved } : { value: saved ?? null };
  for (const key of ["audioUrl", "audioUrls"]) {
    if (changes.valueJson?.[key] === undefined) delete valueJson[key];
    else valueJson[key] = changes.valueJson[key];
  }
  return { ok: true, changes: { ...changes, valueJson } };
}
