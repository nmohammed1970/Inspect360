import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import { storage } from "./storage";
import { db } from "./db";
import type { DbExecutor } from "./billing/orgLock";
import { creditBatches, creditLedger, type CreditBatch } from "@shared/schema";
import { creditsConsumed } from "../shared/billingUnits";
import { billingNowUtc } from "@shared/billingClock";

/** Legacy rows recorded the kind only in metadata. */
export function creditKindOf(batch: { creditKind?: string | null; metadataJson?: any }): "inspection" | "sms" {
  if (batch.creditKind === "sms") return "sms";
  const meta = batch.metadataJson || {};
  return (meta.creditKind || meta.kind) === "sms" ? "sms" : "inspection";
}

type ConsumableBatch = Pick<CreditBatch, "id" | "grantSource" | "metadataJson"> & {
  expiresAt: Date | string | null;
  grantedAt: Date | string;
};

function isPurchased(batch: ConsumableBatch): boolean {
  const meta = (batch.metadataJson || {}) as Record<string, unknown>;
  return meta.origin === "purchased" || batch.grantSource === "topup" || batch.grantSource === "addon_pack";
}

/**
 * The one consumption order for every credit kind: earliest expiry first (non-expiring last),
 * then included before purchased, then oldest grant, then id so ties are always deterministic.
 */
