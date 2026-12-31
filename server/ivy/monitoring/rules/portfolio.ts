import { and, eq, inArray } from "drizzle-orm";
import { db } from "../../../db";
import {
  blocks,
  comparisonReportItems,
  comparisonReports,
  inspections,
  maintenanceRequests,
  properties,
  tenantAssignments,
} from "@shared/schema";
import type { MonitorCandidate } from "../../monitorService";
import { asDate, daysBetween, finding, propertyLabel, startOfDay } from "../helpers";
import type { ScanContext } from "../types";

export async function scanPortfolio(ctx: ScanContext): Promise<MonitorCandidate[]> {
  const out: MonitorCandidate[] = [];
  const today = startOfDay(ctx.now);

  if (ctx.modules.tenancies) {
    const tenancies = await db
      .select()
      .from(tenantAssignments)
      .where(and(
        eq(tenantAssignments.organizationId, ctx.organizationId),
        eq(tenantAssignments.isActive, true),
      ));
    for (const row of tenancies) {
      const end = asDate(row.leaseEndDate);
      if (!end) continue;
      const days = daysBetween(today, startOfDay(end));
      if (days > 60) continue;
      const place = propertyLabel(ctx, row.propertyId);
      out.push(finding({
        recordType: "tenancy",
        recordId: row.id,
        alertKind: days < 0 ? "lease_expired" : "lease_expiring",
        module: "tenancies",
        severity: days < 0 ? "high" : days <= 30 ? "high" : "medium",
        title: days < 0 ? `Tenancy expired at ${place}` : `Tenancy ending at ${place}`,
        reason: days < 0
          ? `The tenancy at ${place} ended ${Math.abs(days)} days ago and is still active.`
          : `The tenancy at ${place} ends in ${days} days.`,
        recommendedAction: "Start renewal or confirm the move-out.",
        href: `/tenants/${row.tenantId}`,
        status: days < 0 ? "expired" : "expiring",
        relatedLabel: place,
        tenantId: row.tenantId,
        dueAt: end,
        propertyId: row.propertyId,
        blockId: ctx.propertyBlock.get(row.propertyId) ?? null,
        windowKey: days < 0 ? "overdue" : "upcoming",
        updatedAt: row.updatedAt,
      }));
    }
  }

  const inspectionRows = await db
    .select({
      id: inspections.id,
      propertyId: inspections.propertyId,
      blockId: inspections.blockId,
      status: inspections.status,
      scheduledDate: inspections.scheduledDate,
    })
    .from(inspections)
    .where(eq(inspections.organizationId, ctx.organizationId));

  const propertyRows = await db
    .select({ id: properties.id, name: properties.name, blockId: properties.blockId })
    .from(properties)
    .where(eq(properties.organizationId, ctx.organizationId));

  const overdueByBlock = new Map<string, number>();
  const pendingByBlock = new Map<string, number>();
  for (const row of inspectionRows) {
    const blockId = row.blockId || (row.propertyId ? ctx.propertyBlock.get(row.propertyId) : null);
    if (!blockId) continue;
    if (row.status === "scheduled" || row.status === "in_progress") {
      pendingByBlock.set(blockId, (pendingByBlock.get(blockId) || 0) + 1);
      const scheduled = asDate(row.scheduledDate);
      if (row.status === "scheduled" && scheduled && startOfDay(scheduled) < today) {
        overdueByBlock.set(blockId, (overdueByBlock.get(blockId) || 0) + 1);
      }
    }
  }

  const blockRows = await db
    .select()
    .from(blocks)
    .where(eq(blocks.organizationId, ctx.organizationId));
  for (const block of blockRows) {
    const overdue = overdueByBlock.get(block.id) || 0;
    const pending = pendingByBlock.get(block.id) || 0;
    if (overdue > 0) {
      out.push(finding({
        recordType: "block",
        recordId: block.id,
        alertKind: "overdue_inspections",
        module: "blocks",
        severity: "high",
        title: `Overdue inspections at ${block.name}`,
        reason: `${overdue} inspection${overdue === 1 ? "" : "s"} in this block are overdue.`,
        recommendedAction: "Open the block and complete or reschedule the inspections.",
        href: `/blocks/${block.id}`,
        status: "overdue",
        relatedLabel: block.name,
        blockId: block.id,
      }));
    } else if (pending > 0) {
      out.push(finding({
        recordType: "block",
        recordId: block.id,
        alertKind: "pending_inspections",
        module: "blocks",
        severity: "medium",
        title: `Pending inspections at ${block.name}`,
        reason: `${pending} inspection${pending === 1 ? "" : "s"} in this block are scheduled or in progress.`,
        recommendedAction: "Review the block inspection schedule.",
        href: `/blocks/${block.id}`,
        status: "pending",
        relatedLabel: block.name,
        blockId: block.id,
      }));
    }
  }

  const occupied = new Set(
    (await db
      .select({ propertyId: tenantAssignments.propertyId })
      .from(tenantAssignments)
      .where(and(
        eq(tenantAssignments.organizationId, ctx.organizationId),
        eq(tenantAssignments.isActive, true),
      ))).map((row) => row.propertyId),
  );

  const openMaintenance = await db
    .select({
      id: maintenanceRequests.id,
      propertyId: maintenanceRequests.propertyId,
      status: maintenanceRequests.status,
    })
    .from(maintenanceRequests)
    .where(eq(maintenanceRequests.organizationId, ctx.organizationId));

  for (const property of propertyRows) {
    const pending = inspectionRows.filter(
      (row) => row.propertyId === property.id && (row.status === "scheduled" || row.status === "in_progress"),
    );
    const vacant = !occupied.has(property.id);
    const openIssues = openMaintenance.filter(
      (row) => row.propertyId === property.id && (row.status === "open" || row.status === "in_progress"),
    );
    const overdueHere = pending.filter((row) => {
      const scheduled = asDate(row.scheduledDate);
      return row.status === "scheduled" && scheduled && startOfDay(scheduled) < today;
    });
    if (vacant && (openIssues.length > 0 || overdueHere.length > 0)) {
      out.push(finding({
        recordType: "property",
        recordId: `${property.id}:vacant_issues`,
        alertKind: "vacant_open_issues",
        module: property.blockId ? "blocks" : "properties",
        severity: "medium",
        title: `Vacant unit with open issues: ${property.name}`,
        reason: `${property.name} is vacant and still has open maintenance or overdue inspections.`,
        recommendedAction: "Clear the outstanding issues on this vacant unit.",
        href: `/properties/${property.id}`,
        status: "vacant",
        relatedLabel: property.name,
        propertyId: property.id,
        blockId: property.blockId,
      }));
    }
    if (pending.length === 0) continue;
    out.push(finding({
      recordType: "property",
      recordId: property.id,
      alertKind: "pending_inspections",
      module: "properties",
      severity: "medium",
      title: `${pending.length} pending inspection${pending.length === 1 ? "" : "s"} at ${property.name}`,
      reason: `${property.name} has inspections that are scheduled or in progress.`,
      recommendedAction: "Open the property inspections and complete the outstanding visits.",
      href: `/properties/${property.id}?tab=inspections`,
      status: occupied.has(property.id) ? "occupied" : "vacant",
      relatedLabel: property.name,
      propertyId: property.id,
      blockId: property.blockId,
    }));
  }

  return out;
}

