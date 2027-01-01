/**
 * Offers a job to a maintenance team: one person at a time, or everyone at once.
 * Every offer has a reply deadline. When nobody is left to wait for, managers are told once.
 */
import { and, desc, eq, exists, gt, inArray, isNotNull, isNull, notExists, notInArray, or, sql } from "drizzle-orm";
import { isCompanyModuleEnabled } from "@shared/companyModules";
import { db } from "../db";
import { storage } from "../storage";
import {
  maintenanceRequests,
  organizations,
  workOrderAcceptTokens,
  workOrderAssignmentAttempts,
  workOrders,
  type MaintenanceRequest,
  type WorkOrder,
  type WorkOrderAssignmentAttempt,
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
import { skillMatchesCategory } from "./availabilityLogic";
import { notifyAssignmentEvent } from "./assignmentNotifications";
import { baseAppUrl, escapeHtml, repairContacts, tellInApp } from "./notifyMaintenanceAdmins";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const attemptsTable = workOrderAssignmentAttempts;
const HOUR_MS = 3_600_000;
const CLOSED_REQUESTS = ["completed", "closed"] as const;

const london = (date: Date, dateStyle: "long" | "medium") =>
  new Intl.DateTimeFormat("en-GB", { dateStyle, timeStyle: "short", timeZone: "Europe/London" }).format(date);

/** Runs with the work order locked, so an answer, a deadline and a second server cannot collide. */
export function lockOffers<T>(
  workOrderId: string,
  run: (tx: Tx, workOrder: WorkOrder | undefined, attempts: WorkOrderAssignmentAttempt[]) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    const [workOrder] = await tx.select().from(workOrders).where(eq(workOrders.id, workOrderId)).for("update");
    const attempts = await tx.select().from(attemptsTable).where(eq(attemptsTable.workOrderId, workOrderId)).orderBy(attemptsTable.createdAt);
    return run(tx, workOrder, attempts);
  });
}

const needsSomeone = (workOrder: WorkOrder) => !workOrder.assignedToId && !["completed", "rejected"].includes(workOrder.status);
const isOpen = (attempt: WorkOrderAssignmentAttempt, now: Date) =>
  attempt.status === "offered" && attempt.respondBy !== null && attempt.respondBy > now;
const latestRound = (attempts: WorkOrderAssignmentAttempt[]) => Math.max(1, ...attempts.map((a) => a.round));

async function closeOverdue(tx: Tx, attempts: WorkOrderAssignmentAttempt[], now: Date) {
  const overdue = attempts.filter((a) => a.status === "offered" && !isOpen(a, now)).map((a) => a.id);
  if (overdue.length) {
    await tx.update(attemptsTable).set({ status: "expired", resolvedAt: now }).where(inArray(attemptsTable.id, overdue));
  }
}

/** The job has been taken: the person who accepted, even if late, and everyone else who was asked. */
export async function settleAccepted(tx: Tx, workOrderId: string, teamMemberId: string) {
  const [mine] = await tx
    .select({ id: attemptsTable.id })
    .from(attemptsTable)
    .where(and(eq(attemptsTable.workOrderId, workOrderId), eq(attemptsTable.teamMemberId, teamMemberId)))
    .orderBy(desc(attemptsTable.round), desc(attemptsTable.createdAt))
    .limit(1);
  const resolvedAt = new Date();
  if (mine) await tx.update(attemptsTable).set({ status: "accepted", resolvedAt }).where(eq(attemptsTable.id, mine.id));
  await tx
    .update(attemptsTable)
    .set({ status: "closed", resolvedAt })
    .where(and(eq(attemptsTable.workOrderId, workOrderId), eq(attemptsTable.status, "offered")));
}

/** One hour for urgent jobs (or the company's own setting), a day for the rest. */
async function replyTimeMs(organizationId: string, priority: string | null | undefined) {
  if (priority !== "urgent") return 24 * HOUR_MS;
  const { getCurrentPolicy } = await import("../ivy/policyService");
  const { resolveStage1Rules } = await import("../ivy/policyRules");
  const policy = await getCurrentPolicy(organizationId).catch(() => null);
  return resolveStage1Rules(policy?.rulesJson as Record<string, unknown>).contractorAcceptanceTimeoutMinutes * 60_000;
}

