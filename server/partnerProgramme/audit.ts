import { db } from "../db";
import { partnerAuditEvents } from "@shared/partnerProgrammeSchema";

export async function writePartnerAudit(input: {
  actorType: string;
  actorId?: string | null;
  partnerId?: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  before?: unknown;
  after?: unknown;
}) {
  await db.insert(partnerAuditEvents).values({
    actorType: input.actorType,
    actorId: input.actorId || null,
    partnerId: input.partnerId || null,
    action: input.action,
    entityType: input.entityType || null,
    entityId: input.entityId || null,
    beforeJson: (input.before as any) ?? null,
    afterJson: (input.after as any) ?? null,
  });
}
