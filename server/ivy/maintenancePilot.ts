/**
 * Maintenance pilot orchestration — Employee confirms; no silent close/send.
 */
import { getCurrentPolicy } from "./policyService";
import { storage } from "../storage";
import { createOperationalCase } from "./workflowService";
import { db } from "../db";
import { ivyDecisions } from "@shared/ivySchema";
import { enqueueIvyEvent, outboxIdempotency } from "./outboxService";

export type PilotStep = {
  key: string;
  label: string;
  status: "ok" | "needs_decision" | "blocked" | "pending_confirm";
  detail: string;
  actionType?: string;
  params?: Record<string, unknown>;
  checklist?: string[];
};

export async function buildMaintenancePilotPlan(input: {
  organizationId: string;
  maintenanceId: string;
  spendEstimateMinor?: number;
  assigneeUserId?: string;
  quoteRequired?: boolean;
  accessWindow?: string;
  evidenceReady?: boolean;
  authorisedClose?: boolean;
}) {
  const policy = await getCurrentPolicy(input.organizationId);
  const maintenance = await storage.getMaintenanceRequest(input.maintenanceId);
  if (!maintenance || maintenance.organizationId !== input.organizationId) {
    const err: any = new Error("Maintenance not found");
    err.status = 404;
    throw err;
  }

  const title = String(maintenance.title || "");
  const openSameProperty = (
    await storage.getMaintenanceByOrganization(input.organizationId)
  ).filter(
    (m: any) =>
      m.propertyId === maintenance.propertyId &&
      m.id !== input.maintenanceId &&
      !["resolved", "closed", "completed", "cancelled"].includes(String(m.status || "")),
  );
  const similar = openSameProperty.filter((m: any) => {
    const a = title.toLowerCase().slice(0, 20);
    return a && String(m.title || "").toLowerCase().includes(a.slice(0, 12));
  });

  const urgency = /gas|flood|fire|electric|urgent|emergency/i.test(title)
    ? "urgent"
    : String(maintenance.priority || "medium");

  const spend = Math.max(0, Number(input.spendEstimateMinor || 0));
  const overSpend = spend > (policy.maxSpendMinor || 0);
  const assignee = input.assigneeUserId || maintenance.assignedTo || null;

  // Approved trades heuristic — users with contractor/maintenance roles in org
  const orgUsers = await storage.getUsersByOrganization(input.organizationId);
  const approvedTrades = (orgUsers || []).filter((u: any) =>
    ["contractor", "maintenance_admin", "clerk"].includes(String(u.role || "")),
  );
  const hasApprovedTrade = !!assignee || approvedTrades.length > 0;

  let existingWo: any = null;
  try {
    const wos = await storage.getWorkOrdersByOrganization(input.organizationId);
    existingWo = (wos || []).find(
      (w: any) =>
        w.maintenanceRequestId === input.maintenanceId ||
        w.maintenanceId === input.maintenanceId,
    );
  } catch {
    existingWo = null;
  }

  const quoteRequired = input.quoteRequired ?? spend > 0;
  const evidenceReady = !!input.evidenceReady;
  const authorisedClose = !!input.authorisedClose;

  const steps: PilotStep[] = [
    {
      key: "dedupe",
      label: "Duplicate check",
      status: similar.length ? "needs_decision" : "ok",
      detail: similar.length
        ? `${similar.length} similar open request(s) on property — review before proceeding`
        : "No similar open duplicates detected",
      checklist: similar.map((s: any) => String(s.id)),
    },
    {
      key: "urgency",
      label: "Urgency",
      status: urgency === "urgent" ? "needs_decision" : "ok",
      detail: `Classified ${urgency}`,
      actionType: "update_maintenance_status",
      params: { maintenanceId: input.maintenanceId, status: "in_progress" },
    },
    {
      key: "assign",
      label: "Assign owner",
      status: assignee ? "ok" : "blocked",
      detail: assignee
        ? `Assignee ${assignee}`
        : "No contractor/assignee — escalate Decision",
      actionType: assignee ? "assign_maintenance" : undefined,
      params: assignee
        ? { maintenanceId: input.maintenanceId, assigneeUserId: assignee }
        : undefined,
    },
    {
      key: "trades",
      label: "Approved trades",
      status: hasApprovedTrade ? "ok" : "blocked",
      detail: hasApprovedTrade
        ? `${approvedTrades.length} eligible trade role(s) in org`
        : "No approved supplier / trade role available — escalate",
    },
    {
      key: "work_order",
      label: "Ensure work order",
      status: existingWo ? "ok" : "pending_confirm",
      detail: existingWo
        ? `Work order ${existingWo.id} linked`
        : "Create WO from maintenance if missing (Employee confirm)",
      actionType: "create_work_order_from_maintenance",
      params: { maintenanceId: input.maintenanceId },
    },
    {
      key: "quote",
      label: "Quotes / quote required",
      status: quoteRequired ? "pending_confirm" : "ok",
      detail: quoteRequired
        ? `Quote required · spend estimate ${spend} minor`
        : "No quote required for this plan",
    },
    {
      key: "spend_gate",
      label: "Spend vs limit",
      status: overSpend ? "needs_decision" : "ok",
      detail: overSpend
        ? `Estimate ${spend} > maxSpendMinor ${policy.maxSpendMinor} — Decision Centre`
        : `Within maxSpendMinor ${policy.maxSpendMinor}`,
    },
    {
      key: "access",
      label: "Book access / confirm appointment",
      status: input.accessWindow ? "ok" : "pending_confirm",
      detail: input.accessWindow
        ? `Access window: ${input.accessWindow}`
        : "Access window not set — Employee must confirm with tenant",
      checklist: ["tenant notified", "key/access arranged"],
    },
    {
      key: "chase",
      label: "Chase late jobs",
      status: "pending_confirm",
      detail: "Chase list remains Employee-confirmed (no auto-send)",
      actionType: "chase_overdue_quotations",
      params: {},
    },
    {
      key: "evidence",
      label: "Collect evidence",
      status: evidenceReady ? "ok" : "pending_confirm",
      detail: evidenceReady
        ? "Evidence flagged ready by operator"
        : "Photos / notes / access evidence incomplete",
      checklist: ["before photos", "after photos", "notes"],
    },
    {
      key: "close",
      label: "Authorised close",
      status: authorisedClose && evidenceReady && !overSpend && !!assignee ? "pending_confirm" : "blocked",
      detail:
        authorisedClose && evidenceReady && !overSpend && assignee
          ? "Criteria met — Employee may confirm close (never auto)"
          : "Blocked until assignee, evidence, spend gate, and authorisedClose flag",
      actionType: authorisedClose ? "update_maintenance_status" : undefined,
      params: authorisedClose
        ? { maintenanceId: input.maintenanceId, status: "completed" }
        : undefined,
    },
  ];

  return {
    maintenanceId: input.maintenanceId,
    title,
    urgency,
    spendEstimateMinor: spend,
    maxSpendMinor: policy.maxSpendMinor,
    approvedTradesCount: approvedTrades.length,
    steps,
    requiresDecision: steps.some((s) => s.status === "needs_decision" || s.status === "blocked"),
    closeEligible: steps.find((s) => s.key === "close")?.status === "pending_confirm",
  };
}