/** Moving on without a person pressing anything is automatic assigning: not while locked or paused. */
async function mayAskNextAutomatically(organizationId: string) {
  const { isAccountLocked } = await import("../entitlementService");
  if (await isAccountLocked(organizationId)) return false;
  const { getCurrentPolicy, isIvyEnabledForOrg } = await import("../ivy/policyService");
  if (!(await isIvyEnabledForOrg(organizationId))) return true;
  // Practice mode is not a reason to stop: these offers were already sent for real.
  return !(await getCurrentPolicy(organizationId)).pauseAutomation;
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

/** Emails and texts one person. Returns why it could not reach them, or null when something was sent. */
async function sendOffer(
  workOrder: WorkOrder,
  request: MaintenanceRequest,
  member: TeamMemberOfferRow,
  attempt: WorkOrderAssignmentAttempt,
): Promise<string | null> {
  const email = memberEmail(member);
  const phone = memberPhone(member);
  if (!email && !phone) return "No email address or phone number";

  const property = request.propertyId ? await storage.getProperty(request.propertyId) : null;
  const block = request.blockId ? await storage.getBlock(request.blockId).catch(() => null) : null;
  const propertyName = property?.name || block?.name || undefined;
  const organization = await storage.getOrganization(workOrder.organizationId).catch(() => null);
  const { rawToken, tokenRow } = await createAcceptTokenForMember({ organizationId: workOrder.organizationId, workOrderId: workOrder.id, member });
  const acceptUrl = workOrderAcceptUrl(rawToken);
  const problems: string[] = [];
  let sent = false;

  if (email) {
    try {
      const { sendWorkOrderAcceptOfferEmail } = await import("../resend");
      await sendWorkOrderAcceptOfferEmail({
        to: email,
        recipientName: memberDisplayName(member),
        acceptUrl,
        replyBy: london(attempt.respondBy!, "long"),
        toWholeTeam: attempt.mode === "team",
        workOrder: {
          id: workOrder.id,
          maintenanceTitle: request.title,
          maintenanceDescription: request.description || undefined,
          priority: request.priority,
          propertyName,
          address: property?.address || block?.address || undefined,
          category: request.category || undefined,
          reportedAt: request.createdAt || null,
          companyName: organization?.brandingName || organization?.name || undefined,
          photoUrls: Array.isArray(request.photoUrls) ? request.photoUrls : [],
          slaDue: workOrder.slaDue || null,
          costEstimate: workOrder.costEstimate || null,
        },
      });
      await db.update(workOrderAcceptTokens).set({ emailSentAt: new Date() }).where(eq(workOrderAcceptTokens.id, tokenRow.id));
      sent = true;
    } catch (error: any) {
      console.error(`[wo-offer] email failed wo=${workOrder.id}:`, error?.message || error);
      problems.push("the email could not be sent");
    }
  }
  if (phone) {
    const { sendWorkOrderAcceptOfferSms } = await import("../smsService");
    const texted = await sendWorkOrderAcceptOfferSms({
      organizationId: workOrder.organizationId,
      workOrderId: workOrder.id,
      teamMemberId: member.id,
      phone,
      attemptId: attempt.id,
      text: `Inspect360: New job "${request.title}"${propertyName ? ` at ${propertyName}` : ""}. Priority ${request.priority}. Reply by ${london(attempt.respondBy!, "medium")}: ${acceptUrl}`,
    });
    if (texted) sent = true;
    else problems.push("the text message could not be sent");
  }
  if (sent) return null;
  const reason = problems.join(" and ");
  return reason.charAt(0).toUpperCase() + reason.slice(1);
}

/** Sends the offer and records it when it could not be delivered. */
async function deliver(workOrder: WorkOrder, request: MaintenanceRequest, member: TeamMemberOfferRow, attempt: WorkOrderAssignmentAttempt) {
  const problem = await sendOffer(workOrder, request, member, attempt).catch((error) => {
    console.error(`[wo-offer] offer failed wo=${workOrder.id}:`, error);
    return "The offer could not be sent";
  });
  if (!problem) return true;
  await db
    .update(attemptsTable)
    .set({ status: "undelivered", rejectReason: problem, resolvedAt: new Date() })
    .where(and(eq(attemptsTable.id, attempt.id), eq(attemptsTable.status, "offered")));
  await appendWorkOrderEvent({
    organizationId: workOrder.organizationId,
    workOrderId: workOrder.id,
    eventType: "assignment_offer_undelivered",
    payload: { teamMemberId: member.id, attemptId: attempt.id, problem },
  });
  return false;
}

const newAttempt = (workOrder: WorkOrder, member: TeamMemberOfferRow, mode: "one" | "team", round: number, now: Date, replyMs: number) => ({
  organizationId: workOrder.organizationId,
  workOrderId: workOrder.id,
  teamMemberId: member.id,
  memberName: memberDisplayName(member),
  assignedToId: resolveWorkOrderAssigneeIds(member).assignedToId,
  mode,
  round,
  respondBy: new Date(now.getTime() + replyMs),
  createdAt: now,
});

/** Asks the best person who has not been asked yet, skipping anyone who cannot be reached. */
export async function offerWorkOrderToNextMember(input: {
  organizationId: string;
  workOrderId: string;
  category?: string | null;
  now?: Date;
  /** "Ask again": people who did not answer may be asked once more. */
  newRound?: boolean;
  /** Managers are not emailed for each step, only when nobody is left. */
  quiet?: boolean;
}): Promise<{ offered: boolean; teamMemberId?: string; memberName?: string; reason?: string }> {
  const workOrder = await storage.getWorkOrder(input.workOrderId);
  if (!workOrder || workOrder.organizationId !== input.organizationId) {
    return { offered: false, reason: "work_order_not_found" };
  }
  if (workOrder.assignedToId) {
    return { offered: false, reason: "already_assigned" };
  }
  if (!workOrder.teamId) {
    if (!input.quiet) {
      await notifyAssignmentEvent({
        organizationId: input.organizationId,
        event: "manual_assignment_required",
        workOrderId: workOrder.id,
        maintenanceRequestId: workOrder.maintenanceRequestId,
        title: "Work order needs manual assignment",
        detail: "No team covers this type of repair, so it could not be offered automatically. Please assign it yourself.",
      });
    }
    return { offered: false, reason: "no_team" };
  }
  const request = await storage.getMaintenanceRequest(workOrder.maintenanceRequestId);
  if (!request) return { offered: false, reason: "request_missing" };
  const replyMs = await replyTimeMs(input.organizationId, request.priority);
  const members = (await storage.getTeamMembers(workOrder.teamId)) as TeamMemberOfferRow[];
  const everyone = await buildCandidatesForTeam({ teamId: workOrder.teamId, excludedMemberIds: [], now: input.now });

  let startRound = input.newRound === true;
  for (;;) {
    const now = input.now ?? new Date();
    const step = await lockOffers(workOrder.id, async (tx, current, attempts) => {
      if (!current || !needsSomeone(current)) return { stop: "already_assigned" };
      if (attempts.some((a) => isOpen(a, now))) return { stop: "waiting" };
      await closeOverdue(tx, attempts, now);
      const round = latestRound(attempts) + (startRound ? 1 : 0);
      const asked = attempts.filter((a) => a.round === round);
      const skip = new Set([...asked, ...attempts.filter((a) => a.status === "rejected")].map((a) => a.teamMemberId));
      const picked = pickAssignmentCandidate({
        category: input.category ?? request.category,
        candidates: everyone.map((candidate) => ({ ...candidate, excluded: skip.has(candidate.teamMemberId) })),
      });
      const member = picked && members.find((m) => m.id === picked.teamMemberId);
      if (!member) return { stop: "no_eligible_member", asked: asked.length > 0 };
      await revokeActiveAcceptTokens(current.id, tx);
      const [attempt] = await tx.insert(attemptsTable).values(newAttempt(current, member, "one", round, now, replyMs)).returning();
      await tx
        .update(workOrders)
        .set({ status: "pending_acceptance", updatedAt: new Date(), offerAlertSentAt: null })
        .where(eq(workOrders.id, current.id));
      return { attempt, member, first: attempts.length === 0 };
    });

    if (!("attempt" in step) || !step.attempt) {
      if (step.stop !== "no_eligible_member" || startRound) return { offered: false, reason: step.stop };
      if (step.asked) {
        await tellManagersNobodyAccepted(workOrder.id);
      } else {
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
          title: request.title,
          priority: request.priority,
          detail: "Nobody in the team is free for this job right now, because of their skills, working hours or certificates. Please assign it yourself.",
        });
      }
      return { offered: false, reason: "no_eligible_member" };
    }

    startRound = false;
    const { attempt, member, first } = step;
    if (!(await deliver(workOrder, request, member, attempt))) continue;
    await appendWorkOrderEvent({
      organizationId: input.organizationId,
      workOrderId: workOrder.id,
      eventType: first ? "assignment_offered" : "assignment_reassigned",
      payload: { teamMemberId: member.id, attemptId: attempt.id },
    });
    if (!input.quiet) {
      await notifyAssignmentEvent({
        organizationId: input.organizationId,
        event: first ? "assignment_offer" : "assignment_reassigned",
        workOrderId: workOrder.id,
        maintenanceRequestId: workOrder.maintenanceRequestId,
        title: request.title,
        priority: request.priority,
        detail: `Offer sent to ${memberDisplayName(member)}.`,
      });
    }
    return { offered: true, teamMemberId: member.id, memberName: memberDisplayName(member) };
  }
}

