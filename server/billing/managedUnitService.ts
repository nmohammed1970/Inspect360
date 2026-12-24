import { and, eq, sql } from "drizzle-orm";
import { db } from "../db";
import {
  billingCreditReservations,
  billingManagedUnits,
  billingQuotes,
  billingReconciliationRuns,
  billingSubscriptions,
  ivyCostLedger,
} from "@shared/billingCatalogSchema";
import { blocks, creditBatches, organizations, properties, propertyRooms } from "@shared/schema";
import {
  DEFAULT_MANAGED_UNIT_RATES,
  DEFAULT_NEW_OPERATOR_CAPACITY,
  additionalWholeCredits,
  annualInspectionEntitlement,
  countManagedUnits,
  extraInspectionNetMinor,
  monthlyNetMinor,
  parseWholeUnits,
  quarterlyInspectionGrant,
  remainingFraction,
  subscriptionNetMinor,
  type ManagedUnitRates,
} from "@shared/managedUnitPricing";
import { billingNowUtc } from "@shared/billingClock";
import * as catalog from "./catalogService";
import { grantPdfCredits } from "./creditRules";
import { getUncachableStripeClient } from "../stripeClient";
import { storage } from "../storage";

function intConfig(raw: string, fallback: number): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}

export async function loadManagedUnitRates(): Promise<ManagedUnitRates> {
  return {
    currency: "GBP",
    monthlyUnitMinor: intConfig(
      await catalog.getConfigValue("managed_unit_monthly_unit_minor", "300"),
      DEFAULT_MANAGED_UNIT_RATES.monthlyUnitMinor,
    ),
    monthlyMinimumMinor: intConfig(
      await catalog.getConfigValue("managed_unit_monthly_minimum_minor", "7900"),
      DEFAULT_MANAGED_UNIT_RATES.monthlyMinimumMinor,
    ),
    annualUnitMinor: intConfig(
      await catalog.getConfigValue("managed_unit_annual_unit_minor", "3600"),
      DEFAULT_MANAGED_UNIT_RATES.annualUnitMinor,
    ),
    annualMinimumMinor: intConfig(
      await catalog.getConfigValue("managed_unit_annual_minimum_minor", "0"),
      DEFAULT_MANAGED_UNIT_RATES.annualMinimumMinor,
    ),
    extraInspectionMinor: intConfig(
      await catalog.getConfigValue("managed_unit_extra_inspection_minor", "300"),
      DEFAULT_MANAGED_UNIT_RATES.extraInspectionMinor,
    ),
    annualEnabled: (await catalog.getConfigValue("managed_unit_annual_enabled", "true")) === "true",
    inspectionsPerUnitPerYear: intConfig(
      await catalog.getConfigValue("managed_unit_inspections_per_unit_year", "4"),
      DEFAULT_MANAGED_UNIT_RATES.inspectionsPerUnitPerYear,
    ),
  };
}

export function isInspectionCompanyPlan(planCode?: string | null): boolean {
  return Boolean(planCode && planCode.startsWith("ai_"));
}

export async function isManagedUnitEnabledForOrg(_organizationId?: string | null): Promise<boolean> {
  return true;
}

export async function provisionNewOperatorCapacity(organizationId: string) {
  const existing = await getOrgSubscription(organizationId);
  if (existing) return existing;
  const rates = await loadManagedUnitRates();
  const capacity = DEFAULT_NEW_OPERATOR_CAPACITY;
  const now = billingNowUtc();
  await db.insert(billingSubscriptions).values({
    organizationId,
    planCode: "pm_managed_unit",
    cycle: "monthly",
    status: "incomplete",
    pricingModel: "managed_unit",
    customerSegment: "operator",
    subscribedCapacity: capacity,
    amountMinorFrozen: subscriptionNetMinor(capacity, "monthly", rates),
    creditGrantAnchor: now,
    subscriptionYearStart: now,
  });
  return getOrgSubscription(organizationId);
}

