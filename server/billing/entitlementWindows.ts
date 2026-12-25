import { and, eq, gte, lt, gt, or, isNull, notLike, sql } from "drizzle-orm";
import { billingEntitlementWindows, billingSubscriptions } from "@shared/billingCatalogSchema";
import type { BillingSubscription } from "@shared/billingCatalogSchema";
import { creditBatches } from "@shared/schema";
import { addBillingMonthsUtc, billingNowUtc } from "@shared/billingClock";
import { remainingFraction, type ManagedUnitPricingConfig } from "@shared/managedUnitPricing";
import { subscriptionService } from "../subscriptionService";
import { withOrgBillingLock, type DbTransaction } from "./orgLock";
import { getSubscriptionConfig } from "./pricingVersions";

type CreditKind = "inspection" | "sms";
type Terms = Pick<BillingSubscription, "cycle" | "subscribedCapacity">;
type WindowRow = typeof billingEntitlementWindows.$inferSelect;

export type EntitlementWindow = {
  kind: CreditKind;
  start: Date;
  end: Date;
  creditsExpireAt: Date;
  allowance: number;
};

const EPSILON = 1e-6;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole calendar months between the anchor and `asOf`, never negative. */
function monthsElapsed(anchor: Date, asOf: Date): number {
  let months =
    (asOf.getUTCFullYear() - anchor.getUTCFullYear()) * 12 + (asOf.getUTCMonth() - anchor.getUTCMonth());
  if (addBillingMonthsUtc(anchor, months) > asOf) months -= 1;
  return Math.max(0, months);
}

/**
 * The entitlement windows that contain `asOf`.
 * AI inspections: the whole year upfront on annual, a quarter at a time (months 1, 4, 7, 10) on
 * monthly; unused credits carry forward to the subscription anniversary.
 * SMS: one month at a time on both cycles, expiring at the end of the month.
 */
export function currentWindows(
  terms: Terms,
  config: Pick<ManagedUnitPricingConfig, "inspectionsPerUnitPerYear" | "smsPerUnitPerMonth">,
  anchor: Date,
  asOf: Date,
): EntitlementWindow[] {
  const elapsed = monthsElapsed(anchor, asOf);
  const capacity = terms.subscribedCapacity || 0;
  const build = (kind: CreditKind, months: number, allowance: number): EntitlementWindow => {
    const index = Math.floor(elapsed / months);
    const end = addBillingMonthsUtc(anchor, (index + 1) * months);
    return {
      kind,
      start: addBillingMonthsUtc(anchor, index * months),
      end,
      creditsExpireAt:
        kind === "sms" ? end : addBillingMonthsUtc(anchor, (Math.floor(elapsed / 12) + 1) * 12),
      allowance,
    };
  };
  const yearly = terms.cycle === "yearly";
  const inspections = capacity * config.inspectionsPerUnitPerYear;
  return [
    build("inspection", yearly ? 12 : 3, yearly ? inspections : Math.floor(inspections / 4)),
    build("sms", 1, capacity * config.smsPerUnitPerMonth),
  ];
}

/**
 * What a window has earned after its allowance changes part-way through. Increases and decreases
 * use the same formula, so going up and down repeatedly can never add credits.
 */
export function accrueChange(input: {
  accrued: number;
  previousAllowance: number;
  nextAllowance: number;
  asOf: Date;
  start: Date;
  end: Date;
}): number {
  const change =
    (input.nextAllowance - input.previousAllowance) * remainingFraction(input.asOf, input.start, input.end);
  return Math.max(0, input.accrued + change);
}

export function creditsToIssue(accrued: number, issued: number): number {
  return Math.max(0, Math.floor(accrued + EPSILON) - issued);
}

export function entitlementAnchor(
  sub: Pick<BillingSubscription, "subscriptionYearStart" | "periodStart">,
): Date | null {
  return sub.subscriptionYearStart || sub.periodStart || null;
}

