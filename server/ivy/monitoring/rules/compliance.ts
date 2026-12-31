import { and, eq } from "drizzle-orm";
import { db } from "../../../db";
import {
  DEFAULT_COMPLIANCE_DOC_TYPES,
  filterApplicableComplianceTypes,
} from "@shared/complianceDocTypes";
import {
  blocks,
  complianceDocumentTypes,
  complianceDocuments,
  complianceTypeApplicability,
  properties,
} from "@shared/schema";
import type { MonitorCandidate } from "../../monitorService";
import { asDate, daysBetween, expirySeverity, finding, startOfDay } from "../helpers";
import type { ScanContext } from "../types";

type ComplianceDoc = typeof complianceDocuments.$inferSelect;

type EntityRef = {
  entityType: "property" | "block";
  entityId: string;
  label: string;
  propertyId: string | null;
  blockId: string | null;
};

function docSortKey(doc: ComplianceDoc): number {
  const from = asDate(doc.validFrom)?.getTime();
  if (from) return from;
  return asDate(doc.createdAt)?.getTime() || 0;
}

function latestDoc(docs: ComplianceDoc[]): ComplianceDoc | null {
  if (docs.length === 0) return null;
  return [...docs].sort((a, b) => docSortKey(b) - docSortKey(a))[0] || null;
}

function placeLabel(entity: EntityRef): string {
  return entity.label;
}

function missingHref(entity: EntityRef, documentType: string): string {
  const key = entity.entityType === "block" ? "blockId" : "propertyId";
  return `/compliance?${key}=${encodeURIComponent(entity.entityId)}&missingType=${encodeURIComponent(documentType)}`;
}

function pushExpiryFinding(
  out: MonitorCandidate[],
  doc: ComplianceDoc,
  entity: EntityRef,
  now: Date,
) {
  const expiry = asDate(doc.expiryDate);
  if (!expiry) return;
  const days = daysBetween(startOfDay(now), startOfDay(expiry));
  const place = placeLabel(entity);
  const base = {
    recordType: "compliance",
    recordId: doc.id,
    module: "compliance" as const,
    href: `/compliance?documentId=${doc.id}`,
    status: days < 0 ? "expired" : "expiring",
    relatedLabel: `${doc.documentType} · ${place}`,
    propertyId: entity.propertyId,
    blockId: entity.blockId,
    dueAt: expiry,
    updatedAt: doc.updatedAt,
  };
  if (days < 0) {
    out.push(finding({
      ...base,
      alertKind: "compliance_expiry",
      severity: "urgent",
      title: `Expired: ${doc.documentType}`,
      reason: `${doc.documentType} at ${place} expired ${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"} ago.`,
      recommendedAction: "Arrange certificate renewal.",
      windowKey: "overdue",
    }));
    return;
  }
  if (days <= 30) {
    out.push(finding({
      ...base,
      alertKind: "compliance_upcoming",
      severity: expirySeverity(days),
      title: `Expiring: ${doc.documentType}`,
      reason: `${doc.documentType} at ${place} expires in ${days} day${days === 1 ? "" : "s"}.`,
      recommendedAction: "Arrange certificate renewal.",
      windowKey: days <= 7 ? "7" : days <= 15 ? "15" : "30",
    }));
    return;
  }
  if (days <= 90) {
    out.push(finding({
      ...base,
      alertKind: "compliance_renewal_due",
      severity: "low",
      title: `Renewal due: ${doc.documentType}`,
      reason: `${doc.documentType} at ${place} expires in ${days} days.`,
      recommendedAction: "Book the renewal before the certificate expires.",
      windowKey: "90",
    }));
  }
}

