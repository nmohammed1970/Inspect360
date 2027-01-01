import { and, eq, inArray } from "drizzle-orm";
import { db } from "../../../db";
import {
  inspectionEntries,
  inspections,
  inspectionTemplates,
  maintenanceJobFeedback,
  maintenanceRequests,
  workOrders,
} from "@shared/schema";
import type { MonitorCandidate } from "../../monitorService";
import { asDate, daysBetween, finding, propertyLabel, startOfDay } from "../helpers";
import type { ScanContext } from "../types";

const OPEN_MAINTENANCE = ["open", "in_progress"];
const OPEN_WORK_ORDERS = ["pending_acceptance", "assigned", "in_progress", "waiting_parts"];
const OPEN_INSPECTIONS = ["scheduled", "in_progress"];

export async function scanMaintenance(ctx: ScanContext): Promise<MonitorCandidate[]> {
  if (!ctx.modules.maintenance) return [];
  const rows = await db
    .select()
    .from(maintenanceRequests)
    .where(eq(maintenanceRequests.organizationId, ctx.organizationId));

  const out: MonitorCandidate[] = [];
  const recentByProperty = new Map<string, number>();
  const ninetyDaysAgo = new Date(ctx.now.getTime() - 90 * 24 * 60 * 60 * 1000);

  for (const row of rows) {
    const created = asDate(row.createdAt);
    if (row.propertyId && created && created >= ninetyDaysAgo) {
      recentByProperty.set(row.propertyId, (recentByProperty.get(row.propertyId) || 0) + 1);
    }
    const open = OPEN_MAINTENANCE.includes(String(row.status));
    const place = propertyLabel(ctx, row.propertyId);
    const hmoFinding = String(row.source || "") === "hmo_finding" && !!row.propertyId;
    const hmoCheckId =
      row.aiAnalysisJson && typeof row.aiAnalysisJson === "object"
        ? String((row.aiAnalysisJson as { checkId?: string }).checkId || "")
        : "";
    const href = hmoFinding
      ? `/properties/${row.propertyId}?tab=hmo&findingId=${row.id}${hmoCheckId ? `&checkId=${encodeURIComponent(hmoCheckId)}` : ""}`
      : `/maintenance?tab=requests&requestId=${row.id}`;
    const base = {
      recordType: "maintenance",
      recordId: row.id,
      module: "maintenance" as const,
      href,
      status: row.status,
      relatedLabel: place,
      propertyId: row.propertyId,
      blockId: row.blockId || (row.propertyId ? ctx.propertyBlock.get(row.propertyId) : null),
      assigneeUserId: row.assignedTo,
      updatedAt: row.updatedAt,
    };

    if (open && (row.priority === "urgent" || row.priority === "emergency")) {
      out.push(finding({
        ...base,
        alertKind: "urgent_safety",
        severity: "safety",
        title: row.title,
        reason: `Urgent maintenance is still ${String(row.status).replaceAll("_", " ")} at ${place}.`,
        recommendedAction: "Assign a contractor and attend the issue.",
      }));
    } else if (open && row.priority === "high") {
      out.push(finding({
        ...base,
        alertKind: "high_priority",
        severity: "high",
        title: row.title,
        reason: `High-priority maintenance is unresolved at ${place}.`,
        recommendedAction: "Review the request and confirm the next visit.",
      }));
    }

    if (open && !String(row.assignedTo || "").trim()) {
      out.push(finding({
        ...base,
        alertKind: "unassigned",
        severity: "medium",
        title: `Unassigned: ${row.title}`,
        reason: `No contractor is assigned at ${place}.`,
        recommendedAction: "Assign a team or contractor.",
      }));
    }

    const due = asDate(row.dueDate);
    if (open && due && due < ctx.now) {
      out.push(finding({
        ...base,
        alertKind: "overdue",
        severity: "high",
        title: `Overdue: ${row.title}`,
        reason: `The due date has passed at ${place}.`,
        recommendedAction: "Update the request or complete the work.",
        dueAt: due,
        windowKey: "overdue",
      }));
    }

    const updated = asDate(row.updatedAt) || created;
    if (open && updated && daysBetween(updated, ctx.now) >= ctx.staleDays) {
      out.push(finding({
        ...base,
        alertKind: "stale",
        severity: "medium",
        title: `No recent update: ${row.title}`,
        reason: `This request has had no update for ${daysBetween(updated, ctx.now)} days.`,
        recommendedAction: "Add a progress update or chase the assignee.",
        windowKey: "stale",
      }));
    }

    if (open && created && daysBetween(created, ctx.now) >= 7) {
      out.push(finding({
        ...base,
        alertKind: "maintenance_delay",
        severity: "high",
        title: `Open ${daysBetween(created, ctx.now)} days: ${row.title}`,
        reason: `The request at ${place} has been open longer than 7 days.`,
        recommendedAction: "Chase completion or record why it is waiting.",
        windowKey: "stale",
      }));
    }

    if (row.verificationStatus === "awaiting_verification") {
      out.push(finding({
        ...base,
        alertKind: "awaiting_verification",
        severity: "medium",
        title: `Awaiting verification: ${row.title}`,
        reason: "Completed HMO maintenance is waiting for verification.",
        recommendedAction: "Verify or reject the completed work.",
      }));
    }

    if (row.status === "completed") {
      out.push(finding({
        ...base,
        alertKind: "awaiting_confirmation",
        severity: "low",
        title: `Confirm completion: ${row.title}`,
        reason: `Maintenance at ${place} is completed and not yet closed.`,
        recommendedAction: "Confirm the work and close the request.",
      }));
    }
  }

  for (const [propertyId, count] of recentByProperty) {
    if (count < 3) continue;
    out.push(finding({
      recordType: "property",
      recordId: propertyId,
      alertKind: "repeated_maintenance",
      module: "maintenance",
      severity: "medium",
      title: `Repeated maintenance at ${propertyLabel(ctx, propertyId)}`,
      reason: `${count} maintenance requests were raised for this property in the last 90 days.`,
      recommendedAction: "Review the recurring issue and decide whether a larger repair is needed.",
      href: `/properties/${propertyId}?tab=maintenance`,
      relatedLabel: propertyLabel(ctx, propertyId),
      propertyId,
      blockId: ctx.propertyBlock.get(propertyId) ?? null,
      status: "repeated",
    }));
  }

  return out;
}

