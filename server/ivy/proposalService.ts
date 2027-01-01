import { createHash } from "crypto";
import { and, desc, eq, gt, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "../db";
import {
  ivyActionProposals,
  ivyDecisions,
  ivyExecutions,
  ivyJobs,
} from "@shared/ivySchema";
import {
  actionRequiresApproval,
  effectiveAutonomy,
  getCurrentPolicy,
  isActionPermitted,
} from "./policyService";
import { writeIvyAudit } from "./audit";
import { getActionRisk } from "./actions/registry";
import { routeCuePayload, routeInstruction } from "./intentRouter";
import {
  IVY_CARRY_OUT_INSPECTION_REPLY,
  isInspectionCarryOutStatus,
} from "@shared/ivyInspectionCarryOut";
import { enqueueIvyEvent, outboxIdempotency } from "./outboxService";

function idempotencyKey(parts: string[]) {
  return createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 48);
}

const DECISION_WINDOW_MS = 48 * 60 * 60 * 1000;

function riskFlagsFor(actionType: string): string[] {
  const risk = getActionRisk(actionType);
  return risk === "low" ? [] : [risk];
}

async function persistProposal(input: {
  organizationId: string;
  userId: string;
  actionType: string;
  title: string;
  rationale: string;
  params: Record<string, unknown>;
  affected: Array<{ type: string; id: string; label: string; href?: string }>;
  instruction?: string;
}) {
  const policy = await getCurrentPolicy(input.organizationId);
  if (!isActionPermitted(policy, input.actionType)) {
    const err: any = new Error(`Action ${input.actionType} is not permitted by policy`);
    err.status = 403;
    throw err;
  }

  const estimatedCostMinor = Math.max(
    0,
    Number(
      (input.params as any)?.estimatedCostMinor ??
        (input.params as any)?.spendEstimateMinor ??
        0,
    ) || 0,
  );
  const maxSpend = policy.maxSpendMinor ?? 0;
  if (estimatedCostMinor > maxSpend) {
    const err: any = new Error(
      `Estimated spend ${estimatedCostMinor} exceeds maxSpendMinor ${maxSpend} — reject Act preview`,
    );
    err.status = 400;
    throw err;
  }

  const requiresApproval = actionRequiresApproval(
    policy,
    input.actionType,
    estimatedCostMinor,
  );
  const keyParts = [
    input.organizationId,
    input.actionType,
    JSON.stringify(input.params),
    String(input.affected.map((a) => a.id).sort().join(",")),
  ];
  let key = idempotencyKey(keyParts);

  const [first] = await db
    .select()
    .from(ivyActionProposals)
    .where(
      and(
        eq(ivyActionProposals.organizationId, input.organizationId),
        eq(ivyActionProposals.idempotencyKey, key),
      ),
    )
    .limit(1);
  const stillOpen = (p: typeof ivyActionProposals.$inferSelect) =>
    p.status === "approved" ||
    ((p.status === "pending" || p.status === "draft") &&
      (!p.expiresAt || p.expiresAt.getTime() > Date.now()));
  let existing = first;
  if (!first || !stillOpen(first)) {
    // The first request is gone, finished or expired. A later copy of the same request may still be
    // open; use that one, so repeating the request does not pile up duplicates.
    const affectedIds = input.affected.map((a) => a.id).sort().join(",");
    const later = await db
      .select()
      .from(ivyActionProposals)
      .where(
        and(
          eq(ivyActionProposals.organizationId, input.organizationId),
          eq(ivyActionProposals.actionType, input.actionType),
          inArray(ivyActionProposals.status, ["pending", "draft", "approved"]),
          or(isNull(ivyActionProposals.expiresAt), gt(ivyActionProposals.expiresAt, new Date())),
          sql`${ivyActionProposals.paramsJson} = ${JSON.stringify(input.params)}::jsonb`,
        ),
      )
      .orderBy(desc(ivyActionProposals.createdAt))
      .limit(20);
    existing =
      later.find(
        (p) =>
          stillOpen(p) &&
          (p.affectedRecordsJson || []).map((a) => a.id).sort().join(",") === affectedIds,
      ) || first;
  }
  if (existing?.status === "approved") {
    const err: any = new Error("That change is already approved and waiting to run.");
    err.status = 409;
    throw err;
  }
  const reusable =
    !!existing &&
    (existing.status === "pending" || existing.status === "draft") &&
    (!existing.expiresAt || existing.expiresAt.getTime() > Date.now());
  // Done, rejected, failed or expired: the same request is a new one now.
  if (existing && !reusable) key = idempotencyKey([...keyParts, existing.id, String(Date.now())]);
  if (existing && reusable) {
    return {
      proposal: existing,
      policy: {
        autonomyLevel: effectiveAutonomy(policy),
        pauseAutomation: policy.pauseAutomation,
        maxSpendMinor: policy.maxSpendMinor,
      },
      exclusions: [] as string[],
      potentialCostMinor: existing.estimatedCostMinor || estimatedCostMinor,
    };
  }

  const rationale = input.instruction
    ? `${input.rationale} Instruction: ${input.instruction}`
    : input.rationale;

  const [proposal] = await db
    .insert(ivyActionProposals)
    .values({
      organizationId: input.organizationId,
      actionType: input.actionType,
      title: input.title,
      rationale,
      paramsJson: input.params,
      sourceRefsJson: [],
      affectedRecordsJson: input.affected,
      policyVersionId: policy.id,
      riskFlagsJson: riskFlagsFor(input.actionType),
      requiresApproval,
      estimatedCostMinor,
      status: "pending",
      idempotencyKey: key,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      createdByUserId: input.userId,
    })
    .returning();

  // The decision is created when the person confirms; a preview alone needs no approval.

  await writeIvyAudit({
    organizationId: input.organizationId,
    actorType: "user",
    actorId: input.userId,
    action: "ivy.proposal.preview",
    entityType: "ivy_action_proposal",
    entityId: proposal.id,
    policyVersionId: policy.id,
    after: { actionType: input.actionType, affected: input.affected.length, requiresApproval },
  });

  return {
    proposal,
    policy: {
      autonomyLevel: effectiveAutonomy(policy),
      pauseAutomation: policy.pauseAutomation,
      maxSpendMinor: policy.maxSpendMinor,
    },
    exclusions: ["Items without verified organisation ownership are excluded"],
    potentialCostMinor: estimatedCostMinor,
  };
}

