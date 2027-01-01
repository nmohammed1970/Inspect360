/**
 * Focused domain loaders for IVY — call existing services only.
 * Always return { records, counts, gaps, sourceRefs with updatedAt }.
 */
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../db";
import { inspectionItems, inspectionResponses, maintenanceQuotes } from "@shared/schema";
import type { IvyEvidenceSource } from "../contextLoader";

export type RetrievalBundle = {
  records: Array<Record<string, unknown>>;
  counts: Record<string, number>;
  gaps: string[];
  sourceRefs: Array<IvyEvidenceSource & { updatedAt?: string }>;
};

function iso(d: Date | string | null | undefined): string | undefined {
  if (!d) return undefined;
  const dt = d instanceof Date ? d : new Date(d);
  return Number.isNaN(dt.getTime()) ? undefined : dt.toISOString();
}

/** Quotes awaiting owner/customer approval or sent pending decision. */
export async function loadQuotesAwaitingApproval(
  organizationId: string,
): Promise<RetrievalBundle> {
  const gaps: string[] = [];
  try {
    const rows = await db
      .select({
        id: maintenanceQuotes.id,
        workOrderId: maintenanceQuotes.workOrderId,
        propertyId: maintenanceQuotes.propertyId,
        blockId: maintenanceQuotes.blockId,
        status: maintenanceQuotes.status,
        quoteReference: maintenanceQuotes.quoteReference,
        totalMinor: maintenanceQuotes.totalMinor,
        currency: maintenanceQuotes.currency,
        validUntil: maintenanceQuotes.validUntil,
        expiresAt: maintenanceQuotes.expiresAt,
        updatedAt: maintenanceQuotes.updatedAt,
        sentAt: maintenanceQuotes.sentAt,
      })
      .from(maintenanceQuotes)
      .where(
        and(
          eq(maintenanceQuotes.organizationId, organizationId),
          inArray(maintenanceQuotes.status, [
            "sent",
            "pending_owner",
            "pending_approval",
            "customer_changes_requested",
            "awaiting_approval",
          ]),
        ),
      )
      .orderBy(desc(maintenanceQuotes.updatedAt))
      .limit(50);

    const records = rows.map((r) => ({
      id: r.id,
      workOrderId: r.workOrderId,
      propertyId: r.propertyId,
      blockId: r.blockId,
      status: r.status,
      quoteReference: r.quoteReference,
      totalMinor: r.totalMinor,
      currency: r.currency,
      validUntil: r.validUntil,
      expiresAt: r.expiresAt,
      updatedAt: iso(r.updatedAt),
      href: `/maintenance/work-orders/${r.workOrderId}`,
    }));

    const sourceRefs = records.slice(0, 20).map((r) => ({
      type: "quote",
      id: String(r.id),
      label: `Quote · ${r.quoteReference} · ${r.status}`,
      href: String(r.href),
      updatedAt: r.updatedAt as string | undefined,
    }));

    return {
      records,
      counts: { awaitingApproval: records.length },
      gaps,
      sourceRefs,
    };
  } catch {
    return {
      records: [],
      counts: { awaitingApproval: 0 },
      gaps: ["Maintenance quotes unavailable"],
      sourceRefs: [],
    };
  }
}

/** Low-condition inspection findings / failed checks as evidence refs. */
export async function loadInspectionFindings(
  organizationId: string,
  inspectionIds: string[],
): Promise<RetrievalBundle> {
  if (!inspectionIds.length) {
    return { records: [], counts: { findings: 0 }, gaps: [], sourceRefs: [] };
  }
  const gaps: string[] = [];
  try {
    const ids = inspectionIds.slice(0, 40);
    const [items, responses] = await Promise.all([
      db
        .select()
        .from(inspectionItems)
        .where(inArray(inspectionItems.inspectionId, ids))
        .limit(200),
      db
        .select()
        .from(inspectionResponses)
        .where(inArray(inspectionResponses.inspectionId, ids))
        .limit(200),
    ]);

    const poorItems = items.filter(
      (i) =>
        typeof i.conditionRating === "number" &&
        i.conditionRating > 0 &&
        i.conditionRating <= 2,
    );
    const poorResponses = responses.filter((r) => {
      const cond = String(r.conditionRating || "").toLowerCase();
      return (
        cond === "poor" ||
        cond === "bad" ||
        cond === "fail" ||
        cond === "failed" ||
        cond === "1" ||
        cond === "2"
      );
    });

    const records: Array<Record<string, unknown>> = [
      ...poorItems.slice(0, 30).map((i) => ({
        id: i.id,
        inspectionId: i.inspectionId,
        kind: "item",
        category: i.category,
        itemName: i.itemName,
        conditionRating: i.conditionRating,
        notes: i.notes,
        photoUrl: i.photoUrl,
        updatedAt: iso(i.createdAt),
        href: `/inspections/${i.inspectionId}/capture`,
      })),
      ...poorResponses.slice(0, 30).map((r) => ({
        id: r.id,
        inspectionId: r.inspectionId,
        kind: "response",
        conditionRating: r.conditionRating,
        notes: r.notes,
        photoUrl: r.photoUrl,
        updatedAt: iso(r.updatedAt || r.createdAt),
        href: `/inspections/${r.inspectionId}/capture`,
      })),
    ];

    return {
      records,
      counts: {
        findings: records.length,
        poorItems: poorItems.length,
        poorResponses: poorResponses.length,
      },
      gaps,
      sourceRefs: records.slice(0, 15).map((r) => ({
        type: "inspection_finding",
        id: String(r.id),
        label: `Finding · ${r.itemName || r.category || r.kind}`,
        href: String(r.href),
        updatedAt: r.updatedAt as string | undefined,
      })),
    };
  } catch {
    return {
      records: [],
      counts: { findings: 0 },
      gaps: ["Inspection findings unavailable"],
      sourceRefs: [],
    };
  }
}

