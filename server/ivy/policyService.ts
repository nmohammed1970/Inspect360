import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "../db";
import { ivyPolicies } from "@shared/ivySchema";
import { organizations } from "@shared/schema";
import { writeIvyAudit } from "./audit";
import { EMPLOYEE_DEFAULT_ACTIONS } from "./actions/defaults";
import { getActionDefinition, isHighRiskAction } from "./actions/registry";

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
      autonomyLevel: "employee",
      pauseAutomation: false,
      briefingHour: 8,
      briefingMinute: 30,
      briefingTimezone: "Europe/London",
      maxSpendMinor: 0,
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
    briefingHour?: number;
    briefingMinute?: number;
    briefingTimezone?: string;
    maxSpendMinor?: number;
    hourlyCostMinor?: number | null;
    permittedActionsJson?: string[];
    rulesJson?: Record<string, unknown>;
  },
) {
  const current = await getCurrentPolicy(organizationId);
  const nextVersion = (current.version || 1) + 1;
  const [created] = await db
    .insert(ivyPolicies)
    .values({
      organizationId,
      version: nextVersion,
      autonomyLevel: patch.autonomyLevel ?? current.autonomyLevel,
      pauseAutomation: patch.pauseAutomation ?? current.pauseAutomation,
      briefingHour: patch.briefingHour ?? current.briefingHour,
      briefingMinute: patch.briefingMinute ?? current.briefingMinute,
      briefingTimezone: patch.briefingTimezone ?? current.briefingTimezone,
      maxSpendMinor: patch.maxSpendMinor ?? current.maxSpendMinor,
      hourlyCostMinor:
        patch.hourlyCostMinor !== undefined ? patch.hourlyCostMinor : current.hourlyCostMinor,
      permittedActionsJson: patch.permittedActionsJson ?? current.permittedActionsJson,
      rulesJson: patch.rulesJson ?? current.rulesJson,
      createdByUserId: userId,
      effectiveAt: new Date(),
    })
    .returning();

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

/** Most restrictive autonomy wins. Emergency escalation cannot be suppressed by pause. */
export function effectiveAutonomy(policy: { autonomyLevel?: string | null; pauseAutomation?: boolean }) {
  if (policy.pauseAutomation) return "observer";
  return policy.autonomyLevel || "employee";
}

/** Soft-rollout: new Employee defaults stay available on older policy snapshots. */
const EMPLOYEE_DEFAULT_ROLLOUT = [
  "create_property",
  "update_property",
  "delete_property",
  "create_block",
  "update_block",
  "delete_block",
  "create_maintenance",
  "create_inspection",
] as const;

export function isActionPermitted(
  policy: { permittedActionsJson?: unknown },
  actionType: string,
): boolean {
  const list = policy.permittedActionsJson;
  if (!Array.isArray(list) || list.length === 0) return true;
  if (list.includes(actionType)) return true;
  // Soft-rollout: newer Employee CRUD actions stay available on older allowlist snapshots.
  // (Stored policies predate these types and would otherwise 403 every create_property preview.)
  if ((EMPLOYEE_DEFAULT_ROLLOUT as readonly string[]).includes(actionType)) {
    return true;
  }
  return false;
}

/**
 * Whether Act requires Decision Centre before the worker runs adapters.
 * - observer / assistant: always
 * - any spend / high-risk class: always
 * - employee + low risk + permitted: no (confirm → execute)
 */
export function actionRequiresApproval(
  policy: { autonomyLevel?: string | null; maxSpendMinor?: number | null; pauseAutomation?: boolean },
  actionType: string,
  estimatedCostMinor?: number | null,
) {
  const level = effectiveAutonomy(policy);
  if (level === "observer") return true;
  if (level === "assistant") return true;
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

  // autopilot (if ever enabled): still gate high-risk via isHighRiskAction above
  return false;
}