export async function scanComparisons(ctx: ScanContext): Promise<MonitorCandidate[]> {
  const reports = await db
    .select()
    .from(comparisonReports)
    .where(eq(comparisonReports.organizationId, ctx.organizationId));
  const out: MonitorCandidate[] = [];
  const openIds = reports
    .filter((row) => row.status === "awaiting_signatures" || row.status === "under_review")
    .map((row) => row.id);

  for (const row of reports) {
    if (row.status !== "awaiting_signatures" && row.status !== "under_review") continue;
    const place = propertyLabel(ctx, row.propertyId);
    out.push(finding({
      recordType: "comparison",
      recordId: row.id,
      alertKind: row.status,
      module: "comparisons",
      severity: row.status === "awaiting_signatures" ? "high" : "medium",
      title: row.status === "awaiting_signatures"
        ? `Comparison awaiting signatures at ${place}`
        : `Comparison under review at ${place}`,
      reason: `The comparison report for ${place} is ${row.status.replace("_", " ")}.`,
      recommendedAction: row.status === "awaiting_signatures"
        ? "Chase the outstanding signatures."
        : "Finish the comparison review.",
      href: `/comparisons/${row.id}`,
      status: row.status,
      relatedLabel: place,
      propertyId: row.propertyId,
      blockId: ctx.propertyBlock.get(row.propertyId) ?? null,
      updatedAt: row.updatedAt,
    }));
  }

  if (openIds.length > 0) {
    const items = await db
      .select()
      .from(comparisonReportItems)
      .where(inArray(comparisonReportItems.comparisonReportId, openIds));
    const reportById = new Map(reports.map((row) => [row.id, row]));
    for (const item of items) {
      if (item.status !== "disputed") continue;
      const report = reportById.get(item.comparisonReportId);
      if (!report) continue;
      const place = propertyLabel(ctx, report.propertyId);
      out.push(finding({
        recordType: "comparison_item",
        recordId: item.id,
        alertKind: "disputed",
        module: "comparisons",
        severity: "high",
        title: `Disputed comparison item at ${place}`,
        reason: item.disputeReason || `A comparison item at ${place} is disputed.`,
        recommendedAction: "Review the disputed item and record the outcome.",
        href: `/comparisons/${report.id}`,
        status: "disputed",
        relatedLabel: place,
        propertyId: report.propertyId,
        blockId: ctx.propertyBlock.get(report.propertyId) ?? null,
      }));
    }
  }

  return out;
}
