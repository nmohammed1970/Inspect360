import type Stripe from "stripe";
import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { billingQuotes, type BillingQuote, type BillingSubscription } from "@shared/billingCatalogSchema";
import {
  parseWholeUnits,
  priceSubscription,
  subscriptionNetMinor,
  type BillingCycle,
  type SubscriptionPrice,
} from "@shared/managedUnitPricing";
import { billingNowUtc } from "@shared/billingClock";
import { getUncachableStripeClient } from "../stripeClient";
import { BillingError } from "./billingErrors";
import { projectAddedCredits } from "./entitlementWindows";
import {
  applyPriceNow,
  createManagedPrice,
  paymentUrlOf,
  previewChangeNow,
  quotePriceKey,
  releaseSchedule,
  stripeId,
} from "./managedUnitStripe";
import {
  bookAtRenewal,
  hasLiveSubscription,
  loadQuote,
  loadScheduledQuote,
  loadSubscription,
  pendingPaymentUrl,
  syncManagedSubscription,
  updateQuote,
  updateSubscription,
} from "./managedUnitSubscription";
import { withOrgBillingLock, type DbTransaction } from "./orgLock";
import { getActivePricing } from "./pricingVersions";
import * as catalog from "./catalogService";

const QUOTE_MINUTES = 30;
/** Stripe requires Checkout sessions to stay open for at least 30 minutes. */
const SESSION_EXTRA_MINUTES = 35;

export type ReviewedQuote = {
  quoteId: string;
  /** checkout: first payment. now: charged and applied today. renewal: applied at the next renewal. */
  effect: "checkout" | "now" | "renewal";
  effectiveAt: string | null;
  expiresAt: string;
  current: { capacity: number; cycle: BillingCycle; amountMinor: number } | null;
  proposed: SubscriptionPrice;
  /** Set when an immediate upgrade is followed by a billing-cycle change at renewal. */
  renewal: { cycle: BillingCycle; amountMinor: number } | null;
  /** taxMinor is null when VAT is worked out by Stripe at checkout. */
  due: { netMinor: number; taxMinor: number | null; totalMinor: number; creditMinor: number };
  addedCredits: { inspection: number; sms: number };
  activeUnits: number;
  shortfall: number;
  replacesScheduledChange: boolean;
};

export function parseCycle(value: unknown): BillingCycle {
  if (value === "monthly" || value === "yearly") return value;
  throw new BillingError(400, "Choose monthly or annual billing", "INVALID_CYCLE");
}

const stale = (message = "Prices or your subscription have changed since this quote. Review it again.") =>
  new BillingError(409, message, "QUOTE_STALE");

/** Public price for a portfolio size. Nothing is stored. */
export async function quoteSubscription(input: { units: unknown; cycle: unknown }) {
  const cycle = parseCycle(input.cycle);
  const version = await getActivePricing();
  if (cycle === "yearly" && !version.configJson.annualEnabled) {
    throw new BillingError(400, "Annual billing is not available", "ANNUAL_DISABLED");
  }
  return { ...priceSubscription(input.units, cycle, version.configJson), pricingVersion: version.label };
}

export function assertSelfServeChangeAllowed(sub: BillingSubscription) {
  if (sub.enterpriseContractId) {
    throw new BillingError(
      409,
      "Your subscription is set by an enterprise contract. Contact your account manager to change it.",
      "ENTERPRISE_CONTRACT",
    );
  }
}

/** A live subscription can only change while it is in good standing. */
export function assertChangeable(sub: BillingSubscription) {
  if (sub.status !== "active") {
    throw new BillingError(409, "Settle the outstanding payment before changing your plan", "PAYMENT_OVERDUE");
  }
  if (sub.cancelAtPeriodEnd) {
    throw new BillingError(409, "Reactivate your subscription before changing it", "CANCELING");
  }
  if (sub.pendingQuoteId) {
    throw new BillingError(409, "Finish or cancel the payment that is waiting first", "PAYMENT_PENDING");
  }
}

function assertCoversActiveUnits(activeUnits: number, capacity: number) {
  if (activeUnits > capacity) {
    throw new BillingError(
      409,
      `You have ${activeUnits} active units. Remove ${activeUnits - capacity} or choose a capacity of at least ${activeUnits}.`,
      "ACTIVE_UNITS_EXCEED_CAPACITY",
      { activeUnits, shortfall: activeUnits - capacity },
    );
  }
}