export async function ensureOperatorOnManagedUnit(organizationId: string) {
  const sub = await getOrgSubscription(organizationId);
  if (sub && (isInspectionCompanyPlan(sub.planCode) || sub.customerSegment === "inspection_company")) {
    return sub;
  }

  const counted = await syncManagedUnits(organizationId);
  const cycle = sub?.cycle === "yearly" ? "yearly" : "monthly";
  const unpaidDefaultCapacity = Math.max(
    DEFAULT_NEW_OPERATOR_CAPACITY,
    counted.billableCount || 0,
    1,
  );
  const capacity = !sub
    ? unpaidDefaultCapacity
    : Math.max(1, sub.subscribedCapacity || counted.billableCount || 1);
  const rates = await loadManagedUnitRates();
  const amountMinor = subscriptionNetMinor(capacity, cycle, rates);
  const now = billingNowUtc();

  if (!sub) {
    await db.insert(billingSubscriptions).values({
      organizationId,
      planCode: "pm_managed_unit",
      cycle,
      status: "incomplete",
      pricingModel: "managed_unit",
      customerSegment: "operator",
      subscribedCapacity: capacity,
      amountMinorFrozen: amountMinor,
      creditGrantAnchor: now,
      subscriptionYearStart: now,
    });
  } else if (
    sub.pricingModel === "managed_unit" &&
    sub.planCode === "pm_managed_unit" &&
    sub.status === "incomplete" &&
    !sub.stripeSubscriptionId &&
    (sub.subscribedCapacity || 0) < DEFAULT_NEW_OPERATOR_CAPACITY &&
    counted.billableCount <= DEFAULT_NEW_OPERATOR_CAPACITY
  ) {
    const trialCapacity = DEFAULT_NEW_OPERATOR_CAPACITY;
    await db
      .update(billingSubscriptions)
      .set({
        subscribedCapacity: trialCapacity,
        amountMinorFrozen: subscriptionNetMinor(trialCapacity, cycle, rates),
        updatedAt: now,
      })
      .where(eq(billingSubscriptions.organizationId, organizationId));
  } else if (sub.pricingModel !== "managed_unit" || sub.planCode !== "pm_managed_unit") {
    await db
      .update(billingSubscriptions)
      .set({
        pricingModel: "managed_unit",
        customerSegment: "operator",
        planCode: "pm_managed_unit",
        subscribedCapacity: capacity,
        amountMinorFrozen: amountMinor,
        pendingPlanCode: null,
        pendingCycle: null,
        scheduledPlanCode: null,
        scheduledCycle: null,
        creditGrantAnchor: sub.creditGrantAnchor || now,
        subscriptionYearStart: sub.subscriptionYearStart || now,
        updatedAt: now,
      })
      .where(eq(billingSubscriptions.organizationId, organizationId));

    if (sub.stripeSubscriptionId && (sub.status === "active" || sub.status === "past_due" || sub.status === "grace")) {
      try {
        const stripe = await getUncachableStripeClient();
        const stripeSub = await stripe.subscriptions.retrieve(sub.stripeSubscriptionId);
        const item = stripeSub.items.data[0];
        const productId =
          typeof item?.price?.product === "string" ? item.price.product : item?.price?.product?.id;
        if (item && productId) {
          await stripe.subscriptions.update(
            sub.stripeSubscriptionId,
            {
              items: [
                {
                  id: item.id,
                  price_data: {
                    currency: "gbp",
                    product: productId,
                    unit_amount: amountMinor,
                    recurring: { interval: cycle === "yearly" ? "year" : "month" },
                  },
                },
              ],
              proration_behavior: "none",
              metadata: {
                billingV2: "true",
                managedUnit: "true",
                organizationId,
                capacity: String(capacity),
              },
            },
            { idempotencyKey: `managed-cutover-${organizationId}-${capacity}-${cycle}-${amountMinor}` },
          );
        }
      } catch (err) {
        console.warn("[billing] managed-unit Stripe cutover skipped:", err);
      }
    }

    await catalog.writeBillingAudit({
      actorType: "system",
      organizationId,
      action: "managed_unit.cutover",
      before: { planCode: sub.planCode, pricingModel: sub.pricingModel, amountMinor: sub.amountMinorFrozen },
      after: { planCode: "pm_managed_unit", pricingModel: "managed_unit", capacity, amountMinor },
    });
  }

  try {
    await storage.updateOrganization(organizationId, {
      tenanciesEnabled: true,
      rentalsEnabled: true,
      complianceEnabled: true,
      maintenanceEnabled: true,
      hmoComplianceEnabled: true,
    } as any);
  } catch (err) {
    console.warn("[billing] managed-unit module enable skipped:", err);
  }

  return getOrgSubscription(organizationId);
}

export async function convertAllOperatorOrgsToManagedUnit() {
  const rows = await db.select().from(billingSubscriptions);
  const seen = new Set<string>();
  let converted = 0;
  for (const row of rows) {
    seen.add(row.organizationId);
    if (isInspectionCompanyPlan(row.planCode) || row.customerSegment === "inspection_company") continue;
    if (row.pricingModel === "managed_unit" && row.planCode === "pm_managed_unit") continue;
    await ensureOperatorOnManagedUnit(row.organizationId);
    converted += 1;
  }
  const orgs = await db.select({ id: organizations.id }).from(organizations);
  for (const org of orgs) {
    if (seen.has(org.id)) continue;
    await ensureOperatorOnManagedUnit(org.id);
    converted += 1;
  }
  return converted;
}

export async function quoteManagedUnitSubscription(input: {
  units: unknown;
  cycle: "monthly" | "yearly";
}) {
  const rates = await loadManagedUnitRates();
  if (input.cycle === "yearly" && !rates.annualEnabled) {
    const err: any = new Error("Annual managed-unit checkout is disabled");
    err.status = 400;
    throw err;
  }
  const units = parseWholeUnits(input.units);
  const netMinor = subscriptionNetMinor(units, input.cycle, rates);
  return {
    units,
    cycle: input.cycle,
    currency: rates.currency,
    unitPriceMinor: input.cycle === "yearly" ? rates.annualUnitMinor : rates.monthlyUnitMinor,
    minimumMinor: input.cycle === "yearly" ? rates.annualMinimumMinor : rates.monthlyMinimumMinor,
    netMinor,
    vatNote: "Prices exclude VAT. Stripe Tax calculates VAT at checkout.",
    annualEntitlement: annualInspectionEntitlement(units, rates),
    quarterlyGrant: input.cycle === "monthly" ? quarterlyInspectionGrant(units) : null,
    rates,
  };
}

export async function quoteExtraInspections(quantity: unknown) {
  const rates = await loadManagedUnitRates();
  const qty = parseWholeUnits(quantity);
  return {
    quantity: qty,
    unitPriceMinor: rates.extraInspectionMinor,
    netMinor: extraInspectionNetMinor(qty, rates),
    currency: "GBP" as const,
    vatNote: "Prices exclude VAT. Stripe Tax calculates VAT at checkout.",
  };
}

