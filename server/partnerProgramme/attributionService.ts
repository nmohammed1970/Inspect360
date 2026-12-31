import { createHash, randomBytes } from "crypto";
import { and, eq, gt } from "drizzle-orm";
import { db } from "../db";
import {
  partners,
  referralAttributions,
  referralClicks,
} from "@shared/partnerProgrammeSchema";
import { getActivePolicyVersion } from "./config";
import { writePartnerAudit } from "./audit";

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function generatePublicPartnerCode(legalName: string): string {
  const slug = legalName
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "")
    .slice(0, 8);
  const suffix = randomBytes(3).toString("hex").toUpperCase();
  return `${slug || "PARTNER"}${suffix}`;
}

/** Record a referral click and return opaque token for cookie/session. */
export async function recordReferralClick(partnerCode: string, campaignMeta?: Record<string, string>) {
  const [partner] = await db
    .select()
    .from(partners)
    .where(and(eq(partners.publicCode, partnerCode), eq(partners.status, "active")))
    .limit(1);
  if (!partner) {
    const err: any = new Error("Partner not found or inactive");
    err.status = 404;
    throw err;
  }
  const policy = await getActivePolicyVersion();
  const days = policy?.attributionDays ?? 90;
  const opaqueToken = randomBytes(24).toString("hex");
  const expiresAt = new Date();
  expiresAt.setUTCDate(expiresAt.getUTCDate() + days);
  const [click] = await db
    .insert(referralClicks)
    .values({
      partnerId: partner.id,
      opaqueToken,
      partnerCode: partner.publicCode,
      expiresAt,
      campaignMetaJson: campaignMeta || null,
    })
    .returning();
  return { token: opaqueToken, expiresAt: click.expiresAt, partnerId: partner.id };
}

/**
 * Lock attribution at organisation registration.
 * Does not overwrite an existing locked attribution.
 */
export async function lockAttributionAtRegistration(input: {
  customerOrganizationId: string;
  referralToken?: string | null;
  referralCode?: string | null;
}) {
  const [existing] = await db
    .select()
    .from(referralAttributions)
    .where(eq(referralAttributions.customerOrganizationId, input.customerOrganizationId))
    .limit(1);
  if (existing) return { locked: false, reason: "already_attributed", attribution: existing };

  let partnerId: string | null = null;
  let clickId: string | null = null;
  let sourceCode: string | null = null;

  if (input.referralToken) {
    const [click] = await db
      .select()
      .from(referralClicks)
      .where(
        and(
          eq(referralClicks.opaqueToken, input.referralToken),
          gt(referralClicks.expiresAt, new Date()),
        ),
      )
      .limit(1);
    if (click) {
      partnerId = click.partnerId;
      clickId = click.id;
      sourceCode = click.partnerCode;
    }
  }

  if (!partnerId && input.referralCode) {
    const [partner] = await db
      .select()
      .from(partners)
      .where(and(eq(partners.publicCode, input.referralCode), eq(partners.status, "active")))
      .limit(1);
    if (partner) {
      partnerId = partner.id;
      sourceCode = partner.publicCode;
    }
  }

  if (!partnerId) return { locked: false, reason: "no_valid_referral" };

  // Reject self-referral (same org)
  const [partner] = await db.select().from(partners).where(eq(partners.id, partnerId)).limit(1);
  if (partner && partner.organizationId === input.customerOrganizationId) {
    return { locked: false, reason: "self_referral" };
  }

  const [attr] = await db
    .insert(referralAttributions)
    .values({
      customerOrganizationId: input.customerOrganizationId,
      partnerId,
      sourceClickId: clickId,
      sourceCode,
      eligibilityStatus: "eligible",
      registeredAt: new Date(),
      lockedAt: new Date(),
    })
    .onConflictDoNothing()
    .returning();

  if (!attr) {
    const [again] = await db
      .select()
      .from(referralAttributions)
      .where(eq(referralAttributions.customerOrganizationId, input.customerOrganizationId))
      .limit(1);
    return { locked: false, reason: "race_existing", attribution: again };
  }

  await writePartnerAudit({
    actorType: "system",
    partnerId,
    action: "attribution.locked",
    entityType: "referral_attribution",
    entityId: attr.id,
    after: attr,
  });

  return { locked: true, attribution: attr };
}

export { hashToken };
