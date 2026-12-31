/**
 * Work that was cut off by a restart. Repeatable work goes back in the queue; everything else is
 * handed to a person with the choice to try again.
 */
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { comparisonReports, hmoRuleImpactRuns, inspections, reapitJobs } from "@shared/schema";
import { ivyActionProposals, ivyJobs } from "@shared/ivySchema";
import { COMPARISON_IN_PROGRESS, INTERRUPTED_ANALYSIS, INTERRUPTED_COMPARISON, INTERRUPTED_IVY_ACTION } from "@shared/interruptedWork";
import { beginStopping, clearCutOffWork, runningWork, wasCutOff, type WorkKind } from "./backgroundWork";
import { giveBackInspectionAnalysis } from "./billing/inspectionCreditGate";
import { db } from "./db";
import { MAX_JOB_ATTEMPTS } from "./ivy/jobWorker";
import { markProposalFailed } from "./ivy/proposalService";
import { markWebhookEvent, updateSyncRun } from "./reapit/repository";
import { MAX_ATTEMPTS } from "./reapit/worker";

async function inspectionAnalyses(which: SQL) {
  const rows = await db
    .update(inspections)
    .set({ aiAnalysisStatus: "failed", aiAnalysisError: INTERRUPTED_ANALYSIS, updatedAt: new Date() })
    .where(and(eq(inspections.aiAnalysisStatus, "processing"), which))
    .returning({ id: inspections.id });
  for (const { id } of rows) await giveBackInspectionAnalysis(id);
  return rows.length;
}

async function comparisons(which: SQL) {
  const rows = await db
    .update(comparisonReports)
    .set({ aiAnalysisJson: { items: [], failed: true, summary: INTERRUPTED_COMPARISON }, updatedAt: new Date() })
    .where(and(sql`${comparisonReports.aiAnalysisJson}->>'summary' = ${COMPARISON_IN_PROGRESS}`, which))
    .returning({ id: comparisonReports.id });
  return rows.length;
}

async function ivy(which: SQL) {
  const cutOff = and(eq(ivyJobs.status, "running"), which);
  // The action went through; only the note that it did was lost.
  const executed = await db
    .update(ivyJobs)
    .set({ status: "completed", completedAt: new Date(), updatedAt: new Date() })
    .where(and(cutOff, inArray(ivyJobs.proposalId, db.select({ id: ivyActionProposals.id }).from(ivyActionProposals).where(eq(ivyActionProposals.status, "executed")))))
    .returning({ id: ivyJobs.id });
  // Actions change real records or send messages, so they are never repeated without a person.
  const actions = await db
    .update(ivyJobs)
    .set({ status: "failed", errorMessage: INTERRUPTED_IVY_ACTION, nextRunAt: null, updatedAt: new Date() })
    .where(and(cutOff, eq(ivyJobs.jobType, "act")))
    .returning({ proposalId: ivyJobs.proposalId, organizationId: ivyJobs.organizationId });
  for (const { proposalId, organizationId } of actions) {
    if (proposalId) await markProposalFailed(proposalId, organizationId, INTERRUPTED_IVY_ACTION);
  }
  const checks = await db
    .update(ivyJobs)
    .set({
      status: sql`case when ${ivyJobs.attemptCount} >= ${MAX_JOB_ATTEMPTS} then 'dead_letter' else 'queued' end`,
      errorMessage: "Interrupted by a restart",
      nextRunAt: new Date(),
      updatedAt: new Date(),
    })
    .where(cutOff)
    .returning({ id: ivyJobs.id });
  return executed.length + actions.length + checks.length;
}

async function reapit(which: SQL) {
  const message = "Interrupted by a restart";
  const rows = await db
    .update(reapitJobs)
    .set({
      status: sql`case when ${reapitJobs.attempts} >= ${MAX_ATTEMPTS} then 'failed' else 'queued' end`,
      errorMessage: message,
      lockedAt: null,
      runAfter: sql`now()`,
      updatedAt: new Date(),
    })
    .where(and(eq(reapitJobs.status, "running"), which))
    .returning();
  for (const job of rows) {
    const { runId, eventId } = (job.payloadJson ?? {}) as { runId?: string; eventId?: string };
    const failed = job.status === "failed";
    if (runId) await updateSyncRun(runId, failed ? { status: "failed", errorMessage: message, finishedAt: new Date() } : { status: "queued" });
    if (eventId && failed) await markWebhookEvent(eventId, "failed", message);
  }
  return rows.length;
}

async function hmo(which: SQL) {
  const rows = await db
    .update(hmoRuleImpactRuns)
    .set({ status: "QUEUED" })
    .where(and(eq(hmoRuleImpactRuns.status, "RUNNING"), which))
    .returning({ id: hmoRuleImpactRuns.id });
  return rows.length;
}

const KINDS: Record<WorkKind, { id: any; startedAt: any; recover: (which: SQL) => Promise<number> }> = {
  inspection_analysis: { id: inspections.id, startedAt: inspections.updatedAt, recover: inspectionAnalyses },
  comparison_report: { id: comparisonReports.id, startedAt: comparisonReports.updatedAt, recover: comparisons },
  ivy_job: { id: ivyJobs.id, startedAt: ivyJobs.updatedAt, recover: ivy },
  reapit_job: { id: reapitJobs.id, startedAt: reapitJobs.lockedAt, recover: reapit },
  hmo_impact_run: { id: hmoRuleImpactRuns.id, startedAt: hmoRuleImpactRuns.startedAt, recover: hmo },
};

/** Finds work nobody is doing any more. Safe to run on several servers at once. */
export async function recoverInterruptedWork() {
  let recovered = 0;
  let failed = false;
  for (const [kind, { id, startedAt, recover }] of Object.entries(KINDS) as [WorkKind, (typeof KINDS)[WorkKind]][]) {
    try {
      const count = await recover(wasCutOff(kind, id, startedAt));
      if (count) console.log(`[background] ${count} interrupted: ${kind}`);
      recovered += count;
    } catch (error) {
      failed = true;
      console.error(`[background] Could not recover ${kind}:`, error);
    }
  }
  if (!failed) await clearCutOffWork();
  return recovered;
}

export function startInterruptedWorkRecovery() {
  const run = () => recoverInterruptedWork().catch((error) => console.error("[background] Recovery failed:", error));
  void run();
  setInterval(run, 60_000).unref();
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Takes no new jobs, lets running ones finish, and hands over whatever is left when time is up. */
export async function finishBackgroundWork(waitMs: number) {
  beginStopping();
  const deadline = Date.now() + waitMs;
  while (runningWork().length && Date.now() < deadline) await pause(200);
  const left = runningWork();
  for (const { kind, id } of left) {
    await KINDS[kind].recover(eq(KINDS[kind].id, id)).catch((error) => console.error(`[background] Could not hand over ${kind} ${id}:`, error));
  }
  return left.length;
}