export async function syncManagedUnits(organizationId: string, actorId?: string | null) {
  const props = await db.select().from(properties).where(eq(properties.organizationId, organizationId));
  const blockRows = await db.select().from(blocks).where(eq(blocks.organizationId, organizationId));
  const rooms = await db.select().from(propertyRooms).where(eq(propertyRooms.organizationId, organizationId));
  const roomsByProperty = new Map<string, Array<{ id: string; name: string }>>();
  for (const room of rooms) {
    const list = roomsByProperty.get(room.propertyId) || [];
    list.push({ id: room.id, name: room.name });
    roomsByProperty.set(room.propertyId, list);
  }

  const counted = countManagedUnits({
    blocks: blockRows.map((b) => ({
      id: b.id,
      name: b.name,
      offboarded: Boolean(b.billingOffboardedAt) || b.status === "archived",
      status: b.status,
    })),
    properties: props.map((p) => ({
      id: p.id,
      blockId: p.blockId,
      name: p.name,
      offboarded: Boolean(p.billingOffboardedAt),
      inspectionOnly: Boolean(p.billingInspectionOnly),
      offlineRetained: Boolean(p.billingOfflineRetained),
      letMode: p.billingLetMode,
      managementLevel: p.billingManagementLevel,
      hmoClassification: p.hmoClassification,
      rooms: roomsByProperty.get(p.id) || [],
    })),
  });

  const now = billingNowUtc();
  for (const unit of counted.units) {
    await db
      .insert(billingManagedUnits)
      .values({
        organizationId,
        sourceType: unit.sourceType,
        sourceId: unit.sourceId,
        propertyId: unit.propertyId ?? null,
        blockId: unit.blockId ?? null,
        managementLevel: unit.managementLevel,
        status: unit.billable ? "active" : "excluded",
        billable: unit.billable,
        exclusionReason: unit.exclusionReason,
        label: unit.label,
        actorId: actorId ?? null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          billingManagedUnits.organizationId,
          billingManagedUnits.sourceType,
          billingManagedUnits.sourceId,
        ],
        set: {
          billable: unit.billable,
          status: unit.billable ? "active" : "excluded",
          exclusionReason: unit.exclusionReason,
          label: unit.label,
          managementLevel: unit.managementLevel,
          actorId: actorId ?? null,
          updatedAt: now,
        },
      });
  }

  return counted;
}

export async function getOrgSubscription(organizationId: string) {
  const [sub] = await db
    .select()
    .from(billingSubscriptions)
    .where(eq(billingSubscriptions.organizationId, organizationId))
    .limit(1);
  return sub ?? null;
}

export async function getManagedUnitOverview(organizationId: string) {
  await ensureOperatorOnManagedUnit(organizationId);
  const counted = await syncManagedUnits(organizationId);
  const sub = await getOrgSubscription(organizationId);
  const rates = await loadManagedUnitRates();
  const capacity = sub?.subscribedCapacity ?? null;
  const actual = counted.billableCount;
  const balances = await storage.getCreditBalance(organizationId);
  return {
    enabled: await isManagedUnitEnabledForOrg(organizationId),
    pricingModel: sub?.pricingModel || "legacy",
    status: sub?.status || null,
    cycle: sub?.cycle || "monthly",
    subscribedCapacity: capacity,
    actualActiveUnits: actual,
    overCapacity: capacity != null && actual > capacity,
    approachingCapacity: capacity != null && actual >= Math.max(1, Math.floor(capacity * 0.9)),
    nextInvoiceAt: sub?.periodEnd || null,
    priceVersionId: sub?.priceVersionId || null,
    amountMinor: sub?.amountMinorFrozen ?? (capacity ? subscriptionNetMinor(capacity, sub?.cycle === "yearly" ? "yearly" : "monthly", rates) : null),
    annualEntitlement: capacity ? annualInspectionEntitlement(capacity, rates) : 0,
    creditsAvailable: balances.total,
    pendingCapacity: sub?.pendingCapacity ?? null,
    scheduledCycleChange: await (await import("./managedUnitCycleChange")).getScheduledCycleChange(organizationId),
    ivyIncluded: sub?.pricingModel === "managed_unit",
    units: counted.units,
    rates,
  };
}

async function grantKeyExists(organizationId: string, grantKey: string): Promise<boolean> {
  const batches = await storage.getCreditBatchesByOrganization(organizationId);
  return batches.some((b: any) => {
    const meta = (b.metadataJson || b.metadata || {}) as Record<string, unknown>;
    return meta.grantKey === grantKey;
  });
}

function addMonthsUtc(date: Date, months: number): Date {
  const next = new Date(date.getTime());
  next.setUTCMonth(next.getUTCMonth() + months);
  return next;
}

export async function grantManagedUnitCreditsAfterPaidInvoice(input: {
  organizationId: string;
  cycle: "monthly" | "yearly";
  capacity: number;
  invoiceId: string;
  periodStart: Date;
  periodEnd: Date | null;
}) {
  const sub = await getOrgSubscription(input.organizationId);
  if (!sub || sub.pricingModel !== "managed_unit") return { skipped: true, quantity: 0 };

  const yearStart = sub.subscriptionYearStart || input.periodStart;
  const yearEnd = addMonthsUtc(yearStart, 12);
  const now = billingNowUtc();

  if (input.cycle === "yearly") {
    const qty = annualInspectionEntitlement(input.capacity);
    if (await grantKeyExists(input.organizationId, `managed-annual:${input.invoiceId}`)) {
      return { skipped: true, quantity: 0 };
    }
    await grantPdfCredits({
      organizationId: input.organizationId,
      kind: "inspection",
      quantity: qty,
      source: "plan_inclusion",
      expiresAt: yearEnd,
      metadata: {
        grantKey: `managed-annual:${input.invoiceId}`,
        origin: "included",
        pricingModel: "managed_unit",
      },
    });
    return { skipped: false, quantity: qty };
  }

  const monthsSinceYear = Math.max(
    0,
    (now.getUTCFullYear() - yearStart.getUTCFullYear()) * 12 +
      (now.getUTCMonth() - yearStart.getUTCMonth()),
  );
  const quarterIndex = Math.min(3, Math.floor(monthsSinceYear / 3));
  const quarterStart = addMonthsUtc(yearStart, quarterIndex * 3);
  const quarterEnd = addMonthsUtc(quarterStart, 3);
  const qty = quarterlyInspectionGrant(input.capacity);
  const grantKey = `managed-quarter:${input.organizationId}:${quarterStart.toISOString()}`;
  if (await grantKeyExists(input.organizationId, grantKey)) {
    return { skipped: true, quantity: 0 };
  }
  await grantPdfCredits({
    organizationId: input.organizationId,
    kind: "inspection",
    quantity: qty,
    source: "plan_inclusion",
    expiresAt: yearEnd,
    metadata: {
      grantKey,
      origin: "included",
      pricingModel: "managed_unit",
      quarterIndex,
      quarterEnd: quarterEnd.toISOString(),
    },
  });
  return { skipped: false, quantity: qty };
}

