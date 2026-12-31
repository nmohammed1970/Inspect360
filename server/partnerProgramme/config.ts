import { eq } from "drizzle-orm";
import { db } from "../db";
import { partnerProgrammeConfig, partnerPolicyVersions } from "@shared/partnerProgrammeSchema";

export async function isPartnerProgrammeEnabled(): Promise<boolean> {
  const [row] = await db
    .select()
    .from(partnerProgrammeConfig)
    .where(eq(partnerProgrammeConfig.key, "partner_programme_enabled"))
    .limit(1);
  if (row) return row.value === "true" || row.value === "1";
  return process.env.PARTNER_PROGRAMME_ENABLED === "true";
}

export async function setPartnerProgrammeEnabled(enabled: boolean): Promise<void> {
  await db
    .insert(partnerProgrammeConfig)
    .values({
      key: "partner_programme_enabled",
      value: enabled ? "true" : "false",
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: partnerProgrammeConfig.key,
      set: { value: enabled ? "true" : "false", updatedAt: new Date() },
    });
}

export async function getActivePolicyVersion() {
  const rows = await db
    .select()
    .from(partnerPolicyVersions)
    .orderBy(partnerPolicyVersions.effectiveFrom);
  if (!rows.length) return null;
  const now = Date.now();
  const active = [...rows].reverse().find((r) => r.effectiveFrom.getTime() <= now);
  return active || rows[rows.length - 1];
}

export async function ensureDefaultPolicySeed(): Promise<void> {
  const existing = await db.select().from(partnerPolicyVersions).limit(1);
  if (existing.length) return;
  await db.insert(partnerPolicyVersions).values({
    versionLabel: "v1",
    effectiveFrom: new Date(),
    ownDiscountBps: 2000,
    influencerCommissionBps: 2000,
    minPayoutMinor: 2500,
    attributionDays: 90,
    annualAllocationMode: "monthly_over_term",
    payoutCurrency: "GBP",
    eligiblePlanCodesJson: [
      "pm_essentials",
      "pm_professional",
      "pm_business",
      "ai_inspector",
      "ai_team",
    ],
    allowDiscountStacking: false,
  });
  await db
    .insert(partnerProgrammeConfig)
    .values({ key: "partner_programme_enabled", value: "false" })
    .onConflictDoNothing();
}
