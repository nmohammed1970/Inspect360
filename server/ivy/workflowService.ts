import { and, eq, or } from "drizzle-orm";
import { db } from "../db";
import {
  ivyStageInstances,
  ivyWorkflowDefinitions,
  operationalCases,
} from "@shared/ivySchema";
import { writeIvyAudit } from "./audit";

export const MAINTENANCE_STAGES = [
  { key: "receive", label: "Receive", slaHours: 4 },
  { key: "triage", label: "Triage", slaHours: 8, onStatus: { blocked: "allocate" } },
  { key: "allocate", label: "Allocate", slaHours: 24, parallelGroup: "plan" },
  { key: "quote", label: "Quote", slaHours: 48, parallelGroup: "plan", optional: true },
  { key: "approve", label: "Approve", slaHours: 48 },
  { key: "schedule", label: "Schedule", slaHours: 72 },
  { key: "repair", label: "Repair", slaHours: 120 },
  { key: "verify", label: "Verify", slaHours: 24 },
  { key: "close", label: "Close", slaHours: 24 },
];

export const INSPECTION_STAGES = [
  { key: "due", label: "Due" },
  { key: "schedule", label: "Schedule" },
  { key: "allocate", label: "Allocate" },
  { key: "capture", label: "Capture" },
  { key: "review", label: "Review" },
  { key: "corrective", label: "Corrective actions" },
  { key: "close", label: "Close" },
];

export const COMPLIANCE_STAGES = [
  { key: "requirement", label: "Requirement" },
  { key: "arrange", label: "Arrange renewal" },
  { key: "evidence", label: "Evidence received" },
  { key: "review", label: "Qualified review" },
  { key: "update", label: "Update requirement" },
  { key: "close", label: "Close / monitor" },
];

let workflowSeedPromise: Promise<void> | null = null;

export async function ensureDefaultWorkflows() {
  if (workflowSeedPromise) return workflowSeedPromise;
  workflowSeedPromise = seedDefaultWorkflows();
  try {
    await workflowSeedPromise;
  } catch (error) {
    workflowSeedPromise = null;
    throw error;
  }
}

async function seedDefaultWorkflows() {
  const defaults = [
    { workflowType: "maintenance", label: "Maintenance", stagesJson: MAINTENANCE_STAGES },
    { workflowType: "inspection", label: "Inspection", stagesJson: INSPECTION_STAGES },
    { workflowType: "compliance", label: "Compliance", stagesJson: COMPLIANCE_STAGES },
    {
      workflowType: "rent_arrears",
      label: "Rent arrears",
      stagesJson: [
        { key: "detect", label: "Detect" },
        { key: "remind", label: "Authorised reminder" },
        { key: "response", label: "Response" },
        { key: "arrangement", label: "Arrangement review" },
        { key: "reconcile", label: "Reconcile" },
        { key: "close", label: "Close" },
      ],
    },
    {
      workflowType: "complaint",
      label: "Complaint",
      stagesJson: [
        { key: "receive", label: "Receive" },
        { key: "acknowledge", label: "Acknowledge" },
        { key: "investigate", label: "Investigate" },
        { key: "resolve", label: "Resolve" },
        { key: "review", label: "Review" },
        { key: "close", label: "Close" },
      ],
    },
    {
      workflowType: "checkout",
      label: "Check-out",
      stagesJson: [
        { key: "notice", label: "Notice" },
        { key: "inspect", label: "Inspect" },
        { key: "works", label: "Works" },
        { key: "deposit", label: "Deposit" },
        { key: "close", label: "Close" },
      ],
    },
    {
      workflowType: "communications",
      label: "Communications",
      stagesJson: [
        { key: "receive", label: "Receive" },
        { key: "triage", label: "Triage" },
        { key: "link", label: "Link / create case" },
        { key: "propose", label: "Propose" },
        { key: "authorise", label: "Authorise" },
        { key: "close", label: "Close" },
      ],
    },
  ];

  for (const def of defaults) {
    const existing = await db
      .select()
      .from(ivyWorkflowDefinitions)
      .where(eq(ivyWorkflowDefinitions.workflowType, def.workflowType))
      .limit(1);
    if (!existing.length) {
      await db.insert(ivyWorkflowDefinitions).values({
        workflowType: def.workflowType,
        version: 1,
        label: def.label,
        stagesJson: def.stagesJson,
        isActive: true,
      });
    }
  }
}