export async function reserveManagedUnitCredit(input: {
  organizationId: string;
  reportScopeId: string;
}): Promise<{ ok: boolean; alreadyCommitted?: boolean; message?: string }> {
  const now = billingNowUtc();
  const [existing] = await db
    .select()
    .from(billingCreditReservations)
    .where(
      and(
        eq(billingCreditReservations.organizationId, input.organizationId),
        eq(billingCreditReservations.reportScopeId, input.reportScopeId),
      ),
    )
    .limit(1);
  if (existing?.status === "committed") return { ok: true, alreadyCommitted: true };
  if (existing?.status === "reserved") return { ok: true };

  const balance = await storage.getCreditBalance(input.organizationId);
  const reservedRows = await db
    .select()
    .from(billingCreditReservations)
    .where(
      and(
        eq(billingCreditReservations.organizationId, input.organizationId),
        eq(billingCreditReservations.status, "reserved"),
      ),
    );
  const held = reservedRows.reduce((sum, row) => sum + (row.quantity || 1), 0);
  if (balance.total - held < 1) {
    return { ok: false, message: "No AI inspection credits available" };
  }

  try {
    await db.insert(billingCreditReservations).values({
      organizationId: input.organizationId,
      reportScopeId: input.reportScopeId,
      quantity: 1,
      status: "reserved",
      expiresAt: new Date(now.getTime() + 30 * 60 * 1000),
    });
  } catch {
    const [race] = await db
      .select()
      .from(billingCreditReservations)
      .where(
        and(
          eq(billingCreditReservations.organizationId, input.organizationId),
          eq(billingCreditReservations.reportScopeId, input.reportScopeId),
        ),
      )
      .limit(1);
    if (race?.status === "committed" || race?.status === "reserved") return { ok: true, alreadyCommitted: race.status === "committed" };
    return { ok: false, message: "Could not reserve an inspection credit" };
  }
  return { ok: true };
}

export async function commitManagedUnitCredit(input: {
  organizationId: string;
  reportScopeId: string;
}) {
  const reserved = await reserveManagedUnitCredit(input);
  if (!reserved.ok) {
    const err: any = new Error(reserved.message || "Insufficient credits");
    err.status = 402;
    throw err;
  }
  if (reserved.alreadyCommitted) return { credits: 1, duplicate: true };

  const { subscriptionService } = await import("../subscriptionService");
  await subscriptionService.consumeInspectionCredits(input.organizationId, 1, input.reportScopeId);
  await db
    .update(billingCreditReservations)
    .set({ status: "committed", updatedAt: billingNowUtc() })
    .where(
      and(
        eq(billingCreditReservations.organizationId, input.organizationId),
        eq(billingCreditReservations.reportScopeId, input.reportScopeId),
      ),
    );
  return { credits: 1, duplicate: false };
}

export async function releaseExpiredReservations() {
  const now = billingNowUtc();
  const rows = await db.select().from(billingCreditReservations);
  let released = 0;
  for (const row of rows) {
    if (row.status === "reserved" && row.expiresAt && row.expiresAt <= now) {
      await db
        .update(billingCreditReservations)
        .set({ status: "expired", updatedAt: now })
        .where(eq(billingCreditReservations.id, row.id));
      released += 1;
    }
  }
  return released;
}

export async function previewCapacityChange(input: {
  organizationId: string;
  nextCapacity: unknown;
  cycle?: "monthly" | "yearly";
  persist?: boolean;
}) {
  const sub = await getOrgSubscription(input.organizationId);
  if (!sub || sub.pricingModel !== "managed_unit") {
    const err: any = new Error("Managed-unit subscription required");
    err.status = 400;
    throw err;
  }
  const persist = input.persist !== false;
  const next = parseWholeUnits(input.nextCapacity);
  const current = sub.subscribedCapacity || 1;
  const paidStatus = ["active", "trialing", "past_due", "grace"].includes(sub.status || "");
  // Paid capacity quotes stay on the active cycle. A scheduled future cycle must not reprice the current period.
  const cycle = paidStatus
    ? sub.cycle === "yearly"
      ? "yearly"
      : "monthly"
    : input.cycle === "yearly" || input.cycle === "monthly"
      ? input.cycle
      : sub.cycle === "yearly"
        ? "yearly"
        : "monthly";
  const rates = await loadManagedUnitRates();
  const beforeAmount = subscriptionNetMinor(current, cycle, rates);
  const afterAmount = subscriptionNetMinor(next, cycle, rates);
  const counted = await syncManagedUnits(input.organizationId);
  const now = billingNowUtc();
  const periodStart = sub.periodStart || now;
  const periodEnd = sub.periodEnd || addMonthsUtc(periodStart, cycle === "yearly" ? 12 : 1);
  const fraction = remainingFraction(now, periodStart, periodEnd);
  const prorationMinor = Math.round((afterAmount - beforeAmount) * fraction);
  const capacityDelta = next - current;
  let additionalCredits = 0;
  if (capacityDelta > 0) {
    const grantWindowEnd =
      cycle === "yearly"
        ? addMonthsUtc(sub.subscriptionYearStart || periodStart, 12)
        : addMonthsUtc(sub.creditGrantAnchor || periodStart, 3);
    const grantStart = cycle === "yearly" ? sub.subscriptionYearStart || periodStart : sub.creditGrantAnchor || periodStart;
    const creditFraction = remainingFraction(now, grantStart, grantWindowEnd);
    const added = (cycle === "yearly" ? 4 : 1) * capacityDelta * creditFraction;
    additionalCredits = additionalWholeCredits({
      previousFractional: 0,
      addedFractional: added,
      alreadyIssuedWhole: 0,
    }).issueNow;
  }

  let providerPreviewId: string | null = null;
  let providerAmountDue: number | null = null;
  if (persist && sub.stripeSubscriptionId && prorationMinor !== 0) {
    try {
      const stripe = await getUncachableStripeClient();
      const preview = await stripe.invoices.createPreview({
        subscription: sub.stripeSubscriptionId,
      });
      providerPreviewId = preview.id || null;
      providerAmountDue = typeof preview.amount_due === "number" ? preview.amount_due : null;
    } catch (err) {
      console.warn("[billing] invoice preview unavailable:", err);
    }
  }

  const payloadJson = {
    actualActiveUnits: counted.billableCount,
    remainingAfterChange: Math.max(0, next - counted.billableCount),
    shortfall: Math.max(0, counted.billableCount - next),
    coversActiveUnits: counted.billableCount <= next,
    downgradeBlocked: next < current && counted.billableCount > next,
    effectiveDate: next < current ? periodEnd : now,
  };
  const quoteValues = {
    organizationId: input.organizationId,
    kind: "capacity_change" as const,
    cycle,
    beforeCapacity: current,
    afterCapacity: next,
    beforeAmountMinor: beforeAmount,
    afterAmountMinor: afterAmount,
    prorationMinor: providerAmountDue ?? prorationMinor,
    totalMinor: providerAmountDue ?? Math.max(0, prorationMinor),
    additionalCredits,
    status: "preview" as const,
    providerPreviewId,
    payloadJson,
  };

  if (!persist) {
    return {
      id: null,
      ...quoteValues,
    };
  }

  const [quote] = await db.insert(billingQuotes).values(quoteValues).returning();
  return quote;
}

