import { db } from "../db";
import { ivyAuditEvents } from "@shared/ivySchema";

export async function writeIvyAudit(input: {
  organizationId: string;
  actorType: string;
  actorId?: string | null;
  action: string;
  entityType?: string | null;
  entityId?: string | null;
  caseId?: string | null;
  policyVersionId?: string | null;
  correlationId?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  rationale?: string | null;
}, executor: Pick<typeof db, "insert"> = db) {
  const [row] = await executor
    .insert(ivyAuditEvents)
    .values({
      organizationId: input.organizationId,
      actorType: input.actorType,
      actorId: input.actorId || null,
      action: input.action,
      entityType: input.entityType || null,
      entityId: input.entityId || null,
      caseId: input.caseId || null,
      policyVersionId: input.policyVersionId || null,
      correlationId: input.correlationId || null,
      beforeJson: input.before || null,
      afterJson: input.after || null,
      rationale: input.rationale || null,
    })
    .returning();
  return row;
}
