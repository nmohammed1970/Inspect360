import { desc, eq } from "drizzle-orm";
import { db } from "../db";
import {
  enterpriseContracts,
  managedUnitPricingVersions,
  type BillingSubscription,
  type EnterpriseContract,
  type ManagedUnitPricingVersion,
} from "@shared/billingCatalogSchema";
import { validatePricingConfig, type ManagedUnitPricingConfig } from "@shared/managedUnitPricing";
import { BillingError } from "./billingErrors";
import type { DbExecutor } from "./orgLock";
import * as catalog from "./catalogService";

/** The version new quotes are priced from. */
export async function getActivePricing(executor: DbExecutor = db): Promise<ManagedUnitPricingVersion> {
  const [row] = await executor
    .select()
    .from(managedUnitPricingVersions)
    .where(eq(managedUnitPricingVersions.status, "active"))
    .limit(1);
  if (!row) throw new Error("No active managed-unit pricing version");
  return row;
}

async function getPricingVersion(id: string, executor: DbExecutor = db) {
  const [row] = await executor
    .select()
    .from(managedUnitPricingVersions)
    .where(eq(managedUnitPricingVersions.id, id))
    .limit(1);
  return row ?? null;
}

export async function getContract(
  id: string | null | undefined,
  executor: DbExecutor = db,
): Promise<EnterpriseContract | null> {
  if (!id) return null;
  const [row] = await executor
    .select()
    .from(enterpriseContracts)
    .where(eq(enterpriseContracts.id, id))
    .limit(1);
  return row ?? null;
}

/** Contract allowances replace the public ones; everything else follows the version. */
export function withContract(
  config: ManagedUnitPricingConfig,
  contract: EnterpriseContract | null,
): ManagedUnitPricingConfig {
  return contract
    ? {
        ...config,
        inspectionsPerUnitPerYear: contract.inspectionsPerUnitPerYear,
        smsPerUnitPerMonth: contract.smsPerUnitPerMonth,
      }
    : config;
}

/** The terms a subscription is actually on, which may be older than the active version. */
export async function getSubscriptionConfig(
  sub: Pick<BillingSubscription, "managedPricingVersionId" | "enterpriseContractId">,
  executor: DbExecutor = db,
): Promise<ManagedUnitPricingConfig> {
  const version =
    (sub.managedPricingVersionId && (await getPricingVersion(sub.managedPricingVersionId, executor))) ||
    (await getActivePricing(executor));
  return withContract(version.configJson, await getContract(sub.enterpriseContractId, executor));
}

export async function listPricingVersions() {
  return db.select().from(managedUnitPricingVersions).orderBy(desc(managedUnitPricingVersions.createdAt));
}

function assertValidConfig(config: unknown): asserts config is ManagedUnitPricingConfig {
  const problems = validatePricingConfig(config);
  if (problems.length) throw new BillingError(400, problems[0], "INVALID_PRICING", { problems });
}

/** Keep only known fields so stray input is never stored or published. */
function cleanConfig(c: ManagedUnitPricingConfig): ManagedUnitPricingConfig {
  return {
    currency: "GBP",
    bands: c.bands.map((b) => ({ upTo: b.upTo ?? null, unitMinor: b.unitMinor })),
    monthlyMinimumMinor: c.monthlyMinimumMinor,
    annualEnabled: c.annualEnabled,
    annualMode: c.annualMode,
    annualUnitMinor: c.annualUnitMinor,
    annualMinimumMinor: c.annualMinimumMinor,
    selfServeMaxUnits: c.selfServeMaxUnits ?? null,
    inspectionsPerUnitPerYear: c.inspectionsPerUnitPerYear,
    smsPerUnitPerMonth: c.smsPerUnitPerMonth,
    extraInspectionMinor: c.extraInspectionMinor,
    inspectionPacks: c.inspectionPacks.map((p) => ({ quantity: p.quantity, amountMinor: p.amountMinor })),
    smsUnitMinor: c.smsUnitMinor,
    smsPackSizes: [...c.smsPackSizes].sort((a, b) => a - b),
  };
}

export async function createPricingDraft(input: { label: string; copyFromId?: string; actorId: string }) {
  const label = input.label.trim();
  if (!label || label.length > 128) throw new BillingError(400, "Give the version a name");
  const source = input.copyFromId ? await getPricingVersion(input.copyFromId) : await getActivePricing();
  if (!source) throw new BillingError(404, "Pricing version not found");
  const [row] = await db
    .insert(managedUnitPricingVersions)
    .values({ label, configJson: source.configJson, createdBy: input.actorId })
    .onConflictDoNothing({ target: managedUnitPricingVersions.label })
    .returning();
  if (!row) throw new BillingError(409, "A pricing version with this name already exists");
  await catalog.writeBillingAudit({
    actorType: "admin",
    actorId: input.actorId,
    action: "managed_unit_pricing.draft_created",
    entityType: "managed_unit_pricing_version",
    entityId: row.id,
    after: { label, copiedFrom: source.label },
  });
  return row;
}

export async function updatePricingDraft(input: {
  id: string;
  config: unknown;
  notes?: string | null;
  actorId: string;
}) {
  assertValidConfig(input.config);
  const config = cleanConfig(input.config);
  return db.transaction(async (tx) => {
    const [before] = await tx
      .select()
      .from(managedUnitPricingVersions)
      .where(eq(managedUnitPricingVersions.id, input.id))
      .for("update");
    if (!before) throw new BillingError(404, "Pricing version not found");
    if (before.status !== "draft") {
      throw new BillingError(409, "Only drafts can be edited. Create a new version instead.");
    }
    const [row] = await tx
      .update(managedUnitPricingVersions)
      .set({
        configJson: config,
        notes: input.notes === undefined ? before.notes : input.notes,
        updatedAt: new Date(),
      })
      .where(eq(managedUnitPricingVersions.id, input.id))
      .returning();
    await catalog.writeBillingAudit({
      actorType: "admin",
      actorId: input.actorId,
      action: "managed_unit_pricing.draft_updated",
      entityType: "managed_unit_pricing_version",
      entityId: row.id,
      before: before.configJson,
      after: config,
    });
    return row;
  });
}

/**
 * Makes a draft, or a retired version when rolling back, the one new quotes use.
 * Existing subscriptions keep the version they were confirmed on.
 */
export async function activatePricingVersion(id: string, actorId: string) {
  return db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(managedUnitPricingVersions)
      .orderBy(managedUnitPricingVersions.id)
      .for("update");
    const target = rows.find((r) => r.id === id);
    if (!target) throw new BillingError(404, "Pricing version not found");
    if (target.status === "active") return target;
    assertValidConfig(target.configJson);
    const now = new Date();
    const current = rows.find((r) => r.status === "active");
    if (current) {
      await tx
        .update(managedUnitPricingVersions)
        .set({ status: "retired", effectiveTo: now, updatedAt: now })
        .where(eq(managedUnitPricingVersions.id, current.id));
    }
    const [row] = await tx
      .update(managedUnitPricingVersions)
      .set({ status: "active", effectiveFrom: now, effectiveTo: null, activatedBy: actorId, updatedAt: now })
      .where(eq(managedUnitPricingVersions.id, id))
      .returning();
    await catalog.writeBillingAudit({
      actorType: "admin",
      actorId,
      action: "managed_unit_pricing.activated",
      entityType: "managed_unit_pricing_version",
      entityId: row.id,
      before: { active: current?.label ?? null },
      after: { active: row.label },
    });
    return row;
  });
}
