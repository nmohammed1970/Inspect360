import { and, eq, isNull } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import {
  workOrderAcceptTokens,
  workOrderAssignmentAttempts,
  workOrders,
} from "@shared/schema";
import { resolveWorkOrderAssigneeIds } from "../workOrderAccess";
import {
  createAcceptTokenForMember,
  memberDisplayName,
  memberEmail,
  memberPhone,
  revokeActiveAcceptTokens,
  workOrderAcceptUrl,
  type TeamMemberOfferRow,
} from "./workOrderAcceptOffers";
import { appendWorkOrderEvent } from "./quoteLifecycle";
import {
  countOpenWorkOrders,
  evaluateMemberAvailability,
  lastAssignedAt,
  memberSkills,
} from "./availabilityService";
import { pickAssignmentCandidate, type AssignmentCandidate } from "./assignmentMatcher";
import { notifyAssignmentEvent } from "./assignmentNotifications";

export async function listRejectedMemberIds(workOrderId: string): Promise<string[]> {
  const rows = await db
    .select()
    .from(workOrderAssignmentAttempts)
    .where(eq(workOrderAssignmentAttempts.workOrderId, workOrderId));
  return rows.filter((row) => row.status === "rejected").map((row) => row.teamMemberId);
}

export async function buildCandidatesForTeam(input: {
  teamId: string;
  excludedMemberIds: string[];
  now?: Date;
}): Promise<AssignmentCandidate[]> {
  const members = (await storage.getTeamMembers(input.teamId)) as TeamMemberOfferRow[];
  const excluded = new Set(input.excludedMemberIds);
  const candidates: AssignmentCandidate[] = [];
  for (const member of members) {
    const ids = resolveWorkOrderAssigneeIds(member);
    if (!ids.assignedToId) continue;
    const availability = await evaluateMemberAvailability(member.id, input.now);
    const skills = await memberSkills(member);
    candidates.push({
      teamMemberId: member.id,
      assignedToId: ids.assignedToId,
      skills,
      available: availability.available,
      availabilityReason: availability.reason,
      openWorkOrderCount: await countOpenWorkOrders(ids.assignedToId),
      lastAssignedAt: await lastAssignedAt(ids.assignedToId),
      excluded: excluded.has(member.id),
    });
  }
  return candidates;
}

async function sendSingleOffer(input: {
  organizationId: string;
  workOrderId: string;
  member: TeamMemberOfferRow;
  attemptId: string;
}) {
  const workOrder = await storage.getWorkOrder(input.workOrderId);
  if (!workOrder) return { emailOk: false, smsOk: false };
  const request = await storage.getMaintenanceRequest(workOrder.maintenanceRequestId);
  if (!request) return { emailOk: false, smsOk: false };

  let propertyName: string | undefined;
  if (request.propertyId) {
    const property = await storage.getProperty(request.propertyId);
    propertyName = property?.name || undefined;
  }

  const { rawToken, tokenRow } = await createAcceptTokenForMember({
    organizationId: input.organizationId,
    workOrderId: input.workOrderId,
    member: input.member,
  });
  const acceptUrl = workOrderAcceptUrl(rawToken);
  const recipientName = memberDisplayName(input.member);
  const email = memberEmail(input.member);
  const phone = memberPhone(input.member);

  let emailOk = !email;
  let smsOk = !phone;

  if (email) {
    try {
      const { sendWorkOrderAcceptOfferEmail } = await import("../resend");
      await sendWorkOrderAcceptOfferEmail({
        to: email,
        recipientName,
        acceptUrl,
        workOrder: {
          id: workOrder.id,
          maintenanceTitle: request.title,
          maintenanceDescription: request.description || undefined,
          priority: request.priority,
          propertyName,
          photoUrls: Array.isArray(request.photoUrls) ? request.photoUrls : [],
          slaDue: workOrder.slaDue || null,
          costEstimate: workOrder.costEstimate || null,
        },
      });
      await db
        .update(workOrderAcceptTokens)
        .set({ emailSentAt: new Date() })
        .where(eq(workOrderAcceptTokens.id, tokenRow.id));
      emailOk = true;
    } catch (error: any) {
      console.error(`[wo-offer] email failed wo=${input.workOrderId}:`, error?.message || error);
      await appendWorkOrderEvent({
        organizationId: input.organizationId,
        workOrderId: input.workOrderId,
        eventType: "assignment_offer_email_failed",
        payload: { teamMemberId: input.member.id, error: String(error?.message || error) },
      });
    }
  }

  if (phone) {
    try {
      const { sendWorkOrderAcceptOfferSms } = await import("../smsService");
      await sendWorkOrderAcceptOfferSms({
        organizationId: input.organizationId,
        workOrderId: input.workOrderId,
        teamMemberId: input.member.id,
        phone,
        attemptId: input.attemptId,
        text: `Inspect360: New job "${request.title}"${propertyName ? ` at ${propertyName}` : ""}. Priority ${request.priority}. Accept or reject: ${acceptUrl}`,
      });
      smsOk = true;
    } catch (error: any) {
      console.error(`[wo-offer] SMS failed wo=${input.workOrderId}:`, error?.message || error);
      await appendWorkOrderEvent({
        organizationId: input.organizationId,
        workOrderId: input.workOrderId,
        eventType: "assignment_offer_sms_failed",
        payload: { teamMemberId: input.member.id, error: String(error?.message || error) },
      });
    }
  }

  return { emailOk, smsOk };
}

