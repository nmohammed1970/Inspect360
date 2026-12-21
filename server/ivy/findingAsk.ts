import { and, eq } from "drizzle-orm";
import { db } from "../db";
import {
  assetInventory,
  blocks,
  complianceDocuments,
  inspections,
  maintenanceRequests,
  properties,
  workOrders,
} from "@shared/schema";
import { hmoCases, hmoFindings, hmoLicences, hmoTasks } from "@shared/hmoSchema";
import { ivyMonitorAlerts } from "@shared/ivySchema";

export type FindingAskInput = {
  id?: string | null;
  title?: string | null;
  severity?: string | null;
  href?: string | null;
  recordType?: string | null;
  recordId?: string | null;
  reason?: string | null;
  recommendedAction?: string | null;
  relatedLabel?: string | null;
  status?: string | null;
  dueAt?: string | null;
  propertyId?: string | null;
  blockId?: string | null;
};

export type FindingAskContext = {
  alert: Record<string, unknown> | null;
  record: Record<string, unknown> | null;
  whyUpcoming: string;
  nextStep: string;
  source: { type: string; id: string; label: string; href?: string } | null;
};

function text(value: unknown, max = 400): string | null {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  return raw.slice(0, max);
}

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
}

function metaString(meta: Record<string, unknown> | null | undefined, key: string): string | null {
  return text(meta?.[key]);
}

export function parseFindingAskInput(raw: unknown): FindingAskInput | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const id = text(row.id, 80);
  const recordId = text(row.recordId, 160);
  const title = text(row.title, 240);
  if (!id && !recordId && !title) return null;
  return {
    id,
    title,
    severity: text(row.severity, 32),
    href: text(row.href, 400),
    recordType: text(row.recordType, 64),
    recordId,
    reason: text(row.reason, 500),
    recommendedAction: text(row.recommendedAction, 400),
    relatedLabel: text(row.relatedLabel, 240),
    status: text(row.status, 64),
    dueAt: text(row.dueAt, 64),
    propertyId: text(row.propertyId, 80),
    blockId: text(row.blockId, 80),
  };
}

async function placeName(organizationId: string, propertyId?: string | null, blockId?: string | null) {
  if (propertyId) {
    const [row] = await db
      .select({ name: properties.name })
      .from(properties)
      .where(and(eq(properties.id, propertyId), eq(properties.organizationId, organizationId)))
      .limit(1);
    if (row?.name) return row.name;
  }
  if (blockId) {
    const [row] = await db
      .select({ name: blocks.name })
      .from(blocks)
      .where(and(eq(blocks.id, blockId), eq(blocks.organizationId, organizationId)))
      .limit(1);
    if (row?.name) return row.name;
  }
  return null;
}

