import { and, desc, eq, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { db } from "../db";
import { ivyActionProposals, ivyJobs } from "@shared/ivySchema";
import { isStopping, trackWork } from "../backgroundWork";
import { markProposalExecuted, markProposalFailed } from "./proposalService";
import { generateBriefing } from "./briefingService";
import { runMonitorScan } from "./monitorService";
import {
  getCurrentPolicy,
  isActionPermitted,
  isIvyEnabledForOrg,
} from "./policyService";
import { organizations } from "@shared/schema";
import { executeRegisteredAction } from "./actions/registry";
import { writeIvyAudit } from "./audit";
import { enqueueIvyEvent, outboxIdempotency, tickIvyOutbox } from "./outboxService";
import { tickIvyMonitor } from "./monitorService";
import { tickEmergencyEscalations } from "./emergencyEscalationService";

let started = false;
export const MAX_JOB_ATTEMPTS = 5;

async function processActJob(job: typeof ivyJobs.$inferSelect) {
  if (!job.proposalId) {
    throw new Error("Act job missing proposalId");
  }

  const [proposal] = await db
    .select()
    .from(ivyActionProposals)
    .where(
      and(
        eq(ivyActionProposals.id, job.proposalId),
        eq(ivyActionProposals.organizationId, job.organizationId),
      ),
    )
    .limit(1);

  if (!proposal) {
    throw new Error("Proposal not found for Act job");
  }

  if (proposal.status === "executed") {
    await db
      .update(ivyJobs)
      .set({
        status: "completed",
        completedAt: new Date(),
        resultJson: { ok: true, deduped: true },
        updatedAt: new Date(),
      })
      .where(eq(ivyJobs.id, job.id));
    return;
  }

  // Only run when approved (employee low-risk sets approved on confirm; Decision Centre sets approved)
  if (proposal.status !== "approved") {
    await db
      .update(ivyJobs)
      .set({
        status: "waiting_approval",
        errorMessage: `Proposal status is ${proposal.status}`,
        updatedAt: new Date(),
      })
      .where(eq(ivyJobs.id, job.id));
    return;
  }

  const policy = await getCurrentPolicy(job.organizationId);
  if (policy.pauseAutomation) {
    await db
      .update(ivyJobs)
      .set({ status: "blocked", errorMessage: "Automation paused", updatedAt: new Date() })
      .where(eq(ivyJobs.id, job.id));
    return;
  }

  if (!isActionPermitted(policy, proposal.actionType)) {
    throw new Error(`Action ${proposal.actionType} not permitted`);
  }

  const userId = job.createdByUserId || proposal.createdByUserId || "system";
  const result = await executeRegisteredAction(proposal.actionType, {
    organizationId: job.organizationId,
    userId,
    proposalId: proposal.id,
    params: (proposal.paramsJson as Record<string, unknown>) || {},
  });

  if (!result.ok) {
    throw new Error(result.message || "Adapter returned not ok");
  }

  await markProposalExecuted(proposal.id, job.organizationId, {
    completedBy: "ivy_worker",
    actionType: proposal.actionType,
    message: result.message,
    domainRefs: result.domainRefs || [],
    data: result.data || {},
  });

  await writeIvyAudit({
    organizationId: job.organizationId,
    actorType: "ivy",
    actorId: userId,
    action: "ivy.act.executed",
    entityType: "ivy_action_proposal",
    entityId: proposal.id,
    policyVersionId: policy.id,
    after: {
      actionType: proposal.actionType,
      message: result.message,
      domainRefs: result.domainRefs,
    },
  });

  await db
    .update(ivyJobs)
    .set({
      status: "completed",
      completedAt: new Date(),
      resultJson: {
        ok: true,
        message: result.message,
        domainRefs: result.domainRefs || [],
        data: result.data || {},
      },
      updatedAt: new Date(),
    })
    .where(eq(ivyJobs.id, job.id));

  await enqueueIvyEvent({
    organizationId: job.organizationId,
    eventType: "ivy.job.completed",
    source: "ivy_worker",
    sourceRecordId: job.id,
    actorType: "ivy",
    actorId: userId,
    idempotencyKey: outboxIdempotency(["job.completed", job.id]),
    payload: {
      jobId: job.id,
      proposalId: proposal.id,
      actionType: proposal.actionType,
      message: result.message,
    },
  });
}

async function processJob(job: typeof ivyJobs.$inferSelect) {
  try {
    if (job.jobType === "act" && job.proposalId) {
      await processActJob(job);
      return;
    }

    if (job.jobType === "briefing") {
      const briefing = await generateBriefing({ organizationId: job.organizationId, openai: null });
      await db
        .update(ivyJobs)
        .set({
          status: "completed",
          completedAt: new Date(),
          resultJson: { briefingId: briefing.id },
          updatedAt: new Date(),
        })
        .where(eq(ivyJobs.id, job.id));
      return;
    }

    if (job.jobType === "monitor") {
      const result = await runMonitorScan(job.organizationId);
      await db
        .update(ivyJobs)
        .set({
          status: "completed",
          completedAt: new Date(),
          resultJson: { alertCount: result.alerts.length },
          updatedAt: new Date(),
        })
        .where(eq(ivyJobs.id, job.id));
      return;
    }

    if (job.jobType === "maintenance_follow_up") {
      const { processMaintenanceFollowUp } = await import("./tenantCoordinationService");
      const maintenanceRequestId = String(
        (job.payloadJson as Record<string, unknown>)?.maintenanceRequestId || "",
      );
      if (!job.caseId || !maintenanceRequestId) {
        throw new Error("Maintenance follow-up job missing case or maintenance request");
      }
      const result = await processMaintenanceFollowUp({
        organizationId: job.organizationId,
        caseId: job.caseId,
        maintenanceRequestId,
        jobId: job.id,
      });
      await db
        .update(ivyJobs)
        .set({
          status: "completed",
          completedAt: new Date(),
          resultJson: result,
          updatedAt: new Date(),
        })
        .where(eq(ivyJobs.id, job.id));
      return;
    }

    await db
      .update(ivyJobs)
      .set({
        status: "completed",
        completedAt: new Date(),
        resultJson: { ok: true },
        updatedAt: new Date(),
      })
      .where(eq(ivyJobs.id, job.id));
  } catch (e: any) {
    if (job.proposalId) {
      try {
        await markProposalFailed(job.proposalId, job.organizationId, e?.message || "Job failed");
      } catch {
        /* ignore */
      }
    }
    const attempts = job.attemptCount || 1;
    const dead = attempts >= MAX_JOB_ATTEMPTS;
    const autoRetry = !dead && job.jobType !== "act";
    await db
      .update(ivyJobs)
      .set({
        status: dead ? "dead_letter" : "failed",
        errorMessage: e?.message || "Job failed",
        updatedAt: new Date(),
        nextRunAt: !autoRetry ? null : new Date(Date.now() + 5 * 60 * 1000),
      })
      .where(eq(ivyJobs.id, job.id));
  }
}

/** Approved actions that failed or were held back and can be run again by a person. */
export async function listStuckActJobs(organizationId: string) {
  const rows = await db
    .select({ job: ivyJobs, proposalStatus: ivyActionProposals.status })
    .from(ivyJobs)
    .innerJoin(ivyActionProposals, eq(ivyJobs.proposalId, ivyActionProposals.id))
    .where(
      and(
        eq(ivyJobs.organizationId, organizationId),
        eq(ivyJobs.jobType, "act"),
        or(
          inArray(ivyJobs.status, ["failed", "blocked", "dead_letter"]),
          and(eq(ivyJobs.status, "waiting_approval"), eq(ivyActionProposals.status, "approved")),
        ),
      ),
    )
    .orderBy(desc(ivyJobs.updatedAt))
    .limit(20);
  return rows.map((row) => row.job);
}

export async function retryIvyJob(input: {
  organizationId: string;
  jobId: string;
  userId: string;
}) {
  const [job] = await db.select().from(ivyJobs).where(eq(ivyJobs.id, input.jobId)).limit(1);
  if (!job || job.organizationId !== input.organizationId) {
    const err: any = new Error("Job not found");
    err.status = 404;
    throw err;
  }
  const [proposal] = job.proposalId
    ? await db
        .select()
        .from(ivyActionProposals)
        .where(
          and(
            eq(ivyActionProposals.id, job.proposalId),
            eq(ivyActionProposals.organizationId, input.organizationId),
          ),
        )
        .limit(1)
    : [];
  // Approved, but held back by the practice mode that used to exist; it can still be run.
  const heldByDryRun = job.status === "waiting_approval" && proposal?.status === "approved";
  if (!["failed", "blocked", "dead_letter"].includes(job.status) && !heldByDryRun) {
    const err: any = new Error(
      job.status === "waiting_approval"
        ? "This still needs approval in Decision Centre."
        : `Cannot retry job in status ${job.status}`,
    );
    err.status = 409;
    throw err;
  }
  // It was approved before it failed, so trying again does not need a new approval.
  if (proposal?.status === "failed") {
    await db
      .update(ivyActionProposals)
      .set({ status: "approved", updatedAt: new Date() })
      .where(eq(ivyActionProposals.id, proposal.id));
  }
  const [updated] = await db
    .update(ivyJobs)
    .set({
      status: "queued",
      errorMessage: null,
      attemptCount: 0,
      nextRunAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(ivyJobs.id, job.id))
    .returning();
  await writeIvyAudit({
    organizationId: input.organizationId,
    actorType: "user",
    actorId: input.userId,
    action: "ivy.job.retry",
    entityType: "ivy_job",
    entityId: job.id,
    after: { status: "queued" },
  });
  return updated;
}

export async function tickIvyJobs() {
  const dueQueued = await db
    .select()
    .from(ivyJobs)
    .where(
      and(
        eq(ivyJobs.status, "queued"),
        or(isNull(ivyJobs.nextRunAt), lte(ivyJobs.nextRunAt, new Date())),
      ),
    )
    .limit(10);

  const dueFailed = await db
    .select()
    .from(ivyJobs)
    .where(
      and(
        eq(ivyJobs.status, "failed"),
        // Actions change real records: a person decides whether to try again.
        ne(ivyJobs.jobType, "act"),
        or(isNull(ivyJobs.nextRunAt), lte(ivyJobs.nextRunAt, new Date())),
      ),
    )
    .limit(5);

  const due = [...dueQueued, ...dueFailed];

  for (const job of due) {
    if (isStopping()) return;
    const enabled = await isIvyEnabledForOrg(job.organizationId);
    if (!enabled) continue;
    const policy = await getCurrentPolicy(job.organizationId);
    if (policy.pauseAutomation && job.jobType === "act") {
      await db
        .update(ivyJobs)
        .set({ status: "blocked", errorMessage: "Automation paused", updatedAt: new Date() })
        .where(eq(ivyJobs.id, job.id));
      continue;
    }
    const [claimed] = await db
      .update(ivyJobs)
      .set({
        status: "running",
        startedAt: new Date(),
        attemptCount: (job.attemptCount || 0) + 1,
        updatedAt: new Date(),
      })
      .where(and(eq(ivyJobs.id, job.id), eq(ivyJobs.status, job.status)))
      .returning();
    if (!claimed) continue;
    await trackWork("ivy_job", claimed.id, () => processJob(claimed));
  }
}

/** Schedule morning briefings for ivy-enabled orgs at configured local hour (best-effort UTC+0/London). */
export async function tickIvyBriefings() {
  const orgs = await db
    .select({ id: organizations.id, ivyEnabled: organizations.ivyEnabled })
    .from(organizations)
    .where(eq(organizations.ivyEnabled, true));

  const now = new Date();
  for (const org of orgs) {
    const policy = await getCurrentPolicy(org.id);
    const localHour = Number(
      new Intl.DateTimeFormat("en-GB", {
        timeZone: policy.briefingTimezone || "Europe/London",
        hour: "numeric",
        hour12: false,
      }).format(now),
    );
    const localMinute = Number(
      new Intl.DateTimeFormat("en-GB", {
        timeZone: policy.briefingTimezone || "Europe/London",
        minute: "numeric",
      }).format(now),
    );
    // Only within [briefingMinute, briefingMinute+4] — do not enqueue early in the hour
    if (
      localHour !== policy.briefingHour ||
      localMinute < policy.briefingMinute ||
      localMinute > policy.briefingMinute + 4
    ) {
      continue;
    }

    const dayKey = now.toISOString().slice(0, 10);
    const recent = await db
      .select()
      .from(ivyJobs)
      .where(
        and(
          eq(ivyJobs.organizationId, org.id),
          eq(ivyJobs.jobType, "briefing"),
          sql`${ivyJobs.payloadJson}->>'dayKey' = ${dayKey}`,
        ),
      )
      .limit(1);
    if (recent.length) continue;

    await db.insert(ivyJobs).values({
      organizationId: org.id,
      jobType: "briefing",
      title: `Morning briefing ${dayKey}`,
      status: "queued",
      payloadJson: { dayKey },
      nextRunAt: new Date(),
    });
  }
}

let autonomyOperationsTickRunning = false;

/**
 * Keep compliance obligations up to date. Overdue rent is chased by the rent reminder
 * job (one a day per overdue rent period), not from here.
 */
export async function tickIvyAutonomyOperations(now = new Date()) {
  if (autonomyOperationsTickRunning) return { skipped: true };
  autonomyOperationsTickRunning = true;
  try {
    const orgs = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.ivyEnabled, true));
    const { monitorComplianceObligations } = await import("./complianceService");
    let failed = 0;
    for (const org of orgs) {
      // Isolate per-org failures so one tenant's error does not abort the tick
      // for every other organization.
      try {
        await monitorComplianceObligations(org.id, now);
      } catch (e) {
        failed += 1;
        console.error(`[ivy] autonomy operations failed for org ${org.id}`, e);
      }
    }
    return { skipped: false, organizations: orgs.length, failed };
  } finally {
    autonomyOperationsTickRunning = false;
  }
}