function pushEvidenceFindings(
  out: MonitorCandidate[],
  doc: ComplianceDoc,
  place: string,
) {
  const review = String(doc.evidenceReviewStatus || "none").toLowerCase();
  const outcome = String(doc.evidenceOutcome || "").toLowerCase();
  const base = {
    recordType: "compliance",
    recordId: doc.id,
    module: "compliance" as const,
    href: `/compliance?documentId=${doc.id}`,
    status: review,
    relatedLabel: `${doc.documentType} · ${place}`,
    propertyId: doc.propertyId,
    blockId: doc.blockId,
    dueAt: asDate(doc.expiryDate),
    updatedAt: doc.updatedAt,
  };
  if (review === "pending") {
    out.push(finding({
      ...base,
      alertKind: "evidence_pending",
      severity: "medium",
      title: `Evidence awaiting approval: ${doc.documentType}`,
      reason: `${doc.documentType} at ${place} is waiting for review.`,
      recommendedAction: "Approve or reject the uploaded evidence.",
    }));
  }
  if (review === "rejected") {
    out.push(finding({
      ...base,
      alertKind: "evidence_rejected",
      severity: "high",
      title: `Evidence rejected: ${doc.documentType}`,
      reason: `${doc.documentType} at ${place} was rejected.`,
      recommendedAction: "Upload replacement evidence and send it for review.",
    }));
  }
  if (outcome === "fail" || outcome === "failed") {
    out.push(finding({
      ...base,
      alertKind: "failed_check",
      severity: "high",
      title: `Failed compliance check: ${doc.documentType}`,
      reason: `${doc.documentType} at ${place} failed its compliance check.`,
      recommendedAction: "Raise remedial work and upload renewed evidence.",
    }));
  }
}

/** One entry per property or block, however many documents it lacks. */
function pushMissingFinding(out: MonitorCandidate[], entity: EntityRef, missing: string[]) {
  if (!missing.length) return;
  const [only] = missing;
  const single = missing.length === 1;
  const place = placeLabel(entity);
  const key = entity.entityType === "block" ? "blockId" : "propertyId";
  out.push(finding({
    recordType: entity.entityType,
    recordId: single ? `${entity.entityId}:${only}` : entity.entityId,
    alertKind: single ? "missing_certificate" : "missing_certificates",
    module: "compliance",
    severity: "high",
    title: single ? `Missing ${only}` : `${missing.length} compliance documents missing`,
    reason: `${place} has no ${missing.join(", ")}.`,
    recommendedAction: single
      ? "Upload the missing compliance document."
      : "Upload the missing documents, or mark the ones that don't apply.",
    href: single ? missingHref(entity, only) : `/compliance?${key}=${entity.entityId}`,
    status: "missing",
    relatedLabel: place,
    propertyId: entity.propertyId,
    blockId: entity.blockId,
  }));
}

/**
 * Watch every compliance-page check: required types, missing evidence,
 * expiry windows, renewals, review state, and not-applicable rechecks.
 */
