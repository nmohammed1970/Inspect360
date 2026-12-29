import { eq, sql } from "drizzle-orm";
import { db } from "../db";
import {
  billingSubscriptions,
  billingWebhookEvents,
} from "@shared/billingCatalogSchema";
import { getUncachableStripeClient } from "../stripeClient";
import * as catalog from "./catalogService";
import { applyCheckoutCompletedFromStripe } from "./subscriptionLifecycle";
import { invoiceServicePeriod, invoiceSubscriptionId, stripeId } from "./managedUnitStripe";
import { syncManagedSubscription } from "./managedUnitSubscription";
import { isFixedPlanMetadata, syncPlanSubscription } from "./planSubscription";

/** Every event processBillingV2WebhookEvent acts on. Subscribe the Stripe endpoint to exactly these. */
export const BILLING_WEBHOOK_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.expired",
  "invoice.paid",
  "invoice.payment_failed",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.pending_update_applied",
  "customer.subscription.pending_update_expired",
  "charge.refunded",
  "charge.dispute.created",
  "charge.dispute.closed",
  "credit_note.created",
];

/**
 * Idempotent Stripe webhook processing for self-serve billing (billingV2).
 * Returns { handled: true } when a billingV2 path was processed.
 */
export async function processBillingV2WebhookEvent(event: {
  id: string;
  type: string;
  data: { object: any };
}): Promise<{ handled: boolean; duplicate?: boolean }> {
  if (!event?.id) return { handled: false };

  // Idempotency: skip if already processed successfully
  const [existing] = await db
    .select()
    .from(billingWebhookEvents)
    .where(eq(billingWebhookEvents.stripeEventId, event.id))
    .limit(1);
  if (existing?.processedAt) {
    return { handled: true, duplicate: true };
  }

  // Handlers are repeatable, so two workers racing on one event are safe.
  await db
    .insert(billingWebhookEvents)
    .values({ stripeEventId: event.id, eventType: event.type, payloadJson: event as any, attemptCount: 1 })
    .onConflictDoUpdate({
      target: billingWebhookEvents.stripeEventId,
      set: { attemptCount: sql`${billingWebhookEvents.attemptCount} + 1` },
    });

  try {
    let handled = false;

    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const result = await applyCheckoutCompletedFromStripe(event.data.object);
        handled = Boolean(result.handled);
        break;
      }
      case "invoice.paid": {
        handled = await handleInvoicePaid(event.data.object);
        break;
      }
      case "invoice.payment_failed": {
        handled = await handlePaymentFailed(event.data.object);
        break;
      }
      case "checkout.session.expired": {
        const { closeExpiredCheckout } = await import("./managedUnitService");
        handled = await closeExpiredCheckout(event.data.object);
        break;
      }
      case "customer.subscription.pending_update_applied":
      case "customer.subscription.pending_update_expired":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        handled = await handleSubscriptionChange(event.data.object, event.type);
        break;
      }
      case "charge.refunded": {
        handled = await handleChargeRefunded(event.data.object);
        break;
      }
      case "charge.dispute.created": {
        handled = await handleDisputeCreated(event.data.object);
        break;
      }
      case "charge.dispute.closed": {
        handled = await handleDisputeClosed(event.data.object);
        break;
      }
      case "credit_note.created": {
        // Prefer refund id linkage; credit notes alone do not double-reverse when charge.refunded also fires.
        handled = await handleCreditNoteCreated(event.data.object);
        break;
      }
      default:
        handled = false;
    }

    // Only mark processed when we actually handled billingV2 — leave legacy events free for redelivery/legacy path
    if (handled) {
      await db
        .update(billingWebhookEvents)
        .set({ processedAt: new Date(), error: null })
        .where(eq(billingWebhookEvents.stripeEventId, event.id));
    }

    return { handled };
  } catch (err: any) {
    await db
      .update(billingWebhookEvents)
      .set({
        error: err?.message || String(err),
        lastError: err?.message || String(err),
      })
      .where(eq(billingWebhookEvents.stripeEventId, event.id));
    throw err;
  }
}