export async function scanWorkOrders(ctx: ScanContext): Promise<MonitorCandidate[]> {
  if (!ctx.modules.maintenance) return [];
  const rows = await db
    .select({
      order: workOrders,
      request: maintenanceRequests,
    })
    .from(workOrders)
    .innerJoin(maintenanceRequests, eq(workOrders.maintenanceRequestId, maintenanceRequests.id))
    .where(eq(workOrders.organizationId, ctx.organizationId));

  const out: MonitorCandidate[] = [];
  for (const { order, request } of rows) {
    const place = propertyLabel(ctx, request.propertyId);
    const href = `/maintenance/work-orders/${order.id}`;
    const base = {
      recordType: "work_order",
      recordId: order.id,
      module: "work_orders" as const,
      href,
      status: order.status,
      relatedLabel: place,
      propertyId: request.propertyId,
      blockId: request.blockId || (request.propertyId ? ctx.propertyBlock.get(request.propertyId) : null),
      assigneeUserId: order.assignedToId,
      updatedAt: order.updatedAt,
      dueAt: order.slaDue,
    };
    const open = OPEN_WORK_ORDERS.includes(String(order.status));
    const title = request.title || "Work order";

    if (order.status === "pending_acceptance") {
      out.push(finding({
        ...base,
        alertKind: "pending_acceptance",
        severity: "high",
        title: `Awaiting acceptance: ${title}`,
        reason: `The work order at ${place} has not been accepted.`,
        recommendedAction: "Chase the assigned team to accept or reject the job.",
      }));
    }
    if (open && !order.teamId && !order.contractorId && !order.assignedToId) {
      out.push(finding({
        ...base,
        alertKind: "unassigned",
        severity: "medium",
        title: `Unassigned work order: ${title}`,
        reason: `No team or contractor is assigned at ${place}.`,
        recommendedAction: "Assign a team or contractor.",
      }));
    }
    if (order.status === "waiting_parts") {
      out.push(finding({
        ...base,
        alertKind: "waiting_parts",
        severity: "medium",
        title: `Waiting for parts: ${title}`,
        reason: `The job at ${place} is blocked on parts.`,
        recommendedAction: "Confirm the parts order and expected arrival.",
      }));
    }
    if (open && order.authorisationStatus === "quote_required") {
      out.push(finding({
        ...base,
        alertKind: "quote_required",
        severity: "medium",
        title: `Quote required: ${title}`,
        reason: `The work order at ${place} cannot proceed until a quote is authorised.`,
        recommendedAction: "Request or approve the quote.",
      }));
    }
    const sla = asDate(order.slaDue);
    if (open && sla) {
      const days = daysBetween(startOfDay(ctx.now), startOfDay(sla));
      if (sla < ctx.now) {
        out.push(finding({
          ...base,
          alertKind: "sla_overdue",
          severity: "high",
          title: `SLA overdue: ${title}`,
          reason: `The work order at ${place} is past its SLA date.`,
          recommendedAction: "Chase the contractor and update the completion date.",
          windowKey: "overdue",
        }));
      } else if (days <= 3) {
        out.push(finding({
          ...base,
          alertKind: "sla_due_soon",
          severity: days <= 0 ? "high" : "medium",
          title: `SLA due soon: ${title}`,
          reason: `The work order at ${place} is due within ${Math.max(days, 0)} days.`,
          recommendedAction: "Confirm the visit is booked.",
          windowKey: "due_soon",
        }));
      }
    }
    const updated = asDate(order.updatedAt);
    if (open && updated && daysBetween(updated, ctx.now) >= ctx.staleDays) {
      out.push(finding({
        ...base,
        alertKind: "stale",
        severity: "medium",
        title: `No progress update: ${title}`,
        reason: `The work order at ${place} has had no update for ${daysBetween(updated, ctx.now)} days.`,
        recommendedAction: "Ask the assignee for a progress update.",
        windowKey: "stale",
      }));
    }
    if (order.status === "completed" && !order.customerSignedAt) {
      out.push(finding({
        ...base,
        alertKind: "awaiting_confirmation",
        severity: "low",
        title: `Confirm completion: ${title}`,
        reason: `The work order at ${place} is completed and waiting for confirmation.`,
        recommendedAction: "Confirm completion with the customer.",
      }));
    }
  }

  const feedback = await db
    .select()
    .from(maintenanceJobFeedback)
    .where(eq(maintenanceJobFeedback.organizationId, ctx.organizationId));
  for (const row of feedback) {
    if (row.rating != null) continue;
    out.push(finding({
      recordType: "maintenance_feedback",
      recordId: row.id,
      alertKind: "awaiting_rating",
      module: "maintenance",
      severity: "low",
      title: "Maintenance feedback awaiting response",
      reason: "A completed job has no tenant rating yet.",
      recommendedAction: "Follow up for job feedback.",
      href: `/maintenance/feedback?feedbackId=${row.id}`,
      status: "awaiting_response",
      updatedAt: row.createdAt,
    }));
  }

  return out;
}

