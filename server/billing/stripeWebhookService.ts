import { eq } from "drizzle-orm";
import { db } from "../db";
import {
  billingSubscriptions,
  billingWebhookEvents,
} from "@shared/billingCatalogSchema";
import { getUncachableStripeClient } from "../stripeClient";
import * as catalog from "./catalogService";
import { applyCheckoutCompletedFromStripe } from "./subscriptionLifecycle";
import {
  expireTrialCredits,
  grantPlanIncludedCredits,
  planPeriodGrantKey,
} from "./creditRules";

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

  if (!existing) {
    try {
      await db.insert(billingWebhookEvents).values({
        stripeEventId: event.id,
        eventType: event.type,
        payloadJson: event as any,
        attemptCount: 1,
      });
    } catch {
      // Unique race — another worker inserted; re-check
      const [race] = await db
        .select()
        .from(billingWebhookEvents)
        .where(eq(billingWebhookEvents.stripeEventId, event.id))
        .limit(1);
      if (race?.processedAt) return { handled: true, duplicate: true };
    }
  }

  try {
    let handled = false;

    switch (event.type) {
      case "checkout.session.completed": {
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
        attemptCount: (existing?.attemptCount || 1) + 1,
      })
      .where(eq(billingWebhookEvents.stripeEventId, event.id));
    throw err;
  }
}

