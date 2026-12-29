import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { commissionLedger, partners } from "@shared/partnerProgrammeSchema";
import { billingSubscriptions } from "@shared/billingCatalogSchema";
import { invoiceSubscriptionId } from "../billing/managedUnitStripe";
import { getActivePolicyVersion, isPartnerProgrammeEnabled } from "./config";
import { currentYm, nextCalendarMonthYm, resolveCommissionPayee } from "./payeeResolver";
import { writePartnerAudit } from "./audit";
import {
  allocateAnnualEligibleMinor,
  commissionFromEligibleMinor,
  commissionToTakeBack,
  paidWithoutTaxMinor,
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

/**
 * Takes back commission when the payment it came from is refunded, in proportion to the refund and
 * never more than was earned on that invoice. Payments that earned nothing, such as credit packs,
 * change nothing. It follows the original entry, so it reaches the partner who was credited.
 */
export async function reverseCommissionForRefund(input: {
  customerOrganizationId: string;
  providerInvoiceId: string;
  refundId: string;
  /** Running total for this refund, from 0 to 1. */
  refundedFraction: number;
  /** A lost dispute: the commission it put on hold is freed, so the take-back is not a second loss. */
  releaseHeld?: boolean;
}): Promise<{ posted: number; skipped?: string }> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`commission:${input.providerInvoiceId}`}, 0))`);
    const rows = await tx
      .select()
      .from(commissionLedger)
      .where(
        and(
          eq(commissionLedger.providerInvoiceId, input.providerInvoiceId),
          eq(commissionLedger.customerOrganizationId, input.customerOrganizationId),
        ),
      );
    const earned = rows.filter((r) => r.entryType === "accrual");
    if (!earned.length) return { posted: 0, skipped: "no_commission" };
    if (input.releaseHeld) {
      await tx
        .update(commissionLedger)
        .set({ allocationStatus: "open" })
        .where(
          and(
            inArray(commissionLedger.id, earned.map((r) => r.id)),
            eq(commissionLedger.allocationStatus, "held"),
          ),
        );
    }
    const reversals = rows.filter((r) => r.entryType === "reversal");
    const commissionOf = (list: typeof rows) => list.reduce((sum, r) => sum + r.commissionMinor, 0);
    const eligibleOf = (list: typeof rows) => list.reduce((sum, r) => sum + r.eligibleAmountMinor, 0);

    const earnedMinor = commissionOf(earned);
    const takenBackInTotalMinor = -commissionOf(reversals);
    const takeBack = commissionToTakeBack({
      earnedMinor,
      takenBackForThisRefundMinor: -commissionOf(reversals.filter((r) => r.paymentRef === input.refundId)),
      takenBackInTotalMinor,
      refundedFraction: input.refundedFraction,
    });
    if (takeBack <= 0) return { posted: 0, skipped: "already_reversed" };

    const original = earned[0];
    await tx.insert(commissionLedger).values({
      partnerId: original.partnerId,
      customerOrganizationId: input.customerOrganizationId,
      sourceType: original.sourceType,
      channelDealId: original.channelDealId,
      policyVersionId: original.policyVersionId,
      providerInvoiceId: input.providerInvoiceId,
      paymentRef: input.refundId,
      earningPeriodYm: currentYm(),
      servicePeriodYm: currentYm(),
      currency: original.currency,
      eligibleAmountMinor: -Math.round((eligibleOf(earned) * takeBack) / earnedMinor),
      rateBps: original.rateBps,
      commissionMinor: -takeBack,
      entryType: "reversal",
      sourceEconomicEventKey: `refund:${input.refundId}:inv:${input.providerInvoiceId}:to:${takenBackInTotalMinor + takeBack}`,
      originalEntryId: original.id,
      allocationStatus: "open",
      payoutDueYm: nextCalendarMonthYm(),
    });
    return { posted: 1 };
  });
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

/** The part of a paid invoice that earns commission: without VAT, and never above the plan price. */
export async function estimateEligibleLicenceMinorFromInvoice(invoice: any): Promise<number> {
  const net = paidWithoutTaxMinor(invoice);
  const stripeSubscriptionId = invoiceSubscriptionId(invoice);
  if (net <= 0 || !stripeSubscriptionId) return net;
  const [sub] = await db
    .select({ priceMinor: billingSubscriptions.amountMinorFrozen })
    .from(billingSubscriptions)
    .where(eq(billingSubscriptions.stripeSubscriptionId, stripeSubscriptionId))
    .limit(1);
  return sub?.priceMinor && sub.priceMinor > 0 ? Math.min(net, sub.priceMinor) : net;
}