export async function confirmCapacityChange(input: {
  organizationId: string;
  quoteId: string;
  actorId?: string | null;
}) {
  const [quote] = await db.select().from(billingQuotes).where(eq(billingQuotes.id, input.quoteId)).limit(1);
  if (!quote || quote.organizationId !== input.organizationId) {
    const err: any = new Error("Quote not found");
    err.status = 404;
    throw err;
  }
  const sub = await getOrgSubscription(input.organizationId);
  if (!sub) {
    const err: any = new Error("Subscription not found");
    err.status = 404;
    throw err;
  }
  const next = quote.afterCapacity || 1;
  const current = sub.subscribedCapacity || 1;
  const counted = await syncManagedUnits(input.organizationId);

  if (next < current) {
    if (counted.billableCount > next) {
      const err: any = new Error("Reduce active managed units before this downgrade can be scheduled");
      err.status = 409;
      throw err;
    }
    await db
      .update(billingSubscriptions)
      .set({
        pendingCapacity: next,
        pendingCapacityAmountMinor: quote.afterAmountMinor,
        updatedAt: billingNowUtc(),
      })
      .where(eq(billingSubscriptions.organizationId, input.organizationId));
    await db.update(billingQuotes).set({ status: "scheduled", updatedAt: billingNowUtc() }).where(eq(billingQuotes.id, quote.id));
    return { status: "scheduled", effectiveDate: sub.periodEnd };
  }

  if (sub.stripeSubscriptionId && (quote.prorationMinor || 0) > 0) {
    const stripe = await getUncachableStripeClient();
    const stripeSub = await stripe.subscriptions.retrieve(sub.stripeSubscriptionId);
    const item = stripeSub.items.data[0];
    const productId =
      typeof item?.price?.product === "string" ? item.price.product : item?.price?.product?.id;
    await stripe.subscriptions.update(
      sub.stripeSubscriptionId,
      {
        items: item
          ? [
              {
                id: item.id,
                price_data: {
                  currency: "gbp",
                  product: productId,
                  unit_amount: quote.afterAmountMinor || 0,
                  recurring: { interval: sub.cycle === "yearly" ? "year" : "month" },
                },
              },
            ]
          : undefined,
        proration_behavior: "always_invoice",
        payment_behavior: "pending_if_incomplete",
        metadata: {
          billingV2: "true",
          organizationId: input.organizationId,
          pendingCapacity: String(next),
        },
      },
      { idempotencyKey: `capacity-upgrade-${quote.id}` },
    );
    await db
      .update(billingSubscriptions)
      .set({
        pendingCapacity: next,
        pendingCapacityAmountMinor: quote.afterAmountMinor,
        updatedAt: billingNowUtc(),
      })
      .where(eq(billingSubscriptions.organizationId, input.organizationId));
    await db.update(billingQuotes).set({ status: "pending_payment", updatedAt: billingNowUtc() }).where(eq(billingQuotes.id, quote.id));
    return { status: "pending_payment" };
  }

  await applyPaidCapacity(input.organizationId, next, quote.additionalCredits || 0, quote.id);
  return { status: "applied" };
}

export async function applyPaidCapacity(
  organizationId: string,
  capacity: number,
  additionalCredits: number,
  grantKey: string,
) {
  const rates = await loadManagedUnitRates();
  const sub = await getOrgSubscription(organizationId);
  const cycle = sub?.cycle === "yearly" ? "yearly" : "monthly";
  await db
    .update(billingSubscriptions)
    .set({
      subscribedCapacity: capacity,
      pendingCapacity: null,
      pendingCapacityAmountMinor: null,
      amountMinorFrozen: subscriptionNetMinor(capacity, cycle, rates),
      updatedAt: billingNowUtc(),
    })
    .where(eq(billingSubscriptions.organizationId, organizationId));
  if (additionalCredits > 0) {
    if (await grantKeyExists(organizationId, `managed-upgrade:${grantKey}`)) return;
    await grantPdfCredits({
      organizationId,
      kind: "inspection",
      quantity: additionalCredits,
      source: "plan_inclusion",
      expiresAt: sub?.periodEnd || null,
      metadata: { grantKey: `managed-upgrade:${grantKey}`, origin: "included" },
    });
  }
  try {
    const { refreshScheduledCyclePrice } = await import("./managedUnitCycleChange");
    await refreshScheduledCyclePrice(organizationId);
  } catch (error) {
    console.warn("[billing] scheduled cycle price refresh failed:", error);
  }
}

export async function applyScheduledCapacityDowngrades() {
  const now = billingNowUtc();
  const rows = await db.select().from(billingSubscriptions);
  let applied = 0;
  for (const sub of rows) {
    if (sub.pricingModel !== "managed_unit" || !sub.pendingCapacity) continue;
    if (sub.pendingCapacity >= (sub.subscribedCapacity || 0)) continue;
    if (!sub.periodEnd || sub.periodEnd > now) continue;
    await applyPaidCapacity(sub.organizationId, sub.pendingCapacity, 0, `downgrade-${sub.id}-${sub.periodEnd.toISOString()}`);
    applied += 1;
  }
  return applied;
}