/** Build an Instruct preview from NL + optional page context. */
export async function previewInstructProposal(input: {
  organizationId: string;
  userId: string;
  instruction: string;
  contextType?: string | null;
  contextId?: string | null;
  hintParams?: Record<string, unknown>;
}) {
  const routed = await routeInstruction({
    organizationId: input.organizationId,
    instruction: input.instruction,
    contextType: input.contextType,
    contextId: input.contextId,
    hintParams: input.hintParams,
  });

  if (routed.needsInput?.length) {
    return {
      needsInput: true as const,
      actionType: routed.actionType,
      title: routed.title,
      message:
        routed.clarificationMessage ||
        `I need a bit more detail before I can do that (${routed.needsInput.map((f) => f.label).join(", ")}).`,
      fields: routed.needsInput,
      draftParams: routed.params,
      affected: routed.affected,
      confidence: routed.confidence,
    };
  }

  return persistProposal({
    organizationId: input.organizationId,
    userId: input.userId,
    actionType: routed.actionType,
    title: routed.title,
    rationale: routed.rationale,
    params: routed.params,
    affected: routed.affected,
    instruction: input.instruction,
  });
}

/** Preview from a structured cue chip. */
export async function previewCueProposal(input: {
  organizationId: string;
  userId: string;
  cue: unknown;
}) {
  const routed = routeCuePayload(input.cue);
  if (
    routed.actionType === "update_inspection_status" &&
    isInspectionCarryOutStatus(routed.params.status)
  ) {
    const err: any = new Error(IVY_CARRY_OUT_INSPECTION_REPLY);
    err.status = 403;
    throw err;
  }
  return persistProposal({
    organizationId: input.organizationId,
    userId: input.userId,
    actionType: routed.actionType,
    title: routed.title,
    rationale: routed.rationale,
    params: routed.params,
    affected: routed.affected,
  });
}

export async function listProposals(organizationId: string, status?: string) {
  const rows = await db
    .select()
    .from(ivyActionProposals)
    .where(eq(ivyActionProposals.organizationId, organizationId))
    .orderBy(desc(ivyActionProposals.createdAt))
    .limit(200);
  if (!status) return rows;
  return rows.filter((r) => r.status === status);
}

