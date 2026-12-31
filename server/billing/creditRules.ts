import { storage } from "../storage";
import { compareForConsumption, creditKindOf, subscriptionService } from "../subscriptionService";
import { billingNowUtc } from "@shared/billingClock";
import type { CreditKind } from "@shared/managedUnitPricing";
import * as catalog from "./catalogService";

export type { CreditKind };

export async function photosPerCredit(): Promise<number> {
  const fromConfig = Number(await catalog.getConfigValue("photos_per_credit", "500"));
  return Number.isFinite(fromConfig) && fromConfig > 0 ? fromConfig : 500;
}

export function creditsForPhotos(photoCount: number, perCredit: number): number {
  const n = Math.max(0, Math.floor(photoCount || 0));
  if (n <= 0) return 1;
  return Math.max(1, Math.ceil(n / perCredit));
}

/** SMS segment credits — TextMagic GSM-7 / Unicode rules (shared helper). */
export { smsCreditsForMessage } from "@shared/billingFinancialMath";

/**
 * Zero out remaining credits from legacy purchase-trial bonus batches (metadata.trial === true).
 * Also clears mistaken plan-SMS backfills (grantKey backfill-sms:*).
 * Purchase/subscribe trials are no longer granted; this cleans leftover batches.
 */
export async function expireTrialCredits(organizationId: string): Promise<number> {
  const batches = await storage.getCreditBatchesByOrganization(organizationId);
  let expired = 0;
  for (const b of batches) {
    const meta = (b.metadataJson || {}) as Record<string, unknown>;
    const grantKey = typeof meta.grantKey === "string" ? meta.grantKey : "";
    const isTrialBonus = meta.trial === true;
    const isMistakenTrialSmsBackfill =
      creditKindOf(b) === "sms" && grantKey.startsWith("backfill-sms:");
    if (!isTrialBonus && !isMistakenTrialSmsBackfill) continue;
    if ((b.remainingQuantity || 0) <= 0) continue;
    await storage.expireCreditBatch(b.id);
    expired += 1;
  }
  return expired;
}

/** Stable grant key for a paid subscription period (shared by invoice.paid + subscription.updated). */
export function planPeriodGrantKey(stripeSubscriptionId: string, periodStart: Date): string {
  const ts = Math.floor(new Date(periodStart).getTime() / 1000);
  return `plan_period:${stripeSubscriptionId}:${ts}`;
}

export function planSmsBackfillGrantKey(stripeSubscriptionId: string): string {
  return `backfill-sms:${stripeSubscriptionId}`;
}

/** True if this org already received non-trial plan SMS for the Stripe subscription. */
export async function hasPlanSmsGrantForSubscription(
  organizationId: string,
  stripeSubscriptionId: string,
): Promise<boolean> {
  const batches = await storage.getCreditBatchesByOrganization(organizationId);
  const backfillKey = planSmsBackfillGrantKey(stripeSubscriptionId);
  const periodPrefix = `plan_period:${stripeSubscriptionId}:`;
  return batches.some((b: any) => {
    if (creditKindOf(b) !== "sms") return false;
    const meta = (b.metadataJson || b.metadata || {}) as Record<string, unknown>;
    if (meta.trial === true) return false;
    const grantKey = typeof meta.grantKey === "string" ? meta.grantKey : "";
    if (grantKey === backfillKey) return true;
    if (grantKey.startsWith(periodPrefix)) return true;
    if (meta.planInclusion === true && meta.trial !== true) return true;
    return false;
  });
}

/**
 * Expire legacy mistaken plan-SMS backfill batches. Safe no-op when none exist.
 */
export async function expireMistakenTrialPlanSmsBackfill(
  organizationId: string,
  stripeSubscriptionId: string | null | undefined,
): Promise<number> {
  if (!stripeSubscriptionId) return 0;
  const batches = await storage.getCreditBatchesByOrganization(organizationId);
  const backfillKey = planSmsBackfillGrantKey(stripeSubscriptionId);
  let expired = 0;
  for (const b of batches) {
    if (creditKindOf(b) !== "sms") continue;
    const meta = (b.metadataJson || {}) as Record<string, unknown>;
    if (meta.trial === true) continue;
    const grantKey = typeof meta.grantKey === "string" ? meta.grantKey : "";
    if (grantKey !== backfillKey) continue;
    if ((b.remainingQuantity || 0) <= 0) continue;
    await storage.expireCreditBatch(b.id);
    expired += 1;
  }
  return expired;
}

export async function grantPdfCredits(input: {
  organizationId: string;
  kind: CreditKind;
  quantity: number;
  source: "plan_inclusion" | "topup" | "admin_grant" | "addon_pack";
  expiresAt?: Date | null;
  expiryMonths?: number;
  metadata?: Record<string, unknown>;
}) {
  let expiresAt = input.expiresAt ?? null;
  if (!expiresAt && input.expiryMonths) {
    expiresAt = new Date();
    expiresAt.setMonth(expiresAt.getMonth() + input.expiryMonths);
  }
  return subscriptionService.grantCredits(
    input.organizationId,
    input.quantity,
    input.source,
    expiresAt ?? undefined,
    { ...(input.metadata as any), creditKind: input.kind, kind: input.kind },
  );
}

export async function getBalances(organizationId: string) {
  const batches = await storage.getCreditBatchesByOrganization(organizationId);
  const now = billingNowUtc().getTime();
  let inspection = 0;
  let sms = 0;
  for (const b of batches) {
    if ((b.remainingQuantity || 0) <= 0) continue;
    if (b.expiresAt && new Date(b.expiresAt).getTime() <= now) continue;
    const kind = creditKindOf(b as any);
    if (kind === "sms") sms += b.remainingQuantity;
    else inspection += b.remainingQuantity;
  }
  return { inspection, sms, total: inspection + sms };
}

export async function getCreditDetail(organizationId: string) {
  const batches = await storage.getCreditBatchesByOrganization(organizationId);
  const now = billingNowUtc().getTime();
  const open = batches
    .filter((b) => (b.remainingQuantity || 0) > 0)
    .filter((b) => !b.expiresAt || new Date(b.expiresAt).getTime() > now)
    .sort(compareForConsumption)
    .map((b) => ({
      id: b.id,
      kind: creditKindOf(b as any),
      remaining: b.remainingQuantity,
      granted: b.grantedQuantity,
      source: b.grantSource,
      expiresAt: b.expiresAt,
      grantedAt: b.grantedAt,
    }));
  const balances = await getBalances(organizationId);
  return { balances, grants: open };
}

/** Consume credits of one kind. Throws InsufficientCreditsError when the balance is short. */
export async function consumeKindCredits(input: {
  organizationId: string;
  kind: CreditKind;
  quantity: number;
  linkedEntityType: string;
  linkedEntityId: string;
  notes?: string;
}): Promise<void> {
  await subscriptionService.consumeCredits(
    input.organizationId,
    input.quantity,
    input.linkedEntityType,
    input.linkedEntityId,
    input.notes,
    input.kind,
  );
}