export async function runMaintenancePilot(input: {
  organizationId: string;
  userId: string;
  maintenanceId: string;
  spendEstimateMinor?: number;
  assigneeUserId?: string;
  quoteRequired?: boolean;
  accessWindow?: string;
  evidenceReady?: boolean;
  authorisedClose?: boolean;
}) {
  const plan = await buildMaintenancePilotPlan(input);
  const maintenance = await storage.getMaintenanceRequest(input.maintenanceId);

  const caseRow = await createOperationalCase({
    organizationId: input.organizationId,
    userId: input.userId,
    caseType: "maintenance",
    title: `Maintenance pilot: ${plan.title}`,
    summary: `Pilot plan with ${plan.steps.length} steps — Employee directed; autoSend=false`,
    severity: plan.urgency === "urgent" ? "urgent" : "medium",
    linkedMaintenanceId: input.maintenanceId,
    propertyId: maintenance?.propertyId || undefined,
  });

  const decisionSteps = plan.steps.filter(
    (s) => s.status === "needs_decision" || s.status === "blocked",
  );

  for (const step of decisionSteps) {
    await db.insert(ivyDecisions).values({
      organizationId: input.organizationId,
      title: `Pilot: ${step.label} — ${plan.title}`,
      decisionType: "maintenance_pilot",
      status: "pending",
      severity: plan.urgency === "urgent" ? "critical" : "medium",
      rationale: step.detail,
      evidenceJson: [
        { type: "maintenance", id: input.maintenanceId, href: `/maintenance/${input.maintenanceId}` },
        { type: "pilot_step", id: step.key, label: step.label },
      ],
      amountMinor: step.key === "spend_gate" ? plan.spendEstimateMinor : 0,
      caseId: caseRow.id,
      dueAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
    });
  }

  await enqueueIvyEvent({
    organizationId: input.organizationId,
    eventType: "ivy.maintenance.pilot",
    source: "maintenance_pilot",
    sourceRecordId: input.maintenanceId,
    caseId: caseRow.id,
    actorType: "user",
    actorId: input.userId,
    idempotencyKey: outboxIdempotency([
      "maint.pilot",
      input.maintenanceId,
      caseRow.id,
    ]),
    payload: {
      planSteps: plan.steps.map((s) => ({ key: s.key, status: s.status })),
      decisionsRaised: decisionSteps.length,
      closeEligible: plan.closeEligible,
      autoClose: false,
    },
  });

  return {
    ok: true,
    message: `Pilot plan recorded — ${decisionSteps.length} Decision(s) raised; no auto-close/send`,
    plan,
    caseId: caseRow.id,
    decisionsRaised: decisionSteps.length,
  };
}
