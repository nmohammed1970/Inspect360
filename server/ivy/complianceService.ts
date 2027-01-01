import { and, eq, inArray, isNull, lte, or } from "drizzle-orm";
import { db } from "../db";
import { users } from "@shared/schema";
import {
  ivyComplianceEvidence,
  ivyComplianceObligations,
  ivyComplianceRules,
} from "@shared/ivySchema";
import {
  evidenceTransition,
  selectEffectiveComplianceRule,
  type ComplianceEvidenceState,
} from "./complianceRules";
import { writeIvyAudit } from "./audit";
import { createOperationalCase, findCaseForEntity } from "./workflowService";

const QUALIFIED_VERIFIER_ROLES = new Set(["owner", "compliance"]);

function assertTransition(from: ComplianceEvidenceState, to: ComplianceEvidenceState) {
  const eventByState = {
    scheduled: "schedule",
    evidence_received: "evidence_received",
    verified: "verify",
    expired: "expire",
    unknown: "unknown",
    not_applicable: "not_applicable",
  } as const;
  const result = evidenceTransition({
    current: from,
    event: eventByState[to],
    evidenceValid: to === "verified",
    authorisedVerifier: to === "verified" || to === "not_applicable",
  });
  if (result !== to) {
    throw new Error(`Invalid compliance evidence transition: ${from} -> ${to}`);
  }
}

async function assertQualifiedVerifier(
  organizationId: string,
  verifierUserId: string,
  executor: any = db,
) {
  const [verifier] = await executor
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(and(eq(users.id, verifierUserId), eq(users.organizationId, organizationId)))
    .limit(1);
  if (!verifier || !QUALIFIED_VERIFIER_ROLES.has(verifier.role)) {
    throw new Error("A qualified organisation verifier is required");
  }
}

export async function resolveComplianceRule(input: {
  organizationId: string;
  obligationType: string;
  jurisdiction: string;
  propertyType?: string;
  tenureType?: string;
  asOf?: Date;
}) {
  const candidates = await db
    .select()
    .from(ivyComplianceRules)
    .where(
      and(
        or(
          eq(ivyComplianceRules.organizationId, input.organizationId),
          isNull(ivyComplianceRules.organizationId),
        ),
        eq(ivyComplianceRules.obligationType, input.obligationType),
        eq(ivyComplianceRules.jurisdiction, input.jurisdiction),
        eq(ivyComplianceRules.isActive, true),
      ),
    );
  const scoped = candidates.filter(
    (candidate) =>
      (!candidate.propertyType || candidate.propertyType === input.propertyType) &&
      (!candidate.tenureType || candidate.tenureType === input.tenureType),
  );
  return selectEffectiveComplianceRule(
    scoped,
    (input.asOf || new Date()).toISOString().slice(0, 10),
  );
}

export async function publishComplianceRule(input: {
  organizationId: string;
  jurisdiction: string;
  obligationType: string;
  propertyType?: string;
  tenureType?: string;
  version: number;
  effectiveFrom: string;
  effectiveTo?: string;
  renewalLeadDays: number;
  validityDays?: number;
  rules?: Record<string, unknown>;
  approvedByUserId: string;
}) {
  await assertQualifiedVerifier(
    input.organizationId,
    input.approvedByUserId,
  );
  if (input.effectiveTo && input.effectiveTo < input.effectiveFrom) {
    throw new Error("Compliance rule effectiveTo must not precede effectiveFrom");
  }
  const [rule] = await db
    .insert(ivyComplianceRules)
    .values({
      organizationId: input.organizationId,
      jurisdiction: input.jurisdiction,
      obligationType: input.obligationType,
      propertyType: input.propertyType || null,
      tenureType: input.tenureType || null,
      version: input.version,
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo || null,
      renewalLeadDays: input.renewalLeadDays,
      validityDays: input.validityDays || null,
      rulesJson: input.rules || {},
      approvedByUserId: input.approvedByUserId,
      approvedAt: new Date(),
      isActive: true,
    })
    .returning();
  await writeIvyAudit({
    organizationId: input.organizationId,
    actorType: "user",
    actorId: input.approvedByUserId,
    action: "compliance.rule.published",
    entityType: "compliance_rule",
    entityId: rule.id,
    after: {
      jurisdiction: input.jurisdiction,
      obligationType: input.obligationType,
      version: input.version,
      effectiveFrom: input.effectiveFrom,
      effectiveTo: input.effectiveTo || null,
    },
  });
  return rule;
}