async function loadRecord(
  organizationId: string,
  recordType: string,
  recordId: string,
): Promise<Record<string, unknown> | null> {
  if (recordType === "asset") {
    const [row] = await db
      .select()
      .from(assetInventory)
      .where(and(eq(assetInventory.id, recordId), eq(assetInventory.organizationId, organizationId)))
      .limit(1);
    if (!row) return null;
    return {
      type: "asset",
      id: row.id,
      name: row.name,
      category: row.category,
      location: row.location,
      condition: row.condition,
      assetStatus: row.assetStatus,
      riskLevel: row.riskLevel,
      warrantyExpiryDate: iso(row.warrantyExpiryDate),
      nextMaintenanceDate: iso(row.nextMaintenanceDate),
      lastMaintenanceDate: iso(row.lastMaintenanceDate),
      place: await placeName(organizationId, row.propertyId, row.blockId),
      propertyId: row.propertyId,
      blockId: row.blockId,
    };
  }

  if (recordType === "compliance") {
    const [row] = await db
      .select()
      .from(complianceDocuments)
      .where(and(eq(complianceDocuments.id, recordId), eq(complianceDocuments.organizationId, organizationId)))
      .limit(1);
    if (!row) return null;
    return {
      type: "compliance",
      id: row.id,
      documentType: row.documentType,
      status: row.status,
      expiryDate: iso(row.expiryDate),
      validFrom: iso(row.validFrom),
      evidenceReviewStatus: row.evidenceReviewStatus,
      place: await placeName(organizationId, row.propertyId, row.blockId),
    };
  }

  if ((recordType === "property" || recordType === "block") && recordId.includes(":")) {
    const [entityId, missingType] = recordId.split(":");
    return {
      type: recordType,
      id: entityId,
      missingDocumentType: missingType || null,
      place: await placeName(
        organizationId,
        recordType === "property" ? entityId : null,
        recordType === "block" ? entityId : null,
      ),
      status: "missing",
    };
  }

  if (recordType === "maintenance") {
    const [row] = await db
      .select()
      .from(maintenanceRequests)
      .where(and(eq(maintenanceRequests.id, recordId), eq(maintenanceRequests.organizationId, organizationId)))
      .limit(1);
    if (!row) return null;
    return {
      type: "maintenance",
      id: row.id,
      title: row.title,
      status: row.status,
      priority: row.priority,
      dueDate: iso(row.dueDate),
      assignedTo: row.assignedTo,
      source: row.source,
      place: await placeName(organizationId, row.propertyId, row.blockId),
    };
  }

  if (recordType === "inspection") {
    const [row] = await db
      .select()
      .from(inspections)
      .where(and(eq(inspections.id, recordId), eq(inspections.organizationId, organizationId)))
      .limit(1);
    if (!row) return null;
    return {
      type: "inspection",
      id: row.id,
      inspectionType: row.type,
      status: row.status,
      scheduledDate: iso(row.scheduledDate),
      completedDate: iso(row.completedDate),
      inspectorId: row.inspectorId,
      place: await placeName(organizationId, row.propertyId, row.blockId),
    };
  }

  if (recordType === "work_order") {
    const [row] = await db
      .select()
      .from(workOrders)
      .where(and(eq(workOrders.id, recordId), eq(workOrders.organizationId, organizationId)))
      .limit(1);
    if (!row) return null;
    return {
      type: "work_order",
      id: row.id,
      status: row.status,
      slaDue: iso(row.slaDue),
      scheduledAt: iso(row.scheduledAt),
      maintenanceRequestId: row.maintenanceRequestId,
    };
  }

  if (recordType === "property") {
    const [row] = await db
      .select()
      .from(properties)
      .where(and(eq(properties.id, recordId), eq(properties.organizationId, organizationId)))
      .limit(1);
    if (!row) return null;
    return { type: "property", id: row.id, name: row.name, address: row.address };
  }

  if (recordType === "block") {
    const [row] = await db
      .select()
      .from(blocks)
      .where(and(eq(blocks.id, recordId), eq(blocks.organizationId, organizationId)))
      .limit(1);
    if (!row) return null;
    return { type: "block", id: row.id, name: row.name, address: row.address };
  }

  if (recordType === "hmo_finding") {
    const [row] = await db
      .select()
      .from(hmoFindings)
      .where(and(eq(hmoFindings.id, recordId), eq(hmoFindings.organizationId, organizationId)))
      .limit(1);
    if (!row) return null;
    return {
      type: "hmo_finding",
      id: row.id,
      checkId: row.checkId,
      status: row.status,
      severity: row.severity,
      explanation: row.explanation,
      suggestedActionCode: row.suggestedActionCode,
      place: await placeName(organizationId, row.propertyId, null),
    };
  }

  if (recordType === "hmo_licence") {
    const [row] = await db
      .select()
      .from(hmoLicences)
      .where(and(eq(hmoLicences.id, recordId), eq(hmoLicences.organizationId, organizationId)))
      .limit(1);
    if (!row) return null;
    return {
      type: "hmo_licence",
      id: row.id,
      licenceNumber: row.licenceNumber,
      lifecycleStatus: row.lifecycleStatus,
      expiryDate: iso(row.expiryDate),
      maxPersons: row.maxPersons,
      place: await placeName(organizationId, row.propertyId, null),
    };
  }

  if (recordType === "hmo_case") {
    const [row] = await db
      .select()
      .from(hmoCases)
      .where(and(eq(hmoCases.id, recordId), eq(hmoCases.organizationId, organizationId)))
      .limit(1);
    if (!row) return null;
    return {
      type: "hmo_case",
      id: row.id,
      caseReference: row.caseReference,
      status: row.status,
      severity: row.severity,
      dueAt: iso(row.dueAt),
      place: await placeName(organizationId, row.propertyId, null),
    };
  }

  if (recordType === "hmo_task") {
    const [row] = await db
      .select()
      .from(hmoTasks)
      .where(and(eq(hmoTasks.id, recordId), eq(hmoTasks.organizationId, organizationId)))
      .limit(1);
    if (!row) return null;
    return {
      type: "hmo_task",
      id: row.id,
      title: row.title,
      status: row.status,
      dueAt: iso(row.dueAt),
      priority: row.priority,
      place: await placeName(organizationId, row.propertyId, null),
    };
  }

  return {
    type: recordType,
    id: recordId,
    loaded: false,
  };
}