async function findSubByStripe(obj: any) {
  const subId =
    typeof obj.subscription === "string"
      ? obj.subscription
      : obj.subscription?.id || (obj.object === "subscription" ? obj.id : null);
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

async function handleInvoicePaid(invoice: any): Promise<boolean> {
  if (invoice?.metadata?.billingV2 !== "true" && !invoice?.subscription) {
    // Still try to match known billing_subscriptions
  }
  const sub = await findSubByStripe(invoice);
  if (!sub) return false;

  const periodStart = invoice.lines?.data?.[0]?.period?.start
    ? new Date(invoice.lines.data[0].period.start * 1000)
    : new Date();
  const periodEnd = invoice.lines?.data?.[0]?.period?.end
    ? new Date(invoice.lines.data[0].period.end * 1000)
    : null;

  await db
    .update(billingSubscriptions)
    .set({
      status: "active",
      firstPaymentFailureAt: null,
      graceUntil: null,
      periodStart,
      periodEnd: periodEnd || sub.periodEnd,
      updatedAt: new Date(),
    })
    .where(eq(billingSubscriptions.organizationId, sub.organizationId));

  try {
    const { enforceAiPlanCompanyModuleLocks } = await import("./companyModulePlanLocks");
    await enforceAiPlanCompanyModuleLocks(sub.organizationId);
  } catch (lockErr) {
    console.error("[Stripe Webhook] AI plan company-module lock failed:", lockErr);
  }

  const amountPaid = Number(invoice.amount_paid || 0);
  const reason = String(invoice.billing_reason || "");

  // Confirm pending upgrade only after the proration / update invoice is paid.
  if (sub.pendingPlanCode && (reason === "subscription_update" || amountPaid > 0)) {
    try {
      const { finalizePendingUpgrade } = await import("./planLimits");
      await finalizePendingUpgrade(sub.organizationId);
      // Re-load after finalize so credit grant uses the new plan
      const refreshed = await findSubByStripe(invoice);
      if (refreshed) Object.assign(sub, refreshed);
    } catch (e) {
      console.error("[billing] finalizePendingUpgrade failed:", e);
    }
  }

  // Paid invoices only (skip £0 settlement invoices). Grant plan credits; expire any leftover purchase-trial bonus batches.
  const shouldGrantPlanCredits =
    sub.planCode !== "pending" &&
    amountPaid > 0 &&
    (reason === "subscription_cycle" ||
      reason === "subscription_create" ||
      reason === "subscription_update" ||
      !reason);

  if (sub.pricingModel === "managed_unit") {
    try {
      const { applyScheduledManagedUnitCycleAfterPaidInvoice } = await import("./managedUnitCycleChange");
      const cycleResult = await applyScheduledManagedUnitCycleAfterPaidInvoice({
        organizationId: sub.organizationId,
        invoiceId: String(invoice.id),
        billingReason: reason,
        amountPaid,
      });
      if (cycleResult.applied || cycleResult.alreadyApplied) {
        const refreshed = await findSubByStripe(invoice);
        if (refreshed) Object.assign(sub, refreshed);
      }
    } catch (e) {
      console.error("[billing] scheduled cycle change apply failed:", e);
    }
  }

  if (sub.pricingModel === "managed_unit" && amountPaid > 0) {
    try {
      const { grantManagedUnitCreditsAfterPaidInvoice, applyPaidCapacity } = await import(
        "./managedUnitService"
      );
      if (sub.pendingCapacity && sub.pendingCapacity > (sub.subscribedCapacity || 0)) {
        let extra = 0;
        try {
          const { previewCapacityChange } = await import("./managedUnitService");
          const preview = await previewCapacityChange({
            organizationId: sub.organizationId,
            nextCapacity: sub.pendingCapacity,
          });
          extra = preview.additionalCredits || 0;
        } catch {
          extra = 0;
        }
        await applyPaidCapacity(
          sub.organizationId,
          sub.pendingCapacity,
          extra,
          `invoice-${invoice.id}`,
        );
      }
      await grantManagedUnitCreditsAfterPaidInvoice({
        organizationId: sub.organizationId,
        cycle: sub.cycle === "yearly" ? "yearly" : "monthly",
        capacity: sub.pendingCapacity || sub.subscribedCapacity || 1,
        invoiceId: String(invoice.id),
        periodStart,
        periodEnd,
      });
    } catch (e) {
      console.error("[billing] managed-unit credit grant failed:", e);
    }
  } else if (shouldGrantPlanCredits) {
    const stripeSubId =
      typeof invoice.subscription === "string"
        ? invoice.subscription
        : invoice.subscription?.id || sub.stripeSubscriptionId || sub.organizationId;
    const planCycle = (sub.cycle === "monthly" ? "monthly" : "yearly") as "monthly" | "yearly";
    const expiresAt =
      planCycle === "yearly"
        ? periodEnd
        : (() => {
            const d = new Date();
            d.setMonth(d.getMonth() + 3);
            return d;
          })();
    await expireTrialCredits(sub.organizationId);
    await grantPlanIncludedCredits({
      organizationId: sub.organizationId,
      planCode: sub.planCode,
      cycle: planCycle,
      expiresAt: expiresAt || null,
      grantKey: planPeriodGrantKey(stripeSubId, periodStart),
    });
  }

  // Partner commission is independent of local planCode (which can still be "pending"
  // when invoice.paid races ahead of checkout.session.completed). Idempotent.
  try {
    const { tryAccruePartnerCommissionForPaidInvoice } = await import(
      "../partnerProgramme/billingHooks"
    );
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

  try {
    const { applyPlanModulesToOrg } = await import("./planLimits");
    await applyPlanModulesToOrg(sub.organizationId);
  } catch (e) {
    console.warn("[billing] applyPlanModules on invoice.paid failed:", e);
  }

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
  const sub = await findSubByStripe(invoice);
  if (!sub) return false;

  const reason = String(invoice.billing_reason || "");
  const wasPendingUpgrade = Boolean(sub.pendingPlanCode);
  // Upgrade proration failed → roll Stripe + clear pending; keep the old local plan.
  // Do not treat this as subscription past_due / read_only — the base plan is still paid.
  const onlyUpgradeProrationFailed =
    wasPendingUpgrade && (reason === "subscription_update" || reason === "");

  if (wasPendingUpgrade) {
    try {
      const { revertPendingUpgrade } = await import("./planLimits");
      await revertPendingUpgrade(sub.organizationId);
    } catch (e) {
      console.error("[billing] revertPendingUpgrade failed:", e);
    }
  }

  if (onlyUpgradeProrationFailed) {
    await db
      .update(billingSubscriptions)
      .set({
        status: "active",
        updatedAt: new Date(),
      })
      .where(eq(billingSubscriptions.organizationId, sub.organizationId));
    await catalog.writeBillingAudit({
      actorType: "system",
      organizationId: sub.organizationId,
      action: "invoice.payment_failed_upgrade_reverted",
      entityType: "invoice",
      entityId: invoice.id,
    });
    return true;
  }

  const firstFail = sub.firstPaymentFailureAt || new Date();
  const graceDays = Number(await catalog.getConfigValue("payment_failure_readonly_days", "7"));
  const graceUntil = new Date(firstFail.getTime() + Math.max(1, graceDays) * 24 * 60 * 60 * 1000);
  await db
    .update(billingSubscriptions)
    .set({
      status: "grace",
      firstPaymentFailureAt: firstFail,
      graceUntil,
      updatedAt: new Date(),
    })
    .where(eq(billingSubscriptions.organizationId, sub.organizationId));
  return true;
}

async function handleSubscriptionChange(stripeSub: any, eventType: string): Promise<boolean> {
  const sub = await findSubByStripe(stripeSub);
  if (!sub) return false;

  if (eventType === "customer.subscription.deleted") {
    await db
      .update(billingSubscriptions)
      .set({
        status: "canceled",
        cancelAtPeriodEnd: false,
        updatedAt: new Date(),
      })
      .where(eq(billingSubscriptions.organizationId, sub.organizationId));
    try {
      const { stripPlanCompanyModules } = await import("./planLimits");
      await stripPlanCompanyModules(sub.organizationId);
    } catch (e) {
      console.warn("[billing] strip modules on cancel failed:", e);
    }
    return true;
  }

  // End legacy Stripe purchase trials immediately — app no longer grants subscribe trials.
  if (eventType === "customer.subscription.updated" && stripeSub.status === "trialing" && stripeSub.id) {
    try {
      const stripe = await getUncachableStripeClient();
      await stripe.subscriptions.update(String(stripeSub.id), { trial_end: "now" });
      // Follow-up subscription.updated (active) will persist status and grant credits.
      return true;
    } catch (e) {
      console.error("[billing] failed to end Stripe purchase trial:", e);
    }
  }

  const statusMap: Record<string, string> = {
    trialing: "active", // never persist purchase trials locally
    active: "active",
    past_due: "past_due",
    canceled: "canceled",
    unpaid: "past_due",
    incomplete: "incomplete",
    incomplete_expired: "canceled",
  };
  let mapped = statusMap[stripeSub.status] || sub.status;
  // While an upgrade proration is outstanding, do not let Stripe's transient
  // incomplete/past_due status flip the org into payment-failure / read_only.
  // invoice.payment_failed (revert) or invoice.paid (finalize) owns that path.
  if (
    sub.pendingPlanCode &&
    (mapped === "past_due" || mapped === "incomplete" || mapped === "unpaid")
  ) {
    mapped = "active";
  }
  const periodStart = stripeSub.current_period_start
    ? new Date(stripeSub.current_period_start * 1000)
    : sub.periodStart;
  const periodEnd = stripeSub.current_period_end
    ? new Date(stripeSub.current_period_end * 1000)
    : sub.periodEnd;
  await db
    .update(billingSubscriptions)
    .set({
      status: mapped,
      cancelAtPeriodEnd: Boolean(stripeSub.cancel_at_period_end),
      periodStart,
      periodEnd,
      trialEnd: null,
      updatedAt: new Date(),
    })
    .where(eq(billingSubscriptions.organizationId, sub.organizationId));

  if (
    mapped === "canceled" ||
    mapped === "read_only" ||
    mapped === "incomplete_expired" ||
    mapped === "unpaid"
  ) {
    try {
      const { stripPlanCompanyModules } = await import("./planLimits");
      await stripPlanCompanyModules(sub.organizationId);
    } catch (e) {
      console.warn("[billing] strip modules on status change failed:", e);
    }
  }

  // When becoming active (including ending a legacy purchase trial), grant plan credits.
  // Idempotent with invoice.paid via the same planPeriodGrantKey.
  if (
    mapped === "active" &&
    sub.status !== "active" &&
    sub.planCode &&
    sub.planCode !== "pending" &&
    stripeSub.id
  ) {
    await expireTrialCredits(sub.organizationId);
    const start = periodStart || new Date();
    const expiresAt =
      sub.cycle === "yearly"
        ? periodEnd
        : (() => {
            const d = new Date();
            d.setMonth(d.getMonth() + 3);
            return d;
          })();
    await grantPlanIncludedCredits({
      organizationId: sub.organizationId,
      planCode: sub.planCode,
      cycle: (sub.cycle === "monthly" ? "monthly" : "yearly") as "monthly" | "yearly",
      expiresAt: expiresAt || null,
      grantKey: planPeriodGrantKey(String(stripeSub.id), start),
    });
  }
  return true;
}

async function handleChargeRefunded(charge: any): Promise<boolean> {
  const invoiceId =
    typeof charge.invoice === "string" ? charge.invoice : charge.invoice?.id || null;
  const customerId =
    typeof charge.customer === "string" ? charge.customer : charge.customer?.id || null;
  if (!invoiceId && !customerId) return false;
  const sub = await findSubByStripe({
    invoice: invoiceId,
    customer: customerId,
    metadata: charge.metadata || {},
  });
  if (!sub) return false;
  try {
    const { reverseCommissionForRefund } = await import("../partnerProgramme/commissionEngine");
    const amountRefunded = Number(charge.amount_refunded || 0);
    const taxPortion = 0; // net approximation; commission engine uses eligible net
    await reverseCommissionForRefund({
      customerOrganizationId: sub.organizationId,
      providerInvoiceId: String(invoiceId || charge.id),
      refundId: String(charge.id),
      eligibleRefundMinor: Math.max(0, amountRefunded - taxPortion),
      currency: String(charge.currency || "GBP").toUpperCase(),
    });
  } catch (e) {
    console.warn("[billing] partner refund reverse skipped:", e);
  }
  return true;
}

async function handleCreditNoteCreated(creditNote: any): Promise<boolean> {
  // If a refund already exists on the credit note, charge.refunded owns the reversal.
  if (creditNote.refund) return true;
  const invoiceId =
    typeof creditNote.invoice === "string" ? creditNote.invoice : creditNote.invoice?.id;
  if (!invoiceId) return false;
  const sub = await findSubByStripe({ invoice: invoiceId, metadata: {} });
  if (!sub) return false;
  try {
    const { reverseCommissionForRefund } = await import("../partnerProgramme/commissionEngine");
    await reverseCommissionForRefund({
      customerOrganizationId: sub.organizationId,
      providerInvoiceId: String(invoiceId),
      refundId: `cn:${creditNote.id}`,
      eligibleRefundMinor: Number(creditNote.amount || 0),
      currency: String(creditNote.currency || "GBP").toUpperCase(),
    });
  } catch (e) {
    console.warn("[billing] partner credit-note reverse skipped:", e);
  }
  return true;
}

async function handleDisputeCreated(dispute: any): Promise<boolean> {
  const charge = dispute.charge;
  const invoiceId = dispute.invoice || null;
  try {
    const { holdCommissionForDispute } = await import("../partnerProgramme/commissionEngine");
    if (invoiceId) await holdCommissionForDispute(String(invoiceId));
    else if (charge) await holdCommissionForDispute(String(charge));
  } catch (e) {
    console.warn("[billing] partner dispute hold skipped:", e);
  }
  return true;
}

async function handleDisputeClosed(dispute: any): Promise<boolean> {
  // Lost disputes typically also emit refunds; won disputes leave accruals.
  if (String(dispute.status) === "lost") {
    return handleChargeRefunded({
      id: `dispute:${dispute.id}`,
      invoice: dispute.invoice,
      customer: dispute.customer,
      amount_refunded: Number(dispute.amount || 0),
      currency: dispute.currency,
      metadata: {},
    });
  }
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