export async function createManagedUnitCheckout(input: {
  organizationId: string;
  email: string;
  units: unknown;
  cycle: "monthly" | "yearly";
  successUrl: string;
  cancelUrl: string;
}) {
  const existingSub = await getOrgSubscription(input.organizationId);
  if (existingSub && isInspectionCompanyPlan(existingSub.planCode)) {
    const err: any = new Error("Inspection companies stay on inspection-volume pricing");
    err.status = 400;
    throw err;
  }
  const paidStatuses = new Set(["active", "trialing", "past_due", "grace"]);
  if (existingSub?.stripeSubscriptionId && paidStatuses.has(existingSub.status || "")) {
    const err: any = new Error("This workspace already has a paid subscription. Change capacity instead of starting a new checkout.");
    err.status = 409;
    throw err;
  }
  const quote = await quoteManagedUnitSubscription({ units: input.units, cycle: input.cycle });
  const stripe = await getUncachableStripeClient();
  const [existing] = await db
    .select()
    .from(billingSubscriptions)
    .where(eq(billingSubscriptions.organizationId, input.organizationId))
    .limit(1);

  let customerId = existing?.stripeCustomerId || null;
  if (!customerId) {
    const customer = await stripe.customers.create(
      { email: input.email, metadata: { organizationId: input.organizationId } },
      { idempotencyKey: `customer-${input.organizationId}` },
    );
    customerId = customer.id;
  }

  const { createCheckoutSessionWithOptionalTax } = await import("./subscriptionLifecycle");
  const session = await createCheckoutSessionWithOptionalTax(stripe, {
    mode: "subscription",
    customer: customerId,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "gbp",
          unit_amount: quote.netMinor,
          recurring: { interval: input.cycle === "yearly" ? "year" : "month" },
          product_data: {
            name: `Inspect360 + IVY · ${quote.units} managed units`,
          },
        },
      },
    ],
    metadata: {
      billingV2: "true",
      managedUnit: "true",
      organizationId: input.organizationId,
      capacity: String(quote.units),
      cycle: input.cycle,
    },
    subscription_data: {
      metadata: {
        billingV2: "true",
        managedUnit: "true",
        organizationId: input.organizationId,
        capacity: String(quote.units),
      },
    },
  }, {
    idempotencyKey: `managed-checkout-${input.organizationId}-${quote.units}-${input.cycle}-${quote.netMinor}`,
  });

  // Capacity and frozen amount change only after Stripe confirms payment.
  if (!existing) {
    const counted = await syncManagedUnits(input.organizationId);
    const unpaidCapacity = Math.max(
      DEFAULT_NEW_OPERATOR_CAPACITY,
      counted.billableCount || 0,
      1,
    );
    const rates = await loadManagedUnitRates();
    await db.insert(billingSubscriptions).values({
      organizationId: input.organizationId,
      planCode: "pm_managed_unit",
      cycle: input.cycle,
      status: "incomplete",
      pricingModel: "managed_unit",
      customerSegment: "operator",
      subscribedCapacity: unpaidCapacity,
      stripeCustomerId: customerId,
      amountMinorFrozen: subscriptionNetMinor(unpaidCapacity, input.cycle, rates),
    });
  } else if (!existing.stripeCustomerId) {
    await db
      .update(billingSubscriptions)
      .set({
        stripeCustomerId: customerId,
        updatedAt: billingNowUtc(),
      })
      .where(eq(billingSubscriptions.organizationId, input.organizationId));
  }

  return { url: session.url, quote };
}

export async function createExtraInspectionCheckout(input: {
  organizationId: string;
  quantity: unknown;
  successUrl: string;
  cancelUrl: string;
  consent: boolean;
}) {
  if (!input.consent) {
    const err: any = new Error("Payment consent is required");
    err.status = 400;
    throw err;
  }
  const quote = await quoteExtraInspections(input.quantity);
  const sub = await getOrgSubscription(input.organizationId);
  const stripe = await getUncachableStripeClient();
  const { createCheckoutSessionWithOptionalTax } = await import("./subscriptionLifecycle");
  const session = await createCheckoutSessionWithOptionalTax(stripe, {
    mode: "payment",
    customer: sub?.stripeCustomerId || undefined,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "gbp",
          unit_amount: quote.netMinor,
          product_data: { name: `${quote.quantity} extra AI inspections` },
        },
      },
    ],
    metadata: {
      billingV2: "true",
      managedUnitTopup: "true",
      organizationId: input.organizationId,
      quantity: String(quote.quantity),
    },
  }, {
    idempotencyKey: `managed-topup-${input.organizationId}-${quote.quantity}-${quote.netMinor}`,
  });
  return { url: session.url, quote };
}

export async function grantPurchasedInspections(organizationId: string, quantity: number, sessionId: string) {
  const expires = addMonthsUtc(billingNowUtc(), 12);
  await grantPdfCredits({
    organizationId,
    kind: "inspection",
    quantity,
    source: "topup",
    expiresAt: expires,
    metadata: { grantKey: `managed-topup:${sessionId}`, origin: "purchased", sessionId },
  });
}

export async function buildMigrationDryRun() {
  const subs = await db.select().from(billingSubscriptions);
  const rates = await loadManagedUnitRates();
  const rows = [];
  for (const sub of subs) {
    const counted = await syncManagedUnits(sub.organizationId);
    const proposedUnits = Math.max(1, counted.billableCount);
    const cycle = sub.cycle === "yearly" ? "yearly" : "monthly";
    rows.push({
      organizationId: sub.organizationId,
      planCode: sub.planCode,
      pricingModel: sub.pricingModel,
      cycle,
      currentAmountMinor: sub.amountMinorFrozen,
      actualUnits: counted.billableCount,
      proposedAmountMinor:
        sub.planCode?.startsWith("ai_") ? sub.amountMinorFrozen : subscriptionNetMinor(proposedUnits, cycle, rates),
      inspectionCompany: Boolean(sub.planCode?.startsWith("ai_")),
    });
  }
  return rows;
}

