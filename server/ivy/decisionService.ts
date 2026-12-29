import { and, count, desc, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { ivyActionProposals, ivyDecisions, ivyExecutions, ivyJobs, ivyPolicies } from "@shared/ivySchema";
import { getCurrentPolicy, isActionPermitted, isIvyEnabledForOrg, sameDecisionRules } from "./policyService";
import { writeIvyAudit } from "./audit";
import { createHash } from "crypto";

export async function listDecisions(
  organizationId: string,
  filters?: {
    status?: string;
    decisionType?: string;
    severity?: string;
    caseId?: string;
    approverUserId?: string;
    q?: string;
  },
) {
  const rows = await db
    .select()
    .from(ivyDecisions)
    .where(eq(ivyDecisions.organizationId, organizationId))
    .orderBy(desc(ivyDecisions.createdAt))
    .limit(200);

  let out = rows;
  const status = filters?.status;
  if (status === "open") {
    out = out.filter((r) => r.status === "pending" || r.status === "info_requested");
  } else if (status) {
    out = out.filter((r) => r.status === status);
  }
  if (filters?.decisionType) {
    out = out.filter((r) => r.decisionType === filters.decisionType);
  }
  if (filters?.severity) {
    out = out.filter((r) => r.severity === filters.severity);
  }
  if (filters?.caseId) {
    out = out.filter((r) => r.caseId === filters.caseId);
  }
  if (filters?.approverUserId) {
    out = out.filter(
      (r) => r.approverUserId === filters.approverUserId || r.decidedByUserId === filters.approverUserId,
    );
  }
  if (filters?.q) {
    const q = filters.q.toLowerCase();
    out = out.filter(
      (r) =>
        (r.title || "").toLowerCase().includes(q) ||
        (r.rationale || "").toLowerCase().includes(q) ||
        (r.decisionType || "").toLowerCase().includes(q),
    );
  }
  return out;
}

/** How many decisions still wait for a person. Null when IVY is off for this company. */
export async function countOpenDecisions(organizationId: string): Promise<number | null> {
  if (!(await isIvyEnabledForOrg(organizationId))) return null;
  const [row] = await db
    .select({ total: count() })
    .from(ivyDecisions)
    .where(
      and(
        eq(ivyDecisions.organizationId, organizationId),
        inArray(ivyDecisions.status, ["pending", "info_requested"]),
      ),
    );
  return Number(row?.total ?? 0);
}

/** Bulk resolve low-risk pending decisions (severity low/medium only). */
export async function bulkResolveLowRisk(input: {
  organizationId: string;
  userId: string;
  decisionIds: string[];
  action: "approve" | "reject";
  reason: string;
}) {
  const results: Array<{ id: string; ok: boolean; error?: string }> = [];
  for (const id of input.decisionIds) {
    try {
      const [d] = await db
        .select()
        .from(ivyDecisions)
        .where(and(eq(ivyDecisions.id, id), eq(ivyDecisions.organizationId, input.organizationId)))
        .limit(1);
      if (!d) {
        results.push({ id, ok: false, error: "not found" });
        continue;
      }
      if (!["low", "medium"].includes(String(d.severity || "medium"))) {
        results.push({ id, ok: false, error: "not low-risk — use single resolve" });
        continue;
      }
      await resolveDecision({
        organizationId: input.organizationId,
        userId: input.userId,
        decisionId: id,
        action: input.action,
        reason: input.reason,
      });
      results.push({ id, ok: true });
    } catch (e: any) {
      results.push({ id, ok: false, error: e?.message || String(e) });
    }
  }
  return results;
}

async function resolveDecisionInternal(input: {
  organizationId: string;
  userId: string;
  decisionId: string;
  action: "approve" | "reject" | "request_info" | "refer";
  reason?: string;
}) {
  const [decision] = await db
    .select()
    .from(ivyDecisions)
    .where(eq(ivyDecisions.id, input.decisionId))
    .limit(1);
  if (!decision || decision.organizationId !== input.organizationId) {
    const err: any = new Error("Decision not found");
    err.status = 404;
    throw err;
  }
  if (decision.status !== "pending" && decision.status !== "info_requested") {
    const err: any = new Error(`Decision already ${decision.status}`);
    err.status = 409;
    throw err;
  }

  if (
    (input.action === "reject" || input.action === "request_info" || input.action === "refer") &&
    !String(input.reason || "").trim()
  ) {
    const err: any = new Error("Reason is required for this action");
    err.status = 400;
    throw err;
  }

  // A stock order keeps its own approval rules: permission, limits, and a second person.
  if (decision.decisionType === "stock_replenishment" && (input.action === "approve" || input.action === "reject")) {
    const { decideFromIvy } = await import("../stock/orders");
    await decideFromIvy(input.userId, decision, input.action, input.reason);
    const [settled] = await db.select().from(ivyDecisions).where(eq(ivyDecisions.id, decision.id));
    return settled;
  }

  const policy = await getCurrentPolicy(input.organizationId);

  let proposal: typeof ivyActionProposals.$inferSelect | null = null;
  if (decision.proposalId) {
    const [p] = await db
      .select()
      .from(ivyActionProposals)
      .where(eq(ivyActionProposals.id, decision.proposalId))
      .limit(1);
    proposal = p || null;
  }

  if (input.action === "approve") {
    if (!proposal) {
      const err: any = new Error("Linked proposal missing — cannot approve");
      err.status = 409;
      throw err;
    }
    if (proposal.expiresAt && new Date(proposal.expiresAt).getTime() < Date.now()) {
      const err: any = new Error("Proposal expired — regenerate before approving");
      err.status = 409;
      throw err;
    }
    const [decidedUnder] =
      decision.policyVersionId && decision.policyVersionId !== policy.id
        ? await db
            .select()
            .from(ivyPolicies)
            .where(eq(ivyPolicies.id, decision.policyVersionId))
            .limit(1)
        : [policy];
    if (decision.policyVersionId && !sameDecisionRules(decidedUnder, policy)) {
      const err: any = new Error(
        "Policy changed since this decision was created — refresh and create a new proposal",
      );
      err.status = 409;
      throw err;
    }
    if (!isActionPermitted(policy, proposal.actionType)) {
      const err: any = new Error(`Action ${proposal.actionType} is no longer permitted`);
      err.status = 403;
      throw err;
    }
    if (policy.pauseAutomation) {
      const err: any = new Error("Automation is paused — resume before approving Act");
      err.status = 403;
      throw err;
    }
    if (policy.dryRun) {
      const err: any = new Error(
        "Practice mode is on, so nothing can be approved to run yet. Turn it off in IVY settings first.",
      );
      err.status = 409;
      throw err;
    }
  }

  const statusMap = {
    approve: "approved",
    reject: "rejected",
    request_info: "info_requested",
    refer: "referred",
  } as const;

  const [updated] = await db
    .update(ivyDecisions)
    .set({
      status: statusMap[input.action],
      decidedByUserId: input.userId,
      decisionReason: input.reason || null,
      decidedAt: new Date(),
      updatedAt: new Date(),
      recordVersion: (decision.recordVersion || 1) + 1,
    })
    .where(
      and(
        eq(ivyDecisions.id, decision.id),
        eq(ivyDecisions.recordVersion, decision.recordVersion),
      ),
    )
    .returning();

  if (!updated) {
    const err: any = new Error("Decision changed concurrently — refresh and retry");
    err.status = 409;
    throw err;
  }

  if (decision.proposalId && proposal) {
    if (input.action === "approve") {
      await db
        .update(ivyActionProposals)
        .set({ status: "approved", updatedAt: new Date() })
        .where(eq(ivyActionProposals.id, decision.proposalId));

      const execKey = createHash("sha256")
        .update(["decision-exec", decision.id, decision.proposalId].join("|"))
        .digest("hex")
        .slice(0, 48);
      try {
        await db.insert(ivyExecutions).values({
          organizationId: input.organizationId,
          proposalId: decision.proposalId,
          idempotencyKey: execKey,
          status: "queued",
        });
      } catch {
        /* unique — already dispatched once */
      }

      await db
        .update(ivyJobs)
        .set({ status: "queued", nextRunAt: new Date(), updatedAt: new Date() })
        .where(eq(ivyJobs.proposalId, decision.proposalId));
    } else if (input.action === "reject") {
      await db
        .update(ivyActionProposals)
        .set({ status: "rejected", updatedAt: new Date() })
        .where(eq(ivyActionProposals.id, decision.proposalId));
      await db
        .update(ivyJobs)
        .set({ status: "cancelled", completedAt: new Date(), updatedAt: new Date() })
        .where(eq(ivyJobs.proposalId, decision.proposalId));
      // Rejection must NOT close the operational case
    }
  }

  await writeIvyAudit({
    organizationId: input.organizationId,
    actorType: "user",
    actorId: input.userId,
    action: `ivy.decision.${input.action}`,
    entityType: "ivy_decision",
    entityId: decision.id,
    caseId: decision.caseId,
    policyVersionId: policy.id,
    before: { status: decision.status, recordVersion: decision.recordVersion },
    after: { status: updated.status, reason: input.reason },
    rationale: input.reason || null,
  });

  if (input.action === "approve") {
    const { enqueueIvyEvent, outboxIdempotency } = await import("./outboxService");
    await enqueueIvyEvent({
      organizationId: input.organizationId,
      eventType: "ivy.decision.approved",
      source: "decision_service",
      sourceRecordId: decision.id,
      caseId: decision.caseId,
      actorType: "user",
      actorId: input.userId,
      idempotencyKey: outboxIdempotency(["decision.approved", decision.id]),
      payload: {
        decisionId: decision.id,
        proposalId: decision.proposalId,
        reason: input.reason || null,
      },
    });
  }

  return updated;
}

export async function resolveDecision(input: {
  organizationId: string;
  userId: string;
  decisionId: string;
  action: "approve" | "reject" | "request_info" | "refer";
  reason?: string;
}) {
  try {
    return await resolveDecisionInternal(input);
  } catch (error) {
    const status = Number((error as { status?: number })?.status || 500);
    if ([400, 403, 404, 409].includes(status)) {
      try {
        await writeIvyAudit({
          organizationId: input.organizationId,
          actorType: "user",
          actorId: input.userId,
          action: "ivy.decision.denied",
          entityType: "ivy_decision",
          entityId: input.decisionId,
          after: { requestedAction: input.action, status },
          rationale: error instanceof Error ? error.message : String(error),
        });
      } catch (auditError) {
        console.error("[ivy] failed to persist decision denial audit", auditError);
      }
    }
    throw error;
  }
}
