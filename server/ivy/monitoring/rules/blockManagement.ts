import { eq } from "drizzle-orm";
import { db } from "../../../db";
import {
  blockStakeholderRoles,
  bmCompanySecretarialItems,
  bmConsultationRecords,
  bmOwnershipKycReviews,
  bmProjectMilestones,
  bmProjects,
  buildingDocuments,
  clientPacks,
  insurancePolicies,
  legalCases,
  mobilisationItems,
  mobilisationPlans,
  ppmOccurrences,
  ppmPlans,
  riskRegisterItems,
  scBalances,
  scReserveDrawdownApprovals,
} from "@shared/blockManagementSchema";
import { blocks, complianceDocuments, complianceTypeApplicability, contacts } from "@shared/schema";
import { DEFAULT_COMPLIANCE_DOC_TYPES, filterApplicableComplianceTypes } from "@shared/complianceDocTypes";
import type { MonitorCandidate } from "../../monitorService";
import { asDate, daysBetween, finding } from "../helpers";
import type { ScanContext } from "../types";

export async function scanBlockManagement(ctx: ScanContext): Promise<MonitorCandidate[]> {
  if (!ctx.modules.blockManagement) return [];
  const out: MonitorCandidate[] = [];
  const org = ctx.organizationId;

  const plans = await db.select().from(mobilisationPlans).where(eq(mobilisationPlans.organizationId, org));
  for (const plan of plans) {
    if (["approved", "complete", "cancelled"].includes(plan.status)) continue;
    out.push(finding({
      recordType: "mobilisation_plan",
      recordId: plan.id,
      alertKind: "plan_open",
      module: "block_management",
      severity: plan.status === "review_required" ? "high" : "medium",
      title: "Mobilisation plan needs attention",
      reason: `The mobilisation plan is ${plan.status.replaceAll("_", " ")}.`,
      recommendedAction: "Open the mobilisation plan and clear the outstanding items.",
      href: `/block-management/mobilisation/${plan.id}`,
      status: plan.status,
      blockId: plan.blockId,
      dueAt: plan.targetDate,
      assigneeUserId: plan.managerUserId,
      updatedAt: plan.updatedAt,
    }));
  }

  const items = await db.select().from(mobilisationItems).where(eq(mobilisationItems.organizationId, org));
  for (const item of items) {
    if (item.status === "complete" || item.status === "not_applicable") continue;
    if (item.severity !== "critical" && item.status !== "review_required" && item.status !== "missing") continue;
    out.push(finding({
      recordType: "mobilisation_item",
      recordId: item.id,
      alertKind: item.severity === "critical" ? "critical_item" : item.status,
      module: "block_management",
      severity: item.severity === "critical" ? "urgent" : "medium",
      title: item.title,
      reason: `Mobilisation item is ${item.status.replaceAll("_", " ")}.`,
      recommendedAction: "Complete or review the mobilisation item.",
      href: `/block-management/mobilisation/${item.planId}`,
      status: item.status,
      dueAt: item.dueAt,
      assigneeUserId: item.responsibleUserId,
    }));
  }

  const stakeholders = await db.select().from(blockStakeholderRoles).where(eq(blockStakeholderRoles.organizationId, org));
  for (const row of stakeholders) {
    if (row.verificationStatus !== "unverified" && row.verificationStatus !== "rejected") continue;
    out.push(finding({
      recordType: "stakeholder",
      recordId: row.id,
      alertKind: row.verificationStatus,
      module: "block_management",
      severity: row.verificationStatus === "rejected" ? "high" : "medium",
      title: `Stakeholder ${row.verificationStatus}`,
      reason: `A ${row.role} record is ${row.verificationStatus}.`,
      recommendedAction: "Verify or correct the stakeholder record.",
      href: `/block-management/people/${row.id}`,
      status: row.verificationStatus,
      blockId: row.blockId,
      propertyId: row.propertyId,
    }));
  }

  const occurrences = await db.select().from(ppmOccurrences).where(eq(ppmOccurrences.organizationId, org));
  const plansById = new Map(
    (await db.select().from(ppmPlans).where(eq(ppmPlans.organizationId, org))).map((row) => [row.id, row]),
  );
  for (const row of occurrences) {
    if (row.status !== "pending") continue;
    const start = asDate(row.scheduledWindowStart);
    if (!start || start > new Date(ctx.now.getTime() + 14 * 24 * 60 * 60 * 1000)) continue;
    const plan = plansById.get(row.planId);
    out.push(finding({
      recordType: "ppm_occurrence",
      recordId: row.id,
      alertKind: start < ctx.now ? "ppm_overdue" : "ppm_due",
      module: "block_management",
      severity: start < ctx.now ? "high" : "medium",
      title: plan?.title || "PPM visit due",
      reason: start < ctx.now ? "The PPM window has started and the visit is still pending." : "A PPM visit is due within 14 days.",
      recommendedAction: "Emit or complete the PPM visit.",
      href: `/block-management/ppm?planId=${row.planId}&occurrenceId=${row.id}`,
      status: row.status,
      blockId: plan?.blockId ?? null,
      dueAt: start,
    }));
  }

  const contractorIds = [...new Set([...plansById.values()].map((row) => row.contractorContactId).filter(Boolean))] as string[];
  if (contractorIds.length > 0) {
    const contractors = await db.select().from(contacts).where(eq(contacts.organizationId, org));
    const byId = new Map(contractors.map((row) => [row.id, row]));
    for (const plan of plansById.values()) {
      if (!plan.contractorContactId) continue;
      const contractor = byId.get(plan.contractorContactId);
      if (!contractor) continue;
      const insurance = asDate(contractor.insuranceExpiryDate);
      if (["pending", "expired", "rejected"].includes(contractor.vettingStatus) || (insurance && insurance < ctx.now)) {
        out.push(finding({
          recordType: "ppm_plan",
          recordId: plan.id,
          alertKind: "contractor_not_ready",
          module: "block_management",
          severity: "high",
          title: `PPM contractor not ready: ${plan.title}`,
          reason: `The contractor vetting is ${contractor.vettingStatus}${insurance && insurance < ctx.now ? " and insurance has expired" : ""}.`,
          recommendedAction: "Update contractor vetting or insurance before the next PPM visit.",
          href: `/block-management/ppm?planId=${plan.id}`,
          status: contractor.vettingStatus,
          blockId: plan.blockId,
        }));
      }
    }
  }

  const projects = await db.select().from(bmProjects).where(eq(bmProjects.organizationId, org));
  for (const project of projects) {
    if (!["blocked", "rejected"].includes(project.stage)) continue;
    out.push(finding({
      recordType: "bm_project",
      recordId: project.id,
      alertKind: project.stage,
      module: "block_management",
      severity: "high",
      title: project.title,
      reason: `The project stage is ${project.stage}.`,
      recommendedAction: "Open the project and clear the blocker.",
      href: `/block-management/projects/${project.id}`,
      status: project.stage,
      blockId: project.blockId,
      dueAt: project.plannedEndAt,
    }));
  }

  const milestones = await db.select().from(bmProjectMilestones).where(eq(bmProjectMilestones.organizationId, org));
  for (const row of milestones) {
    if (row.status === "complete" || row.status === "completed") continue;
    const due = asDate(row.dueAt);
    if (!due || due >= ctx.now) continue;
    out.push(finding({
      recordType: "bm_milestone",
      recordId: row.id,
      alertKind: "milestone_overdue",
      module: "block_management",
      severity: "high",
      title: `Milestone overdue: ${row.title}`,
      reason: "The project milestone is past its due date.",
      recommendedAction: "Update the milestone or complete the work.",
      href: `/block-management/projects/${row.projectId}`,
      status: row.status,
      dueAt: due,
      windowKey: "overdue",
    }));
  }

  const legal = await db.select().from(legalCases).where(eq(legalCases.organizationId, org));
  for (const row of legal) {
    if (["closed", "decided", "completed"].includes(row.status)) continue;
    const due = asDate(row.dueAt);
    const overdue = !!due && due < ctx.now;
    if (!overdue && !["new", "pending", "review"].includes(row.status)) continue;
    out.push(finding({
      recordType: "legal_case",
      recordId: row.id,
      alertKind: overdue ? "legal_overdue" : "legal_open",
      module: "block_management",
      severity: overdue ? "high" : "medium",
      title: `Legal case ${row.caseType.replaceAll("_", " ")}`,
      reason: overdue ? "The legal case is past its due date." : `The legal case is ${row.status}.`,
      recommendedAction: "Open the legal case and record the next decision.",
      href: `/block-management/legal/${row.id}`,
      status: row.status,
      blockId: row.blockId,
      propertyId: row.propertyId,
      dueAt: due,
      assigneeUserId: row.ownerUserId,
    }));
  }

  const filings = await db.select().from(bmCompanySecretarialItems).where(eq(bmCompanySecretarialItems.organizationId, org));
  for (const row of filings) {
    if (row.status === "completed" || row.status === "complete") continue;
    const due = asDate(row.dueAt);
    if (due && due > new Date(ctx.now.getTime() + 30 * 24 * 60 * 60 * 1000)) continue;
    out.push(finding({
      recordType: "co_sec",
      recordId: row.id,
      alertKind: due && due < ctx.now ? "filing_overdue" : "filing_due",
      module: "block_management",
      severity: due && due < ctx.now ? "high" : "medium",
      title: row.title,
      reason: due && due < ctx.now ? "The company secretarial item is overdue." : "A company secretarial item is due.",
      recommendedAction: "Complete the filing.",
      href: `/block-management/legal?tab=cosec&filingId=${row.id}`,
      status: row.status,
      blockId: row.blockId,
      dueAt: due,
    }));
  }

  const kyc = await db.select().from(bmOwnershipKycReviews).where(eq(bmOwnershipKycReviews.organizationId, org));
  for (const row of kyc) {
    if (row.status !== "pending") continue;
    out.push(finding({
      recordType: "kyc",
      recordId: row.id,
      alertKind: "kyc_pending",
      module: "block_management",
      severity: "medium",
      title: "Ownership KYC pending",
      reason: "An ownership KYC review is still pending.",
      recommendedAction: "Complete the KYC review.",
      href: `/block-management/legal?tab=kyc&kycId=${row.id}`,
      status: row.status,
      blockId: row.blockId,
      propertyId: row.propertyId,
    }));
  }

  const risks = await db.select().from(riskRegisterItems).where(eq(riskRegisterItems.organizationId, org));
  for (const row of risks) {
    const score = (row.likelihood || 1) * (row.impact || 1);
    const due = asDate(row.reviewDueAt);
    if (due && due < ctx.now) {
      out.push(finding({
        recordType: "risk",
        recordId: row.id,
        alertKind: "review_overdue",
        module: "block_management",
        severity: "high",
        title: `Risk review overdue: ${row.hazard}`,
        reason: "The risk review date has passed.",
        recommendedAction: "Review the risk and update the register.",
        href: `/block-management/risk/${row.id}`,
        status: "review_overdue",
        blockId: row.blockId,
        dueAt: due,
        windowKey: "overdue",
      }));
    }
    if (score >= 15) {
      out.push(finding({
        recordType: "risk",
        recordId: row.id,
        alertKind: "high_score",
        module: "block_management",
        severity: score >= 20 ? "urgent" : "high",
        title: `High risk: ${row.hazard}`,
        reason: `The risk score is ${score}.`,
        recommendedAction: "Review mitigation for this risk.",
        href: `/block-management/risk/${row.id}`,
        status: "high",
        blockId: row.blockId,
      }));
    }
  }

  const policies = await db.select().from(insurancePolicies).where(eq(insurancePolicies.organizationId, org));
  for (const row of policies) {
    const end = asDate(row.endAt);
    if (!end) continue;
    const days = daysBetween(ctx.now, end);
    if (days > 30) continue;
    out.push(finding({
      recordType: "insurance",
      recordId: row.id,
      alertKind: days < 0 ? "insurance_expired" : "insurance_expiring",
      module: "block_management",
      severity: days < 0 ? "urgent" : "high",
      title: `${days < 0 ? "Insurance expired" : "Insurance expiring"}: ${row.policyRef}`,
      reason: days < 0 ? "The block insurance policy has expired." : `The block insurance policy expires in ${days} days.`,
      recommendedAction: "Renew the insurance policy.",
      href: `/block-management/risk/policy:${row.id}`,
      status: row.status,
      blockId: row.blockId,
      dueAt: end,
    }));
  }

  const docs = await db.select().from(buildingDocuments).where(eq(buildingDocuments.organizationId, org));
  for (const row of docs) {
    const reviewDue = asDate(row.reviewDueAt);
    if (row.status === "draft" || row.status === "review" || row.status === "rejected") {
      out.push(finding({
        recordType: "document",
        recordId: row.id,
        alertKind: row.status,
        module: "documents",
        severity: row.status === "rejected" ? "high" : "medium",
        title: row.title,
        reason: `The building document is ${row.status}.`,
        recommendedAction: "Review or replace the document.",
        href: `/block-management/documents/${row.id}`,
        status: row.status,
        blockId: row.blockId,
        propertyId: row.propertyId,
        dueAt: reviewDue,
      }));
    } else if (reviewDue && reviewDue <= new Date(ctx.now.getTime() + 30 * 24 * 60 * 60 * 1000)) {
      out.push(finding({
        recordType: "document",
        recordId: row.id,
        alertKind: "document_review_due",
        module: "documents",
        severity: reviewDue < ctx.now ? "high" : "medium",
        title: `Document review due: ${row.title}`,
        reason: reviewDue < ctx.now ? "The document review date has passed." : "The document review is due within 30 days.",
        recommendedAction: "Review the document.",
        href: `/block-management/documents/${row.id}`,
        status: row.status,
        blockId: row.blockId,
        propertyId: row.propertyId,
        dueAt: reviewDue,
      }));
    }
    if (row.isRequired && row.status !== "approved") {
      out.push(finding({
        recordType: "document",
        recordId: row.id,
        alertKind: "required_missing",
        module: "documents",
        severity: "high",
        title: `Required document not approved: ${row.title}`,
        reason: "A required building document is not approved.",
        recommendedAction: "Upload or approve the required document.",
        href: `/block-management/documents/${row.id}`,
        status: row.status,
        blockId: row.blockId,
        propertyId: row.propertyId,
      }));
    }
  }

  const packs = await db.select().from(clientPacks).where(eq(clientPacks.organizationId, org));
  for (const row of packs) {
    if (row.status !== "review" && row.status !== "draft") continue;
    out.push(finding({
      recordType: "client_pack",
      recordId: row.id,
      alertKind: "pack_review",
      module: "block_management",
      severity: "medium",
      title: `Pack awaiting review: ${row.title}`,
      reason: `The pack is ${row.status} and has not been published.`,
      recommendedAction: "Review and publish the pack.",
      href: `/block-management/reports/${row.id}`,
      status: row.status,
      blockId: row.blockId,
      dueAt: row.dueAt,
    }));
  }

  const consultations = await db.select().from(bmConsultationRecords).where(eq(bmConsultationRecords.organizationId, org));
  for (const row of consultations) {
    const due = asDate(row.deadlineAt);
    if (!due || due >= ctx.now) continue;
    out.push(finding({
      recordType: "bm_project",
      recordId: row.projectId,
      alertKind: "consultation_overdue",
      module: "block_management",
      severity: "high",
      title: "Consultation deadline passed",
      reason: "A project consultation deadline has passed.",
      recommendedAction: "Record the consultation outcome.",
      href: `/block-management/projects/${row.projectId}`,
      status: row.applicabilityDecision,
      dueAt: due,
      windowKey: "overdue",
    }));
  }

  if (ctx.modules.compliance) {
    const blockRows = await db.select({ id: blocks.id, name: blocks.name }).from(blocks).where(eq(blocks.organizationId, org));
    const docs = await db.select().from(complianceDocuments).where(eq(complianceDocuments.organizationId, org));
    const exceptions = await db.select().from(complianceTypeApplicability).where(eq(complianceTypeApplicability.organizationId, org));
    for (const block of blockRows) {
      const naTypes = exceptions
        .filter((row) => row.entityType === "block" && row.entityId === block.id && row.applicable === false)
        .map((row) => row.documentType);
      const applicable = filterApplicableComplianceTypes(DEFAULT_COMPLIANCE_DOC_TYPES, naTypes);
      const blockDocs = docs.filter((doc) => doc.blockId === block.id);
      for (const documentType of applicable) {
        const latest = blockDocs
          .filter((doc) => doc.documentType === documentType)
          .sort((a, b) => (asDate(b.expiryDate)?.getTime() || 0) - (asDate(a.expiryDate)?.getTime() || 0))[0];
        const expiry = asDate(latest?.expiryDate);
        const missing = !latest;
        const overdue = !!expiry && expiry < ctx.now;
        const review = latest && (latest.evidenceReviewStatus === "pending" || latest.evidenceReviewStatus === "rejected");
        if (!missing && !overdue && !review) continue;
        const obligationId = latest?.id || `missing:${block.id}:${documentType}`;
        out.push(finding({
          recordType: "bm_obligation",
          recordId: obligationId,
          alertKind: missing ? "missing" : overdue ? "overdue" : "review_required",
          module: "compliance",
          severity: missing || overdue ? "high" : "medium",
          title: `${missing ? "Missing" : overdue ? "Overdue" : "Review"}: ${documentType} at ${block.name}`,
          reason: missing
            ? `${block.name} has no ${documentType} obligation evidence.`
            : overdue
              ? `${documentType} at ${block.name} is overdue.`
              : `${documentType} at ${block.name} is awaiting evidence review.`,
          recommendedAction: "Open the block compliance obligation and update the evidence.",
          href: `/block-management/compliance/${encodeURIComponent(obligationId)}`,
          status: missing ? "missing" : overdue ? "overdue" : latest?.evidenceReviewStatus,
          relatedLabel: block.name,
          blockId: block.id,
          dueAt: expiry,
        }));
      }
    }
  }

  const drawdowns = await db.select().from(scReserveDrawdownApprovals).where(eq(scReserveDrawdownApprovals.organizationId, org));
  for (const row of drawdowns) {
    if (row.status !== "pending") continue;
    out.push(finding({
      recordType: "sc_drawdown",
      recordId: row.id,
      alertKind: "drawdown_pending",
      module: "finance",
      severity: "medium",
      title: "Reserve drawdown awaiting approval",
      reason: "A reserve drawdown is waiting for a decision.",
      recommendedAction: "Review and approve or reject the drawdown.",
      href: `/block-management/finance?tab=reserves&drawdownId=${row.id}`,
      status: row.status,
      blockId: row.blockId,
    }));
  }

  const balances = await db.select().from(scBalances).where(eq(scBalances.organizationId, org));
  for (const row of balances) {
    const outstanding = Number(row.outstandingAmount ?? row.amount ?? 0);
    if (row.balanceType !== "arrears" || outstanding <= 0) continue;
    out.push(finding({
      recordType: "sc_balance",
      recordId: row.id,
      alertKind: "sc_arrears",
      module: "finance",
      severity: "high",
      title: `Service charge arrears · ${row.accountRef}`,
      reason: "A service charge account has an outstanding arrears balance.",
      recommendedAction: "Open block finance and chase the arrears.",
      href: `/block-management/finance?tab=receipts&balanceId=${row.id}`,
      status: "arrears",
      relatedLabel: row.accountRef,
      blockId: row.blockId,
      dueAt: row.dueAt,
    }));
  }

  return out;
}
