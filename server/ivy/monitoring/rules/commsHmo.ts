import { and, eq, inArray } from "drizzle-orm";
import { db } from "../../../db";
import { communicationCases } from "@shared/communicationsSchema";
import { hmoCases, hmoFindings, hmoLicences, hmoTasks } from "@shared/hmoSchema";
import {
  messagingConversations,
  messagingParticipants,
} from "@shared/messagingSchema";
import type { MonitorCandidate } from "../../monitorService";
import { asDate, daysBetween, finding, propertyLabel } from "../helpers";
import type { ScanContext } from "../types";

const OPEN_CASES = [
  "new",
  "triaged",
  "assigned",
  "in_progress",
  "awaiting_tenant",
  "awaiting_approval",
  "awaiting_third_party",
];

export async function scanCommunications(ctx: ScanContext): Promise<MonitorCandidate[]> {
  if (!ctx.modules.communications) return [];
  const rows = await db
    .select()
    .from(communicationCases)
    .where(eq(communicationCases.organizationId, ctx.organizationId));
  const out: MonitorCandidate[] = [];

  for (const row of rows) {
    if (!OPEN_CASES.includes(row.status)) continue;
    const place = propertyLabel(ctx, row.propertyId);
    const href = `/communications/cases/${row.id}`;
    const base = {
      recordType: "communications",
      recordId: row.id,
      module: "communications" as const,
      href,
      status: row.status,
      relatedLabel: `${row.reference} · ${place}`,
      propertyId: row.propertyId,
      blockId: row.blockId,
      assigneeUserId: row.ownerUserId,
      updatedAt: row.updatedAt,
    };
    if (!row.ownerUserId && !row.ownerTeamId) {
      out.push(finding({
        ...base,
        alertKind: "unassigned",
        severity: "medium",
        title: `Unassigned case: ${row.subject}`,
        reason: `${row.reference} has no owner.`,
        recommendedAction: "Assign the case.",
      }));
    }
    if (row.priority === "urgent" || row.priority === "high") {
      out.push(finding({
        ...base,
        alertKind: "urgent_case",
        severity: row.priority === "urgent" ? "urgent" : "high",
        title: row.subject,
        reason: `${row.reference} is marked ${row.priority}.`,
        recommendedAction: "Respond and progress the case.",
      }));
    }
    const firstDue = asDate(row.firstResponseDueAt);
    if (!row.firstResponseAt && firstDue && firstDue < ctx.now) {
      out.push(finding({
        ...base,
        alertKind: "first_response_overdue",
        severity: "high",
        title: `First response overdue: ${row.subject}`,
        reason: `${row.reference} has passed its first-response deadline.`,
        recommendedAction: "Send the first response.",
        dueAt: firstDue,
        windowKey: "overdue",
      }));
    }
    const resolutionDue = asDate(row.resolutionDueAt);
    if (!row.resolvedAt && resolutionDue && resolutionDue < ctx.now) {
      out.push(finding({
        ...base,
        alertKind: "resolution_overdue",
        severity: "high",
        title: `Resolution overdue: ${row.subject}`,
        reason: `${row.reference} has passed its resolution deadline.`,
        recommendedAction: "Resolve the case or update the deadline.",
        dueAt: resolutionDue,
        windowKey: "overdue",
      }));
    }
    if (row.status === "awaiting_tenant" || row.status === "awaiting_approval") {
      out.push(finding({
        ...base,
        alertKind: row.status,
        severity: "medium",
        title: `${row.status === "awaiting_tenant" ? "Awaiting tenant" : "Awaiting approval"}: ${row.subject}`,
        reason: `${row.reference} is ${row.status.replaceAll("_", " ")}.`,
        recommendedAction: row.status === "awaiting_tenant" ? "Chase the tenant reply." : "Review and approve the case action.",
      }));
    }
    const updated = asDate(row.updatedAt);
    if (updated && daysBetween(updated, ctx.now) >= ctx.staleDays) {
      out.push(finding({
        ...base,
        alertKind: "comms_awaiting_response",
        severity: "medium",
        title: `Stale case: ${row.subject}`,
        reason: `${row.reference} has had no update for ${daysBetween(updated, ctx.now)} days.`,
        recommendedAction: "Follow up on the case.",
        windowKey: "stale",
      }));
    }
  }
  return out;
}