/**
 * Asks everyone in the team who can take the job, at once. The first to accept gets it.
 * The same rules as asking one at a time: the right skills, in working hours, not off, certificates in date.
 */
export async function offerWorkOrderToTeam(input: { organizationId: string; workOrderId: string; newRound?: boolean; now?: Date; quiet?: boolean }) {
  const workOrder = await storage.getWorkOrder(input.workOrderId);
  if (!workOrder?.teamId || workOrder.organizationId !== input.organizationId) return { offered: false, reason: "no_team" };
  const request = await storage.getMaintenanceRequest(workOrder.maintenanceRequestId);
  if (!request) return { offered: false, reason: "request_missing" };
  const now = input.now ?? new Date();
  const replyMs = await replyTimeMs(input.organizationId, request.priority);
  const members = (await storage.getTeamMembers(workOrder.teamId)) as TeamMemberOfferRow[];
  const canTake = new Set(
    (await buildCandidatesForTeam({ teamId: workOrder.teamId, excludedMemberIds: [], now: input.now }))
      .filter((candidate) => candidate.available && skillMatchesCategory(candidate.skills, request.category))
      .map((candidate) => candidate.teamMemberId),
  );

  const step = await lockOffers(workOrder.id, async (tx, current, attempts) => {
    if (!current || !needsSomeone(current)) return { stop: "already_assigned" };
    if (attempts.some((a) => isOpen(a, now))) return { stop: "waiting" };
    const refused = new Set(attempts.filter((a) => a.status === "rejected").map((a) => a.teamMemberId));
    const ask = members.filter((member) => !refused.has(member.id) && canTake.has(member.id));
    if (!ask.length) return { stop: "no_eligible_member" };
    await closeOverdue(tx, attempts, now);
    await revokeActiveAcceptTokens(current.id, tx);
    const round = latestRound(attempts) + (input.newRound ? 1 : 0);
    const added = await tx.insert(attemptsTable).values(ask.map((member) => newAttempt(current, member, "team", round, now, replyMs))).returning();
    await tx.update(workOrders).set({ offerAlertSentAt: null, updatedAt: new Date() }).where(eq(workOrders.id, current.id));
    return { added };
  });
  if (!step.added) {
    if (step.stop === "no_eligible_member" && !input.quiet) {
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
        title: request.title,
        priority: request.priority,
        detail: "Nobody in the team is free for this job right now, because of their skills, working hours or certificates. Please assign it yourself.",
      });
    }
    return { offered: false, reason: step.stop };
  }

  for (const attempt of step.added) {
    await deliver(workOrder, request, members.find((m) => m.id === attempt.teamMemberId)!, attempt);
  }
  const waiting = await settleTeamOffer(workOrder.id, now);
  return { offered: waiting };
}

