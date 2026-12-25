import { and, eq, or, sql } from "drizzle-orm";
import { db } from "../db";
import { creditBatches, creditLedger } from "@shared/schema";
import { raiseBillingException } from "./billingExceptions";
import { withOrgBillingLock } from "./orgLock";

/**
 * Takes back credits when the payment that funded them is refunded, in proportion to the refund.
 * Only unused credits are removed; anything already used is put in front of a person.
 * `refundedFraction` is cumulative, so repeated and partial refund events are safe.
 */
export async function reverseCreditsForRefund(input: {
  organizationId: string;
  refundId: string;
  refundedFraction: number;
  invoiceId?: string | null;
  paymentIntentId?: string | null;
}) {
  const fraction = Math.min(1, Math.max(0, input.refundedFraction));
  const matches = [
    input.invoiceId ? sql`${creditBatches.metadataJson}->>'invoiceId' = ${input.invoiceId}` : null,
    input.paymentIntentId ? sql`${creditBatches.metadataJson}->>'paymentIntentId' = ${input.paymentIntentId}` : null,
  ].filter((m) => m !== null);
  if (!matches.length || fraction === 0) return { reversed: 0, alreadyUsed: 0 };

  return withOrgBillingLock(input.organizationId, async (tx) => {
    const batches = await tx
      .select()
      .from(creditBatches)
      .where(and(eq(creditBatches.organizationId, input.organizationId), or(...matches)))
      .orderBy(creditBatches.id)
      .for("update");
    let reversed = 0;
    let alreadyUsed = 0;
    for (const batch of batches) {
      const meta = (batch.metadataJson || {}) as Record<string, any>;
      const handled = Number(meta.refundReversed || 0) + Number(meta.refundUsed || 0);
      const target = Math.round(batch.grantedQuantity * fraction) - handled;
      if (target <= 0) continue;
      const take = Math.min(target, batch.remainingQuantity);
      const used = target - take;
      await tx
        .update(creditBatches)
        .set({
          remainingQuantity: batch.remainingQuantity - take,
          metadataJson: {
            ...meta,
            refundReversed: Number(meta.refundReversed || 0) + take,
            refundUsed: Number(meta.refundUsed || 0) + used,
          },
          updatedAt: new Date(),
        })
        .where(eq(creditBatches.id, batch.id));
      if (take > 0) {
        await tx.insert(creditLedger).values({
          organizationId: input.organizationId,
          source: "adjustment" as any,
          quantity: -take,
          batchId: batch.id,
          notes: `Reversed ${take} unused credits after refund ${input.refundId}`,
          linkedEntityType: "refund",
          linkedEntityId: input.refundId,
        });
      }
      reversed += take;
      alreadyUsed += used;
    }
    if (alreadyUsed > 0) {
      await raiseBillingException(
        {
          organizationId: input.organizationId,
          type: "refunded_credits_used",
          dedupeKey: `refunded_credits_used:${input.refundId}:${Math.round(fraction * 10_000)}`,
          message: `${alreadyUsed} credits funded by a refunded payment had already been used.`,
          details: { ...input, reversed, alreadyUsed },
        },
        tx,
      );
    }
    return { reversed, alreadyUsed };
  });
}
