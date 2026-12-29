/**
 * Transactional outbox over ivy_events.
 * Producers enqueue with idempotency; worker drains pending → handlers (no silent outbound).
 */
import { createHash } from "crypto";
import { and, asc, eq, lte, or, isNull, sql } from "drizzle-orm";
import { db } from "../db";
import { ivyEvents } from "@shared/ivySchema";
import { writeIvyAudit } from "./audit";

const MAX_ATTEMPTS = 8;

export type OutboxEventInput = {
  organizationId: string;
  eventType: string;
  source: string;
  sourceRecordId?: string | null;
  caseId?: string | null;
  actorType?: string | null;
  actorId?: string | null;
  correlationId?: string | null;
  causationId?: string | null;
  idempotencyKey: string;
  payload?: Record<string, unknown>;
};

export function outboxIdempotency(parts: string[]) {
  return createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 48);
}

export async function enqueueIvyEvent(input: OutboxEventInput) {
  try {
    const [row] = await db
      .insert(ivyEvents)
      .values({
        organizationId: input.organizationId,
        eventType: input.eventType,
        source: input.source,
        sourceRecordId: input.sourceRecordId || null,
        caseId: input.caseId || null,
        actorType: input.actorType || null,
        actorId: input.actorId || null,
        correlationId: input.correlationId || null,
        causationId: input.causationId || null,
        idempotencyKey: input.idempotencyKey,
        payloadJson: input.payload || {},
        outboxStatus: "pending",
        outboxAttempts: 0,
        outboxNextAttemptAt: new Date(),
      })
      .returning();
    return { event: row, duplicate: false as const };
  } catch {
    const [existing] = await db
      .select()
      .from(ivyEvents)
      .where(
        and(
          eq(ivyEvents.organizationId, input.organizationId),
          eq(ivyEvents.idempotencyKey, input.idempotencyKey),
        ),
      )
      .limit(1);
    return { event: existing!, duplicate: true as const };
  }
}

/** Queue many events in one go; ones already queued are skipped. */
export async function enqueueIvyEvents(inputs: OutboxEventInput[]): Promise<void> {
  const now = new Date();
  for (let i = 0; i < inputs.length; i += 500) {
    await db
      .insert(ivyEvents)
      .values(
        inputs.slice(i, i + 500).map((input) => ({
          organizationId: input.organizationId,
          eventType: input.eventType,
          source: input.source,
          sourceRecordId: input.sourceRecordId || null,
          caseId: input.caseId || null,
          actorType: input.actorType || null,
          actorId: input.actorId || null,
          correlationId: input.correlationId || null,
          causationId: input.causationId || null,
          idempotencyKey: input.idempotencyKey,
          payloadJson: input.payload || {},
          outboxStatus: "pending",
          outboxAttempts: 0,
          outboxNextAttemptAt: now,
        })),
      )
      .onConflictDoNothing();
  }
}

type Handler = (event: typeof ivyEvents.$inferSelect) => Promise<void>;

const handlers: Record<string, Handler> = {
  "ivy.proposal.confirmed": async (event) => {
    await writeIvyAudit({
      organizationId: event.organizationId,
      actorType: "system",
      actorId: null,
      action: "ivy.outbox.proposal_confirmed",
      entityType: "ivy_event",
      entityId: event.id,
      after: event.payloadJson,
    });
  },
  "ivy.decision.approved": async (event) => {
    await writeIvyAudit({
      organizationId: event.organizationId,
      actorType: "system",
      actorId: null,
      action: "ivy.outbox.decision_approved",
      entityType: "ivy_event",
      entityId: event.id,
      after: event.payloadJson,
    });
  },
  "ivy.job.completed": async (event) => {
    await writeIvyAudit({
      organizationId: event.organizationId,
      actorType: "system",
      actorId: null,
      action: "ivy.outbox.job_completed",
      entityType: "ivy_event",
      entityId: event.id,
      after: event.payloadJson,
    });
  },
  "ivy.briefing.material_change": async (event) => {
    // Material change cue — consumers may regenerate briefing; never auto-send
    await writeIvyAudit({
      organizationId: event.organizationId,
      actorType: "system",
      actorId: null,
      action: "ivy.outbox.briefing_material_change",
      entityType: "ivy_event",
      entityId: event.id,
      after: event.payloadJson,
    });
  },
  "comms.inbound.triaged": async (event) => {
    await writeIvyAudit({
      organizationId: event.organizationId,
      actorType: "system",
      actorId: null,
      action: "ivy.outbox.comms_triaged",
      entityType: "ivy_event",
      entityId: event.id,
      after: event.payloadJson,
    });
  },
  "ivy.maintenance.pilot": async (event) => {
    await writeIvyAudit({
      organizationId: event.organizationId,
      actorType: "system",
      actorId: null,
      action: "ivy.outbox.maintenance_pilot",
      entityType: "ivy_event",
      entityId: event.id,
      after: event.payloadJson,
    });
  },
  "inspection.findings.coordinated": async (event) => {
    await writeIvyAudit({
      organizationId: event.organizationId,
      actorType: "system",
      actorId: null,
      action: "ivy.outbox.inspection_findings_coordinated",
      entityType: "ivy_event",
      entityId: event.id,
      caseId: event.caseId,
      after: event.payloadJson,
    });
  },
};