export async function registerComplianceObligation(input: {
  organizationId: string;
  obligationType: string;
  propertyId?: string;
  blockId?: string;
  complianceDocumentId?: string;
  jurisdiction: string;
  propertyType?: string;
  tenureType?: string;
  dueAt?: Date;
  ownerUserId?: string;
}) {
  const rule = await resolveComplianceRule(input);
  if (input.ownerUserId) {
    const [owner] = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.id, input.ownerUserId),
          eq(users.organizationId, input.organizationId),
          eq(users.isActive, true),
        ),
      )
      .limit(1);
    if (!owner) throw new Error("Compliance owner must be an active organisation user");
  }
  const dueAt = input.dueAt || null;
  const nextActionAt =
    dueAt && rule
      ? new Date(dueAt.getTime() - Number(rule.renewalLeadDays) * 86_400_000)
      : dueAt;
  const state: ComplianceEvidenceState = rule ? "scheduled" : "unknown";
  const [obligation] = await db
    .insert(ivyComplianceObligations)
    .values({
      organizationId: input.organizationId,
      propertyId: input.propertyId || null,
      blockId: input.blockId || null,
      complianceDocumentId: input.complianceDocumentId || null,
      ruleId: rule?.id || null,
      obligationType: input.obligationType,
      state,
      dueAt,
      nextActionAt,
      ownerUserId: input.ownerUserId || null,
    })
    .onConflictDoNothing()
    .returning();
  if (!obligation) {
    const [existing] = await db
      .select()
      .from(ivyComplianceObligations)
      .where(
        and(
          eq(ivyComplianceObligations.organizationId, input.organizationId),
          eq(ivyComplianceObligations.obligationType, input.obligationType),
          input.propertyId
            ? eq(ivyComplianceObligations.propertyId, input.propertyId)
            : isNull(ivyComplianceObligations.propertyId),
          input.blockId
            ? eq(ivyComplianceObligations.blockId, input.blockId)
            : isNull(ivyComplianceObligations.blockId),
        ),
      )
      .limit(1);
    if (!existing) throw new Error("Compliance obligation conflict could not be resolved");
    await writeIvyAudit({
      organizationId: input.organizationId,
      actorType: "ivy",
      action: "compliance.obligation.duplicate_deduped",
      entityType: "compliance_obligation",
      entityId: existing.id,
      after: { obligationType: input.obligationType },
    });
    return existing;
  }
  if (obligation) {
    await writeIvyAudit({
      organizationId: input.organizationId,
      entityType: "compliance_obligation",
      entityId: obligation.id,
      action: "compliance.obligation.registered",
      actorType: "ivy",
      actorId: input.ownerUserId,
      after: { state, ruleId: rule?.id || null, dueAt: dueAt?.toISOString() || null },
    });
    if (!rule) await ensureComplianceAttentionCase(obligation.id);
  }
  return obligation;
}

export async function submitComplianceEvidence(input: {
  organizationId: string;
  obligationId: string;
  evidenceType: string;
  evidenceRef: string;
  complianceDocumentId?: string;
  validFrom?: Date;
  validUntil?: Date;
  submittedByUserId?: string;
}) {
  return db.transaction(async (tx) => {
    const [obligation] = await tx
      .select()
      .from(ivyComplianceObligations)
      .where(
        and(
          eq(ivyComplianceObligations.id, input.obligationId),
          eq(ivyComplianceObligations.organizationId, input.organizationId),
        ),
      )
      .for("update")
      .limit(1);
    if (!obligation) throw new Error("Compliance obligation not found");
    assertTransition(obligation.state as ComplianceEvidenceState, "evidence_received");
    const [evidence] = await tx
      .insert(ivyComplianceEvidence)
      .values({
        organizationId: input.organizationId,
        obligationId: obligation.id,
        complianceDocumentId: input.complianceDocumentId || null,
        evidenceType: input.evidenceType,
        evidenceRef: input.evidenceRef,
        status: "received",
        validFrom: input.validFrom || null,
        validUntil: input.validUntil || null,
      })
      .returning();
    await tx
      .update(ivyComplianceObligations)
      .set({
        state: "evidence_received",
        complianceDocumentId:
          input.complianceDocumentId || obligation.complianceDocumentId,
        recordVersion: obligation.recordVersion + 1,
        updatedAt: new Date(),
      })
      .where(eq(ivyComplianceObligations.id, obligation.id));
    await writeIvyAudit({
      organizationId: input.organizationId,
      entityType: "compliance_obligation",
      entityId: obligation.id,
      action: "compliance.evidence.received",
      actorType: input.submittedByUserId ? "user" : "ivy",
      actorId: input.submittedByUserId,
      after: { evidenceId: evidence.id, evidenceType: input.evidenceType },
    });
    return evidence;
  });
}

