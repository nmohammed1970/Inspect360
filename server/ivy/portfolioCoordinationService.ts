import { and, asc, eq, gt, inArray, isNull, lt, or } from "drizzle-orm";
import { db } from "../db";
import {
  blocks,
  properties,
  rentPeriods,
  tenantAssignments,
  users,
} from "@shared/schema";
import {
  ivyCaseAffectedAssignments,
  ivyRentReminderSuppressions,
} from "@shared/ivySchema";
import { createOperationalCase } from "./workflowService";
import {
  affectedAssignmentsForSharedAsset,
  rentReminderEligibility,
} from "./portfolioCoordinationRules";
import { previewCueProposal } from "./proposalService";
import { writeIvyAudit } from "./audit";

export async function createSharedAssetCase(input: {
  organizationId: string;
  blockId: string;
  sourcePropertyId: string;
  assetScope: "property" | "block";
  title: string;
  summary: string;
  severity?: string;
  sourceType: string;
  sourceId: string;
}) {
  return db.transaction(async (tx) => {
    const [block] = await tx
      .select({ id: blocks.id })
      .from(blocks)
      .where(
        and(
          eq(blocks.id, input.blockId),
          eq(blocks.organizationId, input.organizationId),
        ),
      )
      .limit(1);
    if (!block) throw new Error("Block not found in organisation");
    const blockProperties = await tx
      .select({ id: properties.id })
      .from(properties)
      .where(
        and(
          eq(properties.organizationId, input.organizationId),
          eq(properties.blockId, block.id),
        ),
      );
    if (!blockProperties.some((property) => property.id === input.sourcePropertyId)) {
      throw new Error("Source property does not belong to the selected block");
    }
    const propertyIds = blockProperties.map((property) => property.id);
    const assignments = propertyIds.length
      ? await tx
          .select({
            id: tenantAssignments.id,
            propertyId: tenantAssignments.propertyId,
            isActive: tenantAssignments.isActive,
          })
          .from(tenantAssignments)
          .where(
            and(
              eq(tenantAssignments.organizationId, input.organizationId),
              inArray(tenantAssignments.propertyId, propertyIds),
              eq(tenantAssignments.isActive, true),
            ),
          )
      : [];
    const affectedIds = affectedAssignmentsForSharedAsset({
      assetScope: input.assetScope,
      sourcePropertyId: input.sourcePropertyId,
      blockPropertyIds: propertyIds,
      assignments,
    });
    const affected = assignments.filter((assignment) =>
      affectedIds.includes(assignment.id),
    );

    const caseRow = await createOperationalCase({
      organizationId: input.organizationId,
      caseType: "maintenance",
      title: input.title,
      summary: input.summary,
      severity: input.severity || "medium",
      propertyId: input.assetScope === "property" ? input.sourcePropertyId : undefined,
      blockId: input.blockId,
      sourceRefs: [{ type: input.sourceType, id: input.sourceId }],
    }, tx);
    if (affected.length) {
      await tx.insert(ivyCaseAffectedAssignments).values(
        affected.map((assignment) => ({
          organizationId: input.organizationId,
          caseId: caseRow.id,
          tenantAssignmentId: assignment.id,
          propertyId: assignment.propertyId,
          scope: input.assetScope,
        })),
      );
    }
    await writeIvyAudit({
      organizationId: input.organizationId,
      actorType: "ivy",
      action: "shared_asset.case.created",
      entityType: "operational_case",
      entityId: caseRow.id,
      caseId: caseRow.id,
      after: {
        scope: input.assetScope,
        affectedAssignmentCount: affected.length,
        // Deliberately excludes tenant identity and contact fields.
        affectedPropertyIds: [...new Set(affected.map((row) => row.propertyId))],
      },
    }, tx);
    return { case: caseRow, affectedAssignmentCount: affected.length };
  });
}

export async function listTenantVisibleSharedCases(input: {
  organizationId: string;
  tenantAssignmentId: string;
}) {
  return db
    .select({
      caseId: ivyCaseAffectedAssignments.caseId,
      propertyId: ivyCaseAffectedAssignments.propertyId,
      scope: ivyCaseAffectedAssignments.scope,
      createdAt: ivyCaseAffectedAssignments.createdAt,
    })
    .from(ivyCaseAffectedAssignments)
    .where(
      and(
        eq(ivyCaseAffectedAssignments.organizationId, input.organizationId),
        eq(
          ivyCaseAffectedAssignments.tenantAssignmentId,
          input.tenantAssignmentId,
        ),
      ),
    );
}

