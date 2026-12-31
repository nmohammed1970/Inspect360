import type Stripe from "stripe";
import { and, eq, isNotNull, ne } from "drizzle-orm";
import { db } from "../db";
import {
  billingAddons,
  billingOrgSettings,
  billingPlanPrices,
  billingPlans,
  billingPriceVersions,
  billingSubscriptions,
  type BillingSubscription,
} from "@shared/billingCatalogSchema";
import { creditBatches } from "@shared/schema";
import type { BillingCycle } from "@shared/managedUnitPricing";
import { addBillingMonthsUtc, billingNowUtc } from "@shared/billingClock";
import { monthlySmsFromYearly } from "@shared/billingFinancialMath";
import { getUncachableStripeClient } from "../stripeClient";
import { subscriptionService } from "../subscriptionService";
import { BillingError } from "./billingErrors";
import { raiseBillingException } from "./billingExceptions";
import * as catalog from "./catalogService";
import { expireTrialCredits, planPeriodGrantKey } from "./creditRules";
import {
  cycleOfPrice,
  fromUnix,
  invoiceServicePeriod,
  releaseSchedule,
  schedulePriceAtRenewal,
  stripeId,
} from "./managedUnitStripe";
import {
  graceDeadline,
  hasLiveSubscription,
  loadSubscription,
  updateSubscription,
} from "./managedUnitSubscription";
import { withOrgBillingLock, type DbTransaction } from "./orgLock";
import { resolveAddonStripePrice } from "./stripeAddonItems";
import { ensureCataloguePrice } from "./stripePrices";

/**
 * Fixed plans for inspection companies (`ai_*`). Stripe is the source of truth: the price on the
 * subscription says which plan is paid for, and everything here copies that into our database.
 */

type Plan = typeof billingPlans.$inferSelect;
export type PlanChoice = { planCode: string; cycle: BillingCycle };

const planKey = (choice: PlanChoice) => `${choice.planCode}:${choice.cycle}`;
const ENDED = new Set(["canceled", "incomplete_expired"]);

async function loadPlan(tx: DbTransaction | typeof db, planCode: string | null | undefined): Promise<Plan | null> {
  if (!planCode) return null;
  const [plan] = await tx.select().from(billingPlans).where(eq(billingPlans.code, planCode)).limit(1);
  return plan ?? null;
}

/** A plan that customers can buy today, with its published price. */
export async function getPurchasablePlan(choice: PlanChoice) {
  const plan = await loadPlan(db, choice.planCode);
  if (!plan || !plan.enabled) throw new BillingError(404, "Plan not found");
  if (plan.enquireOnly) throw new BillingError(400, "This plan requires an enquiry");
  if (plan.code === "ai_payg") throw new BillingError(400, "Use top-up checkout for Pay as you go packs");
  const published = await catalog.getPublishedVersion();
  if (!published) throw new BillingError(400, "No published price version");
  const [price] = await db
    .select()
    .from(billingPlanPrices)
    .where(
      and(
        eq(billingPlanPrices.versionId, published.id),
        eq(billingPlanPrices.planCode, choice.planCode),
        eq(billingPlanPrices.cycle, choice.cycle),
      ),
    )
    .limit(1);
  if (!price?.stripeLookupKey || price.amountMinor <= 0) throw new BillingError(400, "This plan has no price");
  return { plan, amountMinor: price.amountMinor, lookupKey: price.stripeLookupKey, priceVersionId: published.id };
}
type PurchasablePlan = Awaited<ReturnType<typeof getPurchasablePlan>>;

export async function stripePriceForPlan(stripe: Stripe, choice: PlanChoice, target: PurchasablePlan) {
  return ensureCataloguePrice(stripe, {
    lookupKey: target.lookupKey,
    amountMinor: target.amountMinor,
    cycle: choice.cycle,
    productName: `${target.plan.name} (${choice.cycle})`,
    metadata: { planCode: choice.planCode, cycle: choice.cycle, priceVersionId: target.priceVersionId },
  });
}

/**
 * Stored on the Stripe subscription together with its price. `confirmedPlan` shows that this app put
 * the subscription on that plan, so a price nobody here chose is never adopted without a person.
 */
