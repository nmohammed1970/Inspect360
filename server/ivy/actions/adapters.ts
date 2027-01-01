import { z } from "zod";
import { storage } from "../../storage";
import { createOperationalCase } from "../workflowService";
import { generateBriefing } from "../briefingService";
import { runMonitorScan } from "../monitorService";
import { getPropertyPulse, buildHandover } from "../pulseService";
import { buildIvyReport } from "../reportsService";
import { loadIvyOrgContext } from "../contextLoader";
import {
  ActionDeniedError,
  requireBlockInOrg,
  requireComplianceInOrg,
  requireInspectionInOrg,
  requireMaintenanceInOrg,
  requirePropertyInOrg,
  requireUserInOrg,
  requireWorkOrderInOrg,
} from "./orgGuard";
import type { ActionDefinition } from "./types";
import { and, asc, eq, inArray, lt } from "drizzle-orm";
import { db } from "../../db";
import { rentPeriods } from "@shared/schema";
import { ivyRentReminderSuppressions } from "@shared/ivySchema";

/** Unpaid rent that is past its due date, oldest first. */
async function overdueRentPeriods(organizationId: string, where: { propertyId?: string; rentPeriodId?: string }) {
  if (!where.propertyId && !where.rentPeriodId) {
    throw new ActionDeniedError("Say which property the rent is for", 400);
  }
  return db
    .select()
    .from(rentPeriods)
    .where(
      and(
        eq(rentPeriods.organizationId, organizationId),
        inArray(rentPeriods.status, ["due", "partial"]),
        lt(rentPeriods.dueDate, new Date()),
        where.rentPeriodId ? eq(rentPeriods.id, where.rentPeriodId) : eq(rentPeriods.propertyId, where.propertyId!),
      ),
    )
    .orderBy(asc(rentPeriods.dueDate));
}

/** Rent in dispute or under a payment arrangement is not chased. */
async function rentReminderPaused(organizationId: string, rentPeriodId: string) {
  const rows = await db
    .select({ activeUntil: ivyRentReminderSuppressions.activeUntil })
    .from(ivyRentReminderSuppressions)
    .where(
      and(
        eq(ivyRentReminderSuppressions.organizationId, organizationId),
        eq(ivyRentReminderSuppressions.rentPeriodId, rentPeriodId),
      ),
    );
  return rows.some((row) => !row.activeUntil || row.activeUntil > new Date());
}
import { BillingError } from "../../billing/billingErrors";
import { validateInspectionAssignee } from "../../inspectionAssignee";
import { withTemplateAiMeta } from "@shared/inspectionNoteSections";
import { buildCompletionChecklistSnapshot } from "@shared/completionChecklist";
import {
  inspectionDateKey,
  pickInspectorForInspection,
} from "../inspectionActHelpers";
import {
  IVY_CARRY_OUT_INSPECTION_REPLY,
  isInspectionCarryOutStatus,
} from "@shared/ivyInspectionCarryOut";

const SAFE_MAINT_STATUSES = ["open", "in_progress", "completed", "closed"] as const;

/** A job can't be closed while materials taken for it are unaccounted for. */
async function requireMaterialsReconciled(workOrder: { id: string; organizationId: string }) {
  const { completionBlock } = await import("../../stock/jobs");
  const block = await completionBlock(workOrder);
  if (block) throw new ActionDeniedError(block.message, 409);
}

type UnitRules = typeof import("../../billing/managedUnitService");

/** Applies the unit limit and archived-building rules, with their reason as the reply. */
async function withinUnits(check: (units: UnitRules) => Promise<void>) {
  const units = await import("../../billing/managedUnitService");
  try {
    await check(units);
  } catch (error) {
    throw error instanceof BillingError ? new ActionDeniedError(error.message, error.status) : error;
  }
}

