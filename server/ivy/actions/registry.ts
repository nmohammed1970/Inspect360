import { actionDefinitions } from "./adapters";
import type { ActionContext, ActionDefinition, ActionResult, ActionRisk } from "./types";
import { ActionDeniedError } from "./orgGuard";
import { writeIvyAudit } from "../audit";

const byType = new Map<string, ActionDefinition>(
  actionDefinitions.map((a) => [a.type, a]),
);

export function listActionDefinitions(): ActionDefinition[] {
  return [...actionDefinitions];
}

export function getActionDefinition(actionType: string): ActionDefinition | undefined {
  return byType.get(actionType);
}

export function listActionTypes(): string[] {
  return actionDefinitions.map((a) => a.type);
}

export function getActionRisk(actionType: string): ActionRisk {
  return byType.get(actionType)?.risk || "low";
}

export function isHighRiskAction(actionType: string): boolean {
  const risk = getActionRisk(actionType);
  return risk === "financial" || risk === "legal" || risk === "safety";
}

export function parseActionParams(actionType: string, raw: unknown): Record<string, unknown> {
  const def = byType.get(actionType);
  if (!def) {
    throw new ActionDeniedError(`Unknown action type: ${actionType}`, 400);
  }
  const parsed = def.paramsSchema.safeParse(raw ?? {});
  if (!parsed.success) {
    throw new ActionDeniedError(
      `Invalid params for ${actionType}: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
      400,
    );
  }
  return parsed.data as Record<string, unknown>;
}

export async function executeRegisteredAction(
  actionType: string,
  ctx: Omit<ActionContext, "params"> & { params: unknown },
): Promise<ActionResult> {
  try {
    const def = byType.get(actionType);
    if (!def) {
      throw new ActionDeniedError(`Unknown action type: ${actionType}`, 400);
    }
    if (def.roles?.length && ctx.userRole && !def.roles.includes(ctx.userRole)) {
      throw new ActionDeniedError(`Role ${ctx.userRole} cannot run ${actionType}`, 403);
    }
    const params = parseActionParams(actionType, ctx.params);
    return await def.execute({ ...ctx, params });
  } catch (error) {
    const status = Number((error as { status?: number })?.status || 500);
    if (error instanceof ActionDeniedError || status === 400 || status === 403) {
      try {
        await writeIvyAudit({
          organizationId: ctx.organizationId,
          actorType: "user",
          actorId: ctx.userId,
          action: "ivy.action.denied",
          entityType: "ivy_action",
          entityId: actionType,
          after: {
            actionType,
            status,
            proposalId: ctx.proposalId || null,
          },
          rationale: error instanceof Error ? error.message : String(error),
        });
      } catch (auditError) {
        console.error("[ivy] failed to persist action denial audit", auditError);
      }
    }
    throw error;
  }
}

export function buildActionPreview(actionType: string, params: Record<string, unknown>) {
  const def = byType.get(actionType);
  if (!def) return null;
  if (def.buildPreview) return def.buildPreview(params);
  return {
    title: def.label,
    affected: [] as Array<{ type: string; id: string; label: string; href?: string }>,
    rationale: def.description,
  };
}

export { EMPLOYEE_DEFAULT_ACTIONS } from "./defaults";
