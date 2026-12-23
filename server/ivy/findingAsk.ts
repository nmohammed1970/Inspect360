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
import { rentAccounts, rentCharges } from "@shared/rentSchema";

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

export type FindingAskSource = {
  type: string;
  id: string;
  label: string;
  href?: string;
  propertyId?: string;
  blockId?: string;
  propertyName?: string;
  propertyHref?: string;
};

export type FindingAskContext = {
  alert: Record<string, unknown> | null;
  record: Record<string, unknown> | null;
  whyUpcoming: string;
  nextStep: string;
  propertyId: string | null;
  propertyName: string | null;
  propertyHref: string | null;
  source: FindingAskSource | null;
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

  if (recordType === "rent_charge") {
    const [row] = await db
      .select()
      .from(rentCharges)
      .where(and(eq(rentCharges.id, recordId), eq(rentCharges.organizationId, organizationId)))
      .limit(1);
    if (!row) return null;
    const [account] = await db
      .select()
      .from(rentAccounts)
      .where(and(eq(rentAccounts.id, row.accountId), eq(rentAccounts.organizationId, organizationId)))
      .limit(1);
    const propertyId = account?.propertyId || null;
    return {
      type: "rent_charge",
      id: row.id,
      status: row.status,
      dueDate: iso(row.dueDate),
      amountMinor: row.amountMinor,
      allocatedMinor: row.allocatedMinor,
      accountId: row.accountId,
      place: await placeName(organizationId, propertyId, null),
      propertyId,
    };
  }

  if (recordType === "rent_account") {
    const [row] = await db
      .select()
      .from(rentAccounts)
      .where(and(eq(rentAccounts.id, recordId), eq(rentAccounts.organizationId, organizationId)))
      .limit(1);
    if (!row) return null;
    return {
      type: "rent_account",
      id: row.id,
      status: row.status,
      place: await placeName(organizationId, row.propertyId, null),
      propertyId: row.propertyId,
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
      propertyId: row.propertyId,
      blockId: row.blockId,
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
      propertyId: recordType === "property" ? entityId : null,
      blockId: recordType === "block" ? entityId : null,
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
      propertyId: row.propertyId,
      blockId: row.blockId,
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
      propertyId: row.propertyId,
      blockId: row.blockId,
    };
  }

  if (recordType === "work_order") {
    const [row] = await db
      .select()
      .from(workOrders)
      .where(and(eq(workOrders.id, recordId), eq(workOrders.organizationId, organizationId)))
      .limit(1);
    if (!row) return null;
    const [request] = row.maintenanceRequestId
      ? await db
          .select()
          .from(maintenanceRequests)
          .where(
            and(
              eq(maintenanceRequests.id, row.maintenanceRequestId),
              eq(maintenanceRequests.organizationId, organizationId),
            ),
          )
          .limit(1)
      : [];
    return {
      type: "work_order",
      id: row.id,
      status: row.status,
      slaDue: iso(row.slaDue),
      scheduledAt: iso(row.scheduledAt),
      maintenanceRequestId: row.maintenanceRequestId,
      place: await placeName(organizationId, request?.propertyId, request?.blockId),
      propertyId: request?.propertyId || null,
      blockId: request?.blockId || null,
    };
  }

  if (recordType === "property") {
    const [row] = await db
      .select()
      .from(properties)
      .where(and(eq(properties.id, recordId), eq(properties.organizationId, organizationId)))
      .limit(1);
    if (!row) return null;
    return { type: "property", id: row.id, name: row.name, address: row.address, propertyId: row.id };
  }

  if (recordType === "block") {
    const [row] = await db
      .select()
      .from(blocks)
      .where(and(eq(blocks.id, recordId), eq(blocks.organizationId, organizationId)))
      .limit(1);
    if (!row) return null;
    return { type: "block", id: row.id, name: row.name, address: row.address, blockId: row.id };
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
      propertyId: row.propertyId,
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
      propertyId: row.propertyId,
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
      propertyId: row.propertyId,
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
      propertyId: row.propertyId,
    };
  }

  return {
    type: recordType,
    id: recordId,
    loaded: false,
  };
}

