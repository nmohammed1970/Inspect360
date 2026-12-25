import type Stripe from "stripe";
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import {
  billingQuotes,
  billingSubscriptions,
  enterpriseContracts,
  type BillingQuote,
  type BillingSubscription,
} from "@shared/billingCatalogSchema";
import type { BillingCycle } from "@shared/managedUnitPricing";
import { billingNowUtc } from "@shared/billingClock";
import { getUncachableStripeClient } from "../stripeClient";
import { BillingError } from "./billingErrors";
import { raiseBillingException } from "./billingExceptions";
import { syncEntitlementsInTx } from "./entitlementWindows";
import {
  createManagedPrice,
  fromUnix,
  invoiceServicePeriod,
  paymentUrlOf,
  quotePriceKey,
  releaseSchedule,
  schedulePriceAtRenewal,
  stripeId,
  subscriptionItem,
  termsOfPrice,
} from "./managedUnitStripe";
import { withOrgBillingLock, type DbExecutor, type DbTransaction } from "./orgLock";
import * as catalog from "./catalogService";

const LIVE_STATUSES = new Set(["active", "trialing", "past_due", "grace"]);

/** True while the organisation has a running paid subscription, including payment grace. */
export function hasLiveSubscription(
  sub: Pick<BillingSubscription, "status" | "stripeSubscriptionId"> | null,
): boolean {
  return Boolean(sub?.stripeSubscriptionId && LIVE_STATUSES.has(sub.status));
}

export async function loadSubscription(tx: DbExecutor, organizationId: string) {
  const [row] = await tx
    .select()
    .from(billingSubscriptions)
    .where(eq(billingSubscriptions.organizationId, organizationId))
    .limit(1);
  return row ?? null;
}

export async function updateSubscription(
  tx: DbExecutor,
  organizationId: string,
  set: Partial<typeof billingSubscriptions.$inferInsert>,
) {
  const [row] = await tx
    .update(billingSubscriptions)
    .set({ ...set, updatedAt: new Date() })
    .where(eq(billingSubscriptions.organizationId, organizationId))
    .returning();
  return row;
}

export async function loadQuote(tx: DbExecutor, id: string | null | undefined): Promise<BillingQuote | null> {
  if (!id) return null;
  const [row] = await tx.select().from(billingQuotes).where(eq(billingQuotes.id, id)).limit(1);
  return row ?? null;
}

export async function updateQuote(
  tx: DbExecutor,
  id: string,
  set: Partial<typeof billingQuotes.$inferInsert>,
) {
  await tx
    .update(billingQuotes)
    .set({ ...set, updatedAt: new Date() })
    .where(eq(billingQuotes.id, id));
}

/** The change booked for the next renewal, if any. */
export async function loadScheduledQuote(tx: DbExecutor, organizationId: string) {
  const [row] = await tx
    .select()
    .from(billingQuotes)
    .where(and(eq(billingQuotes.organizationId, organizationId), eq(billingQuotes.status, "scheduled")))
    .orderBy(desc(billingQuotes.createdAt))
    .limit(1);
  return row ?? null;
}

export async function graceDeadline(firstFailure: Date): Promise<Date> {
  const days = Number(await catalog.getConfigValue("payment_failure_readonly_days", "7"));
  return new Date(firstFailure.getTime() + Math.max(1, days || 7) * 24 * 60 * 60 * 1000);
}

/**
 * Books a quote for the next renewal in Stripe and mirrors it locally. Only one change can be
 * booked; a new one replaces it.
 */