/** An operator account that buys an inspection plan still has a managed-unit row until it is paid. */
const isManaged = (sub: { pricingModel: string }, stripeSubscriptionMetadata?: Record<string, string> | null) =>
  sub.pricingModel === "managed_unit" && !isFixedPlanMetadata(stripeSubscriptionMetadata);

async function findSubByStripe(obj: any) {
  const subId = obj.object === "subscription" ? obj.id : invoiceSubscriptionId(obj);
  const customerId =
    typeof obj.customer === "string" ? obj.customer : obj.customer?.id || null;
  const orgId = obj.metadata?.organizationId as string | undefined;

  if (orgId) {
    const [row] = await db
      .select()
      .from(billingSubscriptions)
      .where(eq(billingSubscriptions.organizationId, orgId))
      .limit(1);
    if (row) return row;
  }
  if (subId) {
    const [row] = await db
      .select()
      .from(billingSubscriptions)
      .where(eq(billingSubscriptions.stripeSubscriptionId, subId))
      .limit(1);
    if (row) return row;
  }
  if (customerId) {
    const [row] = await db
      .select()
      .from(billingSubscriptions)
      .where(eq(billingSubscriptions.stripeCustomerId, customerId))
      .limit(1);
    if (row) return row;
  }
  return null;
}

/** Partner commission on a paid subscription invoice. Repeatable, and never blocks billing. */
async function accrueCommission(
  sub: { organizationId: string; planCode: string; cycle: string },
  invoice: any,
  periodStart: Date,
  periodEnd: Date | null,
) {
  try {
    const { tryAccruePartnerCommissionForPaidInvoice } = await import("../partnerProgramme/billingHooks");
    await tryAccruePartnerCommissionForPaidInvoice({
      invoice,
      organizationId: sub.organizationId,
      planCode: sub.planCode,
      cycle: sub.cycle === "monthly" ? "monthly" : "yearly",
      periodStart,
      periodEnd,
    });
  } catch (e) {
    console.warn("[billing] partner commission accrual failed:", e);
  }
}

async function handleInvoicePaid(invoice: any): Promise<boolean> {
  if (invoice?.metadata?.purpose === "credit_pack") {
    const { fulfilTopup } = await import("./creditPacks");
    await fulfilTopup(invoice.metadata.quoteId, {
      invoiceId: invoice.id,
      paymentIntentId: await paymentIntentOfInvoice(invoice.id),
    });
    return true;
  }
  const sub = await findSubByStripe(invoice);
  if (!sub) return false;

  if (isManaged(sub, invoice?.parent?.subscription_details?.metadata)) {
    const stripeSubscriptionId = invoiceSubscriptionId(invoice);
    // One-off invoices do not pay for the subscription period.
    if (!stripeSubscriptionId) return true;
    await syncManagedSubscription(sub.organizationId, { stripeSubscriptionId, paidInvoice: invoice });
    const period = invoiceServicePeriod(invoice);
    const current = await findSubByStripe(invoice);
    await accrueCommission(current ?? sub, invoice, period?.start ?? sub.periodStart ?? new Date(), period?.end ?? sub.periodEnd);
    await catalog.writeBillingAudit({
      actorType: "system",
      organizationId: sub.organizationId,
      action: "invoice.paid",
      entityType: "invoice",
      entityId: invoice.id,
    });
    return true;
  }

  const stripeSubscriptionId = invoiceSubscriptionId(invoice);
  // One-off invoices do not pay for a plan.
  if (!stripeSubscriptionId) return true;
  if (!(await syncPlanSubscription(sub.organizationId, { stripeSubscriptionId, paidInvoice: invoice }))) return false;
  const current = (await findSubByStripe(invoice)) ?? sub;
  const period = invoiceServicePeriod(invoice);
  await accrueCommission(
    current,
    invoice,
    period?.start ?? current.periodStart ?? new Date(),
    period?.end ?? current.periodEnd,
  );
  await catalog.writeBillingAudit({
    actorType: "system",
    organizationId: sub.organizationId,
    action: "invoice.paid",
    entityType: "invoice",
    entityId: invoice.id,
  });
  return true;
}