async function confirmProposalInternal(input: {
  organizationId: string;
  userId: string;
  proposalId: string;
}) {
  const [proposal] = await db
    .select()
    .from(ivyActionProposals)
    .where(eq(ivyActionProposals.id, input.proposalId))
    .limit(1);
  if (!proposal || proposal.organizationId !== input.organizationId) {
    const err: any = new Error("Proposal not found");
    err.status = 404;
    throw err;
  }
  if (proposal.status !== "pending" && proposal.status !== "draft") {
    const err: any = new Error(`Proposal is ${proposal.status}`);
    err.status = 409;
    throw err;
  }

  const [waitingJob] = await db
    .select({ id: ivyJobs.id })
    .from(ivyJobs)
    .where(and(eq(ivyJobs.proposalId, proposal.id), eq(ivyJobs.status, "waiting_approval")))
    .limit(1);
  if (waitingJob) {
    const err: any = new Error("That change is already waiting for approval in Decision Centre.");
    err.status = 409;
    throw err;
  }

  const policy = await getCurrentPolicy(input.organizationId);
  if (!isActionPermitted(policy, proposal.actionType)) {
    const err: any = new Error(`Action ${proposal.actionType} is not permitted by policy`);
    err.status = 403;
    throw err;
  }

  // Re-evaluate approval gate at confirm time (policy may have changed)
  const requiresApproval = actionRequiresApproval(policy, proposal.actionType, proposal.estimatedCostMinor);

  const [updated] = await db
    .update(ivyActionProposals)
    .set({
      status: requiresApproval ? "pending" : "approved",
      requiresApproval,
      // Stay valid for as long as the decision may wait.
      ...(requiresApproval ? { expiresAt: new Date(Date.now() + DECISION_WINDOW_MS) } : {}),
      updatedAt: new Date(),
    })
    .where(eq(ivyActionProposals.id, proposal.id))
    .returning();

  const execKey = idempotencyKey(["exec", proposal.id, String(proposal.recordVersion)]);
  let execution;
  try {
    const [row] = await db
      .insert(ivyExecutions)
      .values({
        organizationId: input.organizationId,
        proposalId: proposal.id,
        idempotencyKey: execKey,
        status: requiresApproval ? "waiting_approval" : "queued",
      })
      .returning();
    execution = row;
  } catch {
    const [row] = await db
      .select()
      .from(ivyExecutions)
      .where(eq(ivyExecutions.idempotencyKey, execKey))
      .limit(1);
    execution = row;
  }

  const [job] = await db
    .insert(ivyJobs)
    .values({
      organizationId: input.organizationId,
      jobType: "act",
      title: proposal.title,
      status: requiresApproval ? "waiting_approval" : "queued",
      proposalId: proposal.id,
      payloadJson: {
        proposalId: proposal.id,
        actionType: proposal.actionType,
        params: proposal.paramsJson,
      },
      nextRunAt: requiresApproval ? null : new Date(),
      createdByUserId: input.userId,
    })
    .returning();

  if (requiresApproval) {
    const [existingDecision] = await db
      .select()
      .from(ivyDecisions)
      .where(eq(ivyDecisions.proposalId, proposal.id))
      .limit(1);
    if (!existingDecision) {
      await db.insert(ivyDecisions).values({
        organizationId: input.organizationId,
        proposalId: proposal.id,
        title: `Approve: ${proposal.title}`,
        decisionType: "manual_review",
        status: "pending",
        severity: riskFlagsFor(proposal.actionType)[0] === "safety" ? "critical" : "medium",
        rationale: proposal.rationale,
        evidenceJson: proposal.affectedRecordsJson || [],
        amountMinor: 0,
        policyVersionId: policy.id,
        dueAt: new Date(Date.now() + DECISION_WINDOW_MS),
      });
    }
  }

  await writeIvyAudit({
    organizationId: input.organizationId,
    actorType: "user",
    actorId: input.userId,
    action: "ivy.proposal.confirm",
    entityType: "ivy_action_proposal",
    entityId: proposal.id,
    after: {
      status: updated.status,
      jobId: job.id,
      requiresApproval,
    },
  });

  await enqueueIvyEvent({
    organizationId: input.organizationId,
    eventType: "ivy.proposal.confirmed",
    source: "proposal_service",
    sourceRecordId: proposal.id,
    actorType: "user",
    actorId: input.userId,
    idempotencyKey: outboxIdempotency(["proposal.confirmed", proposal.id, String(proposal.recordVersion)]),
    payload: {
      proposalId: proposal.id,
      actionType: proposal.actionType,
      status: updated.status,
      requiresApproval,
      jobId: job.id,
    },
  });

  return { proposal: updated, execution, job, requiresApproval };
}

export async function confirmProposal(input: {
  organizationId: string;
  userId: string;
  proposalId: string;
}) {
  try {
    return await confirmProposalInternal(input);
  } catch (error) {
    const status = Number((error as { status?: number })?.status || 500);
    if ([400, 403, 404, 409].includes(status)) {
      try {
        await writeIvyAudit({
          organizationId: input.organizationId,
          actorType: "user",
          actorId: input.userId,
          action: "ivy.proposal.confirm_denied",
          entityType: "ivy_action_proposal",
          entityId: input.proposalId,
          after: { status },
          rationale: error instanceof Error ? error.message : String(error),
        });
      } catch (auditError) {
        console.error("[ivy] failed to persist proposal denial audit", auditError);
      }
    }
    throw error;
  }
}

export async function markProposalExecuted(
  proposalId: string,
  organizationId: string,
  result: Record<string, unknown>,
) {
  await db
    .update(ivyActionProposals)
    .set({ status: "executed", updatedAt: new Date() })
    .where(
      and(
        eq(ivyActionProposals.id, proposalId),
        eq(ivyActionProposals.organizationId, organizationId),
      ),
    );
  await db
    .update(ivyExecutions)
    .set({
      status: "completed",
      resultJson: result,
      completedAt: new Date(),
    })
    .where(eq(ivyExecutions.proposalId, proposalId));
}

export async function markProposalFailed(
  proposalId: string,
  organizationId: string,
  errorMessage: string,
) {
  await db
    .update(ivyActionProposals)
    .set({ status: "failed", updatedAt: new Date() })
    .where(
      and(
        eq(ivyActionProposals.id, proposalId),
        eq(ivyActionProposals.organizationId, organizationId),
      ),
    );
  await db
    .update(ivyExecutions)
    .set({
      status: "failed",
      resultJson: { error: errorMessage },
      completedAt: new Date(),
    })
    .where(eq(ivyExecutions.proposalId, proposalId));
}
