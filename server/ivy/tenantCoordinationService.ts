import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { storage } from "../storage";
import { ivyJobs, operationalCases } from "@shared/ivySchema";
import { detectSafetyKeywords } from "../communications/ai";
import { createOperationalCase, findCaseForEntity } from "./workflowService";
import { enqueueIvyEvent, outboxIdempotency } from "./outboxService";
import {
  getCurrentPolicy,
  isIvyEnabledForOrg,
} from "./policyService";
import { resolveStage1Rules } from "./policyRules";
import { recordProviderEffect } from "./providerEffectService";
import { createEmergencyEscalation } from "./emergencyEscalationService";
import { writeIvyAudit } from "./audit";

export function intakeIdempotencyKey(organizationId: string, maintenanceRequestId: string) {
  return outboxIdempotency(["tenant-maintenance-intake", organizationId, maintenanceRequestId]);
}

export function classifyMaintenanceIntake(description: string, priority: string) {
  const safetyMatches = detectSafetyKeywords(description);
  return {
    severity:
      safetyMatches.length > 0
        ? "safety"
        : priority === "high"
          ? "high"
          : priority === "low"
            ? "low"
            : "medium",
    safetyMatches,
  };
}

export function tenantAcknowledgementPayload(input: {
  maintenanceRequestId: string;
  title: string;
  severity: string;
}) {
  return {
    maintenanceRequestId: input.maintenanceRequestId,
    title: input.title,
    severity: input.severity,
    sent: false,
    deliveryMode: "fake" as const,
    message:
      input.severity === "safety"
        ? "Your report has been recorded and routed for immediate human attention."
        : "Your maintenance request has been recorded and is being coordinated.",
  };
}

export function scheduleTenantCoordination(input: {
  organizationId: string;
  maintenanceRequestId: string;
  reportedByUserId: string;
}) {
  void coordinateTenantMaintenance(input).catch((error) =>
    console.error("[ivy] autonomous tenant coordination failed", error),
  );
}

export async function coordinateTenantMaintenance(input: {
  organizationId: string;
  maintenanceRequestId: string;
  reportedByUserId: string;
}) {
  const enabled = await isIvyEnabledForOrg(input.organizationId);
  if (!enabled) return { status: "disabled" as const };
  const policy = await getCurrentPolicy(input.organizationId);
  const rules = resolveStage1Rules(policy.rulesJson as Record<string, unknown>);
  if (!rules.tenantCoordinationEnabled || policy.pauseAutomation) {
    return { status: "disabled" as const };
  }

  const maintenance = await storage.getMaintenanceRequest(input.maintenanceRequestId);
  if (!maintenance || maintenance.organizationId !== input.organizationId) {
    throw new Error("Maintenance request not found in organisation");
  }
  if (maintenance.source !== "tenant_portal") {
    return { status: "ignored_source" as const };
  }

  const intakeKey = intakeIdempotencyKey(input.organizationId, maintenance.id);
  const eventResult = await enqueueIvyEvent({
    organizationId: input.organizationId,
    eventType: "tenant.maintenance.received",
    source: "tenant_portal",
    sourceRecordId: maintenance.id,
    actorType: "tenant",
    actorId: input.reportedByUserId,
    idempotencyKey: intakeKey,
    payload: {
      maintenanceRequestId: maintenance.id,
      propertyId: maintenance.propertyId,
      blockId: maintenance.blockId,
    },
  });

  let caseRow = await findCaseForEntity({
    organizationId: input.organizationId,
    maintenanceId: maintenance.id,
  });
  if (!caseRow) {
    const classification = classifyMaintenanceIntake(
      `${maintenance.title}\n${maintenance.description || ""}`,
      maintenance.priority || "medium",
    );
    try {
      caseRow = await createOperationalCase({
        organizationId: input.organizationId,
        caseType: "maintenance",
        title: maintenance.title,
        summary: maintenance.description || undefined,
        severity: classification.severity,
        propertyId: maintenance.propertyId || undefined,
        blockId: maintenance.blockId || undefined,
        linkedMaintenanceId: maintenance.id,
        sourceRefs: [{ type: "maintenance", id: maintenance.id, label: maintenance.title }],
      });
    } catch (error) {
      if ((error as { code?: string })?.code !== "23505") throw error;
      caseRow = await findCaseForEntity({
        organizationId: input.organizationId,
        maintenanceId: maintenance.id,
      });
      if (!caseRow) throw error;
    }

    const ack = tenantAcknowledgementPayload({
      maintenanceRequestId: maintenance.id,
      title: maintenance.title,
      severity: caseRow.severity,
    });
    await recordProviderEffect({
      organizationId: input.organizationId,
      caseId: caseRow.id,
      effectType: "tenant_acknowledgement",
      channel: "tenant_portal",
      recipientRef: input.reportedByUserId,
      templateKey: caseRow.severity === "safety" ? "safety_received" : "maintenance_received",
      payload: ack,
      idempotencyKey: outboxIdempotency(["tenant-ack", maintenance.id]),
    });

    await ensureFollowUpJob({
      organizationId: input.organizationId,
      caseId: caseRow.id,
      maintenanceRequestId: maintenance.id,
      runAt: new Date(Date.now() + rules.routineFollowUpHours * 60 * 60 * 1000),
    });

    if (caseRow.severity === "safety") {
      const orgUsers = await storage.getUsersByOrganization(input.organizationId);
      const orgUserIds = new Set(orgUsers.map((user) => user.id));
      const configured = Array.isArray(
        (policy.rulesJson as Record<string, unknown>)?.emergencyCoverUserIds,
      )
        ? ((policy.rulesJson as Record<string, unknown>).emergencyCoverUserIds as unknown[])
            .filter((id): id is string => typeof id === "string")
            // Only honour configured cover users that actually belong to this org;
            // rulesJson is admin-editable and must not escalate to foreign users.
            .filter((id) => orgUserIds.has(id))
        : [];
      const covers =
        configured.length > 0
          ? configured
          : orgUsers
              .filter((user) => ["owner", "compliance"].includes(String(user.role || "")))
              .map((user) => user.id);
      if (covers.length > 0) {
        await createEmergencyEscalation({
          organizationId: input.organizationId,
          caseId: caseRow.id,
          sourceType: "maintenance_request",
          sourceRecordId: maintenance.id,
          playbookKey: "property_safety_default",
          coverUserIds: covers,
          metadata: { safetyMatches: classification.safetyMatches },
        });
      }
    }
  }

  await writeIvyAudit({
    organizationId: input.organizationId,
    actorType: "system",
    action: eventResult.duplicate ? "ivy.intake.replayed" : "ivy.intake.coordinated",
    entityType: "operational_case",
    entityId: caseRow.id,
    caseId: caseRow.id,
    after: {
      maintenanceRequestId: maintenance.id,
      duplicateEvent: eventResult.duplicate,
      nextActionAt: caseRow.dueAt?.toISOString() || null,
    },
  });

  return { status: eventResult.duplicate ? ("duplicate" as const) : ("coordinated" as const), case: caseRow };
}