async function handlePaymentFailed(invoice: any): Promise<boolean> {
  // Credit purchases are settled by the code that charges for them.
  if (invoice?.metadata?.purpose === "credit_pack") return true;
  const sub = await findSubByStripe(invoice);
  if (!sub) return false;

  // Only an unpaid renewal affects service. An unpaid upgrade leaves the current plan running.
  const failedSubscription = invoiceSubscriptionId(invoice);
  if (!failedSubscription || failedSubscription !== sub.stripeSubscriptionId || !invoiceServicePeriod(invoice)) return true;

  // This message can arrive after the customer has paid, so Stripe's current state decides, not the message.
  // If Stripe cannot be reached this throws, nothing changes, and Stripe sends the message again.
  const input = { stripeSubscriptionId: failedSubscription };
  if (isManaged(sub, invoice?.parent?.subscription_details?.metadata)) await syncManagedSubscription(sub.organizationId, input);
  else await syncPlanSubscription(sub.organizationId, input);

  const current = await findSubByStripe(invoice);
  if (current?.firstPaymentFailureAt) {
    await catalog.writeBillingAudit({
      actorType: "system",
      organizationId: sub.organizationId,
      action: "invoice.payment_failed",
      entityType: "invoice",
      entityId: invoice.id,
    });
  }
  return true;
}

async function handleSubscriptionChange(stripeSub: any, eventType: string): Promise<boolean> {
  const sub = await findSubByStripe(stripeSub);
  if (!sub) return false;
  if (isManaged(sub, stripeSub.metadata)) {
    await syncManagedSubscription(sub.organizationId, { stripeSubscriptionId: stripeSub.id });
    return true;
  }
  // Pending updates are only used by managed-unit upgrades.
  if (eventType.startsWith("customer.subscription.pending_update")) return true;
  return Boolean(await syncPlanSubscription(sub.organizationId, { stripeSubscriptionId: stripeSub.id }));
}

async function paymentIntentOfInvoice(invoiceId: string): Promise<string | null> {
  const stripe = await getUncachableStripeClient();
  const payments = await stripe.invoicePayments.list({ invoice: invoiceId, limit: 1 });
  return stripeId(payments.data[0]?.payment?.payment_intent);
}

/** The invoice a payment settled. Charges no longer carry it directly. */
async function invoiceOfPaymentIntent(paymentIntentId: string | null): Promise<string | null> {
  if (!paymentIntentId) return null;
  const stripe = await getUncachableStripeClient();
  const payments = await stripe.invoicePayments.list({
    payment: { type: "payment_intent", payment_intent: paymentIntentId },
    limit: 1,
  });
  return stripeId(payments.data[0]?.invoice);
}

async function reversePayment(input: {
  sub: { organizationId: string };
  refundId: string;
  invoiceId: string | null;
  paymentIntentId: string | null;
  refundedMinor: number;
  paidMinor: number;
  lostDispute?: boolean;
}) {
  const { organizationId } = input.sub;
  const refundedFraction = input.paidMinor > 0 ? input.refundedMinor / input.paidMinor : 1;
  const { reverseCreditsForRefund } = await import("./refunds");
  await reverseCreditsForRefund({
    organizationId,
    refundId: input.refundId,
    invoiceId: input.invoiceId,
    paymentIntentId: input.paymentIntentId,
    refundedFraction,
  });
  if (!input.invoiceId) return;
  try {
    const { reverseCommissionForRefund } = await import("../partnerProgramme/commissionEngine");
    await reverseCommissionForRefund({
      customerOrganizationId: organizationId,
      providerInvoiceId: input.invoiceId,
      refundId: input.refundId,
      refundedFraction,
      releaseHeld: input.lostDispute,
    });
  } catch (e) {
    console.error("[billing] partner refund reverse failed:", e);
    const { raiseBillingException } = await import("./billingExceptions");
    await raiseBillingException({
      organizationId,
      type: "commission_not_reversed",
      dedupeKey: `commission_not_reversed:${input.refundId}:${input.refundedMinor}`,
      message: "A payment was refunded but the partner's commission could not be taken back. Correct it by hand.",
      details: { invoiceId: input.invoiceId, refundId: input.refundId, refundedMinor: input.refundedMinor },
    });
  }
}