export async function createOperationalCase(input: {
  organizationId: string;
  userId?: string;
  caseType: string;
  title: string;
  summary?: string;
  severity?: string;
  propertyId?: string;
  blockId?: string;
  linkedMaintenanceId?: string;
  linkedInspectionId?: string;
  linkedComplianceId?: string;
  linkedWorkOrderId?: string;
  linkedCommunicationCaseId?: string;
  sourceRefs?: Array<{ type: string; id: string; label?: string }>;
}, executor: any = db): Promise<typeof operationalCases.$inferSelect> {
  await ensureDefaultWorkflows();
  const [def] = await executor
    .select()
    .from(ivyWorkflowDefinitions)
    .where(eq(ivyWorkflowDefinitions.workflowType, input.caseType))
    .limit(1);

  const [caseRow] = await executor
    .insert(operationalCases)
    .values({
      organizationId: input.organizationId,
      caseType: input.caseType,
      title: input.title,
      summary: input.summary || null,
      severity: input.severity || "medium",
      state: "open",
      propertyId: input.propertyId || null,
      blockId: input.blockId || null,
      linkedMaintenanceId: input.linkedMaintenanceId || null,
      linkedInspectionId: input.linkedInspectionId || null,
      linkedComplianceId: input.linkedComplianceId || null,
      linkedWorkOrderId: input.linkedWorkOrderId || null,
      linkedCommunicationCaseId: input.linkedCommunicationCaseId || null,
      sourceRefsJson: input.sourceRefs || [],
      ownerUserId: input.userId || null,
      workflowVersion: def?.version || 1,
    })
    .returning();

  const stages = def?.stagesJson || MAINTENANCE_STAGES;
  for (let i = 0; i < stages.length; i++) {
    const stage = stages[i] as any;
    const started = i === 0;
    const slaHours = Number(stage.slaHours) || 48;
    await executor.insert(ivyStageInstances).values({
      organizationId: input.organizationId,
      caseId: caseRow.id,
      workflowDefinitionId: def?.id || null,
      stageKey: stage.key,
      stageLabel: stage.label,
      status: started ? "current" : "pending",
      ownerLabel: started ? "IVY / operator" : null,
      startedAt: started ? new Date() : null,
      dueAt: started ? new Date(Date.now() + slaHours * 60 * 60 * 1000) : null,
      waitingOn: stage.optional ? "optional — may skip" : null,
      linkedHref:
        input.caseType === "maintenance"
          ? "/maintenance"
          : input.caseType === "inspection"
            ? input.linkedInspectionId
              ? `/inspections/${input.linkedInspectionId}/capture`
              : "/inspections"
            : input.caseType === "compliance"
              ? "/compliance"
              : null,
    });
  }

  await writeIvyAudit({
    organizationId: input.organizationId,
    actorType: input.userId ? "user" : "system",
    actorId: input.userId || null,
    action: "ivy.case.created",
    entityType: "operational_case",
    entityId: caseRow.id,
    caseId: caseRow.id,
  }, executor);

  return caseRow;
}

export async function getCaseFlow(organizationId: string, caseId: string) {
  const [caseRow] = await db
    .select()
    .from(operationalCases)
    .where(
      and(eq(operationalCases.id, caseId), eq(operationalCases.organizationId, organizationId)),
    )
    .limit(1);
  if (!caseRow) {
    const err: any = new Error("Case not found");
    err.status = 404;
    throw err;
  }
  const stages = await db
    .select()
    .from(ivyStageInstances)
    .where(eq(ivyStageInstances.caseId, caseId));
  return { case: caseRow, stages };
}