export async function bookAtRenewal(
  tx: DbTransaction,
  stripe: Stripe,
  stripeSub: Stripe.Subscription,
  sub: BillingSubscription,
  quote: BillingQuote,
) {
  const cycle: BillingCycle = quote.cycle === "yearly" ? "yearly" : "monthly";
  const priceId =
    quote.providerPriceId ||
    (
      await createManagedPrice(
        stripe,
        quote.afterAmountMinor!,
        {
          organizationId: sub.organizationId,
          capacity: quote.afterCapacity!,
          cycle,
          quoteId: quote.id,
          pricingVersionId: quote.pricingVersionId,
          contractId: quote.enterpriseContractId,
        },
        quotePriceKey(quote),
      )
    ).id;
  const { scheduleId, effectiveAt } = await schedulePriceAtRenewal(stripe, stripeSub, {
    priceId,
    cycle,
    quoteId: quote.id,
  });
  await tx
    .update(billingQuotes)
    .set({ status: "superseded", updatedAt: new Date() })
    .where(
      and(
        eq(billingQuotes.organizationId, sub.organizationId),
        eq(billingQuotes.status, "scheduled"),
        ne(billingQuotes.id, quote.id),
      ),
    );
  await updateQuote(tx, quote.id, {
    status: "scheduled",
    providerPriceId: priceId,
    payloadJson: {
      ...(quote.payloadJson || {}),
      stripeScheduleId: scheduleId,
      effectiveAt: effectiveAt.toISOString(),
    },
  });
  await updateSubscription(tx, sub.organizationId, {
    pendingCapacity: quote.afterCapacity !== sub.subscribedCapacity ? quote.afterCapacity : null,
    pendingCapacityAmountMinor: quote.afterAmountMinor,
    scheduledCycle: cycle !== sub.cycle ? cycle : null,
  });
  return effectiveAt;
}

/** Marks an unpaid upgrade as ended and puts back the renewal change it had replaced. */
async function closeUnpaidQuote(
  tx: DbTransaction,
  stripe: Stripe,
  stripeSub: Stripe.Subscription,
  sub: BillingSubscription,
  quote: BillingQuote,
) {
  await updateQuote(tx, quote.id, { status: quote.payloadJson?.canceledByUser ? "canceled" : "failed" });
  await updateSubscription(tx, sub.organizationId, { pendingQuoteId: null });
  if (quote.enterpriseContractId) {
    await tx
      .update(enterpriseContracts)
      .set({ status: "sent", acceptedAt: null, acceptedBy: null, updatedAt: new Date() })
      .where(
        and(eq(enterpriseContracts.id, quote.enterpriseContractId), eq(enterpriseContracts.status, "accepted")),
      );
  }
  const replaced = await loadQuote(tx, quote.payloadJson?.replacedQuoteId);
  if (replaced && !stripeSub.cancel_at_period_end) {
    await bookAtRenewal(tx, stripe, stripeSub, sub, replaced);
  }
}

async function activateContract(tx: DbTransaction, organizationId: string, contractId: string) {
  await tx
    .update(enterpriseContracts)
    .set({ status: "superseded", updatedAt: new Date() })
    .where(
      and(
        eq(enterpriseContracts.organizationId, organizationId),
        eq(enterpriseContracts.status, "active"),
        ne(enterpriseContracts.id, contractId),
      ),
    );
  await tx
    .update(enterpriseContracts)
    .set({ status: "active", activatedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(enterpriseContracts.id, contractId), ne(enterpriseContracts.status, "active")));
}

export type SyncResult = { status: string; changed: boolean; capacity: number | null } | null;

/**
 * Makes the local subscription match Stripe. Checkout, upgrade payment, renewal, webhook retries and
 * the hourly job all come through here, so the outcome is the same whichever arrives first.
 *
 * A new price only takes effect locally once an invoice is paid (or the contract is on approved
 * invoice terms); until then the customer keeps exactly what they already had.
 */
export async function syncManagedSubscription(
  organizationId: string,
  input: { stripeSubscriptionId?: string | null; paidInvoice?: any } = {},
): Promise<SyncResult> {
  const stripe = await getUncachableStripeClient();
  const result = await withOrgBillingLock(organizationId, (tx) => syncInTx(tx, stripe, organizationId, input));
  if (result?.changed || result?.status === "canceled") {
    const { applyPlanModulesToOrg } = await import("./planLimits");
    await applyPlanModulesToOrg(organizationId);
  }
  return result;
}