export function planMetadata(organizationId: string, choice: PlanChoice, priceVersionId: string) {
  return {
    billingV2: "true",
    organizationId,
    planCode: choice.planCode,
    cycle: choice.cycle,
    priceVersionId,
    confirmedPlan: planKey(choice),
  };
}

const isAddon = (item: Stripe.SubscriptionItem) =>
  Boolean(item.metadata?.addonCode || item.price.metadata?.lookupKey || item.price.lookup_key?.startsWith("addon_"));

function planItemOf(stripeSub: Stripe.Subscription): Stripe.SubscriptionItem {
  const item = stripeSub.items.data.find((i) => !isAddon(i)) ?? stripeSub.items.data[0];
  if (!item) throw new Error(`Stripe subscription ${stripeSub.id} has no price item`);
  return item;
}

/** What the customer is paying for, read from the Stripe price itself. */
export function termsOfPlan(stripeSub: Stripe.Subscription) {
  const { price } = planItemOf(stripeSub);
  return {
    planCode:
      price.metadata?.planCode ||
      price.lookup_key?.match(/^((?:ai|pm)_.+)_(?:month|year)$/)?.[1] ||
      stripeSub.metadata?.planCode ||
      null,
    cycle: cycleOfPrice(price),
    amountMinor: price.unit_amount ?? 0,
    priceVersionId: price.metadata?.priceVersionId || stripeSub.metadata?.priceVersionId || null,
  };
}

/** True when a Stripe subscription or its invoice is for a fixed plan rather than managed units. */
export function isFixedPlanMetadata(metadata: Record<string, string> | null | undefined): boolean {
  return metadata?.managedUnit !== "true" && Boolean(metadata?.planCode?.startsWith("ai_"));
}

// ---------------------------------------------------------------------------------------------
// Credits
// ---------------------------------------------------------------------------------------------

function includedCredits(plan: Plan, cycle: BillingCycle) {
  return cycle === "yearly"
    ? { inspection: plan.yearlyInspections || 0, sms: plan.smsPerYear || 0 }
    : { inspection: plan.monthlyInspections || 0, sms: monthlySmsFromYearly(plan.smsPerYear) };
}

const expiryOf = (cycle: BillingCycle, periodEnd: Date) =>
  cycle === "yearly" ? periodEnd : addBillingMonthsUtc(billingNowUtc(), 3);

async function grant(
  tx: DbTransaction,
  organizationId: string,
  credits: { inspection: number; sms: number },
  input: { grantKey: string; choice: PlanChoice; periodEnd: Date; invoiceId?: string | null },
) {
  for (const kind of ["inspection", "sms"] as const) {
    if (credits[kind] <= 0) continue;
    await subscriptionService.grantCredits(
      organizationId,
      credits[kind],
      "plan_inclusion",
      expiryOf(input.choice.cycle, input.periodEnd),
      {
        grantKey: input.grantKey,
        creditKind: kind,
        kind,
        planCode: input.choice.planCode,
        cycle: input.choice.cycle,
        planInclusion: true,
        // Lets a refund of this payment take its unused credits back.
        invoiceId: input.invoiceId || undefined,
      },
      undefined,
      tx,
    );
  }
}

/** How much of a period is still to come, from 1 to 0. */
function shareLeft(period: { start: Date | null; end: Date | null }): number {
  if (!period.start || !period.end) return 0;
  const left = period.end.getTime() - billingNowUtc().getTime();
  return Math.min(1, Math.max(0, left / (period.end.getTime() - period.start.getTime())));
}

/** Includes grants made before keys used Stripe's own dates, which carry a time inside the period. */
async function periodAlreadyGranted(
  tx: DbTransaction,
  organizationId: string,
  subscriptionId: string,
  period: { start: Date; end: Date },
): Promise<boolean> {
  const batches = await tx
    .select({ grantKey: creditBatches.grantKey, metadataJson: creditBatches.metadataJson })
    .from(creditBatches)
    .where(eq(creditBatches.organizationId, organizationId));
  const prefix = `plan_period:${subscriptionId}:`;
  return batches.some((batch) => {
    const key = String(batch.grantKey || batch.metadataJson?.grantKey || "");
    if (!key.startsWith(prefix)) return false;
    const at = Number(key.slice(prefix.length)) * 1000;
    return at >= period.start.getTime() && at < period.end.getTime();
  });
}