/** Tells managers when nobody in the team is left to wait for. True while someone can still answer. */
async function settleTeamOffer(workOrderId: string, now = new Date()): Promise<boolean> {
  const state = await lockOffers(workOrderId, async (tx, current, attempts) => {
    if (!current || !needsSomeone(current)) return "taken";
    if (attempts.some((a) => isOpen(a, now))) return "waiting";
    await closeOverdue(tx, attempts, now);
    return "silent";
  });
  if (state === "silent") await tellManagersNobodyAccepted(workOrderId);
  return state !== "silent";
}

const OUTCOME: Record<string, string> = {
  offered: "waiting for an answer",
  accepted: "accepted",
  rejected: "said no",
  expired: "did not answer",
  undelivered: "could not be reached",
  closed: "no longer needed",
};

/** Once per round, in the app and by email. */
async function tellManagersNobodyAccepted(workOrderId: string) {
  const [workOrder] = await db
    .update(workOrders)
    .set({ offerAlertSentAt: new Date() })
    .where(and(eq(workOrders.id, workOrderId), isNull(workOrders.offerAlertSentAt), isNull(workOrders.assignedToId)))
    .returning();
  if (!workOrder) return;
  const request = await storage.getMaintenanceRequest(workOrder.maintenanceRequestId);
  if (!request) return;
  const offers = await listOffers(workOrderId);
  const round = Math.max(1, ...offers.offers.map((offer) => offer.round));
  const lines = offers.offers
    .filter((offer) => offer.round === round)
    .map((offer) => `${offer.name}: ${OUTCOME[offer.status] ?? offer.status}${offer.note ? ` (${offer.note})` : ""}`);
  await appendWorkOrderEvent({ organizationId: workOrder.organizationId, workOrderId, eventType: "assignment_nobody_accepted", payload: { round } });
  await tellManagers(workOrder.organizationId, {
    title: "Nobody has accepted a job",
    message: request.title,
    lines: [request.title, ...lines],
    next: "Open the work order to ask again or assign someone yourself.",
    path: `/maintenance/work-orders/${workOrder.id}`,
    maintenanceRequestId: request.id,
    workOrderId: workOrder.id,
  });
}

