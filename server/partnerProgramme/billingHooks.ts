import { eq } from "drizzle-orm";
import { db } from "../db";
import { billingSubscriptions } from "@shared/billingCatalogSchema";
import {
  accrueCommissionFromCollection,
  estimateEligibleLicenceMinorFromInvoice,
} from "./commissionEngine";

/**
 * Accrue Partner Programme commission for a paid Stripe subscription invoice.
 * Idempotent via commission_ledger sourceEconomicEventKey.
 * Safe to call from invoice.paid and again from checkout.session.completed.
 */
export async function tryAccruePartnerCommissionForPaidInvoice(input: {
  invoice: any;
  organizationId: string;
  planCode?: string | null;
  cycle?: "monthly" | "yearly" | null;
  periodStart?: Date | null;
  periodEnd?: Date | null;
}): Promise<{ posted: number; skipped?: string }> {
  const invoice = input.invoice;
  if (!invoice?.id) return { posted: 0, skipped: "no_invoice" };

  const amountPaid = Number(invoice.amount_paid || 0);
  if (amountPaid <= 0) return { posted: 0, skipped: "zero_paid" };

  const reason = String(invoice.billing_reason || "");
  const okReason =
    !reason ||
    reason === "subscription_cycle" ||
    reason === "subscription_create" ||
    reason === "subscription_update";
  if (!okReason) return { posted: 0, skipped: `reason:${reason}` };

  let planCode = String(input.planCode || "").trim();
  let cycle: "monthly" | "yearly" =
    input.cycle === "monthly" ? "monthly" : input.cycle === "yearly" ? "yearly" : "yearly";

  if (!planCode || planCode === "pending") {
    const resolved = await resolvePlanCodeFromStripeInvoice(invoice);
    if (resolved.planCode) planCode = resolved.planCode;
    if (resolved.cycle) cycle = resolved.cycle;
  }

  if (!planCode || planCode === "pending") {
    console.warn("[billing] partner commission deferred — planCode still pending", {
      organizationId: input.organizationId,
      invoiceId: invoice.id,
    });
    return { posted: 0, skipped: "plan_pending" };
  }

  // Persist resolved plan onto local row when still pending (helps later renewals).
  try {
    const [local] = await db
      .select()
      .from(billingSubscriptions)
      .where(eq(billingSubscriptions.organizationId, input.organizationId))
      .limit(1);
    if (local && (!local.planCode || local.planCode === "pending")) {
      await db
        .update(billingSubscriptions)
        .set({
          planCode,
          cycle,
          updatedAt: new Date(),
        })
        .where(eq(billingSubscriptions.organizationId, input.organizationId));
    }
  } catch (e) {
    console.warn("[billing] could not persist resolved planCode before commission:", e);
  }

  const periodStart =
    input.periodStart ||
    (invoice.lines?.data?.[0]?.period?.start
      ? new Date(invoice.lines.data[0].period.start * 1000)
      : new Date());
  const periodEnd =
    input.periodEnd ||
    (invoice.lines?.data?.[0]?.period?.end
      ? new Date(invoice.lines.data[0].period.end * 1000)
      : null);

  const eligible = await estimateEligibleLicenceMinorFromInvoice(invoice, planCode);
  const result = await accrueCommissionFromCollection({
    customerOrganizationId: input.organizationId,
    providerInvoiceId: String(invoice.id),
    paymentRef: invoice.payment_intent ? String(invoice.payment_intent) : String(invoice.id),
    planCode,
    eligibleAmountMinor: eligible,
    currency: String(invoice.currency || "GBP").toUpperCase(),
    cycle,
    periodStart,
    periodEnd,
  });

  if (result.posted > 0) {
    console.info("[billing] partner commission accrued", {
      organizationId: input.organizationId,
      invoiceId: invoice.id,
      planCode,
      eligibleAmountMinor: eligible,
      posted: result.posted,
    });
  } else {
    console.info("[billing] partner commission skipped", {
      organizationId: input.organizationId,
      invoiceId: invoice.id,
      planCode,
      eligibleAmountMinor: eligible,
      skipped: result.skipped,
    });
  }

  return result;
}

async function resolvePlanCodeFromStripeInvoice(
  invoice: any,
): Promise<{ planCode: string | null; cycle: "monthly" | "yearly" | null }> {
  const fromMeta = (meta: any) => {
    const planCode = String(meta?.planCode || "").trim() || null;
    const cycleRaw = String(meta?.cycle || "").trim();
    const cycle =
      cycleRaw === "monthly" ? "monthly" : cycleRaw === "yearly" ? "yearly" : null;
    return { planCode, cycle };
  };

  const lineMeta = invoice.lines?.data?.[0]?.metadata;
  const lineHit = fromMeta(lineMeta);
  if (lineHit.planCode) return lineHit;

  const invMeta = fromMeta(invoice.metadata);
  if (invMeta.planCode) return invMeta;

  const subId =
    typeof invoice.subscription === "string"
      ? invoice.subscription
      : invoice.subscription?.id || null;
  if (!subId) return { planCode: null, cycle: null };

  try {
    const { getUncachableStripeClient } = await import("../stripeClient");
    const stripe = await getUncachableStripeClient();
    const stripeSub: any = await stripe.subscriptions.retrieve(subId);
    return fromMeta(stripeSub?.metadata);
  } catch (e) {
    console.warn("[billing] resolve planCode from Stripe subscription failed:", e);
    return { planCode: null, cycle: null };
  }
}