export async function verifyComplianceEvidence(input: {
  organizationId: string;
  obligationId: string;
  evidenceId: string;
  verifierUserId: string;
  outcome: "verified" | "not_applicable" | "rejected";
  reason?: string;
}) {
  return db.transaction(async (tx) => {
    const [obligation] = await tx
      .select()
      .from(ivyComplianceObligations)
      .where(
        and(
          eq(ivyComplianceObligations.id, input.obligationId),
          eq(ivyComplianceObligations.organizationId, input.organizationId),
        ),
      )
      .for("update")
      .limit(1);
    if (!obligation) throw new Error("Compliance obligation not found");
    await assertQualifiedVerifier(
      input.organizationId,
      input.verifierUserId,
      tx,
    );
    const [evidence] = await tx
      .select()
      .from(ivyComplianceEvidence)
      .where(
        and(
          eq(ivyComplianceEvidence.id, input.evidenceId),
          eq(ivyComplianceEvidence.obligationId, obligation.id),
        ),
      )
      .limit(1);
    if (!evidence) throw new Error("Compliance evidence not found");
    const nextState: ComplianceEvidenceState =
      input.outcome === "rejected" ? "unknown" : input.outcome;
    assertTransition(obligation.state as ComplianceEvidenceState, nextState);
    await tx
      .update(ivyComplianceEvidence)
      .set({
        status: input.outcome,
        rejectionReason: input.outcome === "rejected" ? input.reason || "Rejected" : null,
        verifiedByUserId: input.verifierUserId,
        verifiedAt: new Date(),
      })
      .where(eq(ivyComplianceEvidence.id, evidence.id));
    await tx
      .update(ivyComplianceObligations)
      .set({
        state: nextState,
        verifiedEvidenceId: input.outcome === "verified" ? evidence.id : null,
        dueAt:
          input.outcome === "verified" && evidence.validUntil
            ? evidence.validUntil
            : obligation.dueAt,
        recordVersion: obligation.recordVersion + 1,
        updatedAt: new Date(),
      })
      .where(eq(ivyComplianceObligations.id, obligation.id));
    await writeIvyAudit({
      organizationId: input.organizationId,
      entityType: "compliance_obligation",
      entityId: obligation.id,
      action: `compliance.evidence.${input.outcome}`,
      actorType: "user",
      actorId: input.verifierUserId,
      after: { evidenceId: evidence.id, reason: input.reason || null },
    });
    if (nextState === "unknown") await ensureComplianceAttentionCase(obligation.id);
    return { state: nextState, evidenceId: evidence.id };
  });
}

export async function monitorComplianceObligations(
  organizationId: string,
  now = new Date(),
) {
  const rows = await db
    .select()
    .from(ivyComplianceObligations)
    .where(
      and(
        eq(ivyComplianceObligations.organizationId, organizationId),
        inArray(ivyComplianceObligations.state, ["scheduled", "verified", "unknown"]),
        or(
          lte(ivyComplianceObligations.nextActionAt, now),
          lte(ivyComplianceObligations.dueAt, now),
        ),
      ),
    );
  for (const obligation of rows) {
    const expired = Boolean(obligation.dueAt && obligation.dueAt <= now);
    if (expired && obligation.state !== "unknown") {
      const [changed] = await db
        .update(ivyComplianceObligations)
        .set({ state: "expired", updatedAt: now, recordVersion: obligation.recordVersion + 1 })
        .where(
          and(
            eq(ivyComplianceObligations.id, obligation.id),
            eq(ivyComplianceObligations.organizationId, organizationId),
            eq(ivyComplianceObligations.recordVersion, obligation.recordVersion),
            eq(ivyComplianceObligations.state, obligation.state),
          ),
        )
        .returning({ id: ivyComplianceObligations.id });
      if (!changed) continue;
      await writeIvyAudit({
        organizationId,
        entityType: "compliance_obligation",
        entityId: obligation.id,
        action: "compliance.obligation.expired",
        actorType: "ivy",
        before: { state: obligation.state },
        after: { state: "expired", obligationType: obligation.obligationType },
      }).catch((error) => console.error("[ivy] could not note the expired obligation", error));
    }
    await ensureComplianceAttentionCase(obligation.id);
  }
  return { examined: rows.length };
}

async function ensureComplianceAttentionCase(obligationId: string) {
  const [obligation] = await db
    .select()
    .from(ivyComplianceObligations)
    .where(eq(ivyComplianceObligations.id, obligationId))
    .limit(1);
  if (!obligation) return null;
  const existing = await findCaseForEntity({
    organizationId: obligation.organizationId,
    complianceId: obligation.id,
  });
  if (existing) return existing;
  try {
    return await createOperationalCase({
      organizationId: obligation.organizationId,
      caseType: "compliance",
      title: `Compliance attention · ${obligation.obligationType}`,
      summary: `Evidence state is ${obligation.state}; qualified review or renewal is required.`,
      severity: obligation.state === "expired" ? "high" : "medium",
      propertyId: obligation.propertyId || undefined,
      blockId: obligation.blockId || undefined,
      linkedComplianceId: obligation.id,
      sourceRefs: [
        { type: "compliance_obligation", id: obligation.id, label: obligation.obligationType },
      ],
    });
  } catch (error) {
    if ((error as { code?: string }).code !== "23505") throw error;
    return findCaseForEntity({
      organizationId: obligation.organizationId,
      complianceId: obligation.id,
    });
  }
}