async function tellManagers(
  organizationId: string,
  input: { title: string; message: string; lines: string[]; next: string; path: string; maintenanceRequestId: string; workOrderId: string | null },
) {
  const { sendEmail } = await import("../resend");
  const link = `${baseAppUrl()}${input.path}`;
  for (const person of await repairContacts(organizationId)) {
    await tellInApp(person, "job_offer_unanswered", input.title, input.message, input.maintenanceRequestId, { workOrderId: input.workOrderId })
      .catch((error) => console.error("[wo-offer] app notification failed:", error));
    if (!person.email?.trim()) continue;
    await sendEmail({
      to: person.email.trim(),
      subject: `${input.title}: ${input.message}`.replace(/[\r\n]+/g, " "),
      text: [`${input.title}.`, "", ...input.lines, "", input.next, link].join("\n"),
      html: `<div style="font-family:system-ui,sans-serif;line-height:1.5;color:#111">
        <p><strong>${escapeHtml(input.title)}</strong></p>
        ${input.lines.map((line) => `<p style="margin:0 0 6px">${escapeHtml(line)}</p>`).join("")}
        <p>${escapeHtml(input.next)}</p>
        <p><a href="${escapeHtml(link)}" style="color:#0f766e;font-weight:600">Open</a></p>
      </div>`,
    }).catch((error) => console.error("[wo-offer] manager email failed:", error?.message || error));
  }
}