type IvyRoutineKey = "jobs" | "briefings" | "outbox" | "monitor" | "emergency" | "operations" | "emails";
type IvyRoutineState = {
  running: boolean;
  lastStartedAt: number | null;
  lastFinishedAt: number | null;
  lastError: string | null;
};

const routineStates: Record<IvyRoutineKey, IvyRoutineState> = {
  jobs: { running: false, lastStartedAt: null, lastFinishedAt: null, lastError: null },
  briefings: { running: false, lastStartedAt: null, lastFinishedAt: null, lastError: null },
  outbox: { running: false, lastStartedAt: null, lastFinishedAt: null, lastError: null },
  monitor: { running: false, lastStartedAt: null, lastFinishedAt: null, lastError: null },
  emergency: { running: false, lastStartedAt: null, lastFinishedAt: null, lastError: null },
  operations: { running: false, lastStartedAt: null, lastFinishedAt: null, lastError: null },
  emails: { running: false, lastStartedAt: null, lastFinishedAt: null, lastError: null },
};

/** When each background routine last ran on this server, for the Activity page. Kept in memory only. */
export function getIvyRoutineStates(): Record<IvyRoutineKey, IvyRoutineState> {
  return routineStates;
}

/** Runs one round of a routine and notes when it ran and whether it failed. Behaviour is unchanged. */
function runRoutine(key: IvyRoutineKey, label: string, tick: () => Promise<unknown>) {
  const state = routineStates[key];
  state.running = true;
  state.lastStartedAt = Date.now();
  tick()
    .then(() => {
      state.lastError = null;
    })
    .catch((e) => {
      state.lastError = e?.message || String(e);
      console.error(`[ivy] ${label} tick failed`, e);
    })
    .finally(() => {
      state.running = false;
      state.lastFinishedAt = Date.now();
    });
}

