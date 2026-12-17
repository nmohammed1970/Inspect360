import { createHash } from "crypto";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../db";
import {
  ivyActionProposals,
  ivyBudgetReservations,
  ivyDecisions,
  ivyExecutions,
  ivyJobs,
  maintenanceQuotes,
  workOrders,
} from "@shared/schema";
import { getCurrentPolicy } from "./policyService";
import {
  calculateQuoteVariance,
  evaluateQuoteAuthority,
  quotePayloadHash,
} from "./financialDecisionRules";
import { outboxIdempotency } from "./outboxService";

function stage2Rules(rulesJson: Record<string, unknown> | null | undefined) {
  const rules = rulesJson || {};
  return {
    autoApprovalEnabled: rules.stage2_quote_auto_approval === true,
    aggregateCapMinor:
      typeof rules.stage2_quote_aggregate_cap_minor === "number"
        ? Math.max(0, Math.floor(rules.stage2_quote_aggregate_cap_minor))
        : 0,
  };
}

export async function prepareQuoteDecision(input: {
  organizationId: string;
  quoteId: string;
  caseId?: string | null;
  actorUserId: string;
  comparatorMinor?: number | null;
  budgetScope?: string;
}) {
  const [quote] = await db
    .select()
    .from(maintenanceQuotes)
    .where(
      and(
        eq(maintenanceQuotes.id, input.quoteId),
        eq(maintenanceQuotes.organizationId, input.organizationId),
      ),
    )
    .limit(1);
  if (!quote) throw new Error("Quote not found");
  const policy = await getCurrentPolicy(input.organizationId);
  const rules = stage2Rules(policy.rulesJson as Record<string, unknown>);
  const budgetScope = input.budgetScope || `org:${input.organizationId}`;
  const active = await db
    .select({ amount: sql<number>`COALESCE(SUM(${ivyBudgetReservations.amountMinor}), 0)` })
    .from(ivyBudgetReservations)
    .where(
      and(
        eq(ivyBudgetReservations.organizationId, input.organizationId),
        eq(ivyBudgetReservations.budgetScope, budgetScope),
        eq(ivyBudgetReservations.status, "reserved"),
      ),
    );
  const alreadyReservedMinor = Number(active[0]?.amount || 0);
  const authority = evaluateQuoteAuthority({
    totalMinor: quote.totalMinor,
    perCaseCapMinor: policy.maxSpendMinor || 0,
    aggregateCapMinor: rules.aggregateCapMinor,
    alreadyReservedMinor,
    autoApprovalEnabled: rules.autoApprovalEnabled,
    quoteExpired: Boolean(quote.validUntil && quote.validUntil.getTime() < Date.now()),
  });
  const payloadHash = quotePayloadHash({
    quoteId: quote.id,
    versionNumber: quote.versionNumber,
    totalMinor: quote.totalMinor,
    workOrderId: quote.workOrderId,
  });
  const idempotencyKey = outboxIdempotency([
    "quote-decision",
    quote.id,
    String(quote.versionNumber),
    payloadHash,
  ]);
  const [existing] = await db
    .select()
    .from(ivyActionProposals)
    .where(
      and(
        eq(ivyActionProposals.organizationId, input.organizationId),
        eq(ivyActionProposals.idempotencyKey, idempotencyKey),
      ),
    )
    .limit(1);
  if (existing) return { proposal: existing, duplicate: true as const, authority };

  let proposal: typeof ivyActionProposals.$inferSelect;
  try {
    [proposal] = await db
      .insert(ivyActionProposals)
      .values({
      organizationId: input.organizationId,
      caseId: input.caseId || null,
      actionType: "authorise_quote_for_work_order",
      title: `Authorise quote ${quote.quoteReference}`,
      rationale: authority.eligible
        ? "Eligible under the configured delegated quote policy"
        : `Human decision required: ${authority.reason}`,
      paramsJson: {
        quoteId: quote.id,
        workOrderId: quote.workOrderId,
        totalMinor: quote.totalMinor,
        versionNumber: quote.versionNumber,
        payloadHash,
        budgetScope,
      },
      sourceRefsJson: [
        { type: "maintenance_quote", id: quote.id, label: quote.quoteReference },
      ],
      affectedRecordsJson: [
        { type: "work_order", id: quote.workOrderId, label: quote.workOrderId },
      ],
      policyVersionId: policy.id,
      riskFlagsJson: ["financial"],
      requiresApproval: !authority.eligible,
      estimatedCostMinor: quote.totalMinor,
      payloadHash,
      sourceVersion: String(quote.versionNumber),
      status: authority.eligible ? "approved" : "pending",
      idempotencyKey,
      expiresAt: quote.validUntil || quote.expiresAt,
      createdByUserId: input.actorUserId,
      })
      .returning();
  } catch (error) {
    if ((error as { code?: string })?.code !== "23505") throw error;
    const [duplicate] = await db
      .select()
      .from(ivyActionProposals)
      .where(
        and(
          eq(ivyActionProposals.organizationId, input.organizationId),
          eq(ivyActionProposals.idempotencyKey, idempotencyKey),
        ),
      )
      .limit(1);
    if (!duplicate) throw error;
    return { proposal: duplicate, duplicate: true as const, authority };
  }

  if (!authority.eligible) {
    await db.insert(ivyDecisions).values({
      organizationId: input.organizationId,
      caseId: input.caseId || null,
      proposalId: proposal.id,
      title: `Quote decision · ${quote.quoteReference}`,
      decisionType: "quote",
      status: "pending",
      severity: "medium",
      rationale: proposal.rationale,
      evidenceJson: [
        { type: "maintenance_quote", id: quote.id, label: quote.quoteReference },
      ],
      amountMinor: quote.totalMinor,
      policyVersionId: policy.id,
      dueAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
    });
  }
  // Dry-run is a rollout control: even an auto-approved quote must not queue for
  // real execution while it is on. The worker also suppresses dry-run jobs, but
  // gating at creation avoids a transient queued->waiting_approval bounce.
  const autoExecute = authority.eligible && !policy.dryRun;
  const executionKey = outboxIdempotency(["quote-exec", proposal.id, payloadHash]);
  await db
    .insert(ivyExecutions)
    .values({
      organizationId: input.organizationId,
      proposalId: proposal.id,
      idempotencyKey: executionKey,
      status: autoExecute ? "queued" : "waiting_approval",
    })
    .onConflictDoNothing();
  await db.insert(ivyJobs).values({
    organizationId: input.organizationId,
    caseId: input.caseId || null,
    proposalId: proposal.id,
    jobType: "act",
    title: proposal.title,
    status: autoExecute ? "queued" : "waiting_approval",
    nextRunAt: autoExecute ? new Date() : null,
    payloadJson: {
      proposalId: proposal.id,
      actionType: proposal.actionType,
      params: proposal.paramsJson,
    },
    createdByUserId: input.actorUserId,
  });
  return {
    proposal,
    duplicate: false as const,
    authority,
    variancePercent: calculateQuoteVariance(quote.totalMinor, input.comparatorMinor || null),
  };
}