async function syncInTx(
  tx: DbTransaction,
  stripe: Stripe,
  organizationId: string,
  input: { stripeSubscriptionId?: string | null; paidInvoice?: any },
): Promise<SyncResult> {
  const before = await loadSubscription(tx, organizationId);
  if (!before) return null;
  const subscriptionId = input.stripeSubscriptionId || before.stripeSubscriptionId;
  if (!subscriptionId) return null;

  const stripeSub = await stripe.subscriptions.retrieve(subscriptionId, { expand: ["latest_invoice"] });
  if (stripeSub.metadata?.organizationId && stripeSub.metadata.organizationId !== organizationId) return null;

  if (before.stripeSubscriptionId && before.stripeSubscriptionId !== subscriptionId) {
    if (hasLiveSubscription(before)) {
      if (stripeSub.status !== "canceled" && stripeSub.status !== "incomplete_expired") {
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
      }
      return null;
    }
    if (stripeSub.status === "canceled" || stripeSub.status === "incomplete_expired") return null;
  }

  const isNew = before.stripeSubscriptionId !== subscriptionId;
  const item = subscriptionItem(stripeSub);
  const terms = termsOfPrice(item.price);
  const latest = stripeSub.latest_invoice as Stripe.Invoice | null;
  const paidInvoice = input.paidInvoice?.status === "paid" ? input.paidInvoice : latest?.status === "paid" ? latest : null;
  const onInvoiceTerms = stripeSub.collection_method === "send_invoice" && stripeSub.status === "active";
  // An older paid invoice says nothing about the current price if a newer one is still unpaid.
  const priceIsPaid = onInvoiceTerms || latest?.status === "paid" || latest?.id === paidInvoice?.id;

  if (stripeSub.status === "canceled" || stripeSub.status === "incomplete_expired") {
    await updateSubscription(tx, organizationId, {
      status: "canceled",
      cancelAtPeriodEnd: false,
      pendingCapacity: null,
      pendingCapacityAmountMinor: null,
      scheduledCycle: null,
      pendingQuoteId: null,
    });
    await tx
      .update(billingQuotes)
      .set({ status: "canceled", updatedAt: new Date() })
      .where(
        and(
          eq(billingQuotes.organizationId, organizationId),
          inArray(billingQuotes.status, ["scheduled", "pending_payment"]),
          inArray(billingQuotes.kind, ["change", "enterprise"]),
        ),
      );
    return { status: "canceled", changed: false, capacity: before.subscribedCapacity };
  }
  if (isNew && !priceIsPaid) return { status: "incomplete", changed: false, capacity: null };

  // Prices created before terms were stored on them: the first sync adopts the checkout capacity,
  // later syncs keep what is already recorded.
  const capacity =
    terms.capacity ??
    (isNew ? Number(stripeSub.metadata?.capacity) || before.subscribedCapacity : before.subscribedCapacity);
  const termsChanged =
    priceIsPaid &&
    (isNew ||
      capacity !== before.subscribedCapacity ||
      terms.cycle !== before.cycle ||
      terms.amountMinor !== before.amountMinorFrozen ||
      (terms.pricingVersionId ?? before.managedPricingVersionId) !== before.managedPricingVersionId ||
      (terms.capacity !== null && terms.contractId !== before.enterpriseContractId));

  // Record the old allowance on the open windows before anything changes.
  if (termsChanged && !isNew) await syncEntitlementsInTx(tx, organizationId);

  const periodStart = fromUnix(item.current_period_start);
  const periodEnd = fromUnix(item.current_period_end);
  const covered = onInvoiceTerms ? periodEnd : paidInvoice ? invoiceServicePeriod(paidInvoice)?.end : null;
  const paidThrough = isNew
    ? (covered ?? null)
    : covered && (!before.paidThrough || covered > before.paidThrough)
      ? covered
      : before.paidThrough;

  const set: Partial<typeof billingSubscriptions.$inferInsert> = {
    planCode: "pm_managed_unit",
    pricingModel: "managed_unit",
    customerSegment: "operator",
    stripeSubscriptionId: subscriptionId,
    stripeCustomerId: stripeId(stripeSub.customer),
    cancelAtPeriodEnd: Boolean(stripeSub.cancel_at_period_end),
    periodStart,
    periodEnd,
    paidThrough,
    trialEnd: null,
  };
  if (paidInvoice?.id) set.lastPaidInvoiceId = paidInvoice.id;
  if (stripeSub.status === "past_due" || stripeSub.status === "unpaid") {
    if (before.status !== "grace_expired" && before.status !== "read_only") {
      const firstFailure = before.firstPaymentFailureAt || billingNowUtc();
      set.status = "grace";
      set.firstPaymentFailureAt = firstFailure;
      set.graceUntil = before.graceUntil || (await graceDeadline(firstFailure));
    }
  } else if (stripeSub.status === "active" || stripeSub.status === "trialing") {
    set.status = "active";
    set.firstPaymentFailureAt = null;
    set.graceUntil = null;
  }
  if (termsChanged) {
    Object.assign(set, {
      subscribedCapacity: capacity,
      cycle: terms.cycle,
      amountMinorFrozen: terms.amountMinor,
      managedPricingVersionId: terms.pricingVersionId ?? before.managedPricingVersionId,
      enterpriseContractId: terms.capacity !== null ? terms.contractId : before.enterpriseContractId,
    });
  }
  if (isNew || (termsChanged && terms.cycle !== before.cycle)) {
    set.subscriptionYearStart = periodStart;
    set.creditGrantAnchor = periodStart;
  }

  let after = await updateSubscription(tx, organizationId, set);

  const quote = await loadQuote(tx, terms.quoteId);
  if (quote && priceIsPaid && quote.organizationId === organizationId && quote.status !== "applied") {
    await updateQuote(tx, quote.id, { status: "applied", providerInvoiceId: paidInvoice?.id ?? quote.providerInvoiceId });
    after = await updateSubscription(tx, organizationId, {
      pendingQuoteId: null,
      pendingCapacity: null,
      pendingCapacityAmountMinor: null,
      scheduledCycle: null,
    });
    if (terms.contractId) await activateContract(tx, organizationId, terms.contractId);
    // A finished renewal schedule would block cancelling and later changes.
    if (quote.status === "scheduled") await releaseSchedule(stripe, stripeSub);
    await bookFollowingCycle(tx, stripe, stripeSub, after, quote);
  } else if (!quote && termsChanged && !isNew) {
    // Cycle changes booked by the previous release carry no quote id.
    await tx
      .update(billingQuotes)
      .set({ status: "applied", updatedAt: new Date() })
      .where(and(eq(billingQuotes.organizationId, organizationId), eq(billingQuotes.status, "scheduled")));
    after = await updateSubscription(tx, organizationId, {
      pendingCapacity: null,
      pendingCapacityAmountMinor: null,
      scheduledCycle: null,
    });
    await releaseSchedule(stripe, stripeSub);
  }

  const pending = await loadQuote(tx, after.pendingQuoteId);
  if (
    pending?.status === "pending_payment" &&
    pending.kind !== "subscription" &&
    !stripeSub.pending_update &&
    pending.providerPriceId !== item.price.id
  ) {
    await closeUnpaidQuote(tx, stripe, stripeSub, after, pending);
  }

  await syncEntitlementsInTx(tx, organizationId);

  if (termsChanged) {
    await catalog.writeBillingAudit({
      actorType: "system",
      organizationId,
      action: isNew ? "managed_unit.subscription_activated" : "managed_unit.change_applied",
      entityType: "invoice",
      entityId: paidInvoice?.id,
      before: { capacity: before.subscribedCapacity, cycle: before.cycle, amountMinor: before.amountMinorFrozen },
      after: { capacity, cycle: terms.cycle, amountMinor: terms.amountMinor, quoteId: terms.quoteId },
    });
  }
  return { status: after.status, changed: termsChanged || before.status !== after.status, capacity: capacity ?? null };
}