// ---------------------------------------------------------------------------------------------
// Sync
// ---------------------------------------------------------------------------------------------

export type PlanSyncResult = {
  /** `ended`: an older subscription that no longer matters. */
  status: "synced" | "incomplete" | "duplicate" | "canceled" | "ended";
  /** The plan, status or credits changed. */
  changed: boolean;
  stripeSubscriptionId: string;
} | null;

async function hasEndedInStripe(stripe: Stripe, subscriptionId: string): Promise<boolean> {
  try {
    return ENDED.has((await stripe.subscriptions.retrieve(subscriptionId)).status);
  } catch (error: any) {
    if (error?.code === "resource_missing") return true;
    throw error;
  }
}

/**
 * Makes the local plan match Stripe. Checkout, webhooks, plan changes and the hourly job all come
 * through here and can repeat or arrive in any order. A plan is only adopted once it is paid for.
 */
export async function syncPlanSubscription(
  organizationId: string,
  input: { stripeSubscriptionId?: string | null; paidInvoice?: any } = {},
): Promise<PlanSyncResult> {
  const stripe = await getUncachableStripeClient();
  const result = await withOrgBillingLock(organizationId, (tx) => syncInTx(tx, stripe, organizationId, input));
  await afterSync(organizationId, result);
  return result;
}

/** Follow-up work that uses its own database connections, so it must run after the lock is released. */
async function afterSync(organizationId: string, result: PlanSyncResult) {
  if (!result?.changed) return;
  const { applyPlanModulesToOrg, stripPlanCompanyModules } = await import("./planLimits");
  try {
    if (result.status === "canceled") {
      await stripPlanCompanyModules(organizationId);
      return;
    }
    await expireTrialCredits(organizationId);
    const { enforceAiPlanCompanyModuleLocks } = await import("./companyModulePlanLocks");
    await enforceAiPlanCompanyModuleLocks(organizationId);
    await applyPlanModulesToOrg(organizationId);
  } catch (error) {
    // The payment is recorded either way; opening the billing page applies these again.
    console.error("[billing] plan modules after sync failed:", error);
  }
}

