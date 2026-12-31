import { and, desc, eq, isNull, lte, or, gte } from "drizzle-orm";
import { db } from "../db";
import {
  channelDeals,
  partners,
  referralAttributions,
} from "@shared/partnerProgrammeSchema";
import { resolvePayeeFromFacts } from "./commissionMath";

export type ResolvedPayee = ReturnType<typeof resolvePayeeFromFacts>;

/** Resolve sole commission payee for a customer organisation (channel wins). */
export async function resolveCommissionPayee(
  customerOrganizationId: string,
  influencerRateBps = 2000,
): Promise<ResolvedPayee> {
  const now = new Date();
  const [deal] = await db
    .select()
    .from(channelDeals)
    .where(
      and(
        eq(channelDeals.customerOrganizationId, customerOrganizationId),
        eq(channelDeals.approvalStatus, "approved"),
        lte(channelDeals.effectiveFrom, now),
        or(isNull(channelDeals.effectiveTo), gte(channelDeals.effectiveTo, now)),
      ),
    )
    .orderBy(desc(channelDeals.version))
    .limit(1);

  const [attr] = await db
    .select()
    .from(referralAttributions)
    .where(eq(referralAttributions.customerOrganizationId, customerOrganizationId))
    .limit(1);

  let channelDeal: Parameters<typeof resolvePayeeFromFacts>[0]["channelDeal"] = null;
  if (deal) {
    const [channelPartner] = await db
      .select()
      .from(partners)
      .where(eq(partners.id, deal.channelPartnerId))
      .limit(1);
    channelDeal = {
      id: deal.id,
      channelPartnerId: deal.channelPartnerId,
      agreedRateBps: deal.agreedRateBps,
      payoutSchedule: deal.payoutSchedule,
      channelPartnerActive: !!channelPartner && channelPartner.status === "active",
    };
  }

  let attribution: Parameters<typeof resolvePayeeFromFacts>[0]["attribution"] = null;
  if (attr) {
    const [influencer] = await db
      .select()
      .from(partners)
      .where(eq(partners.id, attr.partnerId))
      .limit(1);
    attribution = {
      id: attr.id,
      partnerId: attr.partnerId,
      eligibilityStatus: attr.eligibilityStatus,
      influencerActive: !!influencer && influencer.status === "active",
      influencerOrgId: influencer?.organizationId || "",
    };
  }

  return resolvePayeeFromFacts({
    channelDeal,
    attribution,
    customerOrganizationId,
    influencerRateBps,
  });
}

export { nextCalendarMonthYm, currentYm } from "./commissionMath";