async function countActiveUnits(organizationId: string): Promise<number> {
  const { syncManagedUnits } = await import("./managedUnitService");
  return (await syncManagedUnits(organizationId)).billableCount;
}

/**
 * Prices a specific change for one organisation and stores it for confirmation. The amount due comes
 * from Stripe, and confirming re-uses the same proration date, so the customer pays what they saw.
 */
export async function reviewChange(input: {
  organizationId: string;
  units: unknown;
  cycle: unknown;
  actorId: string;
}): Promise<ReviewedQuote> {
  const { ensureOperatorOnManagedUnit } = await import("./managedUnitService");
  const sub = await ensureOperatorOnManagedUnit(input.organizationId);
  if (!sub || sub.pricingModel !== "managed_unit") {
    throw new BillingError(400, "This workspace is not on managed-unit pricing", "NOT_MANAGED_UNIT");
  }
  assertSelfServeChangeAllowed(sub);
  const targetCycle = parseCycle(input.cycle);
  const units = parseWholeUnits(input.units);
  const version = await getActivePricing();
  const config = version.configJson;
  const live = hasLiveSubscription(sub);
  if (targetCycle === "yearly" && !config.annualEnabled && !(live && sub.cycle === "yearly")) {
    throw new BillingError(400, "Annual billing is not available", "ANNUAL_DISABLED");
  }
  // Raises ENTERPRISE_REQUIRED above the public list before anything is stored.
  const target = priceSubscription(units, targetCycle, config);
  const activeUnits = await countActiveUnits(input.organizationId);
  const now = billingNowUtc();
  const prorationDate = Math.floor(now.getTime() / 1000);

  let effect: ReviewedQuote["effect"] = "checkout";
  let proposed = target;
  let renewal: ReviewedQuote["renewal"] = null;
  let due: ReviewedQuote["due"] = {
    netMinor: target.netMinor,
    taxMinor: null,
    totalMinor: target.netMinor,
    creditMinor: 0,
  };
  let addedCredits = {
    inspection: targetCycle === "yearly" ? target.annualInspections : target.quarterlyInspections,
    sms: target.monthlySms,
  };
  let providerPreviewId: string | null = null;
  let effectiveAt: Date | null = now;
  const scheduled = await loadScheduledQuote(db, input.organizationId);

  if (live) {
    assertChangeable(sub);
    const capacity = sub.subscribedCapacity || 1;
    const currentCycle: BillingCycle = sub.cycle === "yearly" ? "yearly" : "monthly";
    if (units === capacity && targetCycle === currentCycle) {
      throw new BillingError(400, "This is your current plan", "NO_CHANGE");
    }
    if (units > capacity) {
      effect = "now";
      if (targetCycle !== currentCycle) {
        proposed = priceSubscription(units, currentCycle, config);
        renewal = { cycle: targetCycle, amountMinor: target.netMinor };
      }
      const stripe = await getUncachableStripeClient();
      const stripeSub = await stripe.subscriptions.retrieve(sub.stripeSubscriptionId!);
      const preview = await previewChangeNow(stripe, stripeSub, {
        amountMinor: proposed.netMinor,
        cycle: currentCycle,
        prorationDate,
      });
      providerPreviewId = preview.id;
      due = {
        netMinor: Math.max(0, preview.netMinor),
        taxMinor: Math.max(0, preview.taxMinor),
        totalMinor: preview.amountDueMinor,
        creditMinor: Math.max(0, -preview.totalMinor),
      };
      addedCredits = await db.transaction((tx) => projectAddedCredits(tx, sub, { capacity: units, config }, now));
    } else {
      effect = "renewal";
      effectiveAt = sub.periodEnd;
      due = { netMinor: 0, taxMinor: 0, totalMinor: 0, creditMinor: 0 };
      addedCredits = { inspection: 0, sms: 0 };
    }
  }
  if (effect !== "now") assertCoversActiveUnits(activeUnits, units);

  const expiresAt = new Date(now.getTime() + QUOTE_MINUTES * 60 * 1000);
  const [quote] = await db
    .insert(billingQuotes)
    .values({
      organizationId: input.organizationId,
      kind: live ? "change" : "subscription",
      cycle: proposed.cycle,
      beforeCapacity: live ? sub.subscribedCapacity : null,
      afterCapacity: units,
      beforeAmountMinor: live ? sub.amountMinorFrozen : null,
      afterAmountMinor: proposed.netMinor,
      prorationMinor: due.netMinor,
      taxMinor: due.taxMinor,
      totalMinor: due.totalMinor,
      additionalCredits: addedCredits.inspection,
      providerPreviewId,
      pricingVersionId: version.id,
      expiresAt,
      createdBy: input.actorId,
      status: "review",
      payloadJson: {
        effect,
        proposed,
        renewal: renewal ?? undefined,
        prorationDate,
        addedCredits,
        beforeCycle: live ? sub.cycle : null,
        stripeSubscriptionId: live ? sub.stripeSubscriptionId : null,
      },
    })
    .returning();

  return {
    quoteId: quote.id,
    effect,
    effectiveAt: effectiveAt?.toISOString() ?? null,
    expiresAt: expiresAt.toISOString(),
    current: live
      ? {
          capacity: sub.subscribedCapacity || 1,
          cycle: sub.cycle === "yearly" ? "yearly" : "monthly",
          amountMinor: sub.amountMinorFrozen || 0,
        }
      : null,
    proposed,
    renewal,
    due,
    addedCredits,
    activeUnits,
    shortfall: Math.max(0, activeUnits - units),
    replacesScheduledChange: Boolean(live && scheduled),
  };
}

