import { and, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { db } from "../db";
import { ivyEmergencyEscalations } from "@shared/ivySchema";
import { outboxIdempotency } from "./outboxService";
import { recordProviderEffect } from "./providerEffectService";
import { writeIvyAudit } from "./audit";

const DEFAULT_ACK_TIMEOUT_MINUTES = 10;
/** Nobody has taken it yet. "failed": the current person could not be reached. */
const WAITING = ["pending", "delivered", "failed"];
/** A message still not sent after this long means the server stopped part-way, so it is sent again. */
const UNSENT_AFTER_MS = 60_000;

export function shouldEscalateEmergency(severity: string, deterministicSafetyMatch: boolean) {
  return severity === "safety" || severity === "urgent" || deterministicSafetyMatch;
}

export function nextEmergencyEscalationState(input: {
  status: string;
  currentCoverIndex: number;
  coverCount: number;
  acknowledgementDueAt: Date;
  now: Date;
}):
  | { action: "none" | "wait" | "manual_intervention" }
  | { action: "notify_next_cover"; nextCoverIndex: number } {
  if (["acknowledged", "resolved", "cancelled"].includes(input.status)) {
    return { action: "none" };
  }
  if (input.now.getTime() < input.acknowledgementDueAt.getTime()) {
    return { action: "wait" };
  }
  const nextCoverIndex = input.currentCoverIndex + 1;
  if (nextCoverIndex >= input.coverCount) {
    return { action: "manual_intervention" };
  }
  return { action: "notify_next_cover", nextCoverIndex };
}

export async function createEmergencyEscalation(input: {
  organizationId: string;
  caseId?: string | null;
  sourceType: string;
  sourceRecordId: string;
  playbookKey: string;
  coverUserIds: string[];
  acknowledgementTimeoutMinutes?: number;
  metadata?: Record<string, unknown>;
}) {
  if (!input.coverUserIds.length) {
    throw new Error("Emergency escalation requires at least one configured cover user");
  }
  const idempotencyKey = outboxIdempotency([
    "emergency",
    input.organizationId,
    input.sourceType,
    input.sourceRecordId,
    input.playbookKey,
  ]);
  const now = new Date();
  const acknowledgementTimeoutMinutes = Math.max(
    1,
    input.acknowledgementTimeoutMinutes || DEFAULT_ACK_TIMEOUT_MINUTES,
  );
  const acknowledgementDueAt = new Date(
    now.getTime() + acknowledgementTimeoutMinutes * 60_000,
  );

  let created: typeof ivyEmergencyEscalations.$inferSelect;
  try {
    [created] = await db
      .insert(ivyEmergencyEscalations)
      .values({
        organizationId: input.organizationId,
        caseId: input.caseId || null,
        sourceType: input.sourceType,
        sourceRecordId: input.sourceRecordId,
        idempotencyKey,
        playbookKey: input.playbookKey,
        status: "pending",
        coverUserIdsJson: input.coverUserIds,
        currentCoverIndex: 0,
        currentCoverUserId: input.coverUserIds[0],
        acknowledgementTimeoutMinutes,
        acknowledgementDueAt,
        metadataJson: input.metadata || {},
        // Set here, not by the database, whose clock may be in another time zone.
        createdAt: now,
        updatedAt: now,
      })
      .returning();
  } catch (error) {
    if ((error as { code?: string })?.code !== "23505") throw error;
    const [existing] = await db
      .select()
      .from(ivyEmergencyEscalations)
      .where(
        and(
          eq(ivyEmergencyEscalations.organizationId, input.organizationId),
          eq(ivyEmergencyEscalations.idempotencyKey, idempotencyKey),
        ),
      )
      .limit(1);
    if (!existing) throw error;
    // If its message never went out, the regular check sends it; sending here could double it.
    return { escalation: existing, duplicate: true as const };
  }
  await notifyEmergencyCover(created);
  return { escalation: created, duplicate: false as const };
}

async function notifyEmergencyCover(
  escalation: typeof ivyEmergencyEscalations.$inferSelect,
) {
  if (!escalation.currentCoverUserId) {
    throw new Error("Emergency escalation has no current cover");
  }
  const effectKey = outboxIdempotency([
    "emergency-cover",
    escalation.id,
    String(escalation.currentCoverIndex),
  ]);
  // Stock shortages are told to everyone by the stock module before they get here; a repair is told here.
  const { tellCoverAboutEmergency } = await import("../maintenance/safetyAlerts");
  const told = escalation.sourceType === "maintenance_request"
    ? await tellCoverAboutEmergency({
        organizationId: escalation.organizationId,
        userId: escalation.currentCoverUserId,
        maintenanceRequestId: escalation.sourceRecordId,
      })
    : null;
  const reached = !told || told.sent.length > 0;
  const { effect } = await recordProviderEffect({
    organizationId: escalation.organizationId,
    caseId: escalation.caseId,
    effectType: "emergency_cover_notification",
    channel: told?.sent.join("+") || "in_app",
    outcome: told ? { sent: reached, error: told.error } : undefined,
    recipientRef: escalation.currentCoverUserId,
    templateKey: escalation.playbookKey,
    payload: {
      escalationId: escalation.id,
      sourceType: escalation.sourceType,
      sourceRecordId: escalation.sourceRecordId,
      acknowledgementDueAt: escalation.acknowledgementDueAt.toISOString(),
    },
    idempotencyKey: effectKey,
  });
  await db
    .update(ivyEmergencyEscalations)
    .set({
      providerEffectId: effect.id,
      status: reached ? "delivered" : "failed",
      // Nobody was reached, so go to the next person at the next check instead of waiting.
      ...(reached ? {} : { acknowledgementDueAt: new Date() }),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(ivyEmergencyEscalations.id, escalation.id),
        eq(ivyEmergencyEscalations.currentCoverIndex, escalation.currentCoverIndex),
        // Someone may have taken it while the message was being sent.
        eq(ivyEmergencyEscalations.status, "pending"),
      ),
    );
}

export async function acknowledgeEmergencyEscalation(input: {
  organizationId: string;
  escalationId: string;
  userId: string;
  /** Owners, compliance and maintenance managers may take any emergency; others only one they were alerted to. */
  anyInTeam?: boolean;
}) {
  const now = new Date();
  const [updated] = await db
    .update(ivyEmergencyEscalations)
    .set({
      status: "acknowledged",
      acknowledgedAt: now,
      acknowledgedByUserId: input.userId,
      updatedAt: now,
    })
    .where(
      and(
        eq(ivyEmergencyEscalations.id, input.escalationId),
        eq(ivyEmergencyEscalations.organizationId, input.organizationId),
        input.anyInTeam
          ? undefined
          : sql`${ivyEmergencyEscalations.coverUserIdsJson} @> ${JSON.stringify([input.userId])}::jsonb`,
        inArray(ivyEmergencyEscalations.status, [...WAITING, "unacknowledged"]),
      ),
    )
    .returning();
  if (!updated) {
    try {
      await writeIvyAudit({
        organizationId: input.organizationId,
        actorType: "user",
        actorId: input.userId,
        action: "ivy.emergency.acknowledgement_denied",
        entityType: "ivy_emergency_escalation",
        entityId: input.escalationId,
        rationale: "Escalation unavailable, already handled, or assigned to another cover",
      });
    } catch (auditError) {
      console.error("[ivy] failed to persist emergency acknowledgement denial", auditError);
    }
    const error: any = new Error("Emergency escalation is unavailable or assigned to another cover");
    error.status = 409;
    throw error;
  }
  await writeIvyAudit({
    organizationId: input.organizationId,
    actorType: "user",
    actorId: input.userId,
    action: "ivy.emergency.acknowledged",
    entityType: "ivy_emergency_escalation",
    entityId: updated.id,
    caseId: updated.caseId,
    after: { status: "acknowledged", acknowledgedAt: now.toISOString() },
  });
  return updated;
}

export async function tickEmergencyEscalations(now = new Date()) {
  const unsent = await db
    .select()
    .from(ivyEmergencyEscalations)
    .where(
      and(
        eq(ivyEmergencyEscalations.status, "pending"),
        isNull(ivyEmergencyEscalations.providerEffectId),
        lte(ivyEmergencyEscalations.updatedAt, new Date(now.getTime() - UNSENT_AFTER_MS)),
      ),
    )
    .limit(100);
  for (const escalation of unsent) {
    // Claim it first, so two servers do not both send.
    const [claimed] = await db
      .update(ivyEmergencyEscalations)
      .set({
        updatedAt: now,
        acknowledgementDueAt: new Date(now.getTime() + escalation.acknowledgementTimeoutMinutes * 60_000),
      })
      .where(
        and(
          eq(ivyEmergencyEscalations.id, escalation.id),
          eq(ivyEmergencyEscalations.status, "pending"),
          eq(ivyEmergencyEscalations.updatedAt, escalation.updatedAt),
        ),
      )
      .returning();
    if (claimed) {
      await notifyEmergencyCover(claimed).catch((error) =>
        console.error("[ivy] emergency alert could not be sent again", error),
      );
    }
  }

  const due = await db
    .select()
    .from(ivyEmergencyEscalations)
    .where(
      and(
        inArray(ivyEmergencyEscalations.status, WAITING),
        lte(ivyEmergencyEscalations.acknowledgementDueAt, now),
      ),
    )
    .limit(100);

  let advanced = 0;
  let exhausted = 0;
  for (const escalation of due) {
    const next = nextEmergencyEscalationState({
      status: escalation.status,
      currentCoverIndex: escalation.currentCoverIndex,
      coverCount: escalation.coverUserIdsJson.length,
      acknowledgementDueAt: escalation.acknowledgementDueAt,
      now,
    });
    if (next.action === "notify_next_cover") {
      const nextUserId = escalation.coverUserIdsJson[next.nextCoverIndex];
      const [claimed] = await db
        .update(ivyEmergencyEscalations)
        .set({
          status: "pending",
          currentCoverIndex: next.nextCoverIndex,
          currentCoverUserId: nextUserId,
          providerEffectId: null,
          acknowledgementDueAt: new Date(
            now.getTime() + escalation.acknowledgementTimeoutMinutes * 60_000,
          ),
          updatedAt: now,
        })
        .where(
          and(
            eq(ivyEmergencyEscalations.id, escalation.id),
            eq(ivyEmergencyEscalations.currentCoverIndex, escalation.currentCoverIndex),
            inArray(ivyEmergencyEscalations.status, WAITING),
          ),
        )
        .returning();
      if (claimed) {
        // One failure must not stop the other emergencies in this round; it is sent again next minute.
        await notifyEmergencyCover(claimed).catch((error) =>
          console.error("[ivy] emergency alert failed", error),
        );
        advanced += 1;
      }
    } else if (next.action === "manual_intervention") {
      await db
        .update(ivyEmergencyEscalations)
        .set({ status: "unacknowledged", updatedAt: now })
        .where(
          and(
            eq(ivyEmergencyEscalations.id, escalation.id),
            inArray(ivyEmergencyEscalations.status, WAITING),
          ),
        );
      exhausted += 1;
    }
  }
  return { scanned: due.length, advanced, exhausted };
}