export async function advanceStage(input: {
  organizationId: string;
  caseId: string;
  stageKey: string;
  status: string;
  userId?: string;
  waitingOn?: string | null;
  jumpToStageKey?: string | null;
}) {
  const stages = await db
    .select()
    .from(ivyStageInstances)
    .where(eq(ivyStageInstances.caseId, input.caseId));
  const current = stages.find((s) => s.stageKey === input.stageKey);
  if (!current || current.organizationId !== input.organizationId) {
    const err: any = new Error("Stage not found");
    err.status = 404;
    throw err;
  }

  const nextStatus = input.status;

  if (current.stageKey === "close" && nextStatus === "completed") {
    const { assertMaintenanceClosureEvidence } = await import("./completionEvidenceService");
    await assertMaintenanceClosureEvidence({
      organizationId: input.organizationId,
      caseId: input.caseId,
      verifierUserId: input.userId,
    });
  }

  await db
    .update(ivyStageInstances)
    .set({
      status: nextStatus === "reopened" ? "current" : nextStatus,
      completedAt: nextStatus === "completed" ? new Date() : null,
      startedAt:
        nextStatus === "current" || nextStatus === "reopened"
          ? new Date()
          : current.startedAt,
      waitingOn: input.waitingOn !== undefined ? input.waitingOn : current.waitingOn,
      updatedAt: new Date(),
      attemptCount: (current.attemptCount || 0) + 1,
      ownerLabel: input.userId || current.ownerLabel,
    })
    .where(eq(ivyStageInstances.id, current.id));

  await writeIvyAudit({
    organizationId: input.organizationId,
    actorType: input.userId ? "user" : "system",
    actorId: input.userId || null,
    action: "ivy.stage.transitioned",
    entityType: "ivy_stage_instance",
    entityId: current.id,
    caseId: input.caseId,
    before: { status: current.status, waitingOn: current.waitingOn },
    after: { status: nextStatus, waitingOn: input.waitingOn ?? current.waitingOn },
  });

  if (nextStatus === "reopened") {
    const ordered = [...stages].sort(
      (a, b) => (a.startedAt?.getTime() || 0) - (b.startedAt?.getTime() || 0),
    );
    const idx = ordered.findIndex((s) => s.id === current.id);
    for (const later of ordered.slice(idx + 1)) {
      await db
        .update(ivyStageInstances)
        .set({
          status: "pending",
          completedAt: null,
          startedAt: null,
          updatedAt: new Date(),
        })
        .where(eq(ivyStageInstances.id, later.id));
    }
    await db
      .update(operationalCases)
      .set({ state: "open", closedAt: null, updatedAt: new Date() })
      .where(eq(operationalCases.id, input.caseId));
    await writeIvyAudit({
      organizationId: input.organizationId,
      actorType: input.userId ? "user" : "system",
      actorId: input.userId || null,
      action: "ivy.case.reopened",
      entityType: "operational_case",
      entityId: input.caseId,
      caseId: input.caseId,
    });
  }

  // Rule-based jump from workflow definition onStatus
  let ruleJump: string | null = null;
  if (current.workflowDefinitionId) {
    const [def] = await db
      .select()
      .from(ivyWorkflowDefinitions)
      .where(eq(ivyWorkflowDefinitions.id, current.workflowDefinitionId))
      .limit(1);
    const stageDef = (def?.stagesJson || []).find((s: any) => s.key === current.stageKey) as any;
    if (stageDef?.onStatus?.[nextStatus]) {
      ruleJump = String(stageDef.onStatus[nextStatus]);
    }
  }

  if (nextStatus === "completed" || nextStatus === "skipped" || nextStatus === "blocked") {
    const jumpKey = input.jumpToStageKey || ruleJump;
    const ordered = stages;
    const idx = ordered.findIndex((s) => s.id === current.id);

    // Parallel group: if completing one of a group, also mark sibling group members completed when all done
    const defStages =
      (
        await db
          .select()
          .from(ivyWorkflowDefinitions)
          .where(eq(ivyWorkflowDefinitions.id, current.workflowDefinitionId || ""))
          .limit(1)
      )[0]?.stagesJson || [];
    const curDef = (defStages as any[]).find((s) => s.key === current.stageKey);
    const group = curDef?.parallelGroup as string | undefined;

    if (nextStatus === "completed" && group) {
      const groupKeys = new Set(
        (defStages as any[]).filter((s) => s.parallelGroup === group).map((s) => s.key),
      );
      const siblings = stages.filter((s) => groupKeys.has(s.stageKey) && s.id !== current.id);
      const allDone = siblings.every((s) => s.status === "completed" || s.status === "skipped");
      if (!allDone) {
        // Activate pending siblings in the same parallel group
        for (const sib of siblings.filter((s) => s.status === "pending")) {
          const sibDef = (defStages as any[]).find((s) => s.key === sib.stageKey);
          const slaHours = Number(sibDef?.slaHours) || 48;
          await db
            .update(ivyStageInstances)
            .set({
              status: "current",
              startedAt: new Date(),
              dueAt: new Date(Date.now() + slaHours * 60 * 60 * 1000),
              updatedAt: new Date(),
            })
            .where(eq(ivyStageInstances.id, sib.id));
        }
        return getCaseFlow(input.organizationId, input.caseId);
      }
    }

    const next = jumpKey
      ? ordered.find((s) => s.stageKey === jumpKey)
      : ordered.slice(idx + 1).find((s) => s.status !== "skipped" && s.status !== "completed");

    if (next && nextStatus !== "blocked") {
      const nextDef = (defStages as any[]).find((s) => s.key === next.stageKey);
      const slaHours = Number(nextDef?.slaHours) || 48;
      await db
        .update(ivyStageInstances)
        .set({
          status: "current",
          startedAt: new Date(),
          dueAt: new Date(Date.now() + slaHours * 60 * 60 * 1000),
          updatedAt: new Date(),
        })
        .where(eq(ivyStageInstances.id, next.id));
      // Open parallel siblings of next stage
      if (nextDef?.parallelGroup) {
        const pg = nextDef.parallelGroup;
        for (const s of ordered) {
          const sd = (defStages as any[]).find((x) => x.key === s.stageKey);
          if (sd?.parallelGroup === pg && s.id !== next.id && s.status === "pending") {
            await db
              .update(ivyStageInstances)
              .set({
                status: "current",
                startedAt: new Date(),
                dueAt: new Date(Date.now() + (Number(sd.slaHours) || 48) * 60 * 60 * 1000),
                updatedAt: new Date(),
              })
              .where(eq(ivyStageInstances.id, s.id));
          }
        }
      }
    } else if (nextStatus === "completed") {
      // Closure gate: block if pending decisions linked to this case
      const { ivyDecisions } = await import("@shared/ivySchema");
      const pending = await db
        .select()
        .from(ivyDecisions)
        .where(
          and(
            eq(ivyDecisions.organizationId, input.organizationId),
            eq(ivyDecisions.caseId, input.caseId),
          ),
        );
      const openDecision = pending.some(
        (d) => d.status === "pending" || d.status === "info_requested",
      );
      if (openDecision) {
        const err: any = new Error(
          "Cannot close case while Decision Centre items are still open",
        );
        err.status = 409;
        throw err;
      }
      await db
        .update(operationalCases)
        .set({ state: "closed", closedAt: new Date(), updatedAt: new Date() })
        .where(eq(operationalCases.id, input.caseId));
      await writeIvyAudit({
        organizationId: input.organizationId,
        actorType: input.userId ? "user" : "system",
        actorId: input.userId || null,
        action: "ivy.case.closed",
        entityType: "operational_case",
        entityId: input.caseId,
        caseId: input.caseId,
      });
    }
  }

  return getCaseFlow(input.organizationId, input.caseId);
}

