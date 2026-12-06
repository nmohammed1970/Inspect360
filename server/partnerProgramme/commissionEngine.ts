import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { commissionLedger, partners } from "@shared/partnerProgrammeSchema";
import { billingSubscriptions } from "@shared/billingCatalogSchema";
import { getActivePolicyVersion, isPartnerProgrammeEnabled } from "./config";
import { currentYm, nextCalendarMonthYm, resolveCommissionPayee } from "./payeeResolver";
import { writePartnerAudit } from "./audit";
import {
  allocateAnnualEligibleMinor,
  commissionFromEligibleMinor,
  payoutDueYmForSchedule,
} from "./commissionMath";

const commissionFromEligible = commissionFromEligibleMinor;

/**
 * Accrue commission from a paid Stripe invoice.
 * eligibleAmountMinor must already be net of VAT/discounts for eligible licence lines only.
 */
export async function accrueCommissionFromCollection(input: {
  customerOrganizationId: string;
  providerInvoiceId: string;
  paymentRef?: string | null;
  lineRef?: string | null;
  planCode?: string | null;
  eligibleAmountMinor: number;
  currency?: string;
  cycle?: "monthly" | "yearly" | null;
  periodStart?: Date | null;
  periodEnd?: Date | null;
}): Promise<{ posted: number; skipped?: string }> {
  if (!(await isPartnerProgrammeEnabled())) return { posted: 0, skipped: "disabled" };
  if (input.eligibleAmountMinor <= 0) return { posted: 0, skipped: "zero_eligible" };

  const policy = await getActivePolicyVersion();
  if (!policy) return { posted: 0, skipped: "no_policy" };

  const eligiblePlans = (policy.eligiblePlanCodesJson || []) as string[];
  if (input.planCode && eligiblePlans.length && !eligiblePlans.includes(input.planCode)) {
    return { posted: 0, skipped: "sku_ineligible" };
  }

  // No commission on partner's own discounted subscription org.
  const [ownPartner] = await db
    .select()
    .from(partners)
    .where(eq(partners.organizationId, input.customerOrganizationId))
    .limit(1);
  if (ownPartner && ownPartner.status === "active") {
    return { posted: 0, skipped: "own_partner_licence" };
  }

  const payee = await resolveCommissionPayee(
    input.customerOrganizationId,
    policy.influencerCommissionBps,
  );
  if (payee.kind === "none") return { posted: 0, skipped: payee.reason };

  const earningYm = currentYm();
  const currency = (input.currency || "GBP").toUpperCase();
  if (currency !== "GBP" && policy.payoutCurrency === "GBP") {
    // Still accrue in source currency; payout later blocked for non-GBP.
  }

  const schedule = payee.kind === "channel" ? payee.payoutSchedule : "monthly_arrears";
  const rateBps = payee.rateBps;

  // Annual: allocate across service months when cycle is yearly.
  if (input.cycle === "yearly" && policy.annualAllocationMode === "monthly_over_term") {
    return accrueAnnualMonthly({
      ...input,
      payee,
      rateBps,
      policyVersionId: policy.id,
      schedule,
      currency,
    });
  }

  const commissionMinor = commissionFromEligible(input.eligibleAmountMinor, rateBps);
  const sourceKey = `inv:${input.providerInvoiceId}:line:${input.lineRef || "licence"}:accrual`;

  try {
    await db.insert(commissionLedger).values({
      partnerId: payee.partnerId,
      customerOrganizationId: input.customerOrganizationId,
      sourceType: payee.kind,
      channelDealId: payee.kind === "channel" ? payee.channelDealId : null,
      policyVersionId: policy.id,
      providerInvoiceId: input.providerInvoiceId,
      paymentRef: input.paymentRef || null,
      lineRef: input.lineRef || null,
      earningPeriodYm: earningYm,
      servicePeriodYm: earningYm,
      currency,
      eligibleAmountMinor: input.eligibleAmountMinor,
      rateBps,
      commissionMinor,
      entryType: "accrual",
      sourceEconomicEventKey: sourceKey,
      payoutDueYm: payoutDueYmForSchedule(earningYm, schedule),
      metadataJson: {
        suppressedInfluencerPartnerId:
          payee.kind === "channel" ? payee.suppressedInfluencerPartnerId : null,
      },
    });
  } catch (e: any) {
    if (String(e?.message || e).includes("uq_commission_source_key") || e?.code === "23505") {
      return { posted: 0, skipped: "duplicate" };
    }
    throw e;
  }

  await writePartnerAudit({
    actorType: "system",
    partnerId: payee.partnerId,
    action: "commission.accrual",
    entityType: "commission_ledger",
    entityId: sourceKey,
    after: { commissionMinor, eligibleAmountMinor: input.eligibleAmountMinor },
  });

  return { posted: 1 };
}