export async function offerWorkOrderToNextMember(input: {
  organizationId: string;
  workOrderId: string;
  category?: string | null;
  now?: Date;
}): Promise<{ offered: boolean; teamMemberId?: string; reason?: string }> {
  const workOrder = await storage.getWorkOrder(input.workOrderId);
  if (!workOrder || workOrder.organizationId !== input.organizationId) {
    return { offered: false, reason: "work_order_not_found" };
  }
  if (workOrder.assignedToId) {
    return { offered: false, reason: "already_assigned" };
  }
  if (!workOrder.teamId) {
    await notifyAssignmentEvent({
      organizationId: input.organizationId,
      event: "manual_assignment_required",
      workOrderId: workOrder.id,
      maintenanceRequestId: workOrder.maintenanceRequestId,
      title: "Work order needs manual assignment",
      detail: "No team mapped for this request category.",
    });
    return { offered: false, reason: "no_team" };
  }

  await revokeActiveAcceptTokens(workOrder.id);
  const rejected = await listRejectedMemberIds(workOrder.id);
  const candidates = await buildCandidatesForTeam({
    teamId: workOrder.teamId,
    excludedMemberIds: rejected,
    now: input.now,
  });
  const request = await storage.getMaintenanceRequest(workOrder.maintenanceRequestId);
  const picked = pickAssignmentCandidate({
    category: input.category ?? request?.category,
    candidates,
  });

  if (!picked) {
    await db
      .update(workOrders)
      .set({
        assignedToId: null,
        contractorId: null,
        status: "pending_acceptance",
        updatedAt: new Date(),
      })
      .where(and(eq(workOrders.id, workOrder.id), isNull(workOrders.assignedToId)));
    await appendWorkOrderEvent({
      organizationId: input.organizationId,
      workOrderId: workOrder.id,
      eventType: "manual_assignment_required",
      payload: { reason: "no_eligible_member" },
    });
    await notifyAssignmentEvent({
      organizationId: input.organizationId,
      event: "no_available_member",
      workOrderId: workOrder.id,
      maintenanceRequestId: workOrder.maintenanceRequestId,
      title: request?.title || "Work order",
      priority: request?.priority,
      detail: "No available team member matched skill, hours, or certificates. Manual assignment is required.",
    });
    return { offered: false, reason: "no_eligible_member" };
  }

  const members = (await storage.getTeamMembers(workOrder.teamId)) as TeamMemberOfferRow[];
  const member = members.find((m) => m.id === picked.teamMemberId);
  if (!member) return { offered: false, reason: "member_missing" };

  const ids = resolveWorkOrderAssigneeIds(member);
  const [attempt] = await db
    .insert(workOrderAssignmentAttempts)
    .values({
      organizationId: input.organizationId,
      workOrderId: workOrder.id,
      teamMemberId: member.id,
      assignedToId: ids.assignedToId,
      status: "offered",
    })
    .returning();

  await db
    .update(workOrders)
    .set({ status: "pending_acceptance", updatedAt: new Date() })
    .where(eq(workOrders.id, workOrder.id));

  await appendWorkOrderEvent({
    organizationId: input.organizationId,
    workOrderId: workOrder.id,
    eventType: rejected.length ? "assignment_reassigned" : "assignment_offered",
    payload: { teamMemberId: member.id, attemptId: attempt.id },
  });

  await sendSingleOffer({
    organizationId: input.organizationId,
    workOrderId: workOrder.id,
    member,
    attemptId: attempt.id,
  });

  await notifyAssignmentEvent({
    organizationId: input.organizationId,
    event: rejected.length ? "assignment_reassigned" : "assignment_offer",
    workOrderId: workOrder.id,
    maintenanceRequestId: workOrder.maintenanceRequestId,
    title: request?.title || "Work order",
    priority: request?.priority,
    detail: `Offer sent to ${memberDisplayName(member)}.`,
  });

  return { offered: true, teamMemberId: member.id };
}

