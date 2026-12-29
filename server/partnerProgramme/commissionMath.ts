/** Pure commission helpers (unit-tested; used by commissionEngine). */

export function nextCalendarMonthYm(from = new Date()): string {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function currentYm(from = new Date()): string {
  return `${from.getUTCFullYear()}-${String(from.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function commissionFromEligibleMinor(eligibleMinor: number, rateBps: number): number {
  return Math.round((eligibleMinor * rateBps) / 10000);
}

/** What a customer really paid on a Stripe invoice, without VAT. */
export function paidWithoutTaxMinor(invoice: any): number {
  const paid = Number(invoice?.amount_paid || 0);
  if (paid <= 0) return 0;
  // Stripe replaced the single `tax` figure with a list. Older events still carry the former.
  const tax = Array.isArray(invoice.total_taxes)
    ? invoice.total_taxes.reduce((sum: number, t: any) => sum + Number(t?.amount || 0), 0)
    : Number(invoice.tax || 0);
  const total = Number(invoice.total || paid);
  if (tax <= 0 || total <= 0) return paid;
  // Account credit can cover part of an invoice, so take the VAT share of what was paid.
  return Math.max(0, Math.round((paid * (total - tax)) / total));
}

/**
 * How much of an invoice's commission to take back for one refund. `refundedFraction` is the running
 * total for that refund, so a repeated event adds nothing and a second partial refund adds its part.
 */
export function commissionToTakeBack(input: {
  earnedMinor: number;
  takenBackForThisRefundMinor: number;
  takenBackInTotalMinor: number;
  refundedFraction: number;
}): number {
  const fraction = Math.min(1, Math.max(0, input.refundedFraction));
  const due = Math.round(input.earnedMinor * fraction) - input.takenBackForThisRefundMinor;
  return Math.max(0, Math.min(due, input.earnedMinor - input.takenBackInTotalMinor));
}

/** Monthly arrears → following calendar month YYYY-MM. */
export function payoutDueYmForSchedule(earningYm: string, schedule: string): string {
  const [y, m] = earningYm.split("-").map(Number);
  if (schedule === "quarterly") {
    const quarterEndMonth = Math.ceil(m / 3) * 3;
    const due = new Date(Date.UTC(y, quarterEndMonth, 1));
    return `${due.getUTCFullYear()}-${String(due.getUTCMonth() + 1).padStart(2, "0")}`;
  }
  const due = new Date(Date.UTC(y, m, 1));
  return `${due.getUTCFullYear()}-${String(due.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Split annual eligible amount across 12 months with remainder on the last month. */
export function allocateAnnualEligibleMinor(totalMinor: number, months = 12): number[] {
  const base = Math.floor(totalMinor / months);
  const remainder = totalMinor - base * months;
  return Array.from({ length: months }, (_, i) =>
    i === months - 1 ? base + remainder : base,
  );
}

/**
 * Resolve sole payee from already-loaded facts (Test A/B core).
 * Channel deal wins; influencer only when eligible and not own org.
 */
export function resolvePayeeFromFacts(input: {
  channelDeal?: {
    id: string;
    channelPartnerId: string;
    agreedRateBps: number;
    payoutSchedule: string;
    channelPartnerActive: boolean;
  } | null;
  attribution?: {
    id: string;
    partnerId: string;
    eligibilityStatus: string;
    influencerActive: boolean;
    influencerOrgId: string;
  } | null;
  customerOrganizationId: string;
  influencerRateBps?: number;
}):
  | {
      kind: "channel";
      partnerId: string;
      rateBps: number;
      channelDealId: string;
      payoutSchedule: string;
      suppressedInfluencerPartnerId?: string | null;
    }
  | {
      kind: "influencer";
      partnerId: string;
      rateBps: number;
      attributionId: string;
    }
  | { kind: "none"; reason: string } {
  const rate = input.influencerRateBps ?? 2000;
  if (input.channelDeal) {
    if (!input.channelDeal.channelPartnerActive) {
      return { kind: "none", reason: "channel_partner_inactive" };
    }
    return {
      kind: "channel",
      partnerId: input.channelDeal.channelPartnerId,
      rateBps: input.channelDeal.agreedRateBps,
      channelDealId: input.channelDeal.id,
      payoutSchedule: input.channelDeal.payoutSchedule,
      suppressedInfluencerPartnerId: input.attribution?.partnerId || null,
    };
  }
  const attr = input.attribution;
  if (!attr || attr.eligibilityStatus !== "eligible") {
    return { kind: "none", reason: attr ? "not_eligible" : "no_attribution" };
  }
  if (!attr.influencerActive) return { kind: "none", reason: "influencer_inactive" };
  if (attr.influencerOrgId === input.customerOrganizationId) {
    return { kind: "none", reason: "own_partner_licence" };
  }
  return {
    kind: "influencer",
    partnerId: attr.partnerId,
    rateBps: rate,
    attributionId: attr.id,
  };
}
