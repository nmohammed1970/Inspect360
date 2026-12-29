import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import { workOrders } from "@shared/schema";
import { appendWorkOrderEvent } from "./quoteLifecycle";
import { offerWorkOrderToNextMember } from "./assignmentOfferService";
import { notifyAssignmentEvent } from "./assignmentNotifications";
import { effectiveAutonomy, getCurrentPolicy, isIvyEnabledForOrg } from "../ivy/policyService";
import { ivyJobs } from "@shared/ivySchema";
import { isAccountLocked } from "../entitlementService";

export function isMaintenanceAutopilotEnabled(rulesJson: Record<string, unknown> | null | undefined) {
  return rulesJson?.maintenance_autopilot_pipeline === true;
}

export async function findWorkOrderForRequest(maintenanceRequestId: string) {
  const [row] = await db
    .select()
    .from(workOrders)
    .where(eq(workOrders.maintenanceRequestId, maintenanceRequestId))
    .limit(1);
  return row || null;
}

export async function createLinkedWorkOrder(input: {
  organizationId: string;
  maintenanceRequestId: string;
  createdBy?: string | null;
}) {
  const existing = await findWorkOrderForRequest(input.maintenanceRequestId);
  if (existing) return existing;

  const request = await storage.getMaintenanceRequest(input.maintenanceRequestId);
  if (!request || request.organizationId !== input.organizationId) {
    throw new Error("Maintenance request not found");
  }

  let teamId: string | null = null;
  if (request.category) {
    const team = await storage.getTeamByCategory(input.organizationId, request.category);
    teamId = team?.id || null;
  }

  const workOrder = await storage.createWorkOrder({
    organizationId: input.organizationId,
    maintenanceRequestId: request.id,
    teamId,
    assignedToId: null,
    contractorId: null,
    status: "pending_acceptance",
    createdBy: input.createdBy || request.reportedBy,
    authorisationStatus: "quote_required",
  } as any);

  await appendWorkOrderEvent({
    organizationId: input.organizationId,
    workOrderId: workOrder.id,
    eventType: "work_order_created_from_request",
    payload: { maintenanceRequestId: request.id, teamId, category: request.category || null },
  });

  if (!teamId) {
    await notifyAssignmentEvent({
      organizationId: input.organizationId,
      event: "manual_assignment_required",
      workOrderId: workOrder.id,
      maintenanceRequestId: request.id,
      title: request.title,
      priority: request.priority,
      detail: "No active team is mapped to this category. Manual assignment is required.",
    });
  }

  return workOrder;
}

export async function runAssignmentPipeline(input: {
  organizationId: string;
  maintenanceRequestId: string;
  createdBy?: string | null;
}) {
  const workOrder = await createLinkedWorkOrder(input);
  if (workOrder.assignedToId) {
    return { workOrder, offered: false, reason: "already_assigned" as const };
  }
  if (!workOrder.teamId) {
    return { workOrder, offered: false, reason: "no_team" as const };
  }
  const request = await storage.getMaintenanceRequest(input.maintenanceRequestId);
  const offer = await offerWorkOrderToNextMember({
    organizationId: input.organizationId,
    workOrderId: workOrder.id,
    category: request?.category,
  });
  return { workOrder, ...offer };
}

export async function enqueueStaffPipelineProposal(input: {
  organizationId: string;
  maintenanceRequestId: string;
}) {
  const existing = await db
    .select({ id: ivyJobs.id })
    .from(ivyJobs)
    .where(
      and(
        eq(ivyJobs.organizationId, input.organizationId),
        eq(ivyJobs.jobType, "maintenance_autopilot_pipeline"),
      ),
    );
  const already = existing.find(Boolean);
  if (already) {
    const jobs = await db
      .select()
      .from(ivyJobs)
      .where(
        and(
          eq(ivyJobs.organizationId, input.organizationId),
          eq(ivyJobs.jobType, "maintenance_autopilot_pipeline"),
        ),
      );
    const match = jobs.find(
      (job) => (job.payloadJson as any)?.maintenanceRequestId === input.maintenanceRequestId,
    );
    if (match) return match;
  }

  const [created] = await db
    .insert(ivyJobs)
    .values({
      organizationId: input.organizationId,
      jobType: "maintenance_autopilot_pipeline",
      title: `Confirm maintenance pipeline ${input.maintenanceRequestId}`,
      status: "queued",
      nextRunAt: new Date(),
      payloadJson: { maintenanceRequestId: input.maintenanceRequestId, awaitingStaff: true },
    })
    .returning();
  return created;
}

export async function scheduleMaintenancePipelineAfterConfirm(input: {
  organizationId: string;
  maintenanceRequestId: string;
  reportedByUserId: string;
}) {
  const enabled = await isIvyEnabledForOrg(input.organizationId);
  const policy = enabled ? await getCurrentPolicy(input.organizationId) : null;
  const rules = ((policy?.rulesJson || {}) as Record<string, unknown>);
  // A locked account can still receive reports, but automatic assigning is a paid feature.
  const flagOn = isMaintenanceAutopilotEnabled(rules) && !(await isAccountLocked(input.organizationId));

  if (!enabled || !flagOn || !policy) {
    const workOrder = await createLinkedWorkOrder({
      organizationId: input.organizationId,
      maintenanceRequestId: input.maintenanceRequestId,
      createdBy: input.reportedByUserId,
    });
    return { workOrder, offered: false as const, reason: "awaiting_staff" as const };
  }

  const autonomy = effectiveAutonomy(policy);
  if (autonomy === "autopilot" && !policy.pauseAutomation && !policy.dryRun) {
    return runAssignmentPipeline({
      organizationId: input.organizationId,
      maintenanceRequestId: input.maintenanceRequestId,
      createdBy: input.reportedByUserId,
    });
  }

  await createLinkedWorkOrder({
    organizationId: input.organizationId,
    maintenanceRequestId: input.maintenanceRequestId,
    createdBy: input.reportedByUserId,
  });
  await enqueueStaffPipelineProposal(input);
  return { proposed: true as const };
}