function currentStatusLine(record: Record<string, unknown> | null, alert: Record<string, unknown> | null): string {
  if (!record) return text(alert?.status) || "The live record could not be loaded.";
  if (record.type === "asset") {
    return [
      record.name,
      record.place,
      record.condition ? `condition ${record.condition}` : null,
      record.warrantyExpiryDate ? `warranty ${record.warrantyExpiryDate}` : "no warranty date",
      record.nextMaintenanceDate ? `next service ${record.nextMaintenanceDate}` : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  return Object.entries(record)
    .filter(([key, value]) => value != null && value !== "" && key !== "id" && key !== "loaded")
    .slice(0, 8)
    .map(([key, value]) => `${key}: ${String(value)}`)
    .join(" · ");
}

export async function loadFindingAskContext(
  organizationId: string,
  input: FindingAskInput,
): Promise<FindingAskContext> {
  let alertRow: typeof ivyMonitorAlerts.$inferSelect | undefined;
  if (input.id) {
    const [row] = await db
      .select()
      .from(ivyMonitorAlerts)
      .where(and(eq(ivyMonitorAlerts.id, input.id), eq(ivyMonitorAlerts.organizationId, organizationId)))
      .limit(1);
    alertRow = row;
  }

  const meta = (alertRow?.metadataJson || {}) as Record<string, unknown>;
  const recordType = text(alertRow?.recordType || input.recordType, 64);
  const recordId = text(alertRow?.recordId || input.recordId, 160);
  const record = recordType && recordId ? await loadRecord(organizationId, recordType, recordId) : null;
  const whyUpcoming =
    metaString(meta, "reason") ||
    text(alertRow?.detail) ||
    text(input.reason) ||
    text(alertRow?.title || input.title) ||
    "This item is on the attention list.";
  const nextStep =
    metaString(meta, "recommendedAction") ||
    text(input.recommendedAction) ||
    "Open the record and complete the outstanding action.";

  const alert = alertRow
    ? {
        id: alertRow.id,
        title: alertRow.title,
        alertKind: alertRow.alertKind,
        severity: alertRow.severity,
        status: alertRow.status,
        dueAt: iso(alertRow.dueAt),
        detail: alertRow.detail,
        reason: whyUpcoming,
        recommendedAction: nextStep,
        relatedLabel: metaString(meta, "relatedLabel") || input.relatedLabel,
        recordType,
        recordId,
        href: alertRow.href || input.href,
      }
    : {
        id: input.id,
        title: input.title,
        severity: input.severity,
        status: input.status,
        dueAt: input.dueAt,
        reason: whyUpcoming,
        recommendedAction: nextStep,
        relatedLabel: input.relatedLabel,
        recordType,
        recordId,
        href: input.href,
      };

  return {
    alert,
    record,
    whyUpcoming,
    nextStep,
    source:
      recordType && recordId
        ? {
            type: recordType,
            id: recordId,
            label: text(alertRow?.title || input.title) || recordType,
            href: text(alertRow?.href || input.href) || undefined,
          }
        : null,
  };
}

export function formatFindingAskMarkdown(finding: FindingAskContext): string {
  const title = text(finding.alert?.title) || "This attention item";
  return [
    `${title} is on the attention list because ${finding.whyUpcoming}`,
    "",
    "## Key findings",
    `- Current status: ${currentStatusLine(finding.record, finding.alert)}`,
    finding.alert?.dueAt ? `- Due: ${finding.alert.dueAt}` : null,
    finding.alert?.relatedLabel ? `- Where: ${finding.alert.relatedLabel}` : null,
    "",
    "## Next step",
    `- ${finding.nextStep}`,
  ]
    .filter((line) => line != null)
    .join("\n");
}