async function syncInTx(
  tx: DbTransaction,
  stripe: Stripe,
  organizationId: string,
  input: { stripeSubscriptionId?: string | null; paidInvoice?: any },
): Promise<PlanSyncResult> {
  const before = await loadSubscription(tx, organizationId);
  const subscriptionId = input.stripeSubscriptionId || before?.stripeSubscriptionId;
  if (!before || !subscriptionId) return null;

  let stripeSub = await stripe.subscriptions.retrieve(subscriptionId, { expand: ["latest_invoice"] });
  if (stripeSub.metadata?.organizationId && stripeSub.metadata.organizationId !== organizationId) return null;
  const isNew = before.stripeSubscriptionId !== subscriptionId;

  if (ENDED.has(stripeSub.status)) {
    // An older subscription ending says nothing about the current one.
    if (isNew || before.pricingModel === "managed_unit") {
      return { status: "ended", changed: false, stripeSubscriptionId: subscriptionId };
    }
    await updateSubscription(tx, organizationId, {
      status: "canceled",
      cancelAtPeriodEnd: false,
      scheduledPlanCode: null,
      scheduledCycle: null,
      ...NO_PENDING,
    });
    return {
      status: "canceled",
      changed: before.status !== "canceled",
      stripeSubscriptionId: subscriptionId,
    };
  }

  const terms = termsOfPlan(stripeSub);
  const paidFor = await loadPlan(tx, terms.planCode);
  if (isNew) {
    // Some other Stripe subscription of this customer, not one of our plans.
    if (!paidFor) return null;
    if (hasLiveSubscription(before) && !(await hasEndedInStripe(stripe, before.stripeSubscriptionId!))) {
      await raiseBillingException(
        {
          organizationId,
          type: "duplicate_subscription",
          dedupeKey: `duplicate_subscription:${subscriptionId}`,
          message: "This customer has a second live Stripe subscription. Cancel and refund one of them.",
          details: { current: before.stripeSubscriptionId, duplicate: subscriptionId },
        },
        tx,
      );
      return { status: "duplicate", changed: false, stripeSubscriptionId: subscriptionId };
    }
  } else if (before.pricingModel === "managed_unit") {
    return null;
  }

  // Purchase trials are no longer offered; end any that Stripe still runs.
  if (stripeSub.status === "trialing") {
    stripeSub = await stripe.subscriptions.update(subscriptionId, {
      trial_end: "now",
      expand: ["latest_invoice"],
    });
  }

  const latest = stripeSub.latest_invoice as Stripe.Invoice | null;
  const isPaid = latest?.status === "paid" || (input.paidInvoice?.status === "paid" && input.paidInvoice.id === latest?.id);
  if (isNew && !isPaid) {
    return { status: "incomplete", changed: false, stripeSubscriptionId: subscriptionId };
  }

  const item = planItemOf(stripeSub);
  const period = { start: fromUnix(item.current_period_start)!, end: fromUnix(item.current_period_end)! };
  const set: Partial<typeof billingSubscriptions.$inferInsert> = {
    stripeSubscriptionId: subscriptionId,
    stripeCustomerId: stripeId(stripeSub.customer),
    cancelAtPeriodEnd: Boolean(stripeSub.cancel_at_period_end),
    periodStart: period.start,
    periodEnd: period.end,
    trialEnd: null,
    ...NO_PENDING,
  };
  if (stripeSub.status === "active") {
    set.status = "active";
    set.firstPaymentFailureAt = null;
    set.graceUntil = null;
  } else if (
    (stripeSub.status === "past_due" || stripeSub.status === "unpaid") &&
    before.status !== "grace_expired" &&
    before.status !== "read_only"
  ) {
    const firstFailure = before.firstPaymentFailureAt || billingNowUtc();
    set.status = "grace";
    set.firstPaymentFailureAt = firstFailure;
    set.graceUntil = before.graceUntil || (await graceDeadline(firstFailure));
  }

  // Which plan has been paid for?
  const current: PlanChoice = { planCode: before.planCode, cycle: before.cycle === "monthly" ? "monthly" : "yearly" };
  const paid: PlanChoice = paidFor ? { planCode: paidFor.code, cycle: terms.cycle } : current;
  const scheduled: PlanChoice | null = before.scheduledPlanCode
    ? {
        planCode: before.scheduledPlanCode,
        cycle: (before.scheduledCycle || before.cycle) === "monthly" ? "monthly" : "yearly",
      }
    : null;
  const differs = planKey(paid) !== planKey(current);
  const wasChosenHere =
    isNew ||
    !differs ||
    before.planCode === "pending" ||
    stripeSub.metadata?.confirmedPlan === planKey(paid) ||
    (scheduled !== null && planKey(scheduled) === planKey(paid)) ||
    (before.pendingPlanCode === paid.planCode && (before.pendingCycle || before.cycle) === paid.cycle);
  const adopt = isPaid && paidFor !== null && wasChosenHere;
  if (adopt) {
    set.planCode = paid.planCode;
    set.cycle = paid.cycle;
    set.amountMinorFrozen = terms.amountMinor;
    set.pricingModel = "legacy";
    set.customerSegment = paid.planCode.startsWith("ai_") ? "inspection_company" : "operator";
    if (await versionExists(tx, terms.priceVersionId)) set.priceVersionId = terms.priceVersionId;
    if (!paidFor.allowsExtraUsers) set.extraUsers = 0;
    if (isNew || differs) {
      set.scheduledPlanCode = null;
      set.scheduledCycle = null;
    }
  } else if (isPaid && differs) {
    await raiseBillingException(
      {
        organizationId,
        type: "plan_price_mismatch",
        dedupeKey: `plan_price_mismatch:${subscriptionId}:${planKey(current)}:${planKey(paid)}`,
        message: "This customer's plan here is not the plan Stripe charges for. Correct one of them.",
        details: { plan: planKey(current), chargedFor: planKey(paid), amountMinor: terms.amountMinor },
      },
      tx,
    );
  }
  const after = await updateSubscription(tx, organizationId, set);
  const effective: PlanChoice = adopt ? paid : current;

  // Credits: once for each paid period, plus the difference when a bigger plan starts part-way.
  const effectivePlan = await loadPlan(tx, effective.planCode);
  let credited = false;
  const grantPeriod = async (span: { start: Date; end: Date }, invoiceId: string | null) => {
    if (!effectivePlan || (await periodAlreadyGranted(tx, organizationId, subscriptionId, span))) return false;
    await grant(tx, organizationId, includedCredits(effectivePlan, effective.cycle), {
      grantKey: planPeriodGrantKey(subscriptionId, span.start),
      choice: effective,
      periodEnd: span.end,
      invoiceId,
    });
    return true;
  };
  const paidSpan = input.paidInvoice?.status === "paid" ? invoiceServicePeriod(input.paidInvoice) : null;
  if (paidSpan && paidSpan.start.getTime() !== period.start.getTime() && Number(input.paidInvoice.total) > 0) {
    credited = await grantPeriod(paidSpan, input.paidInvoice.id);
  }
  if (isPaid && stripeSub.status === "active") {
    const latestSpan = invoiceServicePeriod(latest);
    const fundedByLatest = latestSpan?.start.getTime() === period.start.getTime();
    if (await grantPeriod(period, fundedByLatest ? latest!.id! : null)) {
      credited = true;
    } else if (adopt && differs && !isNew && effectivePlan) {
      // Mirrors what Stripe charged: the rest of the new period, less the unused part of the old one.
      const previousPlan = await loadPlan(tx, current.planCode);
      const now = includedCredits(effectivePlan, paid.cycle);
      const was = previousPlan ? includedCredits(previousPlan, current.cycle) : { inspection: 0, sms: 0 };
      const left = shareLeft(period);
      const leftBefore = shareLeft({ start: before.periodStart, end: before.periodEnd });
      const extra = (kind: "inspection" | "sms") => Math.max(0, Math.ceil(now[kind] * left - was[kind] * leftBefore));
      await grant(tx, organizationId, { inspection: extra("inspection"), sms: extra("sms") }, {
        grantKey: `plan_upgrade:${subscriptionId}:${Math.floor(period.start.getTime() / 1000)}:${planKey(paid)}`,
        choice: paid,
        periodEnd: period.end,
        invoiceId: latest?.id,
      });
      credited = true;
    }
  }

  if (isNew && adopt) await openMoneyBackWindow(tx, organizationId);
  // A finished schedule would block cancelling and later changes.
  if (adopt && differs && !isNew) await releaseSchedule(stripe, stripeSub);

  const planChanged = adopt && (isNew || differs);
  if (planChanged) {
    await catalog.writeBillingAudit({
      actorType: "system",
      organizationId,
      action: isNew ? "plan.activated" : "plan.changed",
      entityType: "subscription",
      entityId: subscriptionId,
      before: { planCode: before.planCode, cycle: before.cycle, amountMinor: before.amountMinorFrozen },
      after: { ...paid, amountMinor: terms.amountMinor },
    });
  }
  return {
    status: "synced",
    changed: planChanged || credited || before.status !== after.status,
    stripeSubscriptionId: subscriptionId,
  };
}