export function startIvyWorkers() {
  if (started) return;
  started = true;
  setInterval(() => runRoutine("jobs", "job", tickIvyJobs), 15_000);
  setInterval(() => runRoutine("briefings", "briefing", tickIvyBriefings), 60_000);
  setInterval(() => runRoutine("outbox", "outbox", tickIvyOutbox), 20_000);
  setInterval(() => runRoutine("monitor", "monitor", tickIvyMonitor), 5 * 60_000);
  setInterval(() => runRoutine("emergency", "emergency escalation", tickEmergencyEscalations), 15_000);
  setInterval(() => runRoutine("operations", "autonomy operations", tickIvyAutonomyOperations), 5 * 60_000);
  setInterval(() => runRoutine("emails", "email digest", tickIvyEmails), 5 * 60_000);
  console.log(
    "✅ IVY workers initialized (jobs/emergency 15s, briefing 60s, outbox 20s, monitor/operations/emails 5m)",
  );
}

let ivyEmailsTickRunning = false;

export async function tickIvyEmails(now = new Date()) {
  if (ivyEmailsTickRunning) return { skipped: true };
  ivyEmailsTickRunning = true;
  try {
    const { processIvyEmails } = await import("./emailDigestService");
    return await processIvyEmails(now);
  } finally {
    ivyEmailsTickRunning = false;
  }
}