export async function rejectWorkOrderOffer(input: {
  tokenRow: { id: string; workOrderId: string; organizationId: string; teamMemberId: string };
  reason?: string | null;
}): Promise<{ ok: true; reoffered: boolean } | { ok: false; reason: string }> {
  const { tokenRow } = input;
  const now = new Date();
  const outcome = await lockOffers(tokenRow.workOrderId, async (tx, workOrder, attempts) => {
    if (!workOrder || workOrder.organizationId !== tokenRow.organizationId) return { problem: "not_found" };
    if (workOrder.assignedToId || workOrder.status !== "pending_acceptance") return { problem: "not_pending" };
    const mine = attempts.filter((a) => a.teamMemberId === tokenRow.teamMemberId).pop();
    const answer = { status: "rejected", rejectReason: input.reason || null, resolvedAt: now };
    if (mine) {
      await tx.update(attemptsTable).set(answer).where(eq(attemptsTable.id, mine.id));
    } else {
      // Asked with the whole team before offers were recorded.
      await tx.insert(attemptsTable).values({ organizationId: workOrder.organizationId, workOrderId: workOrder.id, teamMemberId: tokenRow.teamMemberId, mode: "team", createdAt: now, ...answer });
    }
    await tx.update(workOrderAcceptTokens).set({ revokedAt: now }).where(eq(workOrderAcceptTokens.id, tokenRow.id));
    return { workOrder, mode: mine?.mode ?? "team", recorded: Boolean(mine?.respondBy) };
  });
  if (!outcome.workOrder) return { ok: false, reason: outcome.problem };

  const { workOrder } = outcome;
  await appendWorkOrderEvent({
    organizationId: tokenRow.organizationId,
    workOrderId: workOrder.id,
    eventType: "assignment_rejected",
    payload: { teamMemberId: tokenRow.teamMemberId, reason: input.reason || null },
  });
  const request = await storage.getMaintenanceRequest(workOrder.maintenanceRequestId);
  await notifyAssignmentEvent({
    organizationId: tokenRow.organizationId,
    event: "assignment_rejected",
    workOrderId: workOrder.id,
    maintenanceRequestId: workOrder.maintenanceRequestId,
    title: request?.title || "Work order",
    priority: request?.priority,
    detail: input.reason || "Team member rejected the offer.",
  });

  if (outcome.mode === "team") {
    // The rest of the team can still accept.
    if (outcome.recorded) await settleTeamOffer(workOrder.id, now);
    return { ok: true, reoffered: false };
  }
  const next = await offerWorkOrderToNextMember({ organizationId: tokenRow.organizationId, workOrderId: workOrder.id, category: request?.category });
  return { ok: true, reoffered: next.offered };
}

export async function replyDeadline(workOrderId: string, teamMemberId: string): Promise<Date | null> {
  const [row] = await db
    .select({ respondBy: attemptsTable.respondBy })
    .from(attemptsTable)
    .where(and(eq(attemptsTable.workOrderId, workOrderId), eq(attemptsTable.teamMemberId, teamMemberId)))
    .orderBy(desc(attemptsTable.createdAt))
    .limit(1);
  return row?.respondBy ?? null;
}

/** Who has been asked, newest first, and whether staff can ask again now. */
export async function listOffers(workOrderId: string, now = new Date()) {
  const workOrder = await storage.getWorkOrder(workOrderId);
  const attempts = await db.select().from(attemptsTable).where(eq(attemptsTable.workOrderId, workOrderId)).orderBy(desc(attemptsTable.createdAt), attemptsTable.memberName);
  return {
    canAskAgain: Boolean(workOrder?.teamId && workOrder.status === "pending_acceptance" && needsSomeone(workOrder) && !attempts.some((a) => isOpen(a, now))),
    offers: attempts.map((a) => ({
      id: a.id,
      name: a.memberName || "Team member",
      status: a.status,
      note: a.rejectReason,
      round: a.round,
      askedAt: a.createdAt,
      replyBy: a.respondBy,
      answeredAt: a.resolvedAt,
    })),
  };
}