/** Left over from earlier releases, which marked upgrades as pending while Stripe took the payment. */
const NO_PENDING = {
  pendingPlanCode: null,
  pendingCycle: null,
  pendingAmountMinor: null,
  pendingPriceVersionId: null,
};

async function versionExists(tx: DbTransaction, id: string | null): Promise<boolean> {
  if (!id) return false;
  const [row] = await tx
    .select({ id: billingPriceVersions.id })
    .from(billingPriceVersions)
    .where(eq(billingPriceVersions.id, id))
    .limit(1);
  return Boolean(row);
}

async function openMoneyBackWindow(tx: DbTransaction, organizationId: string) {
  if ((await catalog.getConfigValue("money_back_enabled", "true")) !== "true") return;
  const until = billingNowUtc();
  until.setUTCDate(until.getUTCDate() + Number(await catalog.getConfigValue("money_back_days", "30")));
  await tx
    .insert(billingOrgSettings)
    .values({ organizationId, moneyBackEligibleUntil: until, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: billingOrgSettings.organizationId,
      set: { moneyBackEligibleUntil: until, updatedAt: new Date() },
    });
}

// ---------------------------------------------------------------------------------------------
// Buying
// ---------------------------------------------------------------------------------------------

/**
 * Runs `open` (which creates a checkout) only if this customer has no subscription, after closing any
 * checkout they left open. The lock means two tabs cannot both end up with a payable page.
 */
