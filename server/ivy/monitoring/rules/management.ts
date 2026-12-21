import { eq, inArray } from "drizzle-orm";
import { db } from "../../../db";
import {
  communityGroups,
  communityPostFlags,
  communityPosts,
  communityThreads,
  contacts,
  creditBatches,
  feedbackSubmissions,
  organizations,
  userDocuments,
  users,
} from "@shared/schema";
import { partnerApplications } from "@shared/partnerProgrammeSchema";
import type { MonitorCandidate } from "../../monitorService";
import { asDate, daysBetween, finding } from "../helpers";
import type { ScanContext } from "../types";

export async function scanManagement(ctx: ScanContext): Promise<MonitorCandidate[]> {
  const out: MonitorCandidate[] = [];
  const org = ctx.organizationId;

  const contactRows = await db.select().from(contacts).where(eq(contacts.organizationId, org));
  for (const row of contactRows) {
    if (row.type !== "contractor" && row.type !== "vendor") continue;
    const name = `${row.firstName} ${row.lastName}`.trim() || row.companyName || "Contractor";
    if (row.vettingStatus === "expired" || row.vettingStatus === "rejected") {
      out.push(finding({
        recordType: "contact",
        recordId: row.id,
        alertKind: `vetting_${row.vettingStatus}`,
        module: "contacts",
        severity: "high",
        title: `Contractor vetting ${row.vettingStatus}: ${name}`,
        reason: `${name} cannot be treated as an approved contractor.`,
        recommendedAction: "Update the contractor vetting record.",
        href: `/contacts?contactId=${row.id}`,
        status: row.vettingStatus,
        relatedLabel: name,
      }));
    }
    const insurance = asDate(row.insuranceExpiryDate);
    if (insurance && insurance <= new Date(ctx.now.getTime() + 30 * 24 * 60 * 60 * 1000)) {
      out.push(finding({
        recordType: "contact",
        recordId: row.id,
        alertKind: insurance < ctx.now ? "insurance_expired" : "insurance_expiring",
        module: "contacts",
        severity: insurance < ctx.now ? "high" : "medium",
        title: `Contractor insurance ${insurance < ctx.now ? "expired" : "expiring"}: ${name}`,
        reason: insurance < ctx.now
          ? `${name}'s insurance has expired.`
          : `${name}'s insurance expires within 30 days.`,
        recommendedAction: "Request renewed insurance evidence.",
        href: `/contacts?contactId=${row.id}`,
        status: row.vettingStatus,
        relatedLabel: name,
        dueAt: insurance,
      }));
    }
  }

  const docs = await db.select().from(userDocuments).where(eq(userDocuments.organizationId, org));
  const staff = await db.select().from(users).where(eq(users.organizationId, org));
  const staffById = new Map(staff.map((row) => [row.id, row]));
  for (const doc of docs) {
    const expiry = asDate(doc.expiryDate);
    if (!expiry || expiry >= ctx.now) continue;
    const person = staffById.get(doc.userId);
    const name = person ? `${person.firstName || ""} ${person.lastName || ""}`.trim() || person.email : "Team member";
    out.push(finding({
      recordType: "user_document",
      recordId: doc.id,
      alertKind: "certificate_expired",
      module: "team",
      severity: "high",
      title: `Expired certificate: ${doc.documentName}`,
      reason: `${name}'s ${doc.documentName} has expired.`,
      recommendedAction: "Upload a renewed certificate.",
      href: `/team?userId=${doc.userId}`,
      status: "expired",
      relatedLabel: name,
      dueAt: expiry,
      assigneeUserId: doc.userId,
    }));
  }

  for (const person of staff) {
    if (person.isActive !== false) continue;
    if (person.role === "tenant") continue;
    out.push(finding({
      recordType: "user",
      recordId: person.id,
      alertKind: "inactive_account",
      module: "team",
      severity: "low",
      title: `Inactive account: ${person.email}`,
      reason: "This staff account is inactive.",
      recommendedAction: "Reassign any open work and confirm the account should stay disabled.",
      href: `/team?userId=${person.id}`,
      status: "inactive",
      relatedLabel: person.email,
      assigneeUserId: person.id,
    }));
  }

  if (ctx.modules.tenancies) {
    const groups = await db.select().from(communityGroups).where(eq(communityGroups.organizationId, org));
    for (const group of groups) {
      if (group.status !== "pending") continue;
      out.push(finding({
        recordType: "community_group",
        recordId: group.id,
        alertKind: "group_pending",
        module: "community",
        severity: "medium",
        title: `Community group awaiting review: ${group.name}`,
        reason: "A tenant community group is waiting for approval.",
        recommendedAction: "Approve or reject the group.",
        href: `/community-moderation?tab=groups&groupId=${group.id}`,
        status: group.status,
        relatedLabel: group.name,
        blockId: group.blockId,
      }));
    }
    const orgGroupIds = groups.map((group) => group.id);
    if (orgGroupIds.length > 0) {
      const threads = await db
        .select({ id: communityThreads.id, groupId: communityThreads.groupId })
        .from(communityThreads)
        .where(inArray(communityThreads.groupId, orgGroupIds));
      const threadIds = new Set(threads.map((row) => row.id));
      const posts = threadIds.size
        ? await db
            .select({ id: communityPosts.id, threadId: communityPosts.threadId })
            .from(communityPosts)
            .where(inArray(communityPosts.threadId, [...threadIds]))
        : [];
      const postIds = new Set(posts.map((row) => row.id));
      const flags = await db.select().from(communityPostFlags);
      for (const flag of flags) {
        if (flag.isResolved) continue;
        const inOrg =
          (flag.threadId && threadIds.has(flag.threadId)) ||
          (flag.postId && postIds.has(flag.postId));
        if (!inOrg) continue;
        out.push(finding({
          recordType: "community_flag",
          recordId: flag.id,
          alertKind: "flag_open",
          module: "community",
          severity: "medium",
          title: `Flagged community content: ${flag.reason}`,
          reason: flag.details || "A community post or thread has an unresolved flag.",
          recommendedAction: "Review the flagged content.",
          href: `/community-moderation?tab=flags&flagId=${flag.id}`,
          status: "unresolved",
        }));
      }
    }
  }

  const feedback = await db
    .select()
    .from(feedbackSubmissions)
    .where(eq(feedbackSubmissions.organizationId, org));
  for (const row of feedback) {
    if (row.status === "completed" || row.status === "rejected") continue;
    out.push(finding({
      recordType: "feedback",
      recordId: row.id,
      alertKind: "feedback_open",
      module: "feedback",
      severity: row.priority === "high" ? "medium" : "low",
      title: row.title,
      reason: `The feedback case is ${row.status.replaceAll("_", " ")}.`,
      recommendedAction: "Open the feedback case for the latest update.",
      href: `/feedback/${row.id}`,
      status: row.status,
      assigneeUserId: row.userId,
      updatedAt: row.updatedAt,
    }));
  }

  const [organization] = await db.select().from(organizations).where(eq(organizations.id, org)).limit(1);
  if (organization) {
    const trialEnd = asDate(organization.trialEndAt);
    if (trialEnd) {
      const days = daysBetween(ctx.now, trialEnd);
      if (days <= 3) {
        out.push(finding({
          recordType: "organization",
          recordId: org,
          alertKind: days < 0 ? "trial_expired" : "trial_ending",
          module: "billing",
          severity: days < 0 ? "urgent" : "high",
          title: days < 0 ? "Trial has ended" : "Trial ending soon",
          reason: days < 0 ? "The organisation trial has ended." : `The trial ends in ${days} days.`,
          recommendedAction: "Review billing and choose a plan.",
          href: "/billing",
          status: organization.subscriptionStatus || "trial",
          dueAt: trialEnd,
        }));
      }
    }
    const batches = await db
      .select()
      .from(creditBatches)
      .where(eq(creditBatches.organizationId, org));
    const remaining = batches.reduce((sum, row) => {
      const expires = asDate(row.expiresAt);
      if (expires && expires < ctx.now) return sum;
      return sum + Number(row.remainingQuantity || 0);
    }, 0);
    const expiredCredits = batches.some((row) => {
      const expires = asDate(row.expiresAt);
      return !!expires && expires < ctx.now && Number(row.remainingQuantity || 0) > 0;
    });
    if (remaining <= 5) {
      out.push(finding({
        recordType: "organization",
        recordId: `${org}:credits`,
        alertKind: remaining <= 0 ? "credits_empty" : "credits_low",
        module: "billing",
        severity: remaining <= 0 ? "high" : "medium",
        title: remaining <= 0 ? "Inspection credits exhausted" : "Inspection credits running low",
        reason: remaining <= 0
          ? "This organisation has no remaining inspection credits."
          : `Only ${remaining} inspection credits remain.`,
        recommendedAction: "Review billing and add credits.",
        href: "/billing",
        status: remaining <= 0 ? "empty" : "low",
      }));
    }
    if (expiredCredits) {
      out.push(finding({
        recordType: "organization",
        recordId: `${org}:credits_expired`,
        alertKind: "credits_expired",
        module: "billing",
        severity: "medium",
        title: "Inspection credits expired",
        reason: "One or more credit batches have expired with unused credits.",
        recommendedAction: "Review billing and remaining credits.",
        href: "/billing",
        status: "expired",
      }));
    }
    if (organization.subscriptionStatus === "inactive" || organization.subscriptionStatus === "cancelled") {
      out.push(finding({
        recordType: "organization",
        recordId: `${org}:subscription`,
        alertKind: "subscription_inactive",
        module: "billing",
        severity: "high",
        title: "Subscription is not active",
        reason: `The organisation subscription is ${organization.subscriptionStatus}.`,
        recommendedAction: "Open billing and restore the subscription.",
        href: "/billing",
        status: organization.subscriptionStatus,
      }));
    }
  }

  const applications = await db
    .select()
    .from(partnerApplications)
    .where(eq(partnerApplications.organizationId, org));
  for (const row of applications) {
    if (row.status !== "pending" && row.status !== "rejected") continue;
    out.push(finding({
      recordType: "partner_application",
      recordId: row.id,
      alertKind: row.status,
      module: "partner",
      severity: row.status === "rejected" ? "medium" : "low",
      title: `Partner application ${row.status}`,
      reason: `The partner programme application for ${row.legalName} is ${row.status}.`,
      recommendedAction: "Open the partner programme page for the latest status.",
      href: "/settings/partner-programme",
      status: row.status,
      relatedLabel: row.legalName,
      updatedAt: row.updatedAt,
    }));
  }

  return out;
}
