import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "../db";
import { ivyPolicies } from "@shared/ivySchema";
import { organizations, users } from "@shared/schema";
import { writeIvyAudit } from "./audit";
import { EMPLOYEE_DEFAULT_ACTIONS } from "./actions/defaults";
import { getActionDefinition, isHighRiskAction } from "./actions/registry";
import { simulateHolidayCover } from "./portfolioIntelligenceRules";

/** Default allowlist for new policies — Employee write set minus hard-gated actions. */
export const DEFAULT_PERMITTED_ACTIONS = [...EMPLOYEE_DEFAULT_ACTIONS];

export async function isIvyEnabledForOrg(organizationId: string): Promise<boolean> {
  const [org] = await db
    .select({ ivyEnabled: organizations.ivyEnabled })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);
  return !!org?.ivyEnabled;
}

export async function getCurrentPolicy(organizationId: string) {
  const [existing] = await db
    .select()
    .from(ivyPolicies)
    .where(and(eq(ivyPolicies.organizationId, organizationId), isNull(ivyPolicies.portfolioId)))
    .orderBy(desc(ivyPolicies.version))
    .limit(1);
  if (existing) return existing;

  const [created] = await db
    .insert(ivyPolicies)
    .values({
      organizationId,
      version: 1,
      autonomyLevel: "autopilot",
      pauseAutomation: false,
      briefingHour: 8,
      briefingMinute: 30,
      briefingTimezone: "Europe/London",
      maxSpendMinor: 0,
      dryRun: false,
      permittedActionsJson: DEFAULT_PERMITTED_ACTIONS,
      rulesJson: {},
    })
    .returning();
  return created;
}

export async function updatePolicy(
  organizationId: string,
  userId: string,
  patch: {
    autonomyLevel?: string;
    pauseAutomation?: boolean;
    designatedCoverUserId?: string | null;
    briefingHour?: number;
    briefingMinute?: number;
    briefingTimezone?: string;
    maxSpendMinor?: number;
    hourlyCostMinor?: number | null;
    permittedActionsJson?: string[];
    rulesJson?: Record<string, unknown>;
    expectedVersion?: number;
  },
) {
  const current = await getCurrentPolicy(organizationId);
  if (
    patch.expectedVersion !== undefined &&
    patch.expectedVersion !== current.version
  ) {
    const error = new Error("Policy changed concurrently — refresh and retry") as Error & {
      status?: number;
    };
    error.status = 409;
    throw error;
  }
  if (patch.designatedCoverUserId) {
    const [cover] = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.id, patch.designatedCoverUserId),
          eq(users.organizationId, organizationId),
          eq(users.isActive, true),
        ),
      )
      .limit(1);
    if (!cover) {
      const error = new Error("Designated cover must be an active organisation user") as Error & {
        status?: number;
      };
      error.status = 400;
      throw error;
    }
  }
  const nextVersion = (current.version || 1) + 1;
  let created!: typeof ivyPolicies.$inferSelect;
  try {
    [created] = await db
      .insert(ivyPolicies)
      .values({
        organizationId,
        version: nextVersion,
        autonomyLevel: normalizeAutonomyLevel(patch.autonomyLevel ?? current.autonomyLevel),
        pauseAutomation: patch.pauseAutomation ?? current.pauseAutomation,
        designatedCoverUserId:
          patch.designatedCoverUserId !== undefined
            ? patch.designatedCoverUserId
            : current.designatedCoverUserId,
        // Practice mode was removed; the column stays so old policy versions still read.
        dryRun: false,
        briefingHour: patch.briefingHour ?? current.briefingHour,
        briefingMinute: patch.briefingMinute ?? current.briefingMinute,
        briefingTimezone: patch.briefingTimezone ?? current.briefingTimezone,
        maxSpendMinor: patch.maxSpendMinor ?? current.maxSpendMinor,
        hourlyCostMinor:
          patch.hourlyCostMinor !== undefined
            ? patch.hourlyCostMinor
            : current.hourlyCostMinor,
        permittedActionsJson: patch.permittedActionsJson ?? current.permittedActionsJson,
        rulesJson: patch.rulesJson ?? current.rulesJson,
        createdByUserId: userId,
        effectiveAt: new Date(),
      })
      .returning();
  } catch (error) {
    if ((error as { code?: string }).code !== "23505") throw error;
    const conflict = new Error(
      "Policy changed concurrently — refresh and retry",
    ) as Error & { status?: number };
    conflict.status = 409;
    throw conflict;
  }

  await writeIvyAudit({
    organizationId,
    actorType: "user",
    actorId: userId,
    action: "ivy.policy.updated",
    entityType: "ivy_policy",
    entityId: created.id,
    policyVersionId: created.id,
    before: { version: current.version, autonomyLevel: current.autonomyLevel },
    after: { version: created.version, autonomyLevel: created.autonomyLevel },
  });

  return created;
}