export async function withOnlyOneCheckout<T>(
  organizationId: string,
  customerId: string,
  open: (stripe: Stripe) => Promise<T>,
): Promise<T> {
  const stripe = await getUncachableStripeClient();
  // A payment whose webhook has not arrived yet still counts.
  for (const sub of (await stripe.subscriptions.list({ customer: customerId, limit: 100 })).data) {
    if (isFixedPlanMetadata(sub.metadata)) {
      await syncPlanSubscription(organizationId, { stripeSubscriptionId: sub.id });
    }
  }
  return withOrgBillingLock(organizationId, async (tx) => {
    const sub = await loadSubscription(tx, organizationId);
    if (hasLiveSubscription(sub)) {
      throw new BillingError(
        409,
        sub!.status === "active" || sub!.status === "trialing"
          ? "You already have an active subscription. Refresh the page, then choose a different plan to change it."
          : "Your current plan has an unpaid invoice. Update your payment method in Manage billing first.",
        "USE_CHANGE_PLAN",
      );
    }
    const openSessions = await stripe.checkout.sessions.list({ customer: customerId, status: "open", limit: 100 });
    for (const session of openSessions.data) {
      if (session.mode !== "subscription" || session.metadata?.billingV2 !== "true") continue;
      try {
        await stripe.checkout.sessions.expire(session.id);
      } catch {
        throw new BillingError(409, "A payment is already in progress. Wait a minute, then refresh the page.");
      }
    }
    return open(stripe);
  });
}

// ---------------------------------------------------------------------------------------------
// Changing plan
// ---------------------------------------------------------------------------------------------

export type PlanChangeResult = {
  mode: "upgrade_confirmed" | "downgrade_scheduled" | "downgrade_canceled";
  effectiveAt?: string;
  subscription: BillingSubscription;
};

/** Paid extra users move to the new plan's billing cycle, or are dropped if it does not allow them. */
async function extraUserItem(sub: BillingSubscription, plan: Plan, cycle: BillingCycle) {
  if (!plan.allowsExtraUsers || !sub.extraUsers) return null;
  const [addon] = await db.select().from(billingAddons).where(eq(billingAddons.code, "addon_user")).limit(1);
  if (!addon) return null;
  const yearly = cycle === "yearly";
  return {
    price: await resolveAddonStripePrice({
      lookupKey:
        (yearly ? addon.stripeLookupKeyYear : addon.stripeLookupKeyMonth) || `addon_user_${yearly ? "year" : "month"}`,
      name: addon.name,
      amountMinor: yearly ? addon.yearlyAmountMinor || 10000 : addon.monthlyAmountMinor || 1000,
      cycle,
    }),
    quantity: sub.extraUsers,
  };
}

/** Books a smaller plan in Stripe for the end of the paid period, and mirrors it locally. */
async function bookDowngrade(
  tx: DbTransaction,
  stripe: Stripe,
  stripeSub: Stripe.Subscription,
  sub: BillingSubscription,
  choice: PlanChoice,
) {
  const target = await getPurchasablePlan(choice);
  const extra = await extraUserItem(sub, target.plan, choice.cycle);
  const { effectiveAt } = await schedulePriceAtRenewal(stripe, stripeSub, {
    priceId: (await stripePriceForPlan(stripe, choice, target)).id,
    cycle: choice.cycle,
    metadata: { organizationId: sub.organizationId, planCode: choice.planCode, cycle: choice.cycle },
    renewalMetadata: planMetadata(sub.organizationId, choice, target.priceVersionId),
    extraItems: extra ? [extra] : [],
  });
  const subscription = await updateSubscription(tx, sub.organizationId, {
    scheduledPlanCode: choice.planCode,
    scheduledCycle: choice.cycle,
  });
  return { effectiveAt, subscription };
}