export async function scanInspections(ctx: ScanContext): Promise<MonitorCandidate[]> {
  const rows = await db
    .select()
    .from(inspections)
    .where(eq(inspections.organizationId, ctx.organizationId));
  const today = startOfDay(ctx.now);
  const out: MonitorCandidate[] = [];

  for (const row of rows) {
    const place = propertyLabel(ctx, row.propertyId);
    const href = `/inspections/${row.id}/capture`;
    const scheduled = asDate(row.scheduledDate);
    const base = {
      recordType: "inspection",
      recordId: row.id,
      module: "inspections" as const,
      href,
      status: row.status,
      relatedLabel: place,
      propertyId: row.propertyId,
      blockId: row.blockId || (row.propertyId ? ctx.propertyBlock.get(row.propertyId) : null),
      assigneeUserId: row.inspectorId,
      dueAt: scheduled,
      updatedAt: row.completedDate || row.startedAt || row.scheduledDate,
    };
    const open = OPEN_INSPECTIONS.includes(String(row.status));

    if (open && scheduled && startOfDay(scheduled) < today) {
      out.push(finding({
        ...base,
        alertKind: "missed_inspection",
        severity: "high",
        title: `Overdue inspection at ${place}`,
        reason: `The inspection scheduled for ${scheduled.toISOString().slice(0, 10)} is still ${String(row.status).replaceAll("_", " ")}.`,
        recommendedAction: "Complete the inspection or reschedule it.",
        windowKey: "overdue",
      }));
    } else if (open && scheduled && startOfDay(scheduled).getTime() === today.getTime()) {
      out.push(finding({
        ...base,
        alertKind: "due_today",
        severity: "high",
        title: `Inspection today at ${place}`,
        reason: "This inspection is scheduled for today.",
        recommendedAction: "Start or complete the inspection.",
        windowKey: "due_today",
      }));
    } else if (open && scheduled) {
      const days = daysBetween(today, startOfDay(scheduled));
      if (days > 0 && days <= 7) {
        out.push(finding({
          ...base,
          alertKind: "upcoming",
          severity: "medium",
          title: `Upcoming inspection at ${place}`,
          reason: `The inspection is scheduled in ${days} day${days === 1 ? "" : "s"}.`,
          recommendedAction: "Confirm the inspector and access arrangements.",
          windowKey: "upcoming",
        }));
      }
    }

    if (open && !row.inspectorId) {
      out.push(finding({
        ...base,
        alertKind: "unassigned",
        severity: "medium",
        title: `Unassigned inspection at ${place}`,
        reason: "No inspector is assigned.",
        recommendedAction: "Assign an inspector.",
      }));
    }
    if (row.status === "in_progress") {
      out.push(finding({
        ...base,
        alertKind: "incomplete_report",
        severity: "medium",
        title: `Inspection in progress at ${place}`,
        reason: "The inspection report is not complete.",
        recommendedAction: "Finish capture and submit the report.",
        href: `/inspections/${row.id}/capture`,
      }));
    }
    if (row.status === "completed") {
      out.push(finding({
        ...base,
        alertKind: "awaiting_review",
        severity: "medium",
        title: `Inspection awaiting review at ${place}`,
        reason: "The inspection is completed and has not been reviewed.",
        recommendedAction: "Review the inspection report.",
        href: `/inspections/${row.id}/review`,
      }));
    }
    if (row.aiAnalysisStatus === "failed") {
      out.push(finding({
        ...base,
        alertKind: "ai_failed",
        severity: "medium",
        title: `Inspection analysis failed at ${place}`,
        reason: row.aiAnalysisError || "AI analysis failed for this inspection.",
        recommendedAction: "Retry analysis or review the photos manually.",
      }));
    }
    const deadline = asDate(row.tenantApprovalDeadline);
    if (row.tenantApprovalStatus === "pending" && deadline && deadline < ctx.now) {
      out.push(finding({
        ...base,
        alertKind: "signoff_overdue",
        severity: "high",
        title: `Tenant sign-off overdue at ${place}`,
        reason: "The tenant has not signed the inspection by the deadline.",
        recommendedAction: "Chase the tenant for sign-off.",
        windowKey: "overdue",
      }));
    }
    if (row.status === "scheduled" && scheduled && startOfDay(scheduled) < today) {
      out.push(finding({
        ...base,
        alertKind: "needs_reschedule",
        severity: "medium",
        title: `Inspection needs reschedule at ${place}`,
        reason: "The inspection date has passed and the visit has not started.",
        recommendedAction: "Reschedule the inspection or start it now.",
        windowKey: "overdue",
      }));
    }
  }

  const completedIds = rows
    .filter((row) => row.status === "completed" || row.status === "reviewed")
    .map((row) => row.id);
  if (completedIds.length > 0) {
    const entries = await db
      .select({
        inspectionId: inspectionEntries.inspectionId,
        maintenanceFlag: inspectionEntries.maintenanceFlag,
      })
      .from(inspectionEntries)
      .where(inArray(inspectionEntries.inspectionId, completedIds));
    const flagged = new Set(
      entries.filter((row) => row.maintenanceFlag).map((row) => row.inspectionId),
    );
    for (const row of rows) {
      if (!flagged.has(row.id)) continue;
      const place = propertyLabel(ctx, row.propertyId);
      out.push(finding({
        recordType: "inspection",
        recordId: row.id,
        alertKind: "poor_findings",
        module: "inspections",
        severity: "high",
        title: `Poor inspection findings at ${place}`,
        reason: "This inspection recorded items flagged for maintenance follow-up.",
        recommendedAction: "Review the flagged items and raise or confirm maintenance.",
        href: `/inspections/${row.id}/review`,
        status: row.status,
        relatedLabel: place,
        propertyId: row.propertyId,
        blockId: row.blockId || (row.propertyId ? ctx.propertyBlock.get(row.propertyId) : null),
        assigneeUserId: row.inspectorId,
      }));
    }
  }

  const templates = await db
    .select()
    .from(inspectionTemplates)
    .where(eq(inspectionTemplates.organizationId, ctx.organizationId));
  const templateById = new Map(templates.map((row) => [row.id, row]));
  for (const row of rows) {
    if (row.status !== "scheduled" && row.status !== "in_progress") continue;
    if (!row.templateId) continue;
    const template = templateById.get(row.templateId);
    if (template && template.isActive !== false) continue;
    const place = propertyLabel(ctx, row.propertyId);
    out.push(finding({
      recordType: "inspection",
      recordId: row.id,
      alertKind: "missing_template",
      module: "inspections",
      severity: "high",
      title: `Inspection template missing at ${place}`,
      reason: "A scheduled inspection refers to a template that is missing or inactive.",
      recommendedAction: "Assign an active inspection template.",
      href: `/inspections/${row.id}/capture`,
      status: row.status,
      relatedLabel: place,
      propertyId: row.propertyId,
      blockId: row.blockId || (row.propertyId ? ctx.propertyBlock.get(row.propertyId) : null),
      assigneeUserId: row.inspectorId,
    }));
  }

  if (ctx.modules.hmo) {
    const hmoTemplateIds = new Set(templates.filter((row) => row.isHmoTemplate).map((row) => row.id));
    for (const row of rows) {
      if (!row.templateId || !hmoTemplateIds.has(row.templateId)) continue;
      if (row.status !== "scheduled" && row.status !== "in_progress") continue;
      const scheduled = asDate(row.scheduledDate);
      if (!scheduled || startOfDay(scheduled) >= today) continue;
      const place = propertyLabel(ctx, row.propertyId);
      out.push(finding({
        recordType: "inspection",
        recordId: row.id,
        alertKind: "hmo_inspection_overdue",
        module: "hmo",
        severity: "high",
        title: `Overdue HMO inspection at ${place}`,
        reason: "An HMO inspection is past its scheduled date.",
        recommendedAction: "Complete or reschedule the HMO inspection.",
        href: `/inspections/${row.id}/capture`,
        status: row.status,
        relatedLabel: place,
        propertyId: row.propertyId,
        blockId: row.blockId || (row.propertyId ? ctx.propertyBlock.get(row.propertyId) : null),
        assigneeUserId: row.inspectorId,
        dueAt: scheduled,
        windowKey: "overdue",
      }));
    }
  }

  return out;
}