async function ensureFollowUpJob(input: {
  organizationId: string;
  caseId: string;
  maintenanceRequestId: string;
  runAt: Date;
}) {
  const existing = await db
    .select({ id: ivyJobs.id })
    .from(ivyJobs)
    .where(
      and(
        eq(ivyJobs.organizationId, input.organizationId),
        eq(ivyJobs.caseId, input.caseId),
        eq(ivyJobs.jobType, "maintenance_follow_up"),
      ),
    )
    .limit(1);
  if (existing.length) return existing[0];
  const [created] = await db
    .insert(ivyJobs)
    .values({
      organizationId: input.organizationId,
      caseId: input.caseId,
      jobType: "maintenance_follow_up",
      title: `Follow up maintenance ${input.maintenanceRequestId}`,
      status: "queued",
      nextRunAt: input.runAt,
      payloadJson: { maintenanceRequestId: input.maintenanceRequestId },
    })
    .returning();
  return created;
}

export async function reopenMaintenanceCase(input: {
  organizationId: string;
  maintenanceRequestId: string;
  reason: string;
}) {
  const caseRow = await findCaseForEntity({
    organizationId: input.organizationId,
    maintenanceId: input.maintenanceRequestId,
  });
  if (!caseRow) throw new Error("No case linked to maintenance request");
  const [updated] = await db
    .update(operationalCases)
    .set({
      state: "reopened",
      closedAt: null,
      closureReason: null,
      recordVersion: caseRow.recordVersion + 1,
      lastEventAt: new Date(),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(operationalCases.id, caseRow.id),
        eq(operationalCases.recordVersion, caseRow.recordVersion),
      ),
    )
    .returning();
  if (!updated) throw new Error("Case changed concurrently");
  await writeIvyAudit({
    organizationId: input.organizationId,
    actorType: "system",
    action: "ivy.case.reopened",
    entityType: "operational_case",
    entityId: updated.id,
    caseId: updated.id,
    rationale: input.reason,
  });
  return updated;
}

export async function processMaintenanceFollowUp(input: {
  organizationId: string;
  caseId: string;
  maintenanceRequestId: string;
  jobId: string;
}) {
  const maintenance = await storage.getMaintenanceRequest(input.maintenanceRequestId);
  if (!maintenance || maintenance.organizationId !== input.organizationId) {
    throw new Error("Maintenance request unavailable for follow-up");
  }
  if (["completed", "closed", "resolved", "cancelled"].includes(String(maintenance.status))) {
    return { skipped: true, reason: `source_status_${maintenance.status}` };
  }
  const effect = await recordProviderEffect({
    organizationId: input.organizationId,
    caseId: input.caseId,
    effectType: "maintenance_follow_up",
    channel: "in_app",
    recipientRef: maintenance.assignedTo || "maintenance_team",
    templateKey: "maintenance_follow_up_due",
    payload: {
      maintenanceRequestId: maintenance.id,
      currentStatus: maintenance.status,
    },
    idempotencyKey: outboxIdempotency(["maintenance-follow-up", input.jobId]),
  });
  return { skipped: false, effectId: effect.effect.id };
}