export async function scanMessages(ctx: ScanContext): Promise<MonitorCandidate[]> {
  const conversations = await db
    .select()
    .from(messagingConversations)
    .where(eq(messagingConversations.organizationId, ctx.organizationId));
  if (conversations.length === 0) return [];
  const ids = conversations.map((row) => row.id);
  const participants = await db
    .select()
    .from(messagingParticipants)
    .where(inArray(messagingParticipants.conversationId, ids));

  const out: MonitorCandidate[] = [];
  for (const conversation of conversations) {
    if (conversation.maintenanceRequestId) continue;
    const lastMessage = asDate(conversation.lastMessageAt);
    if (!lastMessage) continue;
    for (const participant of participants) {
      if (participant.conversationId !== conversation.id) continue;
      const lastRead = asDate(participant.lastReadAt);
      if (lastRead && lastMessage <= lastRead) continue;
      out.push(finding({
        recordType: "message",
        recordId: `${conversation.id}:${participant.userId}`,
        alertKind: "unread",
        module: "messages",
        severity: "medium",
        title: conversation.title || "Unread message",
        reason: "This conversation has unread messages.",
        recommendedAction: "Open the conversation and reply.",
        href: `/messages/${conversation.id}`,
        status: "unread",
        relatedLabel: conversation.title || "Messages",
        assigneeUserId: participant.userId,
        updatedAt: conversation.lastMessageAt,
      }));
    }
  }
  return out;
}