async function accrueAnnualMonthly(input: {
  customerOrganizationId: string;
  providerInvoiceId: string;
  paymentRef?: string | null;
  lineRef?: string | null;
  eligibleAmountMinor: number;
  payee: Extract<Awaited<ReturnType<typeof resolveCommissionPayee>>, { kind: "channel" | "influencer" }>;
  rateBps: number;
  policyVersionId: string;
  schedule: string;
  currency: string;
  periodStart?: Date | null;
  periodEnd?: Date | null;
}): Promise<{ posted: number; skipped?: string }> {
  const months = 12;
  const slices = allocateAnnualEligibleMinor(input.eligibleAmountMinor, months);
  let posted = 0;
  const start = input.periodStart || new Date();

  for (let i = 0; i < months; i++) {
    const eligible = slices[i];
    const serviceDate = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i, 1));
    const serviceYm = `${serviceDate.getUTCFullYear()}-${String(serviceDate.getUTCMonth() + 1).padStart(2, "0")}`;
    const commissionMinor = commissionFromEligible(eligible, input.rateBps);
    const sourceKey = `inv:${input.providerInvoiceId}:line:${input.lineRef || "licence"}:svc:${serviceYm}:accrual`;
    try {
      await db.insert(commissionLedger).values({
        partnerId: input.payee.partnerId,
        customerOrganizationId: input.customerOrganizationId,
        sourceType: input.payee.kind,
        channelDealId: input.payee.kind === "channel" ? input.payee.channelDealId : null,
        policyVersionId: input.policyVersionId,
        providerInvoiceId: input.providerInvoiceId,
        paymentRef: input.paymentRef || null,
        lineRef: input.lineRef || null,
        earningPeriodYm: serviceYm,
        servicePeriodYm: serviceYm,
        currency: input.currency,
        eligibleAmountMinor: eligible,
        rateBps: input.rateBps,
        commissionMinor,
        entryType: "accrual",
        sourceEconomicEventKey: sourceKey,
        payoutDueYm: payoutDueYmForSchedule(serviceYm, input.schedule),
      });
      posted += 1;
    } catch (e: any) {
      if (String(e?.message || e).includes("uq_commission") || e?.code === "23505") continue;
      throw e;
    }
  }
  return { posted };
}

/** Post incremental reversal for a refund/credit (signed negative commission). */
export async function reverseCommissionForRefund(input: {
  customerOrganizationId: string;
  providerInvoiceId: string;
  refundId: string;
  eligibleRefundMinor: number;
  currency?: string;
}): Promise<{ posted: number; skipped?: string }> {
  if (!(await isPartnerProgrammeEnabled())) return { posted: 0, skipped: "disabled" };
  if (input.eligibleRefundMinor <= 0) return { posted: 0, skipped: "zero" };

  const policy = await getActivePolicyVersion();
  if (!policy) return { posted: 0, skipped: "no_policy" };

  const payee = await resolveCommissionPayee(
    input.customerOrganizationId,
    policy.influencerCommissionBps,
  );
  if (payee.kind === "none") return { posted: 0, skipped: payee.reason };

  const commissionMinor = -commissionFromEligible(input.eligibleRefundMinor, payee.rateBps);
  const sourceKey = `refund:${input.refundId}:inv:${input.providerInvoiceId}:reversal`;
  const earningYm = currentYm();

  try {
    await db.insert(commissionLedger).values({
      partnerId: payee.partnerId,
      customerOrganizationId: input.customerOrganizationId,
      sourceType: payee.kind,
      channelDealId: payee.kind === "channel" ? payee.channelDealId : null,
      policyVersionId: policy.id,
      providerInvoiceId: input.providerInvoiceId,
      paymentRef: input.refundId,
      earningPeriodYm: earningYm,
      servicePeriodYm: earningYm,
      currency: (input.currency || "GBP").toUpperCase(),
      eligibleAmountMinor: -input.eligibleRefundMinor,
      rateBps: payee.rateBps,
      commissionMinor,
      entryType: "reversal",
      sourceEconomicEventKey: sourceKey,
      allocationStatus: "open",
      payoutDueYm: nextCalendarMonthYm(),
    });
  } catch (e: any) {
    if (e?.code === "23505") return { posted: 0, skipped: "duplicate" };
    throw e;
  }
  return { posted: 1 };
}

/** Hold open accruals for a disputed invoice. */
export async function holdCommissionForDispute(providerInvoiceId: string): Promise<number> {
  const result = await db
    .update(commissionLedger)
    .set({ allocationStatus: "held" })
    .where(
      and(
        eq(commissionLedger.providerInvoiceId, providerInvoiceId),
        eq(commissionLedger.allocationStatus, "open"),
      ),
    );
  return (result as any)?.rowCount ?? 0;
}

export async function estimateEligibleLicenceMinorFromInvoice(
  invoice: any,
  planCode?: string | null,
): Promise<number> {
  // Prefer amount_paid minus tax; fall back to subtotal.
  const amountPaid = Number(invoice.amount_paid || 0);
  const tax = Number(invoice.tax || 0);
  if (amountPaid <= 0) return 0;
  const net = Math.max(0, amountPaid - tax);
  // If we know plan amount frozen, cap at plan net (excludes top-ups on same invoice).
  if (invoice.subscription) {
    const subId =
      typeof invoice.subscription === "string" ? invoice.subscription : invoice.subscription?.id;
    if (subId) {
      const [sub] = await db
        .select()
        .from(billingSubscriptions)
        .where(eq(billingSubscriptions.stripeSubscriptionId, subId))
        .limit(1);
      if (sub?.amountMinorFrozen && sub.amountMinorFrozen > 0) {
        return Math.min(net, sub.amountMinorFrozen);
      }
      if (!planCode && sub?.planCode) planCode = sub.planCode;
    }
  }
  return net;
}
