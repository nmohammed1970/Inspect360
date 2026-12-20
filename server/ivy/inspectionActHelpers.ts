/**
 * IVY inspection create/assign helpers: required create fields and inspector auto-pick.
 */
import { storage } from "../storage";
import { INSPECTION_PERFORMER_ROLES } from "../inspectionAssignee";

const PENDING_STATUSES = new Set(["scheduled", "in_progress"]);

export const IVY_INSPECTION_TYPES = [
  "check_in",
  "check_out",
  "hmo",
  "routine",
  "maintenance",
  "esg_sustainability_inspection",
  "fire_hazard_assessment",
  "maintenance_inspection",
  "damage",
  "emergency",
  "safety_compliance",
  "compliance_regulatory",
  "pre_purchase",
  "specialized",
] as const;

export type InspectorPick = {
  userId: string;
  name: string;
  reason: "free" | "no_overlap" | "least_overlap";
};

export function inspectionDateKey(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value.trim())) {
    return value.trim().slice(0, 10);
  }
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

function displayName(user: {
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
}): string {
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ").trim();
  return name || user.email || "Inspector";
}

function isPendingInspection(row: { status?: string | null }): boolean {
  return PENDING_STATUSES.has(String(row.status || "").toLowerCase());
}

/**
 * Prefer an inspector with no pending assigned inspections.
 * If everyone is busy, prefer someone whose pending dates do not overlap the target date.
 */
export async function pickInspectorForInspection(opts: {
  organizationId: string;
  scheduledDate?: unknown;
  excludeInspectionId?: string | null;
}): Promise<InspectorPick | null> {
  const users = await storage.getUsersByOrganization(opts.organizationId);
  const inspectors = users.filter(
    (user) =>
      user.isActive !== false &&
      INSPECTION_PERFORMER_ROLES.includes(user.role as (typeof INSPECTION_PERFORMER_ROLES)[number]) &&
      user.role !== "tenant",
  );
  if (inspectors.length === 0) return null;

  const inspections = await storage.getInspectionsByOrganization(opts.organizationId);
  const pending = inspections.filter((row) => {
    if (!isPendingInspection(row)) return false;
    if (opts.excludeInspectionId && row.id === opts.excludeInspectionId) return false;
    return Boolean(row.inspectorId);
  });

  const targetDate = inspectionDateKey(opts.scheduledDate);
  const scored = inspectors.map((user) => {
    const assigned = pending.filter((row) => row.inspectorId === user.id);
    const overlapCount = targetDate
      ? assigned.filter((row) => inspectionDateKey(row.scheduledDate) === targetDate).length
      : assigned.length;
    return {
      user,
      pendingCount: assigned.length,
      overlapCount,
      name: displayName(user),
    };
  });

  scored.sort((a, b) => {
    if (a.pendingCount !== b.pendingCount) return a.pendingCount - b.pendingCount;
    if (a.overlapCount !== b.overlapCount) return a.overlapCount - b.overlapCount;
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  });

  const free = scored.find((row) => row.pendingCount === 0);
  if (free) {
    return { userId: free.user.id, name: free.name, reason: "free" };
  }

  const noOverlap = scored.find((row) => row.overlapCount === 0);
  if (noOverlap) {
    return { userId: noOverlap.user.id, name: noOverlap.name, reason: "no_overlap" };
  }

  const fallback = scored[0];
  return { userId: fallback.user.id, name: fallback.name, reason: "least_overlap" };
}

export function inspectorPickRationale(pick: InspectorPick): string {
  if (pick.reason === "free") {
    return `Assigned to ${pick.name}, who has no pending inspections.`;
  }
  if (pick.reason === "no_overlap") {
    return `No inspector is fully free, so assigned to ${pick.name}, whose dates do not overlap.`;
  }
  return `Every inspector has a date clash, so assigned to ${pick.name}, who has the fewest overlaps.`;
}

export async function listIvyInspectionCreateOptions(organizationId: string) {
  const [properties, blocks, templates, inspections] = await Promise.all([
    storage.getPropertiesByOrganization(organizationId),
    storage.getBlocksByOrganization(organizationId),
    storage.getInspectionTemplatesByOrganization(organizationId),
    storage.getInspectionsByOrganization(organizationId),
  ]);

  return {
    properties: properties.map((property) => ({
      id: property.id,
      name: property.name,
      address: property.address || null,
    })),
    blocks: blocks.map((block) => ({
      id: block.id,
      name: block.name,
      address: block.address || null,
    })),
    templates: templates
      .filter((template) => template.isActive !== false)
      .map((template) => ({
        id: template.id,
        name: template.name,
        scope: template.scope,
        version: template.version,
        isHmoTemplate: Boolean((template as { isHmoTemplate?: boolean }).isHmoTemplate),
      })),
    types: [...IVY_INSPECTION_TYPES],
    inspections: inspections
      .filter((row) => isPendingInspection(row))
      .map((row) => ({
        id: row.id,
        type: row.type,
        status: row.status,
        scheduledDate: inspectionDateKey(row.scheduledDate),
        propertyName: row.property?.name || null,
        blockName: row.block?.name || null,
        inspectorId: row.inspectorId || null,
      })),
  };
}