async function handleChargeRefunded(charge: any): Promise<boolean> {
  const sub = await findSubByStripe({ customer: charge.customer, metadata: charge.metadata });
  if (!sub) return false;
  const paymentIntentId = stripeId(charge.payment_intent);
  await reversePayment({
    sub,
    refundId: String(charge.id),
    invoiceId: await invoiceOfPaymentIntent(paymentIntentId),
    paymentIntentId,
    refundedMinor: Number(charge.amount_refunded || 0),
    paidMinor: Number(charge.amount || 0),
  });
  return true;
}

async function handleCreditNoteCreated(creditNote: any): Promise<boolean> {
  // Notes that move money also raise charge.refunded, which owns the reversal.
  if (creditNote.refund || creditNote.refunds?.length) return true;
  const sub = await findSubByStripe({ customer: creditNote.customer });
  const invoiceId = stripeId(creditNote.invoice);
  if (!sub || !invoiceId) return false;
  const stripe = await getUncachableStripeClient();
  const invoice = await stripe.invoices.retrieve(invoiceId);
  await reversePayment({
    sub,
    refundId: `cn:${creditNote.id}`,
    invoiceId,
    paymentIntentId: null,
    refundedMinor: Number(creditNote.amount || 0),
    paidMinor: invoice.total,
  });
  return true;
}

async function disputeContext(dispute: any) {
  const stripe = await getUncachableStripeClient();
  const charge = await stripe.charges.retrieve(stripeId(dispute.charge)!);
  const sub = await findSubByStripe({ customer: charge.customer, metadata: charge.metadata });
  const paymentIntentId = stripeId(charge.payment_intent);
  return { charge, sub, paymentIntentId, invoiceId: await invoiceOfPaymentIntent(paymentIntentId) };
}

async function handleDisputeCreated(dispute: any): Promise<boolean> {
  const { charge, sub, invoiceId } = await disputeContext(dispute);
  if (!sub) return false;
  const { raiseBillingException } = await import("./billingExceptions");
  await raiseBillingException({
    organizationId: sub.organizationId,
    type: "payment_disputed",
    dedupeKey: `payment_disputed:${dispute.id}`,
    message: "A customer has disputed a payment. Respond in Stripe before the deadline.",
    details: { disputeId: dispute.id, amountMinor: dispute.amount, invoiceId },
  });
  try {
    const { holdCommissionForDispute } = await import("../partnerProgramme/commissionEngine");
    await holdCommissionForDispute(invoiceId || charge.id);
  } catch (e) {
    console.warn("[billing] partner dispute hold skipped:", e);
  }
  return true;
}

async function handleDisputeClosed(dispute: any): Promise<boolean> {
  if (String(dispute.status) !== "lost") return true;
  const { charge, sub, paymentIntentId, invoiceId } = await disputeContext(dispute);
  if (!sub) return false;
  await reversePayment({
    sub,
    refundId: `dispute:${dispute.id}`,
    invoiceId,
    paymentIntentId,
    refundedMinor: Number(dispute.amount || 0),
    paidMinor: charge.amount,
    lostDispute: true,
  });
  return true;
}

/** Apply 7-day failure → read_only for past_due subscriptions. */
export async function applyPaymentFailureReadOnly(): Promise<number> {
  const days = Number(await catalog.getConfigValue("payment_failure_readonly_days", "7"));
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  const rows = await db.select().from(billingSubscriptions);
  let n = 0;
  for (const row of rows) {
    if (row.status !== "past_due" && row.status !== "grace") continue;
    if (!row.firstPaymentFailureAt && !row.graceUntil) continue;
    const graceExpired = row.graceUntil
      ? new Date(row.graceUntil).getTime() <= Date.now()
      : new Date(row.firstPaymentFailureAt as Date).getTime() <= cutoff.getTime();
    if (!graceExpired) continue;
    await db
      .update(billingSubscriptions)
      .set({ status: "grace_expired", updatedAt: new Date() })
      .where(eq(billingSubscriptions.organizationId, row.organizationId));
    try {
      const { stripPlanCompanyModules } = await import("./planLimits");
      await stripPlanCompanyModules(row.organizationId);
    } catch (e) {
      console.warn("[billing] strip modules on read_only failed:", e);
    }
    n++;
  }
  return n;
}
