import { and, desc, eq } from "drizzle-orm";
import { db } from "../db";
import { billingExceptions } from "@shared/billingCatalogSchema";
import { BillingError } from "./billingErrors";
import type { DbExecutor } from "./orgLock";
import * as catalog from "./catalogService";

/** Records something a person must review. Repeats of the same key are ignored. */
export async function raiseBillingException(
  input: {
    organizationId?: string | null;
    type: string;
    dedupeKey: string;
    message: string;
    details?: Record<string, unknown>;
  },
  executor: DbExecutor = db,
) {
  await executor
    .insert(billingExceptions)
    .values({
      organizationId: input.organizationId ?? null,
      type: input.type,
      dedupeKey: input.dedupeKey.slice(0, 255),
      message: input.message,
      detailsJson: input.details ?? null,
    })
    .onConflictDoNothing({ target: billingExceptions.dedupeKey });
}

export async function listBillingExceptions(status: "open" | "resolved" = "open") {
  return db
    .select()
    .from(billingExceptions)
    .where(eq(billingExceptions.status, status))
    .orderBy(desc(billingExceptions.createdAt))
    .limit(200);
}

export async function resolveBillingException(id: string, actorId: string, note: string) {
  if (!note.trim()) throw new BillingError(400, "Describe how this was resolved");
  const [row] = await db
    .update(billingExceptions)
    .set({
      status: "resolved",
      resolvedBy: actorId,
      resolvedAt: new Date(),
      resolutionNote: note.trim().slice(0, 2000),
      updatedAt: new Date(),
    })
    .where(and(eq(billingExceptions.id, id), eq(billingExceptions.status, "open")))
    .returning();
  if (!row) throw new BillingError(404, "Open exception not found");
  await catalog.writeBillingAudit({
    actorType: "admin",
    actorId,
    organizationId: row.organizationId,
    action: "billing_exception.resolved",
    entityType: "billing_exception",
    entityId: row.id,
    after: { note: row.resolutionNote },
  });
  return row;
}
