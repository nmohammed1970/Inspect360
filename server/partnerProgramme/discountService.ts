import { eq } from "drizzle-orm";
import { db } from "../db";
import { partners } from "@shared/partnerProgrammeSchema";
import { billingSubscriptions } from "@shared/billingCatalogSchema";
import { getUncachableStripeClient } from "../stripeClient";
import { getActivePolicyVersion, isPartnerProgrammeEnabled } from "./config";

export type PartnerOwnDiscountInfo = {
  coupon: string;
  percentOff: number;
  partnerId: string;
  publicCode: string;
};

async function ownDiscountPercentOff(): Promise<number> {
  const policy = await getActivePolicyVersion();
  const bps = policy?.ownDiscountBps ?? 2000;
  return bps / 100;
}

/**
 * Ensure a private Stripe coupon exists for the partner's own 20% licence discount.
 * Returns coupon id to attach to checkout / subscription updates for the partner org only.
 */
export async function ensurePartnerOwnLicenceCoupon(partnerId: string): Promise<string | null> {
  if (!(await isPartnerProgrammeEnabled())) return null;
  const [partner] = await db.select().from(partners).where(eq(partners.id, partnerId)).limit(1);
  if (!partner || partner.status !== "active") return null;

  if (partner.stripeCouponId) return partner.stripeCouponId;

  const percentOff = await ownDiscountPercentOff();

  const stripe = await getUncachableStripeClient();
  const coupon = await stripe.coupons.create({
    percent_off: percentOff,
    duration: "forever",
    name: `Partner own licence ${partner.publicCode}`,
    metadata: {
      partnerId: partner.id,
      purpose: "partner_own_licence",
      inspect360: "true",
    },
  });

  await db
    .update(partners)
    .set({ stripeCouponId: coupon.id, updatedAt: new Date() })
    .where(eq(partners.id, partner.id));

  return coupon.id;
}

/** If this org is an active partner, return Stripe discount params for their own checkout. */
export async function partnerOwnDiscountForOrg(
  organizationId: string,
): Promise<PartnerOwnDiscountInfo | null> {
  if (!(await isPartnerProgrammeEnabled())) return null;
  const [partner] = await db
    .select()
    .from(partners)
    .where(eq(partners.organizationId, organizationId))
    .limit(1);
  if (!partner || partner.status !== "active") return null;
  const couponId = await ensurePartnerOwnLicenceCoupon(partner.id);
  if (!couponId) return null;
  return {
    coupon: couponId,
    percentOff: await ownDiscountPercentOff(),
    partnerId: partner.id,
    publicCode: partner.publicCode,
  };
}

/**
 * Attach the forever partner coupon to an existing Stripe subscription so renewals
 * (and upcoming invoices) pick up the own-licence discount.
 */
export async function ensurePartnerDiscountOnStripeSubscription(
  organizationId: string,
): Promise<{
  eligible: boolean;
  percentOff: number;
  attached: boolean;
  couponId?: string;
  reason?: string;
}> {
  const discount = await partnerOwnDiscountForOrg(organizationId);
  if (!discount) {
    return { eligible: false, percentOff: 0, attached: false, reason: "not_active_partner" };
  }

  const [sub] = await db
    .select()
    .from(billingSubscriptions)
    .where(eq(billingSubscriptions.organizationId, organizationId))
    .limit(1);

  if (!sub?.stripeSubscriptionId) {
    return {
      eligible: true,
      percentOff: discount.percentOff,
      attached: false,
      couponId: discount.coupon,
      reason: "no_stripe_subscription",
    };
  }

  try {
    const stripe = await getUncachableStripeClient();
    const stripeSub = await stripe.subscriptions.retrieve(sub.stripeSubscriptionId, {
      expand: ["discount", "discount.coupon", "discounts", "discounts.source.coupon"],
    });

    const couponIds = collectSubscriptionCouponIds(stripeSub);

    if (couponIds.has(discount.coupon)) {
      return {
        eligible: true,
        percentOff: discount.percentOff,
        attached: true,
        couponId: discount.coupon,
        reason: "already_attached",
      };
    }

    await stripe.subscriptions.update(sub.stripeSubscriptionId, {
      discounts: [{ coupon: discount.coupon }],
      proration_behavior: "none",
    });

    return {
      eligible: true,
      percentOff: discount.percentOff,
      attached: true,
      couponId: discount.coupon,
      reason: "attached_now",
    };
  } catch (e) {
    console.warn("[partner] attach own-licence coupon failed:", e);
    return {
      eligible: true,
      percentOff: discount.percentOff,
      attached: false,
      couponId: discount.coupon,
      reason: "stripe_attach_failed",
    };
  }
}

/** Stripe API shapes vary: discount.coupon vs discounts[].source.coupon vs id strings. */
function collectSubscriptionCouponIds(stripeSub: any): Set<string> {
  const couponIds = new Set<string>();

  const pushCoupon = (c: unknown) => {
    if (!c) return;
    if (typeof c === "string") couponIds.add(c);
    else if (typeof c === "object" && c && "id" in c && typeof (c as any).id === "string") {
      couponIds.add((c as any).id);
    }
  };

  if (stripeSub?.discount?.coupon) pushCoupon(stripeSub.discount.coupon);

  const discountsArr = stripeSub?.discounts;
  if (Array.isArray(discountsArr)) {
    for (const d of discountsArr) {
      if (!d) continue;
      if (typeof d === "string") {
        // bare discount id — not the coupon id; skip
        continue;
      }
      if (d.coupon) pushCoupon(d.coupon);
      if (d.source?.coupon) pushCoupon(d.source.coupon);
    }
  }

  return couponIds;
}