export async function changePlan(
  input: { organizationId: string; userId: string } & PlanChoice,
): Promise<PlanChangeResult> {
  const { organizationId } = input;
  const choice: PlanChoice = { planCode: input.planCode, cycle: input.cycle };
  if (choice.planCode.startsWith("pm_")) {
    throw new BillingError(400, "Operator billing uses managed units. Change capacity instead of a plan.");
  }
  const target = await getPurchasablePlan(choice);
  const stripe = await getUncachableStripeClient();
  let sync = await syncPlanSubscription(organizationId);

  const result = await withOrgBillingLock(organizationId, async (tx): Promise<PlanChangeResult> => {
    const sub = await loadSubscription(tx, organizationId);
    if (sub?.pricingModel === "managed_unit") {
      throw new BillingError(400, "Operator billing uses managed units. Change capacity instead of a plan.");
    }
    if (!sub || !hasLiveSubscription(sub)) throw new BillingError(400, "No active Stripe subscription");
    if (sub.status !== "active") {
      throw new BillingError(409, "Your current plan has an unpaid invoice. Update your payment method first.");
    }
    const stripeSub = await stripe.subscriptions.retrieve(sub.stripeSubscriptionId!);
    const terms = termsOfPlan(stripeSub);
    const metadata = planMetadata(organizationId, choice, target.priceVersionId);

    if (terms.planCode === choice.planCode && terms.cycle === choice.cycle) {
      if (sub.scheduledPlanCode) return cancelDowngradeInTx(tx, stripe, stripeSub, sub);
      if (sub.planCode === choice.planCode && sub.cycle === choice.cycle) {
        throw new BillingError(400, "You are already on this plan");
      }
      // Already paying for it, so there is nothing to charge.
      await stripe.subscriptions.update(stripeSub.id, {
        metadata: { confirmedPlan: planKey(choice) },
      });
      sync = await syncInTx(tx, stripe, organizationId, {});
      return { mode: "upgrade_confirmed", subscription: (await loadSubscription(tx, organizationId))! };
    }

    const isUpgrade =
      terms.cycle === choice.cycle ? target.amountMinor > terms.amountMinor : choice.cycle === "yearly";
    if (!isUpgrade) {
      const booked = await bookDowngrade(tx, stripe, stripeSub, sub, choice);
      return {
        mode: "downgrade_scheduled",
        effectiveAt: booked.effectiveAt.toISOString(),
        subscription: booked.subscription,
      };
    }

    const price = await stripePriceForPlan(stripe, choice, target);
    const planItem = planItemOf(stripeSub);
    const extra = await extraUserItem(sub, target.plan, choice.cycle);
    const addons = stripeSub.items.data
      .filter((item) => item.id !== planItem.id)
      .map((item, index) =>
        extra && index === 0 ? { id: item.id, ...extra } : { id: item.id, deleted: true as const },
      );
    await releaseSchedule(stripe, stripeSub);
    try {
      // Stripe changes nothing unless the payment succeeds.
      await stripe.subscriptions.update(stripeSub.id, {
        items: [{ id: planItem.id, price: price.id }, ...addons],
        proration_behavior: "always_invoice",
        payment_behavior: "error_if_incomplete",
        ...(await partnerDiscounts(organizationId)),
        metadata,
      });
    } catch (error) {
      if (sub.scheduledPlanCode) {
        try {
          await bookDowngrade(tx, stripe, stripeSub, sub, {
            planCode: sub.scheduledPlanCode,
            cycle: (sub.scheduledCycle || sub.cycle) === "monthly" ? "monthly" : "yearly",
          });
        } catch (bookingError) {
          // The hourly job books it again.
          console.error("[billing] downgrade could not be put back:", bookingError);
        }
      }
      throw error;
    }
    sync = await syncInTx(tx, stripe, organizationId, {});
    return { mode: "upgrade_confirmed", subscription: (await loadSubscription(tx, organizationId))! };
  });

  await afterSync(organizationId, sync);
  await catalog.writeBillingAudit({
    actorType: "user",
    actorId: input.userId,
    organizationId,
    action: `plan.${result.mode}`,
    after: { ...choice, effectiveAt: result.effectiveAt },
  });
  return result;
}