export async function createRentReminderSuppression(input: {
  organizationId: string;
  rentPeriodId: string;
  tenantAssignmentId: string;
  kind: "dispute" | "payment_arrangement";
  reason: string;
  sourceRef?: string;
  activeUntil?: Date;
  createdByUserId: string;
}) {
  return db.transaction(async (tx) => {
    const [period] = await tx
      .select({
        id: rentPeriods.id,
        tenantAssignmentId: rentPeriods.tenantAssignmentId,
      })
      .from(rentPeriods)
      .where(
        and(
          eq(rentPeriods.id, input.rentPeriodId),
          eq(rentPeriods.organizationId, input.organizationId),
        ),
      )
      .for("update")
      .limit(1);
    if (!period || period.tenantAssignmentId !== input.tenantAssignmentId) {
      throw new Error("Rent period and tenant assignment do not match");
    }
    const [row] = await tx
      .insert(ivyRentReminderSuppressions)
      .values({
        organizationId: input.organizationId,
        rentPeriodId: input.rentPeriodId,
        tenantAssignmentId: input.tenantAssignmentId,
        kind: input.kind,
        reason: input.reason,
        sourceRef: input.sourceRef || null,
        activeUntil: input.activeUntil || null,
        createdByUserId: input.createdByUserId,
      })
      .returning();
    await writeIvyAudit({
      organizationId: input.organizationId,
      actorType: "user",
      actorId: input.createdByUserId,
      action: "rent.reminder.suppressed",
      entityType: "rent_period",
      entityId: input.rentPeriodId,
      after: { kind: input.kind, suppressionId: row.id },
    }, tx);
    return row;
  });
}

export async function proposeEligibleRentReminders(
  organizationId: string,
  now = new Date(),
) {
  const [owner] = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(
        eq(users.organizationId, organizationId),
        inArray(users.role, ["owner", "maintenance_admin"]),
        eq(users.isActive, true),
      ),
    )
    .limit(1);
  if (!owner) return { examined: 0, proposed: 0, suppressed: 0 };

  const periods = await db
    .select()
    .from(rentPeriods)
    .where(
      and(
        eq(rentPeriods.organizationId, organizationId),
        inArray(rentPeriods.status, ["due", "partial"]),
        lt(rentPeriods.dueDate, now),
      ),
    )
    .orderBy(asc(rentPeriods.dueDate))
    .limit(500);
  let proposed = 0;
  let suppressed = 0;
  for (const period of periods) {
    const suppressionRows = await db
      .select({ kind: ivyRentReminderSuppressions.kind })
      .from(ivyRentReminderSuppressions)
      .where(
        and(
          eq(ivyRentReminderSuppressions.organizationId, organizationId),
          eq(ivyRentReminderSuppressions.rentPeriodId, period.id),
          eq(
            ivyRentReminderSuppressions.tenantAssignmentId,
            period.tenantAssignmentId,
          ),
          or(
            isNull(ivyRentReminderSuppressions.activeUntil),
            gt(ivyRentReminderSuppressions.activeUntil, now),
          ),
        ),
      );
    const eligibility = rentReminderEligibility(
      period,
      suppressionRows.map((row) => ({
        kind: row.kind as "dispute" | "payment_arrangement",
        active: true,
      })),
      now,
    );
    if (!eligibility.eligible) {
      if (
        eligibility.reason === "dispute" ||
        eligibility.reason === "payment_arrangement"
      ) {
        suppressed++;
      }
      continue;
    }
    await previewCueProposal({
      organizationId,
      userId: owner.id,
      cue: {
        actionType: "propose_rent_reminder",
        title: "Review overdue rent reminder",
        params: {
          propertyId: period.propertyId,
          amountMinor: Math.round(eligibility.outstanding * 100),
          note: `Reconciled rent period ${period.id}; proposal only, no outbound message.`,
        },
      },
    });
    proposed++;
  }
  return { examined: periods.length, proposed, suppressed };
}