export const actionDefinitions: ActionDefinition[] = [
  // ── Pilot / core ──────────────────────────────────────────────
  {
    type: "assign_maintenance",
    label: "Assign maintenance",
    description: "Assign a maintenance request to a user",
    risk: "low",
    paramsSchema: z.object({
      maintenanceId: z.string().min(1),
      assigneeUserId: z.string().min(1),
      status: z.enum(["open", "in_progress"]).optional(),
    }),
    buildPreview: (p) => ({
      title: "Assign maintenance request",
      affected: [
        {
          type: "maintenance",
          id: String(p.maintenanceId),
          label: `Maintenance ${p.maintenanceId}`,
          href: `/maintenance/${p.maintenanceId}`,
        },
      ],
      rationale: `Assign to user ${p.assigneeUserId}`,
    }),
    execute: async (ctx) => {
      const { maintenanceId, assigneeUserId, status } = ctx.params as {
        maintenanceId: string;
        assigneeUserId: string;
        status?: string;
      };
      const mr = await requireMaintenanceInOrg(maintenanceId, ctx.organizationId);
      await requireUserInOrg(assigneeUserId, ctx.organizationId);
      const updated = await storage.updateMaintenanceStatus(
        mr.id,
        status || (mr.status === "open" ? "in_progress" : mr.status) || "in_progress",
        assigneeUserId,
      );
      return {
        ok: true,
        message: `Assigned maintenance to ${assigneeUserId}`,
        domainRefs: [{ type: "maintenance", id: updated.id, href: `/maintenance/${updated.id}` }],
        data: { assignedTo: updated.assignedTo, status: updated.status },
      };
    },
  },
  {
    type: "update_maintenance_status",
    label: "Update maintenance status",
    description: "Update maintenance status (non-safety)",
    risk: "low",
    paramsSchema: z.object({
      maintenanceId: z.string().min(1),
      status: z.enum(SAFE_MAINT_STATUSES),
      assignedTo: z.string().optional(),
    }),
    buildPreview: (p) => ({
      title: `Mark maintenance ${p.status}`,
      affected: [
        {
          type: "maintenance",
          id: String(p.maintenanceId),
          label: `Maintenance ${p.maintenanceId}`,
          href: `/maintenance/${p.maintenanceId}`,
        },
      ],
      rationale: `Set status to ${p.status}`,
    }),
    execute: async (ctx) => {
      const { maintenanceId, status, assignedTo } = ctx.params as {
        maintenanceId: string;
        status: string;
        assignedTo?: string;
      };
      const mr = await requireMaintenanceInOrg(maintenanceId, ctx.organizationId);
      if (["safety_close", "emergency_closed"].includes(status)) {
        throw new ActionDeniedError("Safety closures require Decision Centre", 403);
      }
      if (assignedTo) await requireUserInOrg(assignedTo, ctx.organizationId);
      const updated = await storage.updateMaintenanceStatus(mr.id, status, assignedTo);
      return {
        ok: true,
        message: `Status updated to ${status}`,
        domainRefs: [{ type: "maintenance", id: updated.id, href: `/maintenance/${updated.id}` }],
        data: { status: updated.status },
      };
    },
  },
  {
    type: "create_operational_case_from_entity",
    label: "Create operational case",
    description: "Link an entity into LiveFlow as an operational case",
    risk: "low",
    paramsSchema: z.object({
      caseType: z.enum(["maintenance", "inspection", "compliance", "communications", "work_order"]),
      title: z.string().min(1).max(500),
      summary: z.string().max(2000).optional(),
      severity: z.enum(["low", "medium", "high", "urgent"]).optional(),
      propertyId: z.string().optional(),
      linkedMaintenanceId: z.string().optional(),
      linkedInspectionId: z.string().optional(),
      linkedComplianceId: z.string().optional(),
      linkedWorkOrderId: z.string().optional(),
      linkedCommunicationCaseId: z.string().optional(),
    }),
    buildPreview: (p) => ({
      title: String(p.title || "Create operational case"),
      affected: [
        p.linkedMaintenanceId
          ? {
              type: "maintenance",
              id: String(p.linkedMaintenanceId),
              label: "Maintenance",
              href: `/maintenance/${p.linkedMaintenanceId}`,
            }
          : null,
        p.linkedInspectionId
          ? {
              type: "inspection",
              id: String(p.linkedInspectionId),
              label: "Inspection",
              href: `/inspections/${p.linkedInspectionId}/capture`,
            }
          : null,
        p.linkedCommunicationCaseId
          ? {
              type: "communications",
              id: String(p.linkedCommunicationCaseId),
              label: "Inbox case",
              href: `/communications/${p.linkedCommunicationCaseId}`,
            }
          : null,
      ].filter(Boolean) as Array<{ type: string; id: string; label: string; href?: string }>,
      rationale: "Open a LiveFlow operational case linked to the selected entity",
    }),
    execute: async (ctx) => {
      const p = ctx.params as Record<string, string | undefined>;
      if (p.linkedMaintenanceId) {
        await requireMaintenanceInOrg(p.linkedMaintenanceId, ctx.organizationId);
      }
      if (p.linkedInspectionId) {
        await requireInspectionInOrg(p.linkedInspectionId, ctx.organizationId);
      }
      if (p.linkedComplianceId) {
        await requireComplianceInOrg(p.linkedComplianceId, ctx.organizationId);
      }
      if (p.linkedWorkOrderId) {
        await requireWorkOrderInOrg(p.linkedWorkOrderId, ctx.organizationId);
      }
      if (p.propertyId) {
        await requirePropertyInOrg(p.propertyId, ctx.organizationId);
      }
      const row = await createOperationalCase({
        organizationId: ctx.organizationId,
        userId: ctx.userId,
        caseType: String(p.caseType || "maintenance"),
        title: String(p.title),
        summary: p.summary,
        severity: p.severity,
        propertyId: p.propertyId,
        linkedMaintenanceId: p.linkedMaintenanceId,
        linkedInspectionId: p.linkedInspectionId,
        linkedComplianceId: p.linkedComplianceId,
        linkedWorkOrderId: p.linkedWorkOrderId,
        linkedCommunicationCaseId: p.linkedCommunicationCaseId,
      });
      return {
        ok: true,
        message: "Operational case created",
        domainRefs: [{ type: "operational_case", id: row.id, href: "/ivy" }],
        data: { caseId: row.id },
      };
    },
  },
  {
    type: "generate_briefing",
    label: "Generate briefing",
    description: "Refresh the organisation morning briefing",
    risk: "low",
    paramsSchema: z.object({}).default({}),
    buildPreview: () => ({
      title: "Generate briefing",
      affected: [],
      rationale: "Rebuild the latest org briefing from live data",
    }),
    execute: async (ctx) => {
      const briefing = await generateBriefing({ organizationId: ctx.organizationId, openai: null });
      return {
        ok: true,
        message: "Briefing generated",
        domainRefs: [{ type: "briefing", id: briefing.id }],
        data: { briefingId: briefing.id },
      };
    },
  },
  {
    type: "run_monitor_scan",
    label: "Run monitor scan",
    description: "Scan portfolio for exceptions",
    risk: "low",
    paramsSchema: z.object({}).default({}),
    buildPreview: () => ({
      title: "Run monitor scan",
      affected: [],
      rationale: "Deterministic exception scan across inspections, maintenance, compliance",
    }),
    execute: async (ctx) => {
      const result = await runMonitorScan(ctx.organizationId, ctx.userId);
      return {
        ok: true,
        message: `Monitor found ${result.alerts.length} alerts`,
        data: { alertCount: result.alerts.length },
      };
    },
  },

  // ── Fetch / summarise (read-only Act) ─────────────────────────
  {
    type: "summarise_open_maintenance",
    label: "Summarise open maintenance",
    description: "List open/urgent maintenance (fetch only)",
    risk: "low",
    paramsSchema: z.object({}).default({}),
    execute: async (ctx) => {
      const context = await loadIvyOrgContext(ctx.organizationId);
      const items = [...context.urgentMaintenanceList, ...context.unassignedMaintenanceList].slice(0, 50);
      return {
        ok: true,
        message: `${items.length} maintenance items`,
        domainRefs: items.map((m) => ({
          type: "maintenance",
          id: String(m.id),
          href: String(m.href || `/maintenance/${m.id}`),
        })),
        data: { items },
      };
    },
  },
  {
    type: "summarise_overdue_inspections",
    label: "Summarise overdue inspections",
    description: "List overdue inspections (fetch only)",
    risk: "low",
    paramsSchema: z.object({}).default({}),
    execute: async (ctx) => {
      const context = await loadIvyOrgContext(ctx.organizationId);
      return {
        ok: true,
        message: `${context.overdueInspectionsList.length} overdue inspections`,
        domainRefs: context.overdueInspectionsList.map((i) => ({
          type: "inspection",
          id: String(i.id),
          href: String(i.href || `/inspections/${i.id}/capture`),
        })),
        data: { items: context.overdueInspectionsList },
      };
    },
  },
  {
    type: "list_expiring_compliance",
    label: "List expiring compliance",
    description: "List expired/expiring compliance docs",
    risk: "low",
    paramsSchema: z.object({}).default({}),
    execute: async (ctx) => {
      const context = await loadIvyOrgContext(ctx.organizationId);
      const items = [...context.expiredComplianceList, ...context.expiringComplianceList];
      return {
        ok: true,
        message: `${items.length} compliance items`,
        domainRefs: items.map((d) => ({
          type: "compliance",
          id: String(d.id),
          href: String(d.href || "/compliance"),
        })),
        data: { items },
      };
    },
  },
  {
    type: "prepare_reminder_preview",
    label: "Prepare reminder preview",
    description: "Portfolio exception preview (fetch only)",
    risk: "low",
    paramsSchema: z.object({ instruction: z.string().optional() }).default({}),
    execute: async (ctx) => {
      const context = await loadIvyOrgContext(ctx.organizationId);
      return {
        ok: true,
        message: "Portfolio exception preview ready",
        data: { summary: context.summary, sources: context.sources.slice(0, 20) },
      };
    },
  },
  {
    type: "fetch_property_pulse",
    label: "Fetch property pulse",
    description: "Load property pulse snapshot",
    risk: "low",
    paramsSchema: z.object({ propertyId: z.string().min(1) }),
    execute: async (ctx) => {
      const { propertyId } = ctx.params as { propertyId: string };
      await requirePropertyInOrg(propertyId, ctx.organizationId);
      const pulse = await getPropertyPulse(ctx.organizationId, propertyId);
      return {
        ok: true,
        message: "Property pulse loaded",
        domainRefs: [{ type: "property", id: propertyId, href: `/properties/${propertyId}` }],
        data: pulse as any,
      };
    },
  },
  {
    type: "export_property_handover",
    label: "Export property handover",
    description: "Build handover pack for a property",
    risk: "low",
    paramsSchema: z.object({ propertyId: z.string().min(1) }),
    execute: async (ctx) => {
      const { propertyId } = ctx.params as { propertyId: string };
      await requirePropertyInOrg(propertyId, ctx.organizationId);
      const handover = await buildHandover(ctx.organizationId, propertyId);
      return {
        ok: true,
        message: "Handover pack built",
        domainRefs: [{ type: "property", id: propertyId, href: `/properties/${propertyId}` }],
        data: handover as any,
      };
    },
  },
  {
    type: "generate_ivy_report",
    label: "Generate IVY report",
    description: "Build allowed IVY operational report",
    risk: "low",
    paramsSchema: z.object({
      days: z.number().int().positive().max(365).optional(),
    }),
    execute: async (ctx) => {
      const days = Number((ctx.params as { days?: number }).days) || 30;
      const to = new Date();
      const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
      const report = await buildIvyReport({
        organizationId: ctx.organizationId,
        from,
        to,
        userId: ctx.userId,
      });
      return { ok: true, message: "Report generated", data: report as any };
    },
  },

  // ── Maintenance + WO (C1) ─────────────────────────────────────
  {
    type: "create_work_order_from_maintenance",
    label: "Create work order",
    description: "Create a work order from a maintenance request",
    risk: "low",
    paramsSchema: z.object({
      maintenanceId: z.string().min(1),
      assignedToId: z.string().optional(),
      contractorId: z.string().optional(),
      teamId: z.string().optional(),
    }),
    buildPreview: (p) => ({
      title: "Create work order from maintenance",
      affected: [
        {
          type: "maintenance",
          id: String(p.maintenanceId),
          label: `Maintenance ${p.maintenanceId}`,
          href: `/maintenance/${p.maintenanceId}`,
        },
      ],
      rationale: "Create WO linked to the maintenance request",
    }),
    execute: async (ctx) => {
      const p = ctx.params as {
        maintenanceId: string;
        assignedToId?: string;
        contractorId?: string;
        teamId?: string;
      };
      const mr = await requireMaintenanceInOrg(p.maintenanceId, ctx.organizationId);
      if (p.assignedToId) await requireUserInOrg(p.assignedToId, ctx.organizationId);
      let teamId = p.teamId || null;
      if (!teamId && mr.category) {
        const mapped = await storage.getTeamByCategory(ctx.organizationId, mr.category);
        teamId = mapped?.id || null;
      }
      if (!teamId) {
        throw new ActionDeniedError("A maintenance team is required to create a work order", 400);
      }
      const team = await storage.getTeam(teamId);
      if (!team || team.organizationId !== ctx.organizationId) {
        throw new ActionDeniedError("Team not found or access denied", 403);
      }
      const wo = await storage.createWorkOrder({
        organizationId: ctx.organizationId,
        maintenanceRequestId: mr.id,
        assignedToId: p.assignedToId || null,
        contractorId: p.contractorId || null,
        teamId,
        status: p.assignedToId ? "assigned" : "pending_acceptance",
        createdBy: ctx.userId,
        authorisationStatus: "quote_required",
      } as any);
      if (!p.assignedToId) {
        try {
          const { offerWorkOrderToNextMember } = await import("../../maintenance/assignmentOfferService");
          await offerWorkOrderToNextMember({
            organizationId: ctx.organizationId,
            workOrderId: wo.id,
            category: mr.category,
          });
        } catch (offerError) {
          console.error("[ivy] work order offer failed:", offerError);
        }
      }
      return {
        ok: true,
        message: "Work order created",
        domainRefs: [
          { type: "work_order", id: wo.id, href: `/maintenance/work-orders/${wo.id}` },
          { type: "maintenance", id: mr.id, href: `/maintenance/${mr.id}` },
        ],
        data: { workOrderId: wo.id },
      };
    },
  },
  {
    type: "update_work_order_schedule",
    label: "Schedule work order",
    description: "Set scheduledAt / arrivedAt on a work order",
    risk: "low",
    paramsSchema: z.object({
      workOrderId: z.string().min(1),
      scheduledAt: z.string().datetime().optional(),
      arrivedAt: z.string().datetime().optional(),
      status: z.string().optional(),
    }),
    execute: async (ctx) => {
      const p = ctx.params as {
        workOrderId: string;
        scheduledAt?: string;
        arrivedAt?: string;
        status?: string;
      };
      const wo = await requireWorkOrderInOrg(p.workOrderId, ctx.organizationId);
      const updates: Record<string, unknown> = {};
      if (p.scheduledAt) updates.scheduledAt = new Date(p.scheduledAt);
      if (p.arrivedAt) updates.arrivedAt = new Date(p.arrivedAt);
      if (p.status) updates.status = p.status;
      if (p.status === "completed") await requireMaterialsReconciled(wo);
      const updated = await storage.updateWorkOrder(wo.id, updates as any);
      return {
        ok: true,
        message: "Work order schedule updated",
        domainRefs: [{ type: "work_order", id: updated.id, href: `/maintenance/work-orders/${updated.id}` }],
        data: { scheduledAt: updated.scheduledAt, arrivedAt: updated.arrivedAt, status: updated.status },
      };
    },
  },
  {
    type: "update_work_order_status",
    label: "Update work order status",
    description: "Update work order status",
    risk: "low",
    paramsSchema: z.object({
      workOrderId: z.string().min(1),
      status: z.string().min(1),
    }),
    execute: async (ctx) => {
      const p = ctx.params as { workOrderId: string; status: string };
      const wo = await requireWorkOrderInOrg(p.workOrderId, ctx.organizationId);
      if (p.status === "completed") await requireMaterialsReconciled(wo);
      const updated = await storage.updateWorkOrderStatus(wo.id, p.status);
      return {
        ok: true,
        message: `Work order status → ${p.status}`,
        domainRefs: [{ type: "work_order", id: updated.id, href: `/maintenance/work-orders/${updated.id}` }],
      };
    },
  },

  // ── Inspections (C2) ──────────────────────────────────────────
  {
    type: "assign_inspection",
    label: "Assign inspection",
    description: "Assign an inspection to a user",
    risk: "low",
    paramsSchema: z.object({
      inspectionId: z.string().min(1),
      assigneeUserId: z.string().min(1),
    }),
    execute: async (ctx) => {
      const p = ctx.params as { inspectionId: string; assigneeUserId: string };
      const inspection = await requireInspectionInOrg(p.inspectionId, ctx.organizationId);
      const validated = await validateInspectionAssignee({
        assigneeId: p.assigneeUserId,
        organizationId: ctx.organizationId,
        propertyId: inspection.propertyId,
        blockId: inspection.blockId,
      });
      if (!validated.ok) {
        throw new ActionDeniedError(validated.message, validated.status);
      }
      const updated = await storage.updateInspection(inspection.id, {
        inspectorId: validated.user.id,
      } as any);
      return {
        ok: true,
        message: `Inspection assigned to ${[validated.user.firstName, validated.user.lastName].filter(Boolean).join(" ") || validated.user.email}`,
        domainRefs: [{ type: "inspection", id: updated.id, href: `/inspections/${updated.id}/capture` }],
      };
    },
  },
  {
    type: "update_inspection_status",
    label: "Update inspection status",
    description: "Transition inspection status",
    risk: "low",
    paramsSchema: z.object({
      inspectionId: z.string().min(1),
      status: z.string().min(1),
    }),
    execute: async (ctx) => {
      const p = ctx.params as { inspectionId: string; status: string };
      if (isInspectionCarryOutStatus(p.status)) {
        throw new ActionDeniedError(IVY_CARRY_OUT_INSPECTION_REPLY, 403);
      }
      const inspection = await requireInspectionInOrg(p.inspectionId, ctx.organizationId);
      const completed =
        p.status === "completed" || p.status === "complete" ? new Date() : undefined;
      const updated = await storage.updateInspectionStatus(inspection.id, p.status, completed);
      return {
        ok: true,
        message: `Inspection status → ${p.status}`,
        domainRefs: [{ type: "inspection", id: updated.id, href: `/inspections/${updated.id}/capture` }],
      };
    },
  },
  {
    type: "schedule_inspection",
    label: "Schedule inspection",
    description: "Set inspection scheduled date (owner/compliance)",
    risk: "low",
    roles: ["owner", "compliance", "clerk"],
    paramsSchema: z.object({
      inspectionId: z.string().min(1),
      scheduledDate: z.string().min(1),
    }),
    execute: async (ctx) => {
      const p = ctx.params as { inspectionId: string; scheduledDate: string };
      const inspection = await requireInspectionInOrg(p.inspectionId, ctx.organizationId);
      const updated = await storage.updateInspection(inspection.id, {
        scheduledDate: new Date(p.scheduledDate),
      } as any);
      return {
        ok: true,
        message: "Inspection scheduled",
        domainRefs: [{ type: "inspection", id: updated.id, href: `/inspections/${updated.id}/capture` }],
      };
    },
  },

  // ── Compliance (C3) ───────────────────────────────────────────
  {
    type: "flag_compliance_expiry",
    label: "Flag compliance for renewal",
    description: "Update compliance status to expiring_soon / expired",
    risk: "low",
    paramsSchema: z.object({
      documentId: z.string().min(1),
      status: z.enum(["expiring_soon", "expired"]).default("expiring_soon"),
    }),
    execute: async (ctx) => {
      const p = ctx.params as { documentId: string; status: string };
      const doc = await requireComplianceInOrg(p.documentId, ctx.organizationId);
      const updated = await storage.updateComplianceStatus(doc.id, p.status);
      return {
        ok: true,
        message: `Compliance flagged as ${p.status}`,
        domainRefs: [{ type: "compliance", id: updated.id, href: "/compliance" }],
      };
    },
  },
  {
    type: "update_compliance_metadata",
    label: "Update compliance metadata",
    description: "Update non-certifying compliance document fields",
    risk: "low",
    paramsSchema: z.object({
      documentId: z.string().min(1),
      reviewNotes: z.string().max(2000).optional(),
      issuer: z.string().max(500).optional(),
      expiryDate: z.string().optional(),
    }),
    execute: async (ctx) => {
      const p = ctx.params as {
        documentId: string;
        reviewNotes?: string;
        issuer?: string;
        expiryDate?: string;
      };
      const doc = await requireComplianceInOrg(p.documentId, ctx.organizationId);
      const changes: Record<string, unknown> = {};
      if (p.issuer !== undefined) changes.issuer = p.issuer;
      if (p.expiryDate) changes.expiryDate = new Date(p.expiryDate);
      const { editOf } = await import("../../complianceReview");
      const updates = editOf(doc, changes, ctx.userId);
      if (p.reviewNotes !== undefined) updates.reviewNotes = p.reviewNotes;
      const updated = await storage.updateComplianceDocument(doc.id, updates as any);
      return {
        ok: true,
        message: "Compliance metadata updated",
        domainRefs: [{ type: "compliance", id: updated.id, href: "/compliance" }],
      };
    },
  },
  {
    type: "compliance_certify",
    label: "Certify compliance document",
    description: "Approve compliance evidence — Decision Centre only",
    risk: "legal",
    paramsSchema: z.object({
      documentId: z.string().min(1),
      reviewNotes: z.string().max(2000).optional(),
    }),
    execute: async (ctx) => {
      const p = ctx.params as { documentId: string; reviewNotes?: string };
      const doc = await requireComplianceInOrg(p.documentId, ctx.organizationId);
      const { assertCanApprove } = await import("../../complianceReview");
      await assertCanApprove(doc, ctx.userId).catch((error) => {
        throw new ActionDeniedError(error.message, error.status);
      });
      const updated = await storage.updateComplianceDocument(doc.id, {
        evidenceReviewStatus: "approved",
        reviewedAt: new Date(),
        reviewedBy: ctx.userId,
        verifiedAt: new Date(),
        reviewNotes: p.reviewNotes || doc.reviewNotes,
        status: "current",
      } as any);
      return {
        ok: true,
        message: "Compliance evidence approved",
        domainRefs: [{ type: "compliance", id: updated.id, href: "/compliance" }],
      };
    },
  },

  // ── Communications (C4) ───────────────────────────────────────
  {
    type: "assign_communication_case",
    label: "Assign inbox case",
    description: "Assign a communications case to a user",
    risk: "low",
    paramsSchema: z.object({
      caseId: z.string().min(1),
      ownerUserId: z.string().min(1),
      version: z.number().int().positive(),
    }),
    execute: async (ctx) => {
      const p = ctx.params as { caseId: string; ownerUserId: string; version: number };
      const { assignCase, getCaseById } = await import("../../communications/service");
      const existing = await getCaseById(ctx.organizationId, p.caseId);
      if (!existing) throw new ActionDeniedError("Communications case not found", 404);
      await requireUserInOrg(p.ownerUserId, ctx.organizationId);
      const updated = await assignCase({
        organizationId: ctx.organizationId,
        caseId: p.caseId,
        version: p.version,
        actorUserId: ctx.userId,
        ownerUserId: p.ownerUserId,
      });
      return {
        ok: true,
        message: "Case assigned",
        domainRefs: [{ type: "communications", id: p.caseId, href: `/communications/${p.caseId}` }],
        data: { ownerUserId: updated?.ownerUserId },
      };
    },
  },
  {
    type: "apply_communication_triage",
    label: "Apply triage suggestion",
    description: "Apply stored AI triage priority/category to a case",
    risk: "low",
    paramsSchema: z.object({
      caseId: z.string().min(1),
      version: z.number().int().positive(),
      priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
      categoryId: z.string().optional(),
    }),
    execute: async (ctx) => {
      const p = ctx.params as {
        caseId: string;
        version: number;
        priority?: string;
        categoryId?: string;
      };
      const { getCaseById, patchCase } = await import("../../communications/service");
      const existing = await getCaseById(ctx.organizationId, p.caseId);
      if (!existing) throw new ActionDeniedError("Communications case not found", 404);
      const suggestion = (existing as any).aiSuggestionJson || {};
      const updated = await patchCase({
        organizationId: ctx.organizationId,
        caseId: p.caseId,
        version: p.version,
        actorUserId: ctx.userId,
        patch: {
          priority: p.priority || suggestion.priority || existing.priority,
          categoryId: p.categoryId || suggestion.categoryId || existing.categoryId,
        },
        reason: "ivy_apply_triage",
      });
      return {
        ok: true,
        message: "Triage applied",
        domainRefs: [{ type: "communications", id: p.caseId, href: `/communications/${p.caseId}` }],
        data: { priority: updated?.priority },
      };
    },
  },
  {
    type: "escalate_communication_case",
    label: "Escalate inbox case",
    description: "Escalate a communications case (creates decision if safety)",
    risk: "low",
    paramsSchema: z.object({
      caseId: z.string().min(1),
      version: z.number().int().positive(),
      reason: z.string().max(1000).optional(),
    }),
    execute: async (ctx) => {
      const p = ctx.params as { caseId: string; version: number; reason?: string };
      const { getCaseById, patchCase } = await import("../../communications/service");
      const existing = await getCaseById(ctx.organizationId, p.caseId);
      if (!existing) throw new ActionDeniedError("Communications case not found", 404);
      const updated = await patchCase({
        organizationId: ctx.organizationId,
        caseId: p.caseId,
        version: p.version,
        actorUserId: ctx.userId,
        patch: { status: "escalated", priority: "urgent" },
        reason: p.reason || "ivy_escalate",
      });
      await createOperationalCase({
        organizationId: ctx.organizationId,
        userId: ctx.userId,
        caseType: "communications",
        title: `Escalated: ${existing.reference || existing.subject || p.caseId}`,
        summary: p.reason || "Escalated via IVY",
        severity: "high",
        linkedCommunicationCaseId: p.caseId,
      });
      return {
        ok: true,
        message: "Case escalated",
        domainRefs: [{ type: "communications", id: p.caseId, href: `/communications/${p.caseId}` }],
        data: { status: updated?.status },
      };
    },
  },
  {
    type: "pause_communication_sla",
    label: "Pause inbox SLA",
    description: "Pause SLA timer on a communications case",
    risk: "low",
    paramsSchema: z.object({
      caseId: z.string().min(1),
      timerType: z.enum(["first_response", "resolution", "escalation"]).default("resolution"),
      reason: z.string().min(1).max(500),
    }),
    execute: async (ctx) => {
      const p = ctx.params as { caseId: string; timerType: string; reason: string };
      const { getCaseById } = await import("../../communications/service");
      const { pauseSlaTimer } = await import("../../communications/sla");
      const existing = await getCaseById(ctx.organizationId, p.caseId);
      if (!existing) throw new ActionDeniedError("Communications case not found", 404);
      await pauseSlaTimer({
        organizationId: ctx.organizationId,
        caseId: p.caseId,
        timerType: p.timerType,
        reason: p.reason,
      });
      return {
        ok: true,
        message: "SLA paused",
        domainRefs: [{ type: "communications", id: p.caseId, href: `/communications/${p.caseId}` }],
      };
    },
  },
  {
    type: "send_tenant_message",
    label: "Send tenant message",
    description:
      "Post a tenant-visible reply on an Inspect360 communications case (Decision Centre approval required)",
    risk: "legal",
    paramsSchema: z.object({
      caseId: z.string().min(1),
      body: z.string().min(1).max(5000),
      channel: z.enum(["app", "email", "phone", "whatsapp", "sms"]).optional(),
    }),
    execute: async (ctx) => {
      const p = ctx.params as {
        caseId?: string;
        body?: string;
        channel?: "app" | "email" | "phone" | "whatsapp" | "sms";
      };
      const caseId = String(p.caseId || "").trim();
      const body = String(p.body || "").trim();
      if (!caseId || !body) {
        throw new ActionDeniedError("caseId and body are required", 400);
      }
      const { getCaseById, addMessage } = await import("../../communications/service");
      const existing = await getCaseById(ctx.organizationId, caseId);
      if (!existing) throw new ActionDeniedError("Communications case not found", 404);
      if (!existing.tenantId) {
        throw new ActionDeniedError("Case has no linked tenant — cannot send tenant message", 400);
      }
      const result = await addMessage({
        organizationId: ctx.organizationId,
        caseId,
        body,
        visibility: "tenant",
        direction: "outbound",
        channel: p.channel || "app",
        authorUserId: ctx.userId,
        actorType: "user",
      });
      if (!result) throw new ActionDeniedError("Failed to post tenant message", 500);
      return {
        ok: true,
        message: "Tenant message posted to communications case",
        domainRefs: [
          { type: "communications", id: caseId, href: `/communications/${caseId}` },
        ],
        data: { messageId: result.message.id, channel: p.channel || "app" },
      };
    },
  },

  // ── Rent (C5) ─────────────────────────────────────────────────
  {
    type: "fetch_rent_arrears",
    label: "Fetch rent arrears",
    description: "Fetch live overdue rent periods (read-only)",
    risk: "low",
    paramsSchema: z.object({ propertyId: z.string().optional() }).default({}),
    execute: async (ctx) => {
      const p = ctx.params as { propertyId?: string };
      const context = await loadIvyOrgContext(ctx.organizationId);
      let items = context.financeArrearsList || [];
      if (p.propertyId) {
        items = items.filter((r) => r.propertyId === p.propertyId);
      }
      return {
        ok: true,
        message: `${items.length} overdue rent period(s)`,
        data: {
          count: items.length,
          items: items.slice(0, 40),
          summary: {
            overdueRentPeriods: context.summary.overdueRentPeriods,
            activeTenants: context.summary.activeTenants,
          },
          note: "Read-only arrears snapshot — rent changes stay Decision Centre gated",
          gaps: (context.gaps || []).filter((g) => /rent|finance|arrear/i.test(g)),
        },
        domainRefs: items.slice(0, 15).map((r) => ({
          type: "finance",
          id: String(r.id),
          href: String(r.href || `/properties/${r.propertyId}`),
        })),
      };
    },
  },
  {
    type: "propose_rent_reminder",
    label: "Send rent reminder",
    description:
      "Email and text the tenant about overdue rent now (Decision Centre approval required). Overdue rent is also reminded once a day automatically when rent reminders are switched on.",
    risk: "financial",
    paramsSchema: z.object({
      propertyId: z.string().optional(),
      rentPeriodId: z.string().optional(),
      tenantLabel: z.string().optional(),
      amountMinor: z.number().int().nonnegative().optional(),
      note: z.string().max(1000).optional(),
    }),
    execute: async (ctx) => {
      const p = ctx.params as { propertyId?: string; rentPeriodId?: string };
      const overdue = await overdueRentPeriods(ctx.organizationId, p);
      const period = overdue[0];
      if (!period) {
        throw new ActionDeniedError("There is no overdue rent to remind about for this property", 409);
      }
      if (await rentReminderPaused(ctx.organizationId, period.id)) {
        throw new ActionDeniedError(
          "Reminders for this rent are paused because it is in dispute or has a payment arrangement",
          409,
        );
      }
      const { sendManualRentReminder } = await import("../../propertyFinanceService");
      const result = await sendManualRentReminder(ctx.organizationId, period.id);
      if (!result.ok) throw new ActionDeniedError(result.message, result.status);
      return {
        ok: true,
        message: "Rent reminder sent to the tenant",
        data: { sent: true, rentPeriodId: period.id },
        domainRefs: [{ type: "property", id: period.propertyId, href: `/properties/${period.propertyId}` }],
      };
    },
  },
  {
    type: "rent_change",
    label: "Change rent",
    description:
      "Open a rent review with the new amount (Decision Centre approval required). The rent itself only changes when the review is completed in Rent.",
    risk: "financial",
    paramsSchema: z.object({
      propertyId: z.string().min(1),
      newRentMinor: z.number().int().positive(),
      effectiveDate: z.string().optional(),
    }),
    execute: async (ctx) => {
      const p = ctx.params as { propertyId: string; newRentMinor: number; effectiveDate?: string };
      const property = await requirePropertyInOrg(p.propertyId, ctx.organizationId);
      const { rentAccounts } = await import("@shared/rentSchema");
      const [account] = await db
        .select({ id: rentAccounts.id })
        .from(rentAccounts)
        .where(
          and(
            eq(rentAccounts.organizationId, ctx.organizationId),
            eq(rentAccounts.propertyId, property.id),
            eq(rentAccounts.status, "active"),
          ),
        )
        .limit(1);
      if (!account) {
        throw new ActionDeniedError(`“${property.name}” has no active rent account, so its rent cannot be reviewed`, 409);
      }
      const { createRentReview } = await import("../../rent/reviews");
      const { review, assessment } = await createRentReview(ctx.organizationId, account.id, {
        proposedAmountMinor: p.newRentMinor,
        proposedEffectiveDate: p.effectiveDate,
        actorUserId: ctx.userId,
      });
      return {
        ok: true,
        message: assessment.eligible
          ? `Rent review opened for “${property.name}”. The rent changes only when the review is completed in Rent.`
          : `Rent review opened for “${property.name}”, but it needs checking first: ${assessment.reasons.join("; ")}`,
        data: { reviewId: review.id, eligible: assessment.eligible },
        domainRefs: [{ type: "property", id: property.id, href: `/properties/${property.id}` }],
      };
    },
  },
  {
    type: "payment_arrangement",
    label: "Payment arrangement",
    description:
      "Record a payment arrangement for overdue rent and pause rent reminders while it runs (Decision Centre approval required)",
    risk: "financial",
    paramsSchema: z.object({
      propertyId: z.string().min(1),
      terms: z.string().min(1).max(1000),
      /** How long reminders stay paused. */
      pauseDays: z.number().int().min(1).max(180).optional(),
    }),
    execute: async (ctx) => {
      const p = ctx.params as { propertyId: string; terms: string; pauseDays?: number };
      const property = await requirePropertyInOrg(p.propertyId, ctx.organizationId);
      const overdue = await overdueRentPeriods(ctx.organizationId, { propertyId: property.id });
      if (!overdue.length) {
        throw new ActionDeniedError(`“${property.name}” has no overdue rent to make an arrangement for`, 409);
      }
      const days = p.pauseDays ?? 30;
      const activeUntil = new Date(Date.now() + days * 86_400_000);
      const { createRentReminderSuppression } = await import("../portfolioCoordinationService");
      for (const period of overdue) {
        await createRentReminderSuppression({
          organizationId: ctx.organizationId,
          rentPeriodId: period.id,
          tenantAssignmentId: period.tenantAssignmentId,
          kind: "payment_arrangement",
          reason: p.terms,
          activeUntil,
          createdByUserId: ctx.userId,
        });
      }
      return {
        ok: true,
        message: `Payment arrangement recorded for “${property.name}”. Rent reminders are paused for ${days} days.`,
        data: { rentPeriods: overdue.length, pausedUntil: activeUntil.toISOString() },
        domainRefs: [{ type: "property", id: property.id, href: `/properties/${property.id}` }],
      };
    },
  },

  // ── Portfolio (C6) ────────────────────────────────────────────
  {
    type: "update_property_safe_fields",
    label: "Annotate property",
    description: "Attach a non-destructive operational note to a property via LiveFlow",
    risk: "low",
    paramsSchema: z.object({
      propertyId: z.string().min(1),
      notes: z.string().min(1).max(4000),
    }),
    execute: async (ctx) => {
      const p = ctx.params as { propertyId: string; notes: string };
      const property = await requirePropertyInOrg(p.propertyId, ctx.organizationId);
      const row = await createOperationalCase({
        organizationId: ctx.organizationId,
        userId: ctx.userId,
        caseType: "maintenance",
        title: `Property note: ${property.name || property.id}`,
        summary: p.notes,
        severity: "low",
        propertyId: property.id,
        sourceRefs: [{ type: "property", id: property.id, label: property.name }],
      });
      return {
        ok: true,
        message: "Property annotation recorded as LiveFlow case",
        domainRefs: [
          { type: "property", id: property.id, href: `/properties/${property.id}` },
          { type: "operational_case", id: row.id, href: "/ivy" },
        ],
        data: { caseId: row.id },
      };
    },
  },
  {
    type: "create_property",
    label: "Create property (unit)",
    description: "Add a property/unit to the organisation (optionally inside a block)",
    risk: "low",
    paramsSchema: z.object({
      name: z.string().min(1).max(255),
      address: z.string().min(1),
      blockId: z.string().min(1).optional().nullable(),
      propertyType: z.string().optional().nullable(),
      bedrooms: z.coerce.number().int().min(1).max(30).optional(),
      kitchens: z.coerce.number().int().min(1).max(30).optional(),
      bathrooms: z.coerce.number().int().min(1).max(30).optional(),
      livingRooms: z.coerce.number().int().min(1).max(30).optional(),
      hmoClassification: z.enum(["HMO", "NOT_HMO", "UNSURE"]).optional().nullable(),
    }),
    buildPreview: (p) => ({
      title: `Create property/unit “${p.name}”`,
      affected: p.blockId
        ? [{ type: "block", id: String(p.blockId), label: "Target block", href: `/blocks/${p.blockId}` }]
        : [],
      rationale: p.blockId
        ? `Create property/unit “${p.name}” at ${p.address} in the selected block`
        : `Create property/unit “${p.name}” at ${p.address}`,
    }),
    execute: async (ctx) => {
      const p = ctx.params as {
        name: string;
        address: string;
        blockId?: string | null;
        propertyType?: string | null;
        bedrooms?: number;
        kitchens?: number;
        bathrooms?: number;
        livingRooms?: number;
        hmoClassification?: string | null;
      };
      if (p.blockId) {
        await requireBlockInOrg(p.blockId, ctx.organizationId);
      }
      const { assertCanAddProperty } = await import("../../billing/planLimits");
      const limit = await assertCanAddProperty(ctx.organizationId, p.blockId);
      if (!limit.ok) {
        throw new ActionDeniedError(limit.message || "Property limit reached", 403);
      }
      const property = await storage.createProperty({
        organizationId: ctx.organizationId,
        name: p.name.trim(),
        address: p.address.trim(),
        blockId: p.blockId || null,
        propertyType: p.propertyType || null,
        bedrooms: p.bedrooms ?? 1,
        kitchens: p.kitchens ?? 1,
        bathrooms: p.bathrooms ?? 1,
        livingRooms: p.livingRooms ?? 1,
        hmoClassification: p.hmoClassification || null,
      } as any);
      return {
        ok: true,
        message: `Created property/unit “${property.name}”`,
        domainRefs: [
          { type: "property", id: property.id, href: `/properties/${property.id}` },
          ...(property.blockId
            ? [{ type: "block", id: property.blockId, href: `/blocks/${property.blockId}` }]
            : []),
        ],
        data: { propertyId: property.id, blockId: property.blockId },
      };
    },
  },
  {
    type: "create_block",
    label: "Create block",
    description: "Add a block/building to the organisation",
    risk: "low",
    paramsSchema: z.object({
      name: z.string().min(1).max(255),
      address: z.string().min(1),
      notes: z.string().optional().nullable(),
      useType: z.string().optional().nullable(),
      status: z.string().optional().nullable(),
      storeys: z.coerce.number().int().min(0).max(200).optional().nullable(),
      heightMetres: z.string().optional().nullable(),
      uprn: z.string().optional().nullable(),
      reference: z.string().optional().nullable(),
    }),
    buildPreview: (p) => ({
      title: `Create block “${p.name}”`,
      affected: [],
      rationale: `Create block/building “${p.name}” at ${p.address}`,
    }),
    execute: async (ctx) => {
      const p = ctx.params as {
        name: string;
        address: string;
        notes?: string | null;
        useType?: string | null;
        status?: string | null;
        storeys?: number | null;
        heightMetres?: string | null;
        uprn?: string | null;
        reference?: string | null;
      };
      const block = await storage.createBlock({
        organizationId: ctx.organizationId,
        name: p.name.trim(),
        address: p.address.trim(),
        notes: p.notes?.trim() || null,
        useType: p.useType || null,
        status: p.status || null,
        storeys: p.storeys ?? null,
        heightMetres: p.heightMetres || null,
        uprn: p.uprn || null,
        reference: p.reference || null,
      } as any);
      return {
        ok: true,
        message: `Created block “${block.name}”`,
        domainRefs: [{ type: "block", id: block.id, href: `/blocks/${block.id}` }],
        data: { blockId: block.id },
      };
    },
  },
  {
    type: "update_property",
    label: "Update property (unit)",
    description: "Update safe property/unit fields (name, address, type, block, notes)",
    risk: "low",
    paramsSchema: z.object({
      propertyId: z.string().min(1),
      name: z.string().min(1).max(255).optional(),
      address: z.string().min(1).optional(),
      propertyType: z.string().optional().nullable(),
      blockId: z.string().min(1).optional().nullable(),
      notes: z.string().max(4000).optional().nullable(),
    }),
    buildPreview: (p) => ({
      title: "Update property/unit",
      affected: [
        {
          type: "property",
          id: String(p.propertyId),
          label: `Property ${p.propertyId}`,
          href: `/properties/${p.propertyId}`,
        },
      ],
      rationale: "Update property/unit fields",
    }),
    execute: async (ctx) => {
      const p = ctx.params as {
        propertyId: string;
        name?: string;
        address?: string;
        propertyType?: string | null;
        blockId?: string | null;
        notes?: string | null;
      };
      const home = await requirePropertyInOrg(p.propertyId, ctx.organizationId);
      if (p.blockId) await requireBlockInOrg(p.blockId, ctx.organizationId);
      await withinUnits(async (units) => {
        const movingOut =
          p.blockId !== undefined && p.blockId !== home.blockId && !(await units.isBlockArchived(p.blockId));
        if (!movingOut) return units.assertHomeNotArchived(home);
        await units.assertUnitChange(ctx.organizationId, { property: { id: home.id, blockId: p.blockId } });
      });
      const updateData: Record<string, unknown> = {};
      if (p.name !== undefined) updateData.name = p.name.trim();
      if (p.address !== undefined) updateData.address = p.address.trim();
      if (p.propertyType !== undefined) updateData.propertyType = p.propertyType;
      if (p.blockId !== undefined) updateData.blockId = p.blockId;
      if (p.notes !== undefined) updateData.notes = p.notes;
      if (Object.keys(updateData).length === 0) {
        throw new ActionDeniedError("No property fields to update", 400);
      }
      const property = await storage.updateProperty(p.propertyId, updateData as any);
      return {
        ok: true,
        message: `Updated property/unit “${property.name}”`,
        domainRefs: [{ type: "property", id: property.id, href: `/properties/${property.id}` }],
        data: { propertyId: property.id },
      };
    },
  },
  {
    type: "update_block",
    label: "Update block",
    description: "Update block/building name, address, or notes",
    risk: "low",
    paramsSchema: z.object({
      blockId: z.string().min(1),
      name: z.string().min(1).max(255).optional(),
      address: z.string().min(1).optional(),
      notes: z.string().max(4000).optional().nullable(),
    }),
    buildPreview: (p) => ({
      title: "Update block",
      affected: [
        { type: "block", id: String(p.blockId), label: `Block ${p.blockId}`, href: `/blocks/${p.blockId}` },
      ],
      rationale: "Update block fields",
    }),
    execute: async (ctx) => {
      const p = ctx.params as {
        blockId: string;
        name?: string;
        address?: string;
        notes?: string | null;
      };
      await requireBlockInOrg(p.blockId, ctx.organizationId);
      const updateData: Record<string, unknown> = {};
      if (p.name !== undefined) updateData.name = p.name.trim();
      if (p.address !== undefined) updateData.address = p.address.trim();
      if (p.notes !== undefined) updateData.notes = p.notes;
      if (Object.keys(updateData).length === 0) {
        throw new ActionDeniedError("No block fields to update", 400);
      }
      const block = await storage.updateBlock(p.blockId, updateData as any);
      return {
        ok: true,
        message: `Updated block “${block.name}”`,
        domainRefs: [{ type: "block", id: block.id, href: `/blocks/${block.id}` }],
        data: { blockId: block.id },
      };
    },
  },
  {
    type: "create_maintenance",
    label: "Create maintenance request",
    description: "Raise a maintenance request on a property/unit or block",
    risk: "low",
    paramsSchema: z.object({
      title: z.string().min(1).max(500),
      propertyId: z.string().min(1).optional().nullable(),
      blockId: z.string().min(1).optional().nullable(),
      description: z.string().max(4000).optional().nullable(),
      priority: z.enum(["low", "medium", "high", "urgent"]).optional(),
      dueDate: z.string().optional().nullable(),
    }),
    buildPreview: (p) => ({
      title: `Create maintenance: ${p.title}`,
      affected: [
        ...(p.propertyId
          ? [
              {
                type: "property",
                id: String(p.propertyId),
                label: "Property",
                href: `/properties/${p.propertyId}`,
              },
            ]
          : []),
        ...(p.blockId
          ? [{ type: "block", id: String(p.blockId), label: "Block", href: `/blocks/${p.blockId}` }]
          : []),
      ],
      rationale: "Create maintenance request",
    }),
    execute: async (ctx) => {
      const p = ctx.params as {
        title: string;
        propertyId?: string | null;
        blockId?: string | null;
        description?: string | null;
        priority?: string;
        dueDate?: string | null;
      };
      if (!p.propertyId && !p.blockId) {
        throw new ActionDeniedError("Maintenance needs a property/unit or block", 400);
      }
      if (p.propertyId) await requirePropertyInOrg(p.propertyId, ctx.organizationId);
      if (p.blockId) await requireBlockInOrg(p.blockId, ctx.organizationId);
      const request = await storage.createMaintenanceRequest({
        organizationId: ctx.organizationId,
        reportedBy: ctx.userId,
        title: p.title.trim(),
        description: p.description?.trim() || null,
        priority: p.priority || "medium",
        propertyId: p.propertyId || null,
        blockId: p.blockId || null,
        dueDate: p.dueDate ? new Date(p.dueDate) : null,
        source: "ivy",
      } as any);
      const { announceNewRepair } = await import("../../maintenance/safetyAlerts");
      void announceNewRepair(request, { fromTenant: false });
      const { autopilotAssignNewRepair } = await import("../../maintenance/autopilotPipeline");
      autopilotAssignNewRepair({
        organizationId: ctx.organizationId,
        maintenanceRequestId: request.id,
        createdBy: ctx.userId,
      });
      return {
        ok: true,
        message: `Created maintenance “${request.title}”`,
        domainRefs: [{ type: "maintenance", id: request.id, href: `/maintenance/${request.id}` }],
        data: { maintenanceId: request.id },
      };
    },
  },
  {
    type: "create_inspection",
    label: "Create inspection",
    description: "Schedule an inspection on a property/unit or block (uses 1 credit)",
    risk: "low",
    paramsSchema: z.object({
      type: z.string().min(1),
      propertyId: z.string().min(1).optional().nullable(),
      blockId: z.string().min(1).optional().nullable(),
      templateId: z.string().min(1),
      scheduledDate: z.string().min(1),
      inspectorId: z.string().min(1).optional().nullable(),
      notes: z.string().max(4000).optional().nullable(),
    }),
    buildPreview: (p) => ({
      title: `Create ${p.type} inspection`,
      affected: [
        ...(p.propertyId
          ? [
              {
                type: "property",
                id: String(p.propertyId),
                label: "Property",
                href: `/properties/${p.propertyId}`,
              },
            ]
          : []),
        ...(p.blockId
          ? [{ type: "block", id: String(p.blockId), label: "Block", href: `/blocks/${p.blockId}` }]
          : []),
      ],
      rationale: "Create inspection (1 credit)",
    }),
    execute: async (ctx) => {
      const p = ctx.params as {
        type: string;
        propertyId?: string | null;
        blockId?: string | null;
        templateId: string;
        scheduledDate: string;
        inspectorId?: string | null;
        notes?: string | null;
      };
      if ((!p.propertyId && !p.blockId) || (p.propertyId && p.blockId)) {
        throw new ActionDeniedError("Inspection needs either a property/unit or a block (not both)", 400);
      }
      if (p.propertyId) {
        const home = await requirePropertyInOrg(p.propertyId, ctx.organizationId);
        await withinUnits((units) => units.assertHomeNotArchived(home));
      }
      if (p.blockId) await requireBlockInOrg(p.blockId, ctx.organizationId);
      const scheduledDate = inspectionDateKey(p.scheduledDate);
      if (!scheduledDate) {
        throw new ActionDeniedError("Scheduled date is required", 400);
      }
      const template = await storage.getInspectionTemplate(p.templateId);
      if (!template || template.organizationId !== ctx.organizationId || template.isActive === false) {
        throw new ActionDeniedError("Select a valid inspection template", 400);
      }
      if (p.propertyId && template.scope === "block") {
        throw new ActionDeniedError("Cannot use a block template for a property inspection", 400);
      }
      if (p.blockId && template.scope === "property") {
        throw new ActionDeniedError("Cannot use a property template for a block inspection", 400);
      }
      const creditBalance = await storage.getCreditBalance(ctx.organizationId);
      if ((creditBalance?.total ?? 0) < 1) {
        throw new ActionDeniedError(
          "No inspection credits available. Subscribe or top up credits first.",
          402,
        );
      }
      const picked =
        p.inspectorId ||
        (
          await pickInspectorForInspection({
            organizationId: ctx.organizationId,
            scheduledDate,
          })
        )?.userId;
      if (!picked) {
        throw new ActionDeniedError("No inspector is available to assign this inspection.", 400);
      }
      const validated = await validateInspectionAssignee({
        assigneeId: picked,
        organizationId: ctx.organizationId,
        propertyId: p.propertyId,
        blockId: p.blockId,
      });
      if (!validated.ok) {
        throw new ActionDeniedError(validated.message, validated.status);
      }
      const inspectionType = (template as { isHmoTemplate?: boolean }).isHmoTemplate
        ? "hmo"
        : p.type.trim();
      let completionChecklistId: string | null = null;
      let completionChecklistSnapshotJson: ReturnType<typeof buildCompletionChecklistSnapshot> | null =
        null;
      if (template.completionChecklistId) {
        const checklist = await storage.getCompletionChecklist(template.completionChecklistId);
        if (
          checklist &&
          checklist.organizationId === ctx.organizationId &&
          checklist.isActive
        ) {
          completionChecklistId = checklist.id;
          completionChecklistSnapshotJson = buildCompletionChecklistSnapshot(checklist);
        }
      }
      const inspection = await storage.createInspection({
        organizationId: ctx.organizationId,
        propertyId: p.propertyId || null,
        blockId: p.blockId || null,
        type: inspectionType,
        status: "scheduled",
        scheduledDate: new Date(scheduledDate),
        notes: p.notes?.trim() || null,
        inspectorId: validated.user.id,
        templateId: template.id,
        templateVersion: template.version,
        templateSnapshotJson: withTemplateAiMeta(template.structureJson, template) as any,
        completionChecklistId,
        completionChecklistSnapshotJson: completionChecklistSnapshotJson as any,
      } as any);
      return {
        ok: true,
        message: `Created ${inspection.type} inspection`,
        domainRefs: [{ type: "inspection", id: inspection.id, href: `/inspections/${inspection.id}/capture` }],
        data: { inspectionId: inspection.id, inspectorId: validated.user.id },
      };
    },
  },

  // ── Reports / HMO / BM (C7) ───────────────────────────────────
  {
    type: "create_case_from_comm",
    label: "Create case from communication",
    description: "Alias for operational case from communications",
    risk: "low",
    paramsSchema: z.object({
      caseId: z.string().min(1),
      title: z.string().optional(),
    }),
    execute: async (ctx) => {
      const p = ctx.params as { caseId: string; title?: string };
      const { getCaseById } = await import("../../communications/service");
      const existing = await getCaseById(ctx.organizationId, p.caseId);
      if (!existing) throw new ActionDeniedError("Communications case not found", 404);
      const row = await createOperationalCase({
        organizationId: ctx.organizationId,
        userId: ctx.userId,
        caseType: "communications",
        title: p.title || `Case ${existing.reference || p.caseId}`,
        linkedCommunicationCaseId: p.caseId,
      });
      return {
        ok: true,
        message: "Operational case linked from communications",
        domainRefs: [{ type: "operational_case", id: row.id }],
      };
    },
  },
  {
    type: "chase_overdue_quotations",
    label: "Chase overdue quotations",
    description: "List open work orders needing quote follow-up (fetch)",
    risk: "low",
    paramsSchema: z.object({}).default({}),
    execute: async (ctx) => {
      const context = await loadIvyOrgContext(ctx.organizationId);
      const items = context.openWorkOrdersList || [];
      return {
        ok: true,
        message: `${items.length} open work orders`,
        domainRefs: items.map((w: any) => ({
          type: "work_order",
          id: String(w.id),
          href: String(w.href || `/maintenance/work-orders/${w.id}`),
        })),
        data: { items },
      };
    },
  },
  {
    type: "run_maintenance_pilot",
    label: "Run maintenance pilot",
    description:
      "Orchestrate maintenance steps (dedupe → urgency → assign → WO → spend gate → evidence). Employee confirms; never auto-closes.",
    risk: "low",
    paramsSchema: z.object({
      maintenanceId: z.string().min(1),
      spendEstimateMinor: z.number().int().nonnegative().optional(),
      assigneeUserId: z.string().optional(),
      quoteRequired: z.boolean().optional(),
      accessWindow: z.string().max(500).optional(),
      evidenceReady: z.boolean().optional(),
      authorisedClose: z.boolean().optional(),
    }),
    buildPreview: (p) => ({
      title: "Maintenance pilot orchestration",
      affected: [
        {
          type: "maintenance",
          id: String(p.maintenanceId),
          label: `Maintenance ${p.maintenanceId}`,
          href: `/maintenance/${p.maintenanceId}`,
        },
      ],
      rationale:
        "Preview bundle: dedupe → urgency → assign → trades → WO → quote → spend → access → chase → evidence → authorised close (never auto)",
    }),
    execute: async (ctx) => {
      const p = ctx.params as {
        maintenanceId: string;
        spendEstimateMinor?: number;
        assigneeUserId?: string;
        quoteRequired?: boolean;
        accessWindow?: string;
        evidenceReady?: boolean;
        authorisedClose?: boolean;
      };
      await requireMaintenanceInOrg(p.maintenanceId, ctx.organizationId);
      const { runMaintenancePilot } = await import("../maintenancePilot");
      const result = await runMaintenancePilot({
        organizationId: ctx.organizationId,
        userId: ctx.userId,
        maintenanceId: p.maintenanceId,
        spendEstimateMinor: p.spendEstimateMinor,
        assigneeUserId: p.assigneeUserId,
        quoteRequired: p.quoteRequired,
        accessWindow: p.accessWindow,
        evidenceReady: p.evidenceReady,
        authorisedClose: p.authorisedClose,
      });
      return {
        ok: true,
        message: result.message,
        domainRefs: [
          { type: "maintenance", id: p.maintenanceId, href: `/maintenance/${p.maintenanceId}` },
          { type: "operational_case", id: result.caseId, href: "/ivy" },
        ],
        data: result as any,
      };
    },
  },
  {
    type: "authorise_quote_for_work_order",
    label: "Authorise quote for work order",
    description: "Authorise the exact current quote version; never initiates payment",
    risk: "financial",
    paramsSchema: z.object({
      quoteId: z.string().min(1),
      workOrderId: z.string().min(1),
      totalMinor: z.number().int().positive(),
      versionNumber: z.number().int().positive(),
      payloadHash: z.string().length(64),
      budgetScope: z.string().min(1).max(128),
    }),
    execute: async (ctx) => {
      if (!ctx.proposalId) {
        throw new ActionDeniedError("Quote authorisation requires a versioned proposal", 403);
      }
      const { authoriseQuoteForWorkOrder } = await import("../financialDecisionService");
      const workOrder = await authoriseQuoteForWorkOrder({
        organizationId: ctx.organizationId,
        proposalId: ctx.proposalId,
        ...(ctx.params as {
          quoteId: string;
          workOrderId: string;
          totalMinor: number;
          versionNumber: number;
          payloadHash: string;
          budgetScope: string;
        }),
      });
      return {
        ok: true,
        message: "Exact quote version authorised; no payment initiated",
        domainRefs: [
          { type: "work_order", id: workOrder.id, href: `/work-orders/${workOrder.id}` },
        ],
        data: {
          approvedQuoteId: workOrder.approvedQuoteId,
          authorisedTotalMinor: workOrder.authorisedTotalMinor,
          paymentInitiated: false,
        },
      };
    },
  },
];