/** An upgrade can also ask for the other billing cycle, which starts at the next renewal. */
async function bookFollowingCycle(
  tx: DbTransaction,
  stripe: Stripe,
  stripeSub: Stripe.Subscription,
  sub: BillingSubscription,
  applied: BillingQuote,
) {
  const next = applied.payloadJson?.renewal as { cycle: BillingCycle; amountMinor: number } | undefined;
  if (!next || stripeSub.cancel_at_period_end) return;
  const [quote] = await tx
    .insert(billingQuotes)
    .values({
      organizationId: sub.organizationId,
      kind: "change",
      cycle: next.cycle,
      beforeCapacity: sub.subscribedCapacity,
      afterCapacity: sub.subscribedCapacity,
      beforeAmountMinor: sub.amountMinorFrozen,
      afterAmountMinor: next.amountMinor,
      pricingVersionId: applied.pricingVersionId,
      createdBy: applied.createdBy,
      acceptedBy: applied.acceptedBy,
      acceptedAt: applied.acceptedAt,
      status: "review",
      payloadJson: { effect: "renewal", followsQuoteId: applied.id },
    })
    .returning();
  try {
    await bookAtRenewal(tx, stripe, stripeSub, sub, quote);
  } catch (error: any) {
    // The paid upgrade stands; a person needs to finish the cycle switch.
    await updateQuote(tx, quote.id, { status: "failed" });
    await raiseBillingException(
      {
        organizationId: sub.organizationId,
        type: "renewal_change_not_booked",
        dedupeKey: `renewal_change_not_booked:${quote.id}`,
        message: "The upgrade was applied but the billing-cycle change could not be scheduled.",
        details: { error: String(error?.message || error), cycle: next.cycle },
      },
      tx,
    );
  }
}