export type OfferSummary = {
  /** waiting: someone can still answer. no_answer: everyone asked has declined or run out of time. */
  state: "waiting" | "no_answer";
  /** Who is being waited for, or who was last asked. */
  names: string[];
  /** The earliest time an open offer runs out. */
  replyBy: Date | null;
};

/** For lists of jobs: who each unassigned job has been offered to, and until when. */
export async function offerSummaries(workOrderIds: string[], now = new Date()): Promise<Map<string, OfferSummary>> {
  const summaries = new Map<string, OfferSummary>();
  if (!workOrderIds.length) return summaries;
  const attempts = await db.select().from(attemptsTable).where(inArray(attemptsTable.workOrderId, workOrderIds)).orderBy(attemptsTable.createdAt);
  const byJob = new Map<string, WorkOrderAssignmentAttempt[]>();
  for (const attempt of attempts) byJob.set(attempt.workOrderId, [...(byJob.get(attempt.workOrderId) ?? []), attempt]);
  for (const [workOrderId, list] of byJob) {
    const open = list.filter((attempt) => isOpen(attempt, now));
    const shown = open.length ? open : list.filter((attempt) => attempt.round === latestRound(list));
    summaries.set(workOrderId, {
      state: open.length ? "waiting" : "no_answer",
      names: Array.from(new Set(shown.map((attempt) => attempt.memberName || "Team member"))),
      replyBy: open.length ? new Date(Math.min(...open.map((attempt) => attempt.respondBy!.getTime()))) : null,
    });
  }
  return summaries;
}

/** Starts again with everyone who has not said no. Returns a message for the screen when that is not possible. */
export async function askAgain(organizationId: string, workOrderId: string): Promise<string | null> {
  const [last] = await db.select({ mode: attemptsTable.mode }).from(attemptsTable).where(eq(attemptsTable.workOrderId, workOrderId)).orderBy(desc(attemptsTable.createdAt)).limit(1);
  const options = { organizationId, workOrderId, newRound: Boolean(last) };
  const result = last?.mode === "one" ? await offerWorkOrderToNextMember({ ...options, quiet: true }) : await offerWorkOrderToTeam({ ...options, quiet: true });
  if (result.offered) return null;
  switch ("reason" in result ? result.reason : undefined) {
    case "waiting":
      return "Someone still has time to answer.";
    case "already_assigned":
      return "This job has already been assigned.";
    case "no_team":
      return "Choose a maintenance team for this job first.";
    case "no_eligible_member":
      return "Nobody else in this team can take the job right now. Assign someone yourself or choose another team.";
    default:
      return "The offer could not be delivered to anyone in this team. Check their email addresses and phone numbers.";
  }
}

const recordedOffer = () =>
  db.select({ one: sql`1` }).from(attemptsTable).where(and(eq(attemptsTable.workOrderId, workOrders.id), isNotNull(attemptsTable.respondBy)));

/** Jobs still waiting for someone, for repairs that are still open. */
const stillWaiting = () =>
  and(
    eq(workOrders.status, "pending_acceptance"),
    isNull(workOrders.assignedToId),
    isNull(workOrders.offerAlertSentAt),
    exists(
      db.select({ one: sql`1` }).from(maintenanceRequests).where(and(eq(maintenanceRequests.id, workOrders.maintenanceRequestId), notInArray(maintenanceRequests.status, [...CLOSED_REQUESTS]))),
    ),
  );

