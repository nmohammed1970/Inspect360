import { createHash, randomBytes } from "crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import {
  commissionLedger,
  partnerInvites,
  partners,
  partnerUsers,
  payoutItems,
  referralAttributions,
} from "@shared/partnerProgrammeSchema";
import { organizations, users } from "@shared/schema";
import { billingSubscriptions } from "@shared/billingCatalogSchema";
import { generatePublicPartnerCode } from "./attributionService";
import { getActivePolicyVersion } from "./config";
import { writePartnerAudit } from "./audit";
import { buildCommissionPaymentRows, buildPartnerReferralRows } from "./referralOverview";
import { storage } from "../storage";

export { buildCommissionPaymentRows, buildPartnerReferralRows } from "./referralOverview";

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function createPartner(input: {
  organizationId: string;
  legalName: string;
  email: string;
  partnerType?: string;
  countryCode?: string;
  website?: string;
  sponsorPartnerId?: string | null;
  adminId?: string | null;
}) {
  const policy = await getActivePolicyVersion();
  const publicCode = generatePublicPartnerCode(input.legalName);

  if (input.sponsorPartnerId) {
    if (input.sponsorPartnerId === "self") {
      const err: any = new Error("Invalid sponsor");
      err.status = 400;
      throw err;
    }
  }

  const now = new Date();
  const [partner] = await db
    .insert(partners)
    .values({
      organizationId: input.organizationId,
      publicCode,
      legalName: input.legalName,
      displayName: input.legalName,
      email: input.email.toLowerCase(),
      partnerType: input.partnerType || "influencer",
      // Admin add = immediately approved and commission-eligible.
      status: "active",
      approvedAt: now,
      approvedByAdminId: input.adminId || null,
      countryCode: input.countryCode || "GB",
      website: input.website || null,
      sponsorPartnerId: input.sponsorPartnerId || null,
      policyVersionId: policy?.id || null,
      termsVersion: "v1",
      termsAcceptedAt: now,
    })
    .returning();

  await writePartnerAudit({
    actorType: "admin",
    actorId: input.adminId,
    partnerId: partner.id,
    action: "partner.created",
    entityType: "partner",
    entityId: partner.id,
    after: partner,
  });

  // Attach forever own-licence coupon to existing Stripe sub (if any) so renewals discount.
  try {
    const { ensurePartnerDiscountOnStripeSubscription } = await import("./discountService");
    await ensurePartnerDiscountOnStripeSubscription(input.organizationId);
  } catch (e) {
    console.warn("[partner] own-licence coupon attach on create skipped:", e);
  }

  return partner;
}

export async function createInvite(partnerId: string, email: string, adminId?: string) {
  const raw = randomBytes(32).toString("hex");
  const tokenHash = hashToken(raw);
  const expiresAt = new Date();
  expiresAt.setUTCDate(expiresAt.getUTCDate() + 14);
  await db.insert(partnerInvites).values({
    partnerId,
    tokenHash,
    email: email.toLowerCase(),
    expiresAt,
    createdByAdminId: adminId || null,
  });
  return { token: raw, expiresAt };
}

export async function acceptInvite(input: {
  token: string;
  userId: string;
  organizationId: string;
}) {
  const tokenHash = hashToken(input.token);
  const [invite] = await db
    .select()
    .from(partnerInvites)
    .where(eq(partnerInvites.tokenHash, tokenHash))
    .limit(1);
  if (!invite || invite.consumedAt || invite.expiresAt < new Date()) {
    const err: any = new Error("Invite invalid or expired");
    err.status = 400;
    throw err;
  }

  const [partner] = await db.select().from(partners).where(eq(partners.id, invite.partnerId)).limit(1);
  if (!partner) {
    const err: any = new Error("Partner not found");
    err.status = 404;
    throw err;
  }

  if (partner.organizationId !== input.organizationId) {
    // Link invite acceptance only if org matches partner org
    const err: any = new Error("Invite must be accepted from the partner organisation account");
    err.status = 403;
    throw err;
  }

  await db.insert(partnerUsers).values({
    partnerId: partner.id,
    userId: input.userId,
    role: "owner",
  }).onConflictDoNothing();

  await db
    .update(partnerInvites)
    .set({ consumedAt: new Date() })
    .where(eq(partnerInvites.id, invite.id));

  if (partner.status === "invited") {
    const [updated] = await db
      .update(partners)
      .set({ status: "pending", updatedAt: new Date() })
      .where(eq(partners.id, partner.id))
      .returning();
    return updated || partner;
  }

  const [fresh] = await db.select().from(partners).where(eq(partners.id, partner.id)).limit(1);
  return fresh || partner;
}