/** Loads a quote for acceptance, or explains why it can no longer be used. */
async function claimQuote(tx: DbTransaction, organizationId: string, quoteId: string) {
  const [quote] = await tx.select().from(billingQuotes).where(eq(billingQuotes.id, quoteId)).for("update");
  // Same answer for missing and other organisations' quotes.
  if (!quote || quote.organizationId !== organizationId) throw new BillingError(404, "Quote not found");
  return quote;
}

async function assertStillValid(tx: DbTransaction, quote: BillingQuote, sub: BillingSubscription) {
  if (quote.status !== "review") throw stale();
  if (!quote.expiresAt || quote.expiresAt <= billingNowUtc()) throw stale("This quote has expired. Review it again.");
  if (quote.pricingVersionId !== (await getActivePricing(tx)).id) throw stale();
  assertSelfServeChangeAllowed(sub);
}

/** Puts a new price on a live subscription and records it as awaiting payment. */
export async function startImmediateChange(
  tx: DbTransaction,
  stripe: Stripe,
  sub: BillingSubscription,
  quote: BillingQuote,
  actorId: string,
  /** Set only for enterprise contracts on approved invoice terms. */
  invoiceDueDays: number | null = null,
) {
  const stripeSub = await stripe.subscriptions.retrieve(sub.stripeSubscriptionId!);
  const price = await createManagedPrice(
    stripe,
    quote.afterAmountMinor!,
    {
      organizationId: sub.organizationId,
      capacity: quote.afterCapacity!,
      cycle: quote.cycle === "yearly" ? "yearly" : "monthly",
      quoteId: quote.id,
      pricingVersionId: quote.pricingVersionId,
      contractId: quote.enterpriseContractId,
    },
    quotePriceKey(quote),
  );
  const booked = await loadScheduledQuote(tx, sub.organizationId);
  await releaseSchedule(stripe, stripeSub);
  if (booked) await updateQuote(tx, booked.id, { status: "superseded" });
  const updated = await applyPriceNow(stripe, stripeSub, {
    priceId: price.id,
    prorationDate: quote.payloadJson?.prorationDate,
    idempotencyKey: `managed-change-${quote.id}`,
    invoiceDueDays,
  });
  await updateQuote(tx, quote.id, {
    status: "pending_payment",
    providerPriceId: price.id,
    providerInvoiceId: stripeId(updated.latest_invoice),
    acceptedBy: actorId,
    acceptedAt: new Date(),
    // Remembered so that an unpaid upgrade can put the booked change back.
    payloadJson: { ...(quote.payloadJson || {}), replacedQuoteId: booked?.id },
  });
  await updateSubscription(tx, sub.organizationId, {
    pendingQuoteId: quote.id,
    pendingCapacity: null,
    pendingCapacityAmountMinor: null,
    scheduledCycle: null,
  });
  return { paymentUrl: paymentUrlOf(updated.latest_invoice) };
}