export async function scanCompliance(ctx: ScanContext): Promise<MonitorCandidate[]> {
  if (!ctx.modules.compliance) return [];

  const [docs, customTypes, exceptions, blockRows, propertyRows] = await Promise.all([
    db.select().from(complianceDocuments).where(eq(complianceDocuments.organizationId, ctx.organizationId)),
    db.select().from(complianceDocumentTypes).where(and(
      eq(complianceDocumentTypes.organizationId, ctx.organizationId),
      eq(complianceDocumentTypes.isActive, true),
    )),
    db.select().from(complianceTypeApplicability).where(eq(complianceTypeApplicability.organizationId, ctx.organizationId)),
    db.select({ id: blocks.id, name: blocks.name }).from(blocks).where(eq(blocks.organizationId, ctx.organizationId)),
    db.select({
      id: properties.id,
      name: properties.name,
      blockId: properties.blockId,
    }).from(properties).where(eq(properties.organizationId, ctx.organizationId)),
  ]);

  const requiredTypes = Array.from(new Set([
    ...DEFAULT_COMPLIANCE_DOC_TYPES,
    ...customTypes.map((row) => row.name).filter(Boolean),
    ...docs.map((doc) => doc.documentType).filter(Boolean),
  ]));

  const blockName = new Map(blockRows.map((row) => [row.id, row.name]));
  const entities: EntityRef[] = [
    ...blockRows.map((row) => ({
      entityType: "block" as const,
      entityId: row.id,
      label: row.name,
      propertyId: null,
      blockId: row.id,
    })),
    ...propertyRows.map((row) => ({
      entityType: "property" as const,
      entityId: row.id,
      label: row.name,
      propertyId: row.id,
      blockId: row.blockId ?? null,
    })),
  ];

  const notApplicable = new Set(
    exceptions
      .filter((row) => row.applicable === false)
      .map((row) => `${row.entityType}:${row.entityId}:${row.documentType}`),
  );

  const out: MonitorCandidate[] = [];

  for (const doc of docs) {
    const place = doc.propertyId
      ? (ctx.propertyName.get(doc.propertyId) || "Property")
      : (doc.blockId ? (blockName.get(doc.blockId) || "Block") : "Portfolio");
    pushEvidenceFindings(out, doc, place);

    const validFrom = asDate(doc.validFrom);
    if (validFrom && startOfDay(validFrom) > startOfDay(ctx.now)) {
      out.push(finding({
        recordType: "compliance",
        recordId: doc.id,
        alertKind: "not_yet_in_force",
        module: "compliance",
        severity: "medium",
        title: `Not yet in force: ${doc.documentType}`,
        reason: `${doc.documentType} at ${place} starts on ${validFrom.toLocaleDateString("en-GB")}.`,
        recommendedAction: "Keep the current certificate in place until this one starts.",
        href: `/compliance?documentId=${doc.id}`,
        status: "not_started",
        relatedLabel: `${doc.documentType} · ${place}`,
        propertyId: doc.propertyId,
        blockId: doc.blockId || (doc.propertyId ? ctx.propertyBlock.get(doc.propertyId) : null),
        dueAt: validFrom,
        updatedAt: doc.updatedAt,
      }));
    }
  }

  for (const entity of entities) {
    const naTypes = exceptions
      .filter((row) => row.entityType === entity.entityType && row.entityId === entity.entityId && row.applicable === false)
      .map((row) => row.documentType);
    const applicable = filterApplicableComplianceTypes(requiredTypes, naTypes);
    const entityDocs = docs.filter((doc) =>
      entity.entityType === "block" ? doc.blockId === entity.entityId : doc.propertyId === entity.entityId,
    );

    const missing: string[] = [];
    for (const documentType of applicable) {
      if (notApplicable.has(`${entity.entityType}:${entity.entityId}:${documentType}`)) continue;
      const typed = entityDocs.filter((doc) => doc.documentType === documentType);
      const latest = latestDoc(typed);
      if (!latest) {
        missing.push(documentType);
        continue;
      }
      const validFrom = asDate(latest.validFrom);
      if (validFrom && startOfDay(validFrom) > startOfDay(ctx.now)) continue;
      pushExpiryFinding(out, latest, entity, ctx.now);
    }
    pushMissingFinding(out, entity, missing);
  }

  for (const row of exceptions) {
    if (row.applicable !== false || !row.recheckAt) continue;
    const recheck = asDate(row.recheckAt);
    if (!recheck || startOfDay(recheck) > startOfDay(ctx.now)) continue;
    const label = row.entityType === "block"
      ? (blockName.get(row.entityId) || "Block")
      : (ctx.propertyName.get(row.entityId) || "Property");
    out.push(finding({
      recordType: "compliance_applicability",
      recordId: row.id,
      alertKind: "applicability_recheck",
      module: "compliance",
      severity: "medium",
      title: `Recheck not applicable: ${row.documentType}`,
      reason: `${row.documentType} at ${label} was marked not applicable and the recheck date has arrived.`,
      recommendedAction: "Review whether this certificate is now required.",
      href: row.entityType === "block"
        ? `/compliance?blockId=${row.entityId}`
        : `/compliance?propertyId=${row.entityId}`,
      status: "recheck_due",
      relatedLabel: label,
      propertyId: row.entityType === "property" ? row.entityId : null,
      blockId: row.entityType === "block" ? row.entityId : (ctx.propertyBlock.get(row.entityId) ?? null),
      dueAt: recheck,
      updatedAt: row.updatedAt,
    }));
  }

  return out;
}