export async function rejectWorkOrderOffer(input: {
  tokenRow: { id: string; workOrderId: string; organizationId: string; teamMemberId: string };
  reason?: string | null;
}): Promise<{ ok: true; reoffered: boolean } | { ok: false; reason: string }> {
  const workOrder = await storage.getWorkOrder(input.tokenRow.workOrderId);
  if (!workOrder || workOrder.organizationId !== input.tokenRow.organizationId) {
    return { ok: false, reason: "not_found" };
  }
  if (workOrder.assignedToId || workOrder.status !== "pending_acceptance") {
    return { ok: false, reason: "not_pending" };
  }

  const openAttempts = await db
    .select()
    .from(workOrderAssignmentAttempts)
    .where(
      and(
        eq(workOrderAssignmentAttempts.workOrderId, workOrder.id),
        eq(workOrderAssignmentAttempts.teamMemberId, input.tokenRow.teamMemberId),
        eq(workOrderAssignmentAttempts.status, "offered"),
      ),
    );

  for (const attempt of openAttempts) {
    await db
      .update(workOrderAssignmentAttempts)
      .set({
        status: "rejected",
        rejectReason: input.reason || null,
        resolvedAt: new Date(),
      })
      .where(eq(workOrderAssignmentAttempts.id, attempt.id));
  }

  await db
    .update(workOrderAcceptTokens)
    .set({ revokedAt: new Date() })
    .where(eq(workOrderAcceptTokens.id, input.tokenRow.id));

  await appendWorkOrderEvent({
    organizationId: input.tokenRow.organizationId,
    workOrderId: workOrder.id,
    eventType: "assignment_rejected",
    payload: { teamMemberId: input.tokenRow.teamMemberId, reason: input.reason || null },
  });

  const request = await storage.getMaintenanceRequest(workOrder.maintenanceRequestId);
  await notifyAssignmentEvent({
    organizationId: input.tokenRow.organizationId,
    event: "assignment_rejected",
    workOrderId: workOrder.id,
    maintenanceRequestId: workOrder.maintenanceRequestId,
    title: request?.title || "Work order",
    priority: request?.priority,
    detail: input.reason || "Team member rejected the offer.",
  });

  const next = await offerWorkOrderToNextMember({
    organizationId: input.tokenRow.organizationId,
    workOrderId: workOrder.id,
    category: request?.category,
  });

  return { ok: true, reoffered: next.offered };
}

export async function markAttemptAccepted(workOrderId: string, teamMemberId: string) {
  await db
    .update(workOrderAssignmentAttempts)
    .set({ status: "accepted", resolvedAt: new Date() })
    .where(
      and(
        eq(workOrderAssignmentAttempts.workOrderId, workOrderId),
        eq(workOrderAssignmentAttempts.teamMemberId, teamMemberId),
        eq(workOrderAssignmentAttempts.status, "offered"),
      ),
    );
}