/** A renewal payment failed: start the grace period. Unpaid upgrades never reach this state. */
export async function recordRenewalFailure(organizationId: string, invoice: any) {
  await withOrgBillingLock(organizationId, async (tx) => {
    const sub = await loadSubscription(tx, organizationId);
    if (!sub || sub.status === "canceled" || sub.status === "grace_expired" || sub.status === "read_only") return;
    const firstFailure = sub.firstPaymentFailureAt || billingNowUtc();
    await updateSubscription(tx, organizationId, {
      status: "grace",
      firstPaymentFailureAt: firstFailure,
      graceUntil: sub.graceUntil || (await graceDeadline(firstFailure)),
    });
  });
  await catalog.writeBillingAudit({
    actorType: "system",
    organizationId,
    action: "invoice.payment_failed",
    entityType: "invoice",
    entityId: invoice.id,
  });
}

/** Cancels the change booked for renewal. */
export async function cancelScheduledChange(organizationId: string, actorId: string) {
  const stripe = await getUncachableStripeClient();
  return withOrgBillingLock(organizationId, async (tx) => {
    const sub = await loadSubscription(tx, organizationId);
    const quote = await loadScheduledQuote(tx, organizationId);
    if (!sub?.stripeSubscriptionId || (!quote && !sub.scheduledCycle && !sub.pendingCapacity)) {
      throw new BillingError(409, "There is no scheduled change to cancel");
    }
    await releaseSchedule(stripe, await stripe.subscriptions.retrieve(sub.stripeSubscriptionId));
    if (quote) await updateQuote(tx, quote.id, { status: "canceled" });
    await updateSubscription(tx, organizationId, {
      pendingCapacity: null,
      pendingCapacityAmountMinor: null,
      scheduledCycle: null,
    });
    await catalog.writeBillingAudit({
      actorType: "user",
      actorId,
      organizationId,
      action: "managed_unit.scheduled_change_canceled",
      entityType: "billing_quote",
      entityId: quote?.id,
    });
    return { status: "canceled" as const };
  });
}

/** Abandons an upgrade that is waiting for payment. The current plan is unaffected. */
export async function cancelPendingPayment(organizationId: string, actorId: string) {
  const stripe = await getUncachableStripeClient();
  const quote = await withOrgBillingLock(organizationId, async (tx) => {
    const sub = await loadSubscription(tx, organizationId);
    const pending = await loadQuote(tx, sub?.pendingQuoteId);
    if (!pending || pending.status !== "pending_payment") {
      throw new BillingError(409, "There is no payment waiting to be cancelled");
    }
    if (pending.providerSessionId && !pending.providerInvoiceId) {
      const session = await stripe.checkout.sessions.retrieve(pending.providerSessionId);
      if (session.status === "complete") {
        throw new BillingError(409, "This payment has already completed. Refresh the page.");
      }
      if (session.status === "open") await stripe.checkout.sessions.expire(session.id);
      await updateQuote(tx, pending.id, { status: "canceled" });
      await updateSubscription(tx, organizationId, { pendingQuoteId: null });
      return null;
    }
    const invoice = pending.providerInvoiceId ? await stripe.invoices.retrieve(pending.providerInvoiceId) : null;
    if (invoice?.status === "paid") {
      throw new BillingError(409, "This payment has already completed. Refresh the page.");
    }
    if (invoice?.status === "open") await stripe.invoices.voidInvoice(invoice.id!);
    await updateQuote(tx, pending.id, { payloadJson: { ...(pending.payloadJson || {}), canceledByUser: true } });
    return pending;
  });
  if (quote) await syncManagedSubscription(organizationId);
  await catalog.writeBillingAudit({
    actorType: "user",
    actorId,
    organizationId,
    action: "managed_unit.pending_payment_canceled",
    entityType: "billing_quote",
    entityId: quote?.id,
  });
  return { status: "canceled" as const };
}

export async function pendingPaymentUrl(quote: BillingQuote): Promise<string | null> {
  const stripe = await getUncachableStripeClient();
  if (quote.providerInvoiceId) return paymentUrlOf(await stripe.invoices.retrieve(quote.providerInvoiceId));
  if (!quote.providerSessionId) return null;
  const session = await stripe.checkout.sessions.retrieve(quote.providerSessionId);
  return session.status === "open" ? session.url : null;
}