/** End of the time that is covered by payment, or null when nothing is. */
export function paidUntil(sub: BillingSubscription): Date | null {
  if (sub.paidThrough) return sub.paidThrough;
  // Subscriptions paid before paid_through was recorded.
  return sub.status === "active" && sub.stripeSubscriptionId ? sub.periodEnd : null;
}

async function findWindow(tx: DbTransaction, organizationId: string, window: EntitlementWindow) {
  const [row] = await tx
    .select()
    .from(billingEntitlementWindows)
    .where(
      and(
        eq(billingEntitlementWindows.organizationId, organizationId),
        eq(billingEntitlementWindows.creditKind, window.kind),
        eq(billingEntitlementWindows.windowStart, window.start),
      ),
    )
    .limit(1);
  return row ?? null;
}

async function openWindow(
  tx: DbTransaction,
  organizationId: string,
  window: EntitlementWindow,
): Promise<WindowRow> {
  const forKind = and(
    eq(billingEntitlementWindows.organizationId, organizationId),
    eq(billingEntitlementWindows.creditKind, window.kind),
  );

  // Time already paid for by an earlier window (cycle switch, resubscribe) is not granted twice.
  const overlapping = await tx
    .select()
    .from(billingEntitlementWindows)
    .where(
      and(
        forKind,
        lt(billingEntitlementWindows.windowStart, window.start),
        gt(billingEntitlementWindows.windowEnd, window.start),
      ),
    );
  let covered = 0;
  for (const earlier of overlapping) {
    covered += earlier.issued * remainingFraction(window.start, earlier.windowStart, earlier.windowEnd);
    await tx
      .update(billingEntitlementWindows)
      .set({ windowEnd: window.start, updatedAt: new Date() })
      .where(eq(billingEntitlementWindows.id, earlier.id));
  }

  // First window for this customer: count what the previous grant logic already issued for it.
  const [anyWindow] = await tx
    .select({ id: billingEntitlementWindows.id })
    .from(billingEntitlementWindows)
    .where(forKind)
    .limit(1);
  let alreadyIssued = 0;
  if (!anyWindow) {
    const [legacy] = await tx
      .select({ total: sql<number>`coalesce(sum(${creditBatches.grantedQuantity}), 0)::int` })
      .from(creditBatches)
      .where(
        and(
          eq(creditBatches.organizationId, organizationId),
          eq(creditBatches.creditKind, window.kind),
          eq(creditBatches.grantSource, "plan_inclusion"),
          gte(creditBatches.grantedAt, new Date(window.start.getTime() - DAY_MS)),
          lt(creditBatches.grantedAt, window.end),
          or(isNull(creditBatches.grantKey), notLike(creditBatches.grantKey, "entitlement:%")),
        ),
      );
    alreadyIssued = legacy?.total || 0;
  }

  const accrued = alreadyIssued || Math.max(0, window.allowance - covered);
  const [row] = await tx
    .insert(billingEntitlementWindows)
    .values({
      organizationId,
      creditKind: window.kind,
      windowStart: window.start,
      windowEnd: window.end,
      creditsExpireAt: window.creditsExpireAt,
      allowance: window.allowance,
      accrued: accrued.toFixed(6),
      issued: alreadyIssued,
    })
    .returning();
  return row;
}

/**
 * Brings issued credits in line with what the organisation has paid for right now.
 * Safe to call any number of times, in any order: credits are issued from one row per window, and
 * the grant key makes each issue unique.
 *
 * Call it once before changing capacity, cycle or terms (so the open window records the old
 * allowance) and once after (so only the prorated difference is issued).
 */