export function compareForConsumption(a: ConsumableBatch, b: ConsumableBatch): number {
  const expiry = (x: ConsumableBatch) =>
    x.expiresAt ? new Date(x.expiresAt).getTime() : Number.MAX_SAFE_INTEGER;
  return (
    expiry(a) - expiry(b) ||
    Number(isPurchased(a)) - Number(isPurchased(b)) ||
    new Date(a.grantedAt).getTime() - new Date(b.grantedAt).getTime() ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

/** Raised when a balance cannot cover a charge. */
export class InsufficientCreditsError extends Error {
  readonly code = "INSUFFICIENT_CREDITS";
  readonly status = 402;
}

export class SubscriptionService {
  /**
   * Calculate credits needed for an inspection based on photo count.
   * One credit includes up to PHOTOS_PER_CREDIT photos (500 per Nov 2026 guide).
   * creditsConsumed = MAX(1, CEIL(photoCount / PHOTOS_PER_CREDIT))
   */
  calculateInspectionCredits(imageCount: number): number {
    return creditsConsumed(imageCount);
  }

  /** Consume AI inspection credits. Throws InsufficientCreditsError when the balance is short. */
  async consumeInspectionCredits(
    organizationId: string,
    creditsNeeded: number,
    inspectionId: string,
    executor: DbExecutor = db,
  ): Promise<void> {
    await this.consumeCredits(
      organizationId,
      creditsNeeded,
      "inspection",
      inspectionId,
      `Inspection credits consumed (${creditsNeeded} credits)`,
      "inspection",
      executor,
    );
  }

  /** An admin takes credits away. The reason and the admin stay in the credit history. */
  async removeCredits(input: {
    organizationId: string;
    quantity: number;
    kind: "inspection" | "sms";
    reason: string;
    adminId: string;
  }): Promise<void> {
    const { organizationId, quantity, kind, reason, adminId } = input;
    await this.consumeCredits(organizationId, quantity, "admin_adjustment", adminId, reason, kind, db, adminId);
  }

  /**
   * Consume credits of one kind across batches, in compareForConsumption order.
   * Single transaction + row locks: concurrent consumes cannot double-spend.
   */
  async consumeCredits(
    organizationId: string,
    quantity: number,
    linkedEntityType: string,
    linkedEntityId: string,
    notes?: string,
    kind: "inspection" | "sms" = "inspection",
    executor: DbExecutor = db,
    /** Set when an admin removes credits, so the history does not show them as used. */
    removedBy?: string,
  ): Promise<void> {
    if (quantity <= 0) {
      throw new Error("Quantity must be positive");
    }

    await executor.transaction(async (tx) => {
      const open = await tx
        .select()
        .from(creditBatches)
        .where(
          and(
            eq(creditBatches.organizationId, organizationId),
            gt(creditBatches.remainingQuantity, 0),
            or(isNull(creditBatches.expiresAt), gt(creditBatches.expiresAt, billingNowUtc())),
          ),
        )
        .orderBy(creditBatches.id)
        .for("update");
      const batches = open.filter((batch) => creditKindOf(batch) === kind).sort(compareForConsumption);

      const available = batches.reduce((sum, batch) => sum + batch.remainingQuantity, 0);
      if (available < quantity) {
        throw new InsufficientCreditsError(
          `Insufficient ${kind} credits: need ${quantity}, have ${available}`,
        );
      }

      let remaining = quantity;
      for (const batch of batches) {
        if (remaining <= 0) break;
        const take = Math.min(batch.remainingQuantity, remaining);
        await tx
          .update(creditBatches)
          .set({ remainingQuantity: batch.remainingQuantity - take, updatedAt: new Date() })
          .where(eq(creditBatches.id, batch.id));
        await tx.insert(creditLedger).values({
          organizationId,
          createdBy: removedBy ?? null,
          source: removedBy ? "adjustment" : "consumption",
          quantity: -take,
          batchId: batch.id,
          unitCostMinorUnits: batch.unitCostMinorUnits ?? null,
          notes: notes || `Consumed ${take} credits for ${linkedEntityType}`,
          linkedEntityType,
          linkedEntityId,
        });
        remaining -= take;
      }
    });
  }

  /**
   * Puts consumed credits back in the batches they came from, keeping their original expiry.
   * Does nothing if they were already returned.
   */
  async returnConsumedCredits(linkedEntityType: string, linkedEntityId: string, notes: string): Promise<number> {
    return db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(creditLedger)
        .where(
          and(eq(creditLedger.linkedEntityType, linkedEntityType), eq(creditLedger.linkedEntityId, linkedEntityId)),
        )
        .for("update");
      const outstanding = -rows.reduce((sum, row) => sum + row.quantity, 0);
      if (outstanding <= 0) return 0;
      for (const row of rows.filter((r) => r.quantity < 0 && r.batchId)) {
        await tx
          .update(creditBatches)
          .set({ remainingQuantity: sql`${creditBatches.remainingQuantity} + ${-row.quantity}`, updatedAt: new Date() })
          .where(eq(creditBatches.id, row.batchId!));
        await tx.insert(creditLedger).values({
          organizationId: row.organizationId,
          source: "adjustment" as any,
          quantity: -row.quantity,
          batchId: row.batchId,
          notes,
          linkedEntityType,
          linkedEntityId,
        });
      }
      return outstanding;
    });
  }

  /**
   * Grant credits to an organization (from plan inclusion, top-up, admin grant, or addon pack)
   * @param organizationId - Organization receiving credits
   * @param quantity - Number of credits to grant
   * @param source - Source of credits ("plan_inclusion", "topup", "admin_grant", "addon_pack")
   * @param expiresAt - Optional expiration date
   * @param metadata - Optional metadata (subscriptionId, topupOrderId, addonPurchaseId, adminNotes)
   * @param unitCostMinorUnits - Optional unit cost for valuation
   * @returns Created credit batch
   */
  async grantCredits(
    organizationId: string,
    quantity: number,
    source: "plan_inclusion" | "topup" | "admin_grant" | "addon_pack",
    expiresAt?: Date,
    metadata?: {
      subscriptionId?: string;
      topupOrderId?: string;
      addonPurchaseId?: string;
      adminNotes?: string;
      createdBy?: string;
      kind?: string;
      creditKind?: string;
      /** Makes the grant once-only: a second grant with the same key returns the first batch. */
      grantKey?: string;
      [key: string]: unknown;
    },
    unitCostMinorUnits?: number,
    executor: DbExecutor = db,
  ): Promise<CreditBatch> {
    if (quantity <= 0) {
      throw new Error("Quantity must be positive");
    }

    const creditKind =
      metadata?.creditKind === "sms" || metadata?.kind === "sms" ? "sms" : "inspection";

    let linkedEntityType = "subscription";
    let linkedEntityId: string | null = null;
    if (source === "topup") {
      linkedEntityType = "topup_order";
      linkedEntityId = metadata?.topupOrderId ?? null;
    } else if (source === "addon_pack") {
      linkedEntityType = "addon_pack_purchase";
      linkedEntityId = metadata?.addonPurchaseId ?? null;
    } else {
      linkedEntityId = metadata?.subscriptionId ?? null;
    }

    const expiryNote = expiresAt ? ` Expires ${expiresAt.toISOString()}.` : "";
    const baseNote = metadata?.adminNotes
      ? metadata.adminNotes
      : `Granted ${quantity} credits from ${source}`;

    // Batch + ledger commit together so a partial grant cannot leave orphaned state.
    return await executor.transaction(async (tx) => {
      const grantKey = metadata?.grantKey || null;
      const [batch] = await tx
        .insert(creditBatches)
        .values({
          organizationId,
          grantedQuantity: quantity,
          remainingQuantity: quantity,
          grantSource: source as any,
          grantedAt: billingNowUtc(),
          expiresAt: expiresAt ?? null,
          unitCostMinorUnits: unitCostMinorUnits ?? null,
          rolled: false,
          creditKind,
          grantKey,
          metadataJson: metadata ?? null,
        } as any)
        .onConflictDoNothing({
          target: [creditBatches.organizationId, creditBatches.creditKind, creditBatches.grantKey],
        })
        .returning();

      if (!batch) {
        const [existing] = await tx
          .select()
          .from(creditBatches)
          .where(
            and(
              eq(creditBatches.organizationId, organizationId),
              eq(creditBatches.creditKind, creditKind),
              eq(creditBatches.grantKey, grantKey!),
            ),
          )
          .limit(1);
        return existing;
      }

      await tx.insert(creditLedger).values({
        organizationId,
        createdBy: metadata?.createdBy ?? null,
        source: source as any,
        quantity,
        batchId: batch.id,
        unitCostMinorUnits: unitCostMinorUnits ?? null,
        notes: `${baseNote}${expiryNote}`,
        linkedEntityType,
        linkedEntityId,
      });

      return batch;
    });
  }

  /**
   * Apply one expiration instant to every open credit batch.
   * Admin expiry is for the balance the operator can still use, not only a new top-up.
   */
  async setRemainingCreditsExpiry(organizationId: string, expiresAt: Date): Promise<number> {
    const batches = await storage.getAvailableCreditBatches(organizationId);
    const open = batches.filter((batch) => batch.remainingQuantity > 0);
    for (const batch of open) {
      await storage.updateCreditBatch(batch.id, { expiresAt });
    }
    return open.length;
  }

  /**
   * On plan upgrade/downgrade: reclassify leftover plan credits as bonus (admin_grant)
   * so they are not wiped. Keeps remainingQuantity and expiresAt — they still expire
   * on their original expiry date via processCreditExpiry / batch expiry checks.
   * @returns Total credits converted
   */
  async convertRemainingPlanCreditsToBonus(
    organizationId: string,
    reason: string,
  ): Promise<number> {
    const existingBatches = await storage.getCreditBatchesByOrganization(organizationId);
    const planBatches = existingBatches.filter(
      (b) =>
        b.grantSource === "plan_inclusion" &&
        b.remainingQuantity > 0 &&
        !b.rolled,
    );

    let converted = 0;
    for (const batch of planBatches) {
      const prevMeta =
        batch.metadataJson && typeof batch.metadataJson === "object"
          ? (batch.metadataJson as Record<string, unknown>)
          : {};

      await storage.updateCreditBatch(batch.id, {
        grantSource: "admin_grant" as any,
        metadataJson: {
          ...prevMeta,
          adminNotes: reason,
          convertedFrom: "plan_inclusion",
          convertedAt: new Date().toISOString(),
          originalExpiresAt: batch.expiresAt
            ? new Date(batch.expiresAt).toISOString()
            : null,
        },
      });

      await storage.createCreditLedgerEntry({
        organizationId,
        source: "adjustment" as any,
        quantity: 0,
        batchId: batch.id,
        notes: `Converted ${batch.remainingQuantity} leftover plan credits to bonus (${reason}). Expires: ${
          batch.expiresAt ? new Date(batch.expiresAt).toISOString() : "never"
        }`,
      });

      converted += batch.remainingQuantity;
      console.log(
        `[Credits] Converted plan batch ${batch.id} (${batch.remainingQuantity} credits) to bonus for org ${organizationId}`,
      );
    }

    return converted;
  }

  /**
   * Process credit expiry at billing cycle end
   * Expires all unused credits from the previous cycle - no rollover
   * Credits are reset to zero at the start of each new billing cycle
   * @param organizationId - Organization to process
   * @param currentPeriodEnd - End of the current billing period
   */
  /**
   * Process credit expiry at billing cycle end.
   * Expires unused credits whose expiresAt has passed — no rollover.
   *
   * Comparison (UTC timestamps only):
   *   expiresAt <= now   where both are absolute UTC instants
   *   (via isAtOrPastBillingInstant / billingNowUtc — never local TZ)
   *
   * @param organizationId - Organization to process
   * @param currentPeriodEnd - End of the current billing period (UTC instant; informational / callers)
   */
  async processCreditExpiry(organizationId: string, currentPeriodEnd: Date): Promise<void> {
    const { billingNowUtc, isAtOrPastBillingInstant, BILLING_TIMEZONE } = await import("@shared/billingClock");
    const now = billingNowUtc();
    
    // Get all batches for the organization
    const allBatches = await storage.getCreditBatchesByOrganization(organizationId);

    // UTC only: expiresAt <= now (absolute instants). Do not interpret as local calendar dates.
    const expiredBatches = allBatches.filter(
      b => b.remainingQuantity > 0 && b.expiresAt && isAtOrPastBillingInstant(b.expiresAt, now)
    );

    for (const batch of expiredBatches) {
      await storage.expireCreditBatch(batch.id);
      
      // Record expiry in ledger
      await storage.createCreditLedgerEntry({
        organizationId,
        source: "expiry" as any,
        quantity: -batch.remainingQuantity,
        batchId: batch.id,
        notes: `Expired ${batch.remainingQuantity} unused credits from previous cycle (no rollover - credits reset to zero; UTC expiresAt <= now)`,
      });
    }

    console.log(`[Credit Expiry] Expired ${expiredBatches.length} batches for org ${organizationId} (clock=${BILLING_TIMEZONE}, rule: expiresAt <= now UTC)`);
  }

  /**
   * Get effective pricing for a plan and country
   * @param planId - Plan ID
   * @param countryCode - ISO 3166-1 alpha-2 country code
   * @returns Pricing information
   */
  async getEffectivePricing(
    planId: string,
    countryCode: string
  ): Promise<{
    monthlyPrice: number;
    currency: string;
    includedCredits: number;
    topupPricePerCredit?: number;
  }> {
    // Get base plan
    const plan = await storage.getPlan(planId);
    if (!plan) {
      throw new Error("Plan not found");
    }

    // Check for country override
    const override = await storage.getCountryPricingOverride(countryCode, planId);

    if (override) {
      return {
        monthlyPrice: override.monthlyPriceMinorUnits,
        currency: override.currency,
        includedCredits: override.includedCreditsOverride ?? plan.includedCredits,
        topupPricePerCredit: override.topupPricePerCreditMinorUnits ?? undefined,
      };
    }

    // Return base plan pricing (GBP)
    return {
      monthlyPrice: plan.monthlyPriceGbp,
      currency: "GBP",
      includedCredits: plan.includedCredits,
      topupPricePerCredit: 75, // Default 75 pence per credit
    };
  }

  /**
   * Calculate inspection credit cost based on complexity
   * @param inspectionType - Type of inspection
   * @param complexity - Complexity level (1, 2, or 3)
   * @returns Number of credits required
   */
  calculateInspectionCreditCost(
    inspectionType: string,
    complexity: number = 1
  ): number {
    // Base cost is the complexity level
    let cost = complexity;

    // Cap at 3 credits maximum (as per specification)
    return Math.min(cost, 3);
  }
}

export const subscriptionService = new SubscriptionService();