export async function scanHmo(ctx: ScanContext): Promise<MonitorCandidate[]> {
  if (!ctx.modules.hmo) return [];
  const out: MonitorCandidate[] = [];
  const licences = await db
    .select()
    .from(hmoLicences)
    .where(eq(hmoLicences.organizationId, ctx.organizationId));
  for (const licence of licences) {
    if (licence.lifecycleStatus === "SUPERSEDED") continue;
    const place = propertyLabel(ctx, licence.propertyId);
    const expiry = asDate(licence.expiryDate);
    const href = `/properties/${licence.propertyId}?tab=hmo&licenceId=${licence.id}`;
    if (licence.lifecycleStatus === "EXPIRED_DOCUMENT" || (expiry && expiry < ctx.now)) {
      out.push(finding({
        recordType: "hmo_licence",
        recordId: licence.id,
        alertKind: "licence_expired",
        module: "hmo",
        severity: "urgent",
        title: `HMO licence expired at ${place}`,
        reason: `The HMO licence for ${place} has expired.`,
        recommendedAction: "Start the licence renewal.",
        href,
        status: licence.lifecycleStatus,
        relatedLabel: place,
        dueAt: expiry,
        propertyId: licence.propertyId,
        blockId: ctx.propertyBlock.get(licence.propertyId) ?? null,
        windowKey: "overdue",
      }));
    } else if (expiry) {
      const days = daysBetween(ctx.now, expiry);
      if (days <= 90) {
        out.push(finding({
          recordType: "hmo_licence",
          recordId: licence.id,
          alertKind: "licence_expiring",
          module: "hmo",
          severity: days <= 30 ? "high" : "medium",
          title: `HMO licence expiring at ${place}`,
          reason: `The HMO licence for ${place} expires in ${days} days.`,
          recommendedAction: "Prepare the renewal evidence.",
          href,
          status: licence.lifecycleStatus,
          relatedLabel: place,
          dueAt: expiry,
          propertyId: licence.propertyId,
          blockId: ctx.propertyBlock.get(licence.propertyId) ?? null,
          windowKey: "upcoming",
        }));
      }
    }
    if (licence.lifecycleStatus === "RENEWAL_PENDING_EVIDENCE" || licence.lifecycleStatus === "UNDER_REVIEW") {
      out.push(finding({
        recordType: "hmo_licence",
        recordId: licence.id,
        alertKind: "licence_review",
        module: "hmo",
        severity: "medium",
        title: `HMO licence needs review at ${place}`,
        reason: `The licence is ${String(licence.lifecycleStatus || "under review").replaceAll("_", " ").toLowerCase()}.`,
        recommendedAction: "Upload evidence or complete the licence review.",
        href,
        status: licence.lifecycleStatus,
        relatedLabel: place,
        propertyId: licence.propertyId,
        blockId: ctx.propertyBlock.get(licence.propertyId) ?? null,
      }));
    }
  }

  const cases = await db
    .select()
    .from(hmoCases)
    .where(eq(hmoCases.organizationId, ctx.organizationId));
  for (const row of cases) {
    if (["VERIFIED_CLOSED", "CANCELLED_AS_DUPLICATE"].includes(row.status)) continue;
    const place = propertyLabel(ctx, row.propertyId);
    const due = asDate(row.dueAt);
    out.push(finding({
      recordType: "hmo_case",
      recordId: row.id,
      alertKind: due && due < ctx.now ? "case_overdue" : "case_open",
      module: "hmo",
      severity: row.severity === "CRITICAL" || (due && due < ctx.now) ? "high" : "medium",
      title: `HMO case ${row.caseReference} at ${place}`,
      reason: `The HMO case is ${row.status.replaceAll("_", " ").toLowerCase()}.`,
      recommendedAction: "Open the HMO case and complete the outstanding tasks.",
      href: `/properties/${row.propertyId}?tab=hmo&caseId=${row.id}`,
      status: row.status,
      relatedLabel: place,
      dueAt: due,
      propertyId: row.propertyId,
      blockId: ctx.propertyBlock.get(row.propertyId) ?? null,
      assigneeUserId: row.ownerUserId,
      updatedAt: row.updatedAt,
    }));
  }

  const tasks = await db
    .select()
    .from(hmoTasks)
    .where(eq(hmoTasks.organizationId, ctx.organizationId));
  for (const row of tasks) {
    if (["VERIFIED_CLOSED", "CANCELLED"].includes(row.status)) continue;
    const due = asDate(row.dueAt);
    if (due && due >= ctx.now && row.status !== "OPEN") continue;
    const place = propertyLabel(ctx, row.propertyId);
    out.push(finding({
      recordType: "hmo_task",
      recordId: row.id,
      alertKind: due && due < ctx.now ? "task_overdue" : "task_open",
      module: "hmo",
      severity: due && due < ctx.now ? "high" : "medium",
      title: row.title,
      reason: `HMO task at ${place} is ${row.status.replaceAll("_", " ").toLowerCase()}.`,
      recommendedAction: "Complete or reassign the HMO task.",
      href: `/properties/${row.propertyId}?tab=hmo&taskId=${row.id}`,
      status: row.status,
      relatedLabel: place,
      dueAt: due,
      propertyId: row.propertyId,
      blockId: ctx.propertyBlock.get(row.propertyId) ?? null,
      assigneeUserId: row.assignedUserId,
      updatedAt: row.updatedAt,
    }));
  }

  const findings = await db
    .select()
    .from(hmoFindings)
    .where(and(
      eq(hmoFindings.organizationId, ctx.organizationId),
      inArray(hmoFindings.status, ["CONFIRMED_NON_COMPLIANT", "POTENTIAL_RISK", "EVIDENCE_MISSING", "REQUIRES_HUMAN_REVIEW"]),
    ));
  for (const row of findings) {
    const place = propertyLabel(ctx, row.propertyId);
    out.push(finding({
      recordType: "hmo_finding",
      recordId: row.id,
      alertKind: "finding_open",
      module: "hmo",
      severity: row.severity === "CRITICAL" ? "urgent" : "high",
      title: `HMO finding at ${place}`,
      reason: row.explanation || `HMO finding is ${row.status.replaceAll("_", " ").toLowerCase()}.`,
      recommendedAction: "Review the finding and record the required action.",
      href: `/properties/${row.propertyId}?tab=hmo&findingId=${row.id}${row.checkId ? `&checkId=${encodeURIComponent(row.checkId)}` : ""}`,
      status: row.status,
      relatedLabel: place,
      propertyId: row.propertyId,
      blockId: ctx.propertyBlock.get(row.propertyId) ?? null,
      updatedAt: row.updatedAt,
    }));
  }

  return out;
}