/** Partner own-licence discount (a private coupon, never a public promotion code). */
export async function partnerDiscounts(organizationId: string): Promise<{ discounts?: { coupon: string }[] }> {
  try {
    const { partnerOwnDiscountForOrg } = await import("../partnerProgramme/discountService");
    const discount = await partnerOwnDiscountForOrg(organizationId);
    return discount?.coupon ? { discounts: [{ coupon: discount.coupon }] } : {};
  } catch (error) {
    console.warn("[billing] partner discount skipped:", error);
    return {};
  }
}

async function cancelDowngradeInTx(
  tx: DbTransaction,
  stripe: Stripe,
  stripeSub: Stripe.Subscription,
  sub: BillingSubscription,
): Promise<PlanChangeResult> {
  await releaseSchedule(stripe, stripeSub);
  const subscription = await updateSubscription(tx, sub.organizationId, {
    scheduledPlanCode: null,
    scheduledCycle: null,
  });
  return { mode: "downgrade_canceled", subscription };
}

/** Keeps the current plan instead of the smaller one booked for the end of the period. */
export async function cancelScheduledPlanChange(organizationId: string, userId: string): Promise<PlanChangeResult> {
  const stripe = await getUncachableStripeClient();
  const result = await withOrgBillingLock(organizationId, async (tx) => {
    const sub = await loadSubscription(tx, organizationId);
    if (!sub?.stripeSubscriptionId || sub.pricingModel === "managed_unit" || !sub.scheduledPlanCode) {
      throw new BillingError(409, "There is no scheduled plan change to cancel");
    }
    return cancelDowngradeInTx(tx, stripe, await stripe.subscriptions.retrieve(sub.stripeSubscriptionId), sub);
  });
  await catalog.writeBillingAudit({
    actorType: "user",
    actorId: userId,
    organizationId,
    action: "plan.downgrade_canceled",
  });
  return result;
}

/**
 * Earlier releases only noted a downgrade in our database. Stripe has to know about it, or the
 * customer keeps paying the higher price.
 */
async function bookNotedDowngrade(organizationId: string) {
  const stripe = await getUncachableStripeClient();
  await withOrgBillingLock(organizationId, async (tx) => {
    const sub = await loadSubscription(tx, organizationId);
    if (!sub?.scheduledPlanCode || sub.status !== "active" || !sub.stripeSubscriptionId) return;
    const stripeSub = await stripe.subscriptions.retrieve(sub.stripeSubscriptionId);
    if (stripeSub.schedule || stripeSub.cancel_at_period_end || stripeSub.status !== "active") return;
    await bookDowngrade(tx, stripe, stripeSub, sub, {
      planCode: sub.scheduledPlanCode,
      cycle: (sub.scheduledCycle || sub.cycle) === "monthly" ? "monthly" : "yearly",
    });
  });
}

/** Hourly: catches anything a missed webhook left behind. */
export async function runPlanSubscriptionJobs() {
  const now = billingNowUtc();
  const rows = await db
    .select()
    .from(billingSubscriptions)
    .where(
      and(
        ne(billingSubscriptions.pricingModel, "managed_unit"),
        ne(billingSubscriptions.status, "canceled"),
        isNotNull(billingSubscriptions.stripeSubscriptionId),
      ),
    );
  for (const sub of rows) {
    const needsStripe =
      sub.status !== "active" || sub.pendingPlanCode || sub.scheduledPlanCode || !sub.periodEnd || sub.periodEnd <= now;
    if (!needsStripe) continue;
    try {
      await syncPlanSubscription(sub.organizationId);
      if (sub.scheduledPlanCode) await bookNotedDowngrade(sub.organizationId);
    } catch (error) {
      // One customer's provider error must not stop the rest; the next hourly run retries.
      console.error(`[billing] plan sync failed for ${sub.organizationId}:`, error);
    }
  }
}