const STATUS_SKIP_KEYS = new Set(["id", "loaded", "propertyId", "blockId", "accountId", "place"]);

function markdownLinkLabel(value: string): string {
  return value.replace(/\[/g, "(").replace(/\]/g, ")");
}

function propertyPageHref(propertyId?: string | null, blockId?: string | null): string | null {
  if (propertyId) return `/properties/${encodeURIComponent(propertyId)}`;
  if (blockId) return `/blocks/${encodeURIComponent(blockId)}`;
  return null;
}

function linkifyPlaceName(value: string, placeNameValue: string | null, href: string | null): string {
  if (!value || !placeNameValue || !href) return value;
  if (value.includes(`](${href})`)) return value;
  const escaped = placeNameValue.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`(?<!\\[)(?<![\\w/])${escaped}(?!\\]\\()(?![\\w])`, "g");
  return value.replace(pattern, `[${markdownLinkLabel(placeNameValue)}](${href})`);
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
  if (record.type === "rent_charge") {
    return [
      record.status,
      record.dueDate ? `due ${record.dueDate}` : null,
      record.amountMinor != null ? `amount ${record.amountMinor} pence` : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  return Object.entries(record)
    .filter(([key, value]) => value != null && value !== "" && !STATUS_SKIP_KEYS.has(key))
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
        propertyId: alertRow.propertyId || input.propertyId,
        blockId: alertRow.blockId || input.blockId,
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
        propertyId: input.propertyId,
        blockId: input.blockId,
      };

  const propertyId =
    text(record?.propertyId, 80) ||
    text(alert.propertyId, 80) ||
    (record?.type === "property" ? text(record.id, 80) : null);
  const blockId =
    text(record?.blockId, 80) ||
    text(alert.blockId, 80) ||
    (record?.type === "block" ? text(record.id, 80) : null);
  const resolvedPlace =
    text(record?.place, 240) ||
    (record?.type === "property" || record?.type === "block" ? text(record.name, 240) : null) ||
    (await placeName(organizationId, propertyId, blockId));
  const relatedLabel = text(alert.relatedLabel, 240);
  const propertyName =
    resolvedPlace ||
    (relatedLabel && !relatedLabel.includes(" · ") ? relatedLabel : null);
  const propertyHref = propertyPageHref(propertyId, propertyId ? null : blockId);

  return {
    alert: {
      ...alert,
      propertyId,
      blockId,
      relatedLabel: text(alert.relatedLabel, 240) || propertyName,
    },
    record,
    whyUpcoming,
    nextStep,
    propertyId,
    propertyName,
    propertyHref,
    source:
      recordType && recordId
        ? {
            type: recordType,
            id: recordId,
            label: text(alertRow?.title || input.title) || recordType,
            href: text(alertRow?.href || input.href) || undefined,
            propertyId: propertyId || undefined,
            blockId: blockId || undefined,
            propertyName: propertyName || undefined,
            propertyHref: propertyHref || undefined,
          }
        : null,
  };
}

export function formatFindingAskMarkdown(finding: FindingAskContext): string {
  const title = text(finding.alert?.title) || "This attention item";
  const place = finding.propertyName || text(finding.alert?.relatedLabel);
  const href = finding.propertyHref;
  const linkedTitle = linkifyPlaceName(title, place, href);
  const linkedWhy = linkifyPlaceName(finding.whyUpcoming, place, href);
  const linkedStatus = linkifyPlaceName(currentStatusLine(finding.record, finding.alert), place, href);
  const whereLabel = place
    ? href
      ? `[${markdownLinkLabel(place)}](${href})`
      : place
    : null;
  return [
    `${linkedTitle} is on the attention list because ${linkedWhy}`,
    "",
    "## Key findings",
    `- Current status: ${linkedStatus}`,
    finding.alert?.dueAt ? `- Due: ${finding.alert.dueAt}` : null,
    whereLabel ? `- Where: ${whereLabel}` : null,
    "",
    "## Next step",
    `- ${finding.nextStep}`,
  ]
    .filter((line) => line != null)
    .join("\n");
}