export async function setPartnerStatus(
  partnerId: string,
  status: string,
  adminId?: string,
  reason?: string,
) {
  const [before] = await db.select().from(partners).where(eq(partners.id, partnerId)).limit(1);
  if (!before) {
    const err: any = new Error("Partner not found");
    err.status = 404;
    throw err;
  }
  const patch: any = { status, updatedAt: new Date() };
  if (status === "active") {
    patch.approvedAt = new Date();
    patch.approvedByAdminId = adminId || null;
    if (!before.termsAcceptedAt) {
      patch.termsVersion = before.termsVersion || "v1";
      patch.termsAcceptedAt = new Date();
    }
  }
  const [after] = await db
    .update(partners)
    .set(patch)
    .where(eq(partners.id, partnerId))
    .returning();
  await writePartnerAudit({
    actorType: "admin",
    actorId: adminId,
    partnerId,
    action: `partner.status.${status}`,
    entityType: "partner",
    entityId: partnerId,
    before,
    after: { ...after, reason },
  });

  if (status === "active" && after?.organizationId) {
    try {
      const { ensurePartnerDiscountOnStripeSubscription } = await import("./discountService");
      await ensurePartnerDiscountOnStripeSubscription(after.organizationId);
    } catch (e) {
      console.warn("[partner] own-licence coupon attach on activate skipped:", e);
    }
  }

  return after;
}

export async function listPartners() {
  return db.select().from(partners).orderBy(desc(partners.createdAt));
}

export async function getPartnerByOrg(organizationId: string) {
  const [p] = await db
    .select()
    .from(partners)
    .where(eq(partners.organizationId, organizationId))
    .limit(1);
  return p || null;
}

