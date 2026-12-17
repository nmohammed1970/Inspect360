import { and, eq, inArray, lte } from "drizzle-orm";
import { db } from "../db";
import { ivyEmergencyEscalations } from "@shared/ivySchema";
import { outboxIdempotency } from "./outboxService";
import { recordProviderEffect } from "./providerEffectService";
import { writeIvyAudit } from "./audit";

const DEFAULT_ACK_TIMEOUT_MINUTES = 10;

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
    if (existing.status === "pending" && !existing.providerEffectId) {
      await notifyEmergencyCover(existing);
    }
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
  const { effect } = await recordProviderEffect({
    organizationId: escalation.organizationId,
    caseId: escalation.caseId,
    effectType: "emergency_cover_notification",
    channel: "in_app",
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
      status: "delivered",
      updatedAt: new Date(),
    })
    .where(eq(ivyEmergencyEscalations.id, escalation.id));
}

export async function acknowledgeEmergencyEscalation(input: {
  organizationId: string;
  escalationId: string;
  userId: string;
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
        eq(ivyEmergencyEscalations.currentCoverUserId, input.userId),
        inArray(ivyEmergencyEscalations.status, ["pending", "delivered"]),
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
  const due = await db
    .select()
    .from(ivyEmergencyEscalations)
    .where(
      and(
        inArray(ivyEmergencyEscalations.status, ["pending", "delivered"]),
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
          ),
        )
        .returning();
      if (claimed) {
        await notifyEmergencyCover(claimed);
        advanced += 1;
      }
    } else if (next.action === "manual_intervention") {
      await db
        .update(ivyEmergencyEscalations)
        .set({ status: "unacknowledged", updatedAt: now })
        .where(eq(ivyEmergencyEscalations.id, escalation.id));
      exhausted += 1;
    }
  }
  return { scanned: due.length, advanced, exhausted };
}