export async function authoriseQuoteForWorkOrder(input: {
  organizationId: string;
  proposalId: string;
  quoteId: string;
  workOrderId: string;
  totalMinor: number;
  versionNumber: number;
  payloadHash: string;
  budgetScope: string;
}) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${input.budgetScope}))`);
    const [quote] = await tx
      .select()
      .from(maintenanceQuotes)
      .where(
        and(
          eq(maintenanceQuotes.id, input.quoteId),
          eq(maintenanceQuotes.organizationId, input.organizationId),
        ),
      )
      .limit(1);
    if (!quote) throw new Error("Quote not found");
    const currentHash = quotePayloadHash({
      quoteId: quote.id,
      versionNumber: quote.versionNumber,
      totalMinor: quote.totalMinor,
      workOrderId: quote.workOrderId,
    });
    if (
      currentHash !== input.payloadHash ||
      quote.versionNumber !== input.versionNumber ||
      quote.totalMinor !== input.totalMinor ||
      quote.workOrderId !== input.workOrderId ||
      quote.supersededByQuoteId
    ) {
      const error: any = new Error("Quote changed or was superseded; fresh approval required");
      error.status = 409;
      throw error;
    }
    const expiry = quote.validUntil || quote.expiresAt;
    if (expiry && expiry.getTime() < Date.now()) {
      const error: any = new Error("Quote expired; fresh approval required");
      error.status = 409;
      throw error;
    }
    const policy = await getCurrentPolicy(input.organizationId);
    const rules = stage2Rules(policy.rulesJson as Record<string, unknown>);
    const [{ amount }] = await tx
      .select({ amount: sql<number>`COALESCE(SUM(${ivyBudgetReservations.amountMinor}), 0)` })
      .from(ivyBudgetReservations)
      .where(
        and(
          eq(ivyBudgetReservations.organizationId, input.organizationId),
          eq(ivyBudgetReservations.budgetScope, input.budgetScope),
          eq(ivyBudgetReservations.status, "reserved"),
        ),
      );
    const authority = evaluateQuoteAuthority({
      totalMinor: quote.totalMinor,
      perCaseCapMinor: policy.maxSpendMinor || 0,
      aggregateCapMinor: rules.aggregateCapMinor,
      alreadyReservedMinor: Number(amount || 0),
      autoApprovalEnabled: true,
      quoteExpired: false,
    });
    if (!authority.eligible && authority.reason !== "auto_approval_disabled") {
      const error: any = new Error(`Quote authority changed: ${authority.reason}`);
      error.status = 409;
      throw error;
    }
    await tx
      .insert(ivyBudgetReservations)
      .values({
        organizationId: input.organizationId,
        proposalId: input.proposalId,
        budgetScope: input.budgetScope,
        amountMinor: quote.totalMinor,
        status: "reserved",
      })
      .onConflictDoNothing();
    const [workOrder] = await tx
      .update(workOrders)
      .set({
        approvedQuoteId: quote.id,
        authorisedTotalMinor: quote.totalMinor,
        authorisationStatus: "authorised",
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(workOrders.id, input.workOrderId),
          eq(workOrders.organizationId, input.organizationId),
        ),
      )
      .returning();
    if (!workOrder) throw new Error("Work order not found");
    return workOrder;
  });
}