export async function syncEntitlementsInTx(
  tx: DbTransaction,
  organizationId: string,
  asOf: Date = billingNowUtc(),
): Promise<Record<CreditKind, number>> {
  const issuedNow = { inspection: 0, sms: 0 };
  const [sub] = await tx
    .select()
    .from(billingSubscriptions)
    .where(eq(billingSubscriptions.organizationId, organizationId))
    .for("update");
  if (!sub || sub.pricingModel !== "managed_unit") return issuedNow;
  if (sub.status === "canceled" || sub.status === "incomplete") return issuedNow;
  const until = paidUntil(sub);
  const anchor = entitlementAnchor(sub);
  if (!until || until <= asOf || !anchor) return issuedNow;

  const config = await getSubscriptionConfig(sub, tx);
  for (const window of currentWindows(sub, config, anchor, asOf)) {
    let row = await findWindow(tx, organizationId, window);
    if (!row) {
      row = await openWindow(tx, organizationId, window);
    } else if (row.allowance !== window.allowance) {
      const accrued = accrueChange({
        accrued: Number(row.accrued),
        previousAllowance: row.allowance,
        nextAllowance: window.allowance,
        asOf,
        start: row.windowStart,
        end: row.windowEnd,
      });
      [row] = await tx
        .update(billingEntitlementWindows)
        .set({ allowance: window.allowance, accrued: accrued.toFixed(6), updatedAt: new Date() })
        .where(eq(billingEntitlementWindows.id, row.id))
        .returning();
    }

    const quantity = creditsToIssue(Number(row.accrued), row.issued);
    if (quantity === 0) continue;
    const issued = row.issued + quantity;
    await subscriptionService.grantCredits(
      organizationId,
      quantity,
      "plan_inclusion",
      row.creditsExpireAt,
      {
        grantKey: `entitlement:${window.start.toISOString()}:${issued}`,
        creditKind: window.kind,
        kind: window.kind,
        origin: "included",
        pricingModel: "managed_unit",
        invoiceId: sub.lastPaidInvoiceId || undefined,
        windowId: row.id,
      },
      undefined,
      tx,
    );
    await tx
      .update(billingEntitlementWindows)
      .set({ issued, updatedAt: new Date() })
      .where(eq(billingEntitlementWindows.id, row.id));
    issuedNow[window.kind] += quantity;
  }
  return issuedNow;
}

export function syncEntitlements(organizationId: string, asOf?: Date) {
  return withOrgBillingLock(organizationId, (tx) => syncEntitlementsInTx(tx, organizationId, asOf));
}

/** Credits a mid-period change would add today. Reads only. */
export async function projectAddedCredits(
  tx: DbTransaction,
  sub: BillingSubscription,
  next: { capacity: number; config: ManagedUnitPricingConfig },
  asOf: Date,
): Promise<Record<CreditKind, number>> {
  const added = { inspection: 0, sms: 0 };
  const anchor = entitlementAnchor(sub);
  if (!anchor) return added;
  const current = currentWindows(sub, await getSubscriptionConfig(sub, tx), anchor, asOf);
  const proposed = currentWindows({ ...sub, subscribedCapacity: next.capacity }, next.config, anchor, asOf);
  for (const [i, window] of proposed.entries()) {
    const row = await findWindow(tx, sub.organizationId, window);
    const previousAllowance = row?.allowance ?? current[i].allowance;
    const accrued = accrueChange({
      accrued: row ? Number(row.accrued) : previousAllowance,
      previousAllowance,
      nextAllowance: window.allowance,
      asOf,
      start: window.start,
      end: row?.windowEnd ?? window.end,
    });
    added[window.kind] = creditsToIssue(accrued, row?.issued ?? previousAllowance);
  }
  return added;
}

/** The next scheduled grant of each kind, for display. */
export function upcomingGrants(sub: BillingSubscription, config: ManagedUnitPricingConfig, asOf: Date) {
  const anchor = entitlementAnchor(sub);
  if (!anchor) return [];
  return currentWindows(sub, config, anchor, asOf)
    .filter((w) => w.allowance > 0)
    .map((w) => ({ kind: w.kind, quantity: w.allowance, at: w.end }));
}