export async function getPartnerOverview(partnerId: string) {
  const [partner] = await db.select().from(partners).where(eq(partners.id, partnerId)).limit(1);
  if (!partner) return null;

  const attrs = await db
    .select()
    .from(referralAttributions)
    .where(eq(referralAttributions.partnerId, partnerId));

  const ledger = await db
    .select()
    .from(commissionLedger)
    .where(eq(commissionLedger.partnerId, partnerId));

  const lifetimeEarned = ledger.reduce((s, e) => s + (e.commissionMinor || 0), 0);
  const openUnpaid = ledger
    .filter((e) => e.allocationStatus === "open" || e.allocationStatus === "held")
    .reduce((s, e) => s + (e.commissionMinor || 0), 0);

  const payouts = await db
    .select()
    .from(payoutItems)
    .where(eq(payoutItems.partnerId, partnerId))
    .orderBy(desc(payoutItems.createdAt));

  const paidMinor = payouts
    .filter((p) => (p.paymentStatus || "").toUpperCase() === "PAID")
    .reduce((s, p) => s + (p.netCommissionMinor || 0), 0);
  const owedInPayoutsMinor = payouts
    .filter((p) => {
      const s = (p.paymentStatus || "").toUpperCase();
      return s !== "PAID" && s !== "FAILED";
    })
    .reduce((s, p) => s + (p.netCommissionMinor || 0), 0);

  const customerOrgIds = [
    ...new Set(
      [
        ...attrs.map((a) => a.customerOrganizationId),
        ...ledger.map((e) => e.customerOrganizationId),
      ].filter(Boolean),
    ),
  ] as string[];
  const orgRows =
    customerOrgIds.length === 0
      ? []
      : await db.select().from(organizations).where(inArray(organizations.id, customerOrgIds));
  const subRows =
    customerOrgIds.length === 0
      ? []
      : await db
          .select()
          .from(billingSubscriptions)
          .where(inArray(billingSubscriptions.organizationId, customerOrgIds));

  const ownerIds = [...new Set(orgRows.map((o) => o.ownerId).filter(Boolean))] as string[];
  const ownerRows =
    ownerIds.length === 0
      ? []
      : await db.select().from(users).where(inArray(users.id, ownerIds));

  const referrals = buildPartnerReferralRows({
    attributions: attrs,
    organizations: orgRows,
    subscriptions: subRows,
    ledger,
  });

  const upcomingCommissionPayments = buildCommissionPaymentRows({
    attributions: attrs,
    organizations: orgRows,
    owners: ownerRows,
    ledger,
    upcomingOnly: true,
  });

  const commissionPayments = buildCommissionPaymentRows({
    attributions: attrs,
    organizations: orgRows,
    owners: ownerRows,
    ledger,
    upcomingOnly: false,
  }).slice(0, 100);

  return {
    partner: {
      ...partner,
      bankDetailsJson: partner.bankDetailsJson
        ? {
            accountName: partner.bankDetailsJson.accountName,
            accountLast4: partner.bankDetailsJson.accountLast4,
            sortCodeLast4: partner.bankDetailsJson.sortCodeLast4,
            verifiedAt: partner.bankDetailsJson.verifiedAt,
          }
        : null,
    },
    stats: {
      registrations: attrs.length,
      lifetimeEarnedMinor: lifetimeEarned,
      accruedUnpaidMinor: openUnpaid,
      referralCount: attrs.length,
      paidOutMinor: paidMinor,
      owedInPayoutsMinor,
      referralsWithPlan: referrals.filter((r) => r.hasPurchasedPlan).length,
      upcomingCommissionCount: upcomingCommissionPayments.length,
      upcomingCommissionMinor: upcomingCommissionPayments.reduce(
        (s, r) => s + (r.commissionMinor || 0),
        0,
      ),
    },
    referrals,
    upcomingCommissionPayments,
    commissionPayments,
    ledger: ledger
      .slice()
      .sort((a, b) => String(b.earningPeriodYm).localeCompare(String(a.earningPeriodYm)))
      .slice(0, 100),
    payouts: payouts.slice(0, 100),
  };
}

export async function updateBankDetails(
  partnerId: string,
  details: { accountName: string; sortCode: string; accountNumber: string },
  userId: string,
) {
  const masked = {
    accountName: details.accountName,
    sortCodeLast4: details.sortCode.slice(-4),
    accountLast4: details.accountNumber.slice(-4),
    verifiedAt: undefined as string | undefined,
  };
  const [after] = await db
    .update(partners)
    .set({
      bankDetailsJson: masked,
      payoutVerified: false,
      payoutHold: true,
      updatedAt: new Date(),
    })
    .where(eq(partners.id, partnerId))
    .returning();
  await writePartnerAudit({
    actorType: "user",
    actorId: userId,
    partnerId,
    action: "partner.bank_updated",
    entityType: "partner",
    entityId: partnerId,
    after: masked,
  });
  return after;
}

/** Ensure org exists for partner-only onboarding (reuses org create patterns). */
export async function ensurePartnerOrganization(input: {
  name: string;
  ownerUserId: string;
  countryCode?: string;
}) {
  const org = await storage.createOrganization({
    name: input.name,
    ownerId: input.ownerUserId,
    countryCode: input.countryCode || "GB",
    preferredCurrency: "GBP",
    trialEnforced: false,
  } as any);
  await storage.upsertUser({
    ...(await storage.getUser(input.ownerUserId))!,
    organizationId: org.id,
    role: "owner",
  } as any);
  return org;
}