export type ConfirmResult = {
  status: "applied" | "pending_payment" | "scheduled" | "failed";
  paymentUrl?: string | null;
  effectiveAt?: string | null;
};

/** Reports where a quote got to after Stripe has been consulted. */
export async function settleQuote(organizationId: string, quoteId: string): Promise<ConfirmResult> {
  await syncManagedSubscription(organizationId);
  const quote = await loadQuote(db, quoteId);
  if (quote?.status === "applied") return { status: "applied" };
  if (quote?.status === "pending_payment") {
    return { status: "pending_payment", paymentUrl: await pendingPaymentUrl(quote) };
  }
  return { status: "failed" };
}

/** Accepts a reviewed change to a live subscription. Safe to repeat. */
export async function confirmChange(input: {
  organizationId: string;
  quoteId: string;
  actorId: string;
}): Promise<ConfirmResult> {
  const activeUnits = await countActiveUnits(input.organizationId);
  const stripe = await getUncachableStripeClient();
  const outcome = await withOrgBillingLock(input.organizationId, async (tx): Promise<ConfirmResult> => {
    const quote = await claimQuote(tx, input.organizationId, input.quoteId);
    if (quote.kind !== "change") throw new BillingError(400, "This quote must be paid through checkout");
    if (quote.status === "applied") return { status: "applied" };
    if (quote.status === "pending_payment") return { status: "pending_payment" };
    if (quote.status === "scheduled") {
      return { status: "scheduled", effectiveAt: quote.payloadJson?.effectiveAt ?? null };
    }
    const sub = await loadSubscription(tx, input.organizationId);
    if (!sub) throw new BillingError(404, "Subscription not found");
    await assertStillValid(tx, quote, sub);
    if (
      sub.stripeSubscriptionId !== quote.payloadJson?.stripeSubscriptionId ||
      sub.subscribedCapacity !== quote.beforeCapacity ||
      sub.amountMinorFrozen !== quote.beforeAmountMinor ||
      sub.cycle !== quote.payloadJson?.beforeCycle
    ) {
      throw stale();
    }
    assertChangeable(sub);

    if (quote.payloadJson?.effect === "renewal") {
      assertCoversActiveUnits(activeUnits, quote.afterCapacity!);
      const effectiveAt = await bookAtRenewal(
        tx,
        stripe,
        await stripe.subscriptions.retrieve(sub.stripeSubscriptionId!),
        sub,
        quote,
      );
      await updateQuote(tx, quote.id, { acceptedBy: input.actorId, acceptedAt: new Date() });
      return { status: "scheduled", effectiveAt: effectiveAt.toISOString() };
    }
    await startImmediateChange(tx, stripe, sub, quote, input.actorId);
    return { status: "pending_payment" };
  });

  const result =
    outcome.status === "pending_payment" ? await settleQuote(input.organizationId, input.quoteId) : outcome;
  await catalog.writeBillingAudit({
    actorType: "user",
    actorId: input.actorId,
    organizationId: input.organizationId,
    action: "managed_unit.change_confirmed",
    entityType: "billing_quote",
    entityId: input.quoteId,
    after: { status: result.status },
  });
  return result;
}