export async function recordIvyCost(input: {
  organizationId: string;
  workflowId?: string;
  workflowType?: string;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  imageCount?: number;
  estimatedCostMinor?: number;
  outcome?: string;
}) {
  await db.insert(ivyCostLedger).values({
    organizationId: input.organizationId,
    workflowId: input.workflowId ?? null,
    workflowType: input.workflowType ?? null,
    model: input.model ?? null,
    inputTokens: input.inputTokens ?? null,
    outputTokens: input.outputTokens ?? null,
    imageCount: input.imageCount ?? null,
    estimatedCostMinor: input.estimatedCostMinor ?? null,
    outcome: input.outcome ?? null,
  });
}

export async function runBillingReconciliation() {
  const subs = await db.select().from(billingSubscriptions);
  const findings: Array<Record<string, unknown>> = [];
  for (const sub of subs) {
    if (sub.pricingModel !== "managed_unit") continue;
    const counted = await syncManagedUnits(sub.organizationId);
    if (sub.subscribedCapacity != null && counted.billableCount > sub.subscribedCapacity) {
      findings.push({
        organizationId: sub.organizationId,
        type: "capacity_exceeded",
        actual: counted.billableCount,
        subscribed: sub.subscribedCapacity,
      });
    }
    if (sub.stripeSubscriptionId && sub.status === "active" && !sub.amountMinorFrozen) {
      findings.push({ organizationId: sub.organizationId, type: "missing_frozen_amount" });
    }
  }
  const expired = await releaseExpiredReservations();
  if (expired > 0) findings.push({ type: "expired_reservations", count: expired });
  await db.insert(billingReconciliationRuns).values({
    status: findings.length ? "mismatches" : "completed",
    mismatchCount: findings.length,
    findingsJson: findings,
  });
  return { mismatchCount: findings.length, findings };
}

export async function listCreditBatchesForOrg(organizationId: string) {
  return db.select().from(creditBatches).where(eq(creditBatches.organizationId, organizationId));
}

export async function publishManagedUnitRates(input: {
  monthlyUnitMinor: number;
  monthlyMinimumMinor: number;
  annualUnitMinor: number;
  annualMinimumMinor: number;
  extraInspectionMinor: number;
  annualEnabled: boolean;
  inspectionsPerUnitPerYear?: number;
  enabled?: boolean;
  pilotOrgIds?: string;
}) {
  const ints = [
    input.monthlyUnitMinor,
    input.monthlyMinimumMinor,
    input.annualUnitMinor,
    input.annualMinimumMinor,
    input.extraInspectionMinor,
  ];
  if (ints.some((n) => !Number.isInteger(n) || n < 0)) {
    const err: any = new Error("Rates must be integer pence values of 0 or more");
    err.status = 400;
    throw err;
  }
  if (input.monthlyUnitMinor < 1 || input.extraInspectionMinor < 1) {
    const err: any = new Error("Unit and extra-inspection prices must be at least 1 pence");
    err.status = 400;
    throw err;
  }
  await catalog.setConfigValue("managed_unit_monthly_unit_minor", String(input.monthlyUnitMinor));
  await catalog.setConfigValue("managed_unit_monthly_minimum_minor", String(input.monthlyMinimumMinor));
  await catalog.setConfigValue("managed_unit_annual_unit_minor", String(input.annualUnitMinor));
  await catalog.setConfigValue("managed_unit_annual_minimum_minor", String(input.annualMinimumMinor));
  await catalog.setConfigValue("managed_unit_extra_inspection_minor", String(input.extraInspectionMinor));
  await catalog.setConfigValue("managed_unit_annual_enabled", input.annualEnabled ? "true" : "false");
  if (input.inspectionsPerUnitPerYear != null) {
    await catalog.setConfigValue(
      "managed_unit_inspections_per_unit_year",
      String(input.inspectionsPerUnitPerYear),
    );
  }
  if (typeof input.enabled === "boolean") {
    await catalog.setConfigValue("managed_unit_billing_enabled", input.enabled ? "true" : "false");
  }
  if (typeof input.pilotOrgIds === "string") {
    await catalog.setConfigValue("managed_unit_pilot_org_ids", input.pilotOrgIds);
  }
  await catalog.writeBillingAudit({
    actorType: "admin",
    action: "managed_unit.rates_published",
    after: input,
  });
  return loadManagedUnitRates();
}

export async function assertCanAddManagedCapacity(organizationId: string): Promise<{
  ok: boolean;
  message?: string;
  code?: string;
}> {
  const sub = await getOrgSubscription(organizationId);
  if (!sub || sub.pricingModel !== "managed_unit") return { ok: true };
  if (sub.status === "read_only" || sub.status === "grace_expired" || sub.status === "canceled") {
    return {
      ok: false,
      code: "read_only",
      message: "Billing is restricted. Update payment to add managed units.",
    };
  }
  const counted = await syncManagedUnits(organizationId);
  const capacity = sub.subscribedCapacity || 0;
  if (capacity > 0 && counted.billableCount >= capacity) {
    return {
      ok: false,
      code: "capacity_exceeded",
      message: `Managed-unit capacity reached (${counted.billableCount}/${capacity}). Increase capacity before adding more units.`,
    };
  }
  return { ok: true };
}

export async function offboardManagedRecord(input: {
  organizationId: string;
  kind: "property" | "block";
  id: string;
  actorId?: string | null;
}) {
  const now = billingNowUtc();
  if (input.kind === "property") {
    const [row] = await db.select().from(properties).where(eq(properties.id, input.id)).limit(1);
    if (!row || row.organizationId !== input.organizationId) {
      const err: any = new Error("Property not found");
      err.status = 404;
      throw err;
    }
    await db
      .update(properties)
      .set({ billingOffboardedAt: now, updatedAt: now })
      .where(eq(properties.id, input.id));
  } else {
    const [row] = await db.select().from(blocks).where(eq(blocks.id, input.id)).limit(1);
    if (!row || row.organizationId !== input.organizationId) {
      const err: any = new Error("Block not found");
      err.status = 404;
      throw err;
    }
    await db
      .update(blocks)
      .set({ billingOffboardedAt: now, updatedAt: now })
      .where(eq(blocks.id, input.id));
  }
  return syncManagedUnits(input.organizationId, input.actorId);
}