/** Find an open operational case linked to a domain entity. */
export async function findCaseForEntity(input: {
  organizationId: string;
  maintenanceId?: string;
  inspectionId?: string;
  complianceId?: string;
  workOrderId?: string;
  communicationCaseId?: string;
}) {
  const conditions = [
    input.maintenanceId
      ? eq(operationalCases.linkedMaintenanceId, input.maintenanceId)
      : undefined,
    input.inspectionId ? eq(operationalCases.linkedInspectionId, input.inspectionId) : undefined,
    input.complianceId ? eq(operationalCases.linkedComplianceId, input.complianceId) : undefined,
    input.workOrderId ? eq(operationalCases.linkedWorkOrderId, input.workOrderId) : undefined,
    input.communicationCaseId
      ? eq(operationalCases.linkedCommunicationCaseId, input.communicationCaseId)
      : undefined,
  ].filter((condition): condition is Exclude<typeof condition, undefined> => Boolean(condition));
  if (!conditions.length) return null;
  const [row] = await db
    .select()
    .from(operationalCases)
    .where(and(eq(operationalCases.organizationId, input.organizationId), or(...conditions)))
    .limit(1);
  return row || null;
}

export async function listCases(organizationId: string) {
  return db
    .select()
    .from(operationalCases)
    .where(eq(operationalCases.organizationId, organizationId));
}