function assertReturnUrl(url: string) {
  if (!/^https?:\/\//i.test(url)) throw new BillingError(400, "A full return address is required");
}

/**
 * Opens Stripe Checkout for an accepted quote. Any earlier unfinished checkout is closed first, so a
 * customer cannot pay for two subscriptions.
 */
export async function openCheckoutForQuote(
  tx: DbTransaction,
  stripe: Stripe,
  input: {
    sub: BillingSubscription;
    quote: BillingQuote;
    email: string;
    actorId: string;
    successUrl: string;
    cancelUrl: string;
    sessionExpiresAt: Date;
  },
) {
  const { sub, quote } = input;
  assertReturnUrl(input.successUrl);
  assertReturnUrl(input.cancelUrl);
  const earlier = await tx
    .select()
    .from(billingQuotes)
    .where(and(eq(billingQuotes.organizationId, sub.organizationId), eq(billingQuotes.status, "pending_payment")));
  for (const old of earlier) {
    if (!["subscription", "enterprise"].includes(old.kind) || !old.providerSessionId) continue;
    const session = await stripe.checkout.sessions.retrieve(old.providerSessionId);
    if (session.status === "complete" && session.payment_status !== "unpaid") {
      throw new BillingError(409, "Your payment has already gone through. Refresh the page.", "ALREADY_PAID");
    }
    if (session.status === "open") await stripe.checkout.sessions.expire(session.id);
    await updateQuote(tx, old.id, { status: "superseded" });
  }

  let customerId = sub.stripeCustomerId;
  if (!customerId) {
    const customer = await stripe.customers.create(
      { email: input.email, metadata: { organizationId: sub.organizationId } },
      { idempotencyKey: `customer-${sub.organizationId}` },
    );
    customerId = customer.id;
  }
  const terms = {
    organizationId: sub.organizationId,
    capacity: quote.afterCapacity!,
    cycle: (quote.cycle === "yearly" ? "yearly" : "monthly") as BillingCycle,
    quoteId: quote.id,
    pricingVersionId: quote.pricingVersionId,
    contractId: quote.enterpriseContractId,
  };
  const price = await createManagedPrice(stripe, quote.afterAmountMinor!, terms, quotePriceKey(quote));
  const metadata = {
    billingV2: "true",
    managedUnit: "true",
    organizationId: sub.organizationId,
    quoteId: quote.id,
    capacity: String(terms.capacity),
    cycle: terms.cycle,
  };
  const { createCheckoutSessionWithOptionalTax } = await import("./subscriptionLifecycle");
  const session = await createCheckoutSessionWithOptionalTax(
    stripe,
    {
      mode: "subscription",
      // Customers are quoted and charged in pounds, wherever they pay from.
      adaptive_pricing: { enabled: false },
      customer: customerId,
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      expires_at: Math.floor(input.sessionExpiresAt.getTime() / 1000),
      line_items: [{ price: price.id, quantity: 1 }],
      metadata,
      subscription_data: { metadata },
    },
    { idempotencyKey: `managed-checkout-${quote.id}` },
  );
  await updateQuote(tx, quote.id, {
    status: "pending_payment",
    providerPriceId: price.id,
    providerSessionId: session.id,
    acceptedBy: input.actorId,
    acceptedAt: new Date(),
  });
  await updateSubscription(tx, sub.organizationId, { stripeCustomerId: customerId, pendingQuoteId: quote.id });
  return { url: session.url, sessionId: session.id };
}

/** First purchase: pay a reviewed quote through Stripe Checkout. */
export async function checkoutQuote(input: {
  organizationId: string;
  quoteId: string;
  email: string;
  actorId: string;
  successUrl: string;
  cancelUrl: string;
}) {
  const activeUnits = await countActiveUnits(input.organizationId);
  const stripe = await getUncachableStripeClient();
  return withOrgBillingLock(input.organizationId, async (tx) => {
    const quote = await claimQuote(tx, input.organizationId, input.quoteId);
    if (quote.kind !== "subscription") throw new BillingError(400, "This quote is for an existing subscription");
    if (quote.status === "pending_payment") {
      const url = await pendingPaymentUrl(quote);
      if (url) return { url, sessionId: quote.providerSessionId! };
      throw stale();
    }
    const sub = await loadSubscription(tx, input.organizationId);
    if (!sub) throw new BillingError(404, "Subscription not found");
    if (hasLiveSubscription(sub)) {
      throw new BillingError(409, "This workspace already has a paid subscription. Change it instead.", "ALREADY_PAID");
    }
    await assertStillValid(tx, quote, sub);
    assertCoversActiveUnits(activeUnits, quote.afterCapacity!);
    return openCheckoutForQuote(tx, stripe, {
      ...input,
      sub,
      quote,
      sessionExpiresAt: new Date(quote.expiresAt!.getTime() + SESSION_EXTRA_MINUTES * 60 * 1000),
    });
  });
}

/** What an unpaid workspace of this size would pay, or null when only a contract can price it. */
export function publicAmountOrNull(
  units: number,
  cycle: BillingCycle,
  config: Parameters<typeof subscriptionNetMinor>[2],
): number | null {
  try {
    return subscriptionNetMinor(units, cycle, config);
  } catch {
    return null;
  }
}