/** Jobs offered before deadlines existed get no new offers. Managers get one summary of them. */
async function summariseOlderJobs(organizationId: string) {
  const jobs = await db
    .update(workOrders)
    .set({ offerAlertSentAt: new Date() })
    .where(and(
      eq(workOrders.organizationId, organizationId),
      stillWaiting(),
      exists(db.select({ one: sql`1` }).from(workOrderAcceptTokens).where(eq(workOrderAcceptTokens.workOrderId, workOrders.id))),
      notExists(recordedOffer()),
    ))
    .returning();
  if (!jobs.length) return;
  const requests = await db.select().from(maintenanceRequests).where(inArray(maintenanceRequests.id, jobs.map((job) => job.maintenanceRequestId)));
  const titles = requests.map((request) => request.title);
  const only = jobs.length === 1 ? jobs[0] : null;
  await tellManagers(organizationId, {
    title: only ? "Nobody has accepted a job" : `Nobody has accepted ${jobs.length} jobs`,
    message: titles.slice(0, 3).join("; ") + (titles.length > 3 ? ` and ${titles.length - 3} more` : ""),
    lines: [...titles.slice(0, 50), ...(titles.length > 50 ? [`And ${titles.length - 50} more.`] : [])],
    next: "Open each work order to ask again or assign someone yourself.",
    path: only ? `/maintenance/work-orders/${only.id}` : "/maintenance?tab=work-orders",
    maintenanceRequestId: requests[0].id,
    workOrderId: only?.id ?? null,
  });
}

/** Moves on from offers whose deadline has passed. */
export async function checkJobOffers(now = new Date()) {
  // Assigned some other way: nobody needs to answer any more.
  await db
    .update(attemptsTable)
    .set({ status: "closed", resolvedAt: now })
    .where(and(
      eq(attemptsTable.status, "offered"),
      exists(db.select({ one: sql`1` }).from(workOrders).where(and(eq(workOrders.id, attemptsTable.workOrderId), or(isNotNull(workOrders.assignedToId), inArray(workOrders.status, ["completed", "rejected"]))))),
    ));

  const orgIds = await db.selectDistinct({ id: workOrders.organizationId }).from(workOrders).where(stillWaiting());
  if (!orgIds.length) return;
  const { getCompanyModulePlanContext } = await import("../billing/companyModulePlanLocks");
  const orgs = await db.select().from(organizations).where(inArray(organizations.id, orgIds.map((row) => row.id)));
  for (const org of orgs) {
    try {
      if (org.isActive === false || !isCompanyModuleEnabled(org, "maintenance", await getCompanyModulePlanContext(org.id))) continue;
      await summariseOlderJobs(org.id);
      const overdue = await db
        .select()
        .from(workOrders)
        .where(and(
          eq(workOrders.organizationId, org.id),
          stillWaiting(),
          exists(recordedOffer()),
          notExists(db.select({ one: sql`1` }).from(attemptsTable).where(and(eq(attemptsTable.workOrderId, workOrders.id), eq(attemptsTable.status, "offered"), gt(attemptsTable.respondBy, now)))),
        ));
      if (!overdue.length) continue;
      const mayAsk = await mayAskNextAutomatically(org.id);
      for (const job of overdue) await moveOn(job, mayAsk, now).catch((error) => console.error(`[wo-offer] check failed wo=${job.id}:`, error));
    } catch (error) {
      console.error(`[wo-offer] check failed org=${org.id}:`, error);
    }
  }
}

async function moveOn(job: WorkOrder, mayAsk: boolean, now: Date) {
  const [last] = await db.select({ mode: attemptsTable.mode }).from(attemptsTable).where(eq(attemptsTable.workOrderId, job.id)).orderBy(desc(attemptsTable.createdAt)).limit(1);
  if (last?.mode === "one" && mayAsk) {
    await offerWorkOrderToNextMember({ organizationId: job.organizationId, workOrderId: job.id, now, quiet: true });
  } else {
    await settleTeamOffer(job.id, now);
  }
}

let checking = false;
export function startJobOfferChecks() {
  const run = async () => {
    if (checking) return;
    checking = true;
    await checkJobOffers().catch((error) => console.error("[wo-offer] check failed:", error));
    checking = false;
  };
  setTimeout(run, 45_000).unref();
  setInterval(run, 5 * 60_000).unref();
}
