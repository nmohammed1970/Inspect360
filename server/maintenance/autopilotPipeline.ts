import { eq } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import { workOrders } from "@shared/schema";
import { appendWorkOrderEvent } from "./quoteLifecycle";
import { offerWorkOrderToNextMember } from "./assignmentOfferService";
import { notifyAssignmentEvent } from "./assignmentNotifications";
import { effectiveAutonomy, getCurrentPolicy, isIvyEnabledForOrg } from "../ivy/policyService";
import { isAccountLocked } from "../entitlementService";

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
      detail: "No active team covers this type of repair, so it could not be offered automatically. Please assign it yourself.",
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

/** True when the organisation lets IVY give new repairs to a team without a staff step. */
async function assignsRepairsItself(organizationId: string) {
  if (!(await isIvyEnabledForOrg(organizationId))) return false;
  // A locked account can still receive reports, but automatic assigning is a paid feature.
  if (await isAccountLocked(organizationId)) return false;
  return effectiveAutonomy(await getCurrentPolicy(organizationId)) === "autopilot";
}

/**
 * A tenant's repair report always opens a job. In Autopilot the matching team is
 * asked straight away; otherwise the job waits for staff to assign it.
 */
export async function scheduleMaintenancePipelineAfterConfirm(input: {
  organizationId: string;
  maintenanceRequestId: string;
  reportedByUserId: string;
}) {
  if (await assignsRepairsItself(input.organizationId)) {
    return runAssignmentPipeline({
      organizationId: input.organizationId,
      maintenanceRequestId: input.maintenanceRequestId,
      createdBy: input.reportedByUserId,
    });
  }
  const workOrder = await createLinkedWorkOrder({
    organizationId: input.organizationId,
    maintenanceRequestId: input.maintenanceRequestId,
    createdBy: input.reportedByUserId,
  });
  return { workOrder, offered: false as const, reason: "awaiting_staff" as const };
}

/**
 * For repairs raised by staff, IVY, an inspection or an HMO check: in Autopilot the
 * job is opened and offered to the matching team. In Employee nothing happens here,
 * because staff open and assign those jobs themselves. Never throws.
 */
export function autopilotAssignNewRepair(input: {
  organizationId: string;
  maintenanceRequestId: string;
  createdBy?: string | null;
}) {
  void (async () => {
    if (!(await assignsRepairsItself(input.organizationId))) return;
    await runAssignmentPipeline(input);
  })().catch((error) => console.error("[maintenance-pipeline] autopilot assignment failed", error));
}