export async function reactivateManagedSubscription(organizationId: string, userId: string) {
  const sub = await getOrgSubscription(organizationId);
  if (!sub?.stripeSubscriptionId) {
    const err: any = new Error("No Stripe subscription");
    err.status = 400;
    throw err;
  }
  const stripe = await getUncachableStripeClient();
  await stripe.subscriptions.update(
    sub.stripeSubscriptionId,
    { cancel_at_period_end: false },
    { idempotencyKey: `reactivate-${organizationId}-${sub.stripeSubscriptionId}` },
  );
  await db
    .update(billingSubscriptions)
    .set({ cancelAtPeriodEnd: false, status: sub.status === "canceled" ? "active" : sub.status, updatedAt: billingNowUtc() })
    .where(eq(billingSubscriptions.organizationId, organizationId));
  await catalog.writeBillingAudit({
    actorType: "user",
    actorId: userId,
    organizationId,
    action: "subscription.reactivated",
  });
  return getOrgSubscription(organizationId);
}

export async function acceptMigration(input: {
  organizationId: string;
  actorId: string;
  scheduledRenewalAt: string;
}) {
  const sub = await getOrgSubscription(input.organizationId);
  if (!sub) {
    const err: any = new Error("Subscription not found");
    err.status = 404;
    throw err;
  }
  if (sub.planCode?.startsWith("ai_")) {
    const err: any = new Error("Inspection companies stay on AI volume pricing");
    err.status = 400;
    throw err;
  }
  const counted = await syncManagedUnits(input.organizationId);
  const cycle = sub.cycle === "yearly" ? "yearly" : "monthly";
  const units = Math.max(1, counted.billableCount);
  const quote = await quoteManagedUnitSubscription({ units, cycle });
  const [row] = await db
    .insert(billingQuotes)
    .values({
      organizationId: input.organizationId,
      kind: "migration",
      cycle,
      beforeAmountMinor: sub.amountMinorFrozen,
      afterCapacity: units,
      afterAmountMinor: quote.netMinor,
      totalMinor: quote.netMinor,
      status: "accepted",
      payloadJson: {
        scheduledRenewalAt: input.scheduledRenewalAt,
        acceptedBy: input.actorId,
        preserveCredits: true,
        preserveSms: true,
      },
    })
    .returning();
  return row;
}

export async function applyAcceptedMigrations() {
  const now = billingNowUtc();
  const quotes = await db.select().from(billingQuotes).where(eq(billingQuotes.kind, "migration"));
  let applied = 0;
  for (const quote of quotes) {
    if (quote.status !== "accepted" || !quote.organizationId) continue;
    const scheduled = (quote.payloadJson as any)?.scheduledRenewalAt;
    if (!scheduled || new Date(scheduled) > now) continue;
    const sub = await getOrgSubscription(quote.organizationId);
    if (!sub || sub.pricingModel === "managed_unit") continue;
    await db
      .update(billingSubscriptions)
      .set({
        pricingModel: "managed_unit",
        planCode: "pm_managed_unit",
        subscribedCapacity: quote.afterCapacity,
        amountMinorFrozen: quote.afterAmountMinor,
        creditGrantAnchor: now,
        subscriptionYearStart: now,
        updatedAt: now,
      })
      .where(eq(billingSubscriptions.organizationId, quote.organizationId));
    await db.update(billingQuotes).set({ status: "applied", updatedAt: now }).where(eq(billingQuotes.id, quote.id));
    applied += 1;
  }
  return applied;
}

export async function applyScheduledPlanChanges() {
  const now = billingNowUtc();
  const rows = await db.select().from(billingSubscriptions);
  let applied = 0;
  for (const sub of rows) {
    if (!sub.scheduledPlanCode) continue;
    if (sub.pricingModel === "managed_unit" || String(sub.scheduledPlanCode).startsWith("pm_")) continue;
    if (sub.periodEnd && sub.periodEnd > now) continue;
    await db
      .update(billingSubscriptions)
      .set({
        planCode: sub.scheduledPlanCode,
        cycle: sub.scheduledCycle || sub.cycle,
        scheduledPlanCode: null,
        scheduledCycle: null,
        updatedAt: now,
      })
      .where(eq(billingSubscriptions.organizationId, sub.organizationId));
    applied += 1;
  }
  return applied;
}

export async function recoverManagedUnitLocalState() {
  const rows = await db.select().from(billingSubscriptions);
  let recovered = 0;
  const stripe = await getUncachableStripeClient();
  for (const sub of rows) {
    if (sub.pricingModel !== "managed_unit") continue;
    if (sub.status === "active" || !sub.stripeSubscriptionId) continue;
    try {
      const stripeSub = await stripe.subscriptions.retrieve(sub.stripeSubscriptionId);
      if (stripeSub.status === "active" || stripeSub.status === "trialing") {
        await db
          .update(billingSubscriptions)
          .set({ status: "active", updatedAt: billingNowUtc() })
          .where(eq(billingSubscriptions.organizationId, sub.organizationId));
        recovered += 1;
      }
    } catch (err) {
      console.warn("[billing] managed-unit recovery skipped:", err);
    }
  }
  return recovered;
}

export async function notifyCapacityIfNeeded(organizationId: string) {
  const overview = await getManagedUnitOverview(organizationId);
  if (!overview.approachingCapacity && !overview.overCapacity) return overview;
  try {
    const { notifyLowBalanceIfNeeded } = await import("./creditRules");
    await notifyLowBalanceIfNeeded(organizationId);
  } catch {
    /* non-fatal */
  }
  return overview;
}

export { monthlyNetMinor, sql };