/** Communications cases awaiting response / stale threads. */
export async function enrichCommunicationWaits(
  cases: Array<Record<string, unknown>>,
  now: Date,
  staleDays: number,
): Promise<{
  awaitingResponse: Array<Record<string, unknown>>;
  staleThreads: Array<Record<string, unknown>>;
}> {
  const awaitingResponse: Array<Record<string, unknown>> = [];
  const staleThreads: Array<Record<string, unknown>> = [];

  for (const c of cases) {
    const status = String(c.status || "").toLowerCase();
    const waiting =
      status.includes("waiting") ||
      status.includes("awaiting") ||
      status === "pending_response" ||
      c.awaitingResponse === true ||
      c.waitingOn === "tenant" ||
      c.waitingOn === "contractor" ||
      c.waitingOn === "landlord";
    const updatedRaw = c.updatedAt || c.lastMessageAt || c.lastActivityAt || c.createdAt;
    const updated = updatedRaw ? new Date(String(updatedRaw)) : null;
    const ageDays =
      updated && !Number.isNaN(updated.getTime())
        ? Math.floor((now.getTime() - updated.getTime()) / (24 * 60 * 60 * 1000))
        : 0;

    const enriched = {
      ...c,
      updatedAt: updated && !Number.isNaN(updated.getTime()) ? updated.toISOString() : undefined,
      ageDays,
    };

    if (waiting) awaitingResponse.push(enriched);
    if (ageDays >= staleDays && status !== "closed" && status !== "resolved") {
      staleThreads.push(enriched);
    }
  }

  return { awaitingResponse, staleThreads };
}

/** Count delayed maintenance (open longer than threshold). */
export function classifyMaintenanceDelays(
  maintenance: Array<{
    id: string;
    status?: string | null;
    priority?: string | null;
    createdAt?: Date | string | null;
    updatedAt?: Date | string | null;
    title?: string | null;
    propertyId?: string | null;
  }>,
  now: Date,
  delayDays: number,
): Array<Record<string, unknown>> {
  const closed = new Set(["resolved", "closed", "completed", "cancelled"]);
  const out: Array<Record<string, unknown>> = [];
  for (const m of maintenance) {
    if (closed.has(String(m.status || "").toLowerCase())) continue;
    const created = m.createdAt ? new Date(m.createdAt) : null;
    if (!created || Number.isNaN(created.getTime())) continue;
    const age = Math.floor((now.getTime() - created.getTime()) / (24 * 60 * 60 * 1000));
    if (age < delayDays) continue;
    out.push({
      id: m.id,
      title: m.title,
      status: m.status,
      priority: m.priority,
      propertyId: m.propertyId,
      ageDays: age,
      updatedAt: m.updatedAt ? iso(m.updatedAt) : iso(m.createdAt),
      href: `/maintenance`,
    });
  }
  return out;
}

/** Tenancy-linked open issues: match propertyId on open maintenance / cases. */
export function linkTenancyOpenIssues(
  tenants: Array<Record<string, unknown>>,
  openMaintenance: Array<Record<string, unknown>>,
  openComms: Array<Record<string, unknown>>,
): Array<Record<string, unknown>> {
  return tenants.map((t) => {
    const propertyId = String(t.propertyId || "");
    const maint = openMaintenance.filter((m) => String(m.propertyId || "") === propertyId);
    const comms = openComms.filter(
      (c) =>
        String(c.propertyId || "") === propertyId ||
        String(c.tenantId || "") === String(t.tenantId || ""),
    );
    return {
      ...t,
      openMaintenanceCount: maint.length,
      openCommsCount: comms.length,
      linkedIssueIds: [...maint.map((m) => m.id), ...comms.map((c) => c.id)].slice(0, 10),
    };
  });
}

/** Org-scoped event count helper for change digests. */
export async function countOrgEventsSince(
  organizationId: string,
  since: Date,
): Promise<number> {
  try {
    const { ivyEvents } = await import("@shared/ivySchema");
    const rows = await db
      .select({ c: sql<number>`count(*)::int` })
      .from(ivyEvents)
      .where(
        and(eq(ivyEvents.organizationId, organizationId), sql`${ivyEvents.occurredAt} >= ${since}`),
      );
    return Number(rows[0]?.c || 0);
  } catch {
    return 0;
  }
}