export async function setAutomationPaused(
  organizationId: string,
  userId: string,
  paused: boolean,
) {
  return updatePolicy(organizationId, userId, { pauseAutomation: paused });
}

export function policyDiff(before: any, after: any) {
  const keys = [
    "autonomyLevel",
    "pauseAutomation",
    "designatedCoverUserId",
    "briefingHour",
    "briefingMinute",
    "briefingTimezone",
    "maxSpendMinor",
    "hourlyCostMinor",
    "permittedActionsJson",
  ] as const;
  return keys
    .map((k) => ({
      field: k,
      before: before?.[k],
      after: after?.[k],
      changed: JSON.stringify(before?.[k]) !== JSON.stringify(after?.[k]),
    }))
    .filter((r) => r.changed);
}

/**
 * True when two policy versions differ only in timing or in the practice/pause
 * switches – nothing that changes what may be approved. Without this, turning
 * practice mode off would make every waiting decision impossible to approve.
 */
export function sameDecisionRules(
  before: typeof ivyPolicies.$inferSelect | null | undefined,
  after: typeof ivyPolicies.$inferSelect,
): boolean {
  if (!before) return false;
  if (before.id === after.id) return true;
  const rules = (policy: typeof ivyPolicies.$inferSelect) =>
    JSON.stringify([
      policy.autonomyLevel,
      policy.maxSpendMinor,
      policy.designatedCoverUserId ?? null,
      [...(policy.permittedActionsJson || [])].sort(),
      Object.entries(policy.rulesJson || {}).sort(([a], [b]) => (a < b ? -1 : 1)),
    ]);
  return rules(before) === rules(after);
}

export async function simulatePolicyHolidayCover(
  organizationId: string,
  candidate: {
    pauseAutomation?: boolean;
    designatedCoverUserId?: string | null;
    permittedActionsJson?: string[];
  },
) {
  const current = await getCurrentPolicy(organizationId);
  const coverUserId =
    candidate.designatedCoverUserId !== undefined
      ? candidate.designatedCoverUserId
      : current.designatedCoverUserId;
  let coverIsActive = false;
  if (coverUserId) {
    const [cover] = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.id, coverUserId),
          eq(users.organizationId, organizationId),
          eq(users.isActive, true),
        ),
      )
      .limit(1);
    coverIsActive = Boolean(cover);
  }
  return simulateHolidayCover({
    pauseAutomation:
      candidate.pauseAutomation ?? current.pauseAutomation,
    designatedCoverUserId: coverUserId || null,
    coverIsActive,
    enabledActions:
      candidate.permittedActionsJson ??
      (current.permittedActionsJson as string[]),
  });
}

/**
 * The two levels a company can choose; autopilot is the default. Older policies
 * saved as "assistant" or "observer" (levels that no longer exist) count as employee.
 */
export function normalizeAutonomyLevel(raw: unknown): "employee" | "autopilot" {
  if (raw === null || raw === undefined || raw === "") return "autopilot";
  return raw === "autopilot" ? "autopilot" : "employee";
}

/**
 * Effective autonomy for Act gating: employee or autopilot, or "paused" while
 * automation is paused, when every action needs approval.
 */
export function effectiveAutonomy(policy: {
  autonomyLevel?: string | null;
  pauseAutomation?: boolean;
}): "paused" | "employee" | "autopilot" {
  if (policy.pauseAutomation) return "paused";
  return normalizeAutonomyLevel(policy.autonomyLevel);
}

/** Never allowed, even where an older policy still lists them. */
const NEVER_PERMITTED = new Set(["delete_property", "delete_block"]);

export function isActionPermitted(
  policy: { permittedActionsJson?: unknown },
  actionType: string,
): boolean {
  if (NEVER_PERMITTED.has(actionType)) return false;
  const list = policy.permittedActionsJson;
  if (!Array.isArray(list) || list.length === 0) return false;
  return list.includes(actionType);
}

/**
 * Whether Act requires Decision Centre before the worker runs adapters.
 * - paused: always
 * - any spend / high-risk class: always
 * - employee + low risk + permitted: no (confirm → execute)
 * - autopilot: low-risk allowlisted may run; hard gates still apply
 */
export function actionRequiresApproval(
  policy: { autonomyLevel?: string | null; maxSpendMinor?: number | null; pauseAutomation?: boolean },
  actionType: string,
  estimatedCostMinor?: number | null,
) {
  const level = effectiveAutonomy(policy);
  if (level === "paused") return true;
  if ((estimatedCostMinor || 0) > 0) return true;
  if (isHighRiskAction(actionType)) return true;

  const HARD_GATE = [
    "rent_change",
    "payment_arrangement",
    "legal_notice",
    "compliance_certify",
    "safety_close",
    "spend_commit",
    "send_tenant_message",
  ];
  if (HARD_GATE.includes(actionType)) return true;

  if (level === "employee") {
    const def = getActionDefinition(actionType);
    if (!def) return true;
    return def.risk !== "low";
  }

  // autopilot: money, legal and safety actions were already sent for approval above
  return false;
}