async function markProcessed(id: string) {
  await db
    .update(ivyEvents)
    .set({
      outboxStatus: "processed",
      outboxProcessedAt: new Date(),
      outboxLastError: null,
    })
    .where(eq(ivyEvents.id, id));
}

async function markFailed(id: string, attempts: number, error: string) {
  const dead = attempts >= MAX_ATTEMPTS;
  const backoffMs = Math.min(60_000 * Math.pow(2, Math.max(0, attempts - 1)), 60 * 60 * 1000);
  await db
    .update(ivyEvents)
    .set({
      outboxStatus: dead ? "dead_letter" : "pending",
      outboxAttempts: attempts,
      outboxNextAttemptAt: dead ? null : new Date(Date.now() + backoffMs),
      outboxLastError: error.slice(0, 2000),
    })
    .where(eq(ivyEvents.id, id));
}

export async function tickIvyOutbox(limit = 40) {
  const now = new Date();
  const pending = await db
    .select()
    .from(ivyEvents)
    .where(
      and(
        eq(ivyEvents.outboxStatus, "pending"),
        or(isNull(ivyEvents.outboxNextAttemptAt), lte(ivyEvents.outboxNextAttemptAt, now)),
      ),
    )
    // Urgent alerts never wait behind a backlog.
    .orderBy(sql`(${ivyEvents.payloadJson}->>'severity' = 'urgent') desc nulls last`, asc(ivyEvents.receivedAt))
    .limit(limit);

  let processed = 0;
  let failed = 0;
  for (const event of pending) {
    const handler = handlers[event.eventType];
    const attempts = (event.outboxAttempts || 0) + 1;
    try {
      if (handler) {
        await handler(event);
      } else if (event.eventType.startsWith("inventory.")) {
        const { handleStockEvent } = await import("../stock/events");
        await handleStockEvent(event);
      } else {
        // Unknown types still settle so the queue does not stall
        await writeIvyAudit({
          organizationId: event.organizationId,
          actorType: "system",
          actorId: null,
          action: "ivy.outbox.unhandled_type",
          entityType: "ivy_event",
          entityId: event.id,
          after: { eventType: event.eventType },
        });
      }
      await markProcessed(event.id);
      processed += 1;
    } catch (e: any) {
      await markFailed(event.id, attempts, e?.message || String(e));
      failed += 1;
    }
  }
  return { scanned: pending.length, processed, failed };
}

export async function listOutboxDeadLetters(organizationId: string, limit = 50) {
  return db
    .select()
    .from(ivyEvents)
    .where(
      and(eq(ivyEvents.organizationId, organizationId), eq(ivyEvents.outboxStatus, "dead_letter")),
    )
    .orderBy(asc(ivyEvents.receivedAt))
    .limit(limit);
}

export async function getOutboxStats(organizationId?: string) {
  const base = db
    .select({
      status: ivyEvents.outboxStatus,
      count: sql<number>`count(*)::int`,
    })
    .from(ivyEvents);
  const rows = organizationId
    ? await base.where(eq(ivyEvents.organizationId, organizationId)).groupBy(ivyEvents.outboxStatus)
    : await base.groupBy(ivyEvents.outboxStatus);
  const byStatus: Record<string, number> = {};
  for (const r of rows) byStatus[r.status] = r.count;
  return byStatus;
}
