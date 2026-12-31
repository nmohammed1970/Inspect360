import { and, eq, inArray, isNotNull, isNull, like, lt, ne, or } from "drizzle-orm";
import type Stripe from "stripe";
import { db } from "../db";
import {
  billingCreditReservations,
  billingManagedUnits,
  billingQuotes,
  billingReconciliationRuns,
  billingSubscriptions,
  billingWebhookEvents,
  enterpriseContracts,
  type BillingSubscription,
} from "@shared/billingCatalogSchema";
import {
  blocks,
  creditBatches,
  organizationRoomCategories,
  organizations,
  properties,
  propertyRooms,
} from "@shared/schema";
import {
  DEFAULT_NEW_OPERATOR_CAPACITY,
  annualInspectionEntitlement,
  countManagedUnits,
  parseWholeUnits,
  type BillingCycle,
  type CountableProperty,
} from "@shared/managedUnitPricing";
import { billingNowUtc } from "@shared/billingClock";
import * as catalog from "./catalogService";
import { getBalances } from "./creditRules";
import { BillingError } from "./billingErrors";
import { raiseBillingException } from "./billingExceptions";
import { paidUntil, syncEntitlements, upcomingGrants } from "./entitlementWindows";
import { getActivePricing, getContract, getSubscriptionConfig, listPricingVersions } from "./pricingVersions";
import { publicAmountOrNull } from "./managedUnitQuotes";
import {
  bookAtRenewal,
  hasLiveSubscription,
  loadQuote,
  loadScheduledQuote,
  loadSubscription,
  pendingPaymentUrl,
  syncManagedSubscription,
  updateQuote,
  updateSubscription,
} from "./managedUnitSubscription";
import { createManagedPrice, subscriptionItem, termsOfPrice } from "./managedUnitStripe";
import { withOrgBillingLock } from "./orgLock";
import { getUncachableStripeClient } from "../stripeClient";
import { subscriptionService } from "../subscriptionService";
import { storage } from "../storage";

export function isInspectionCompanyPlan(planCode?: string | null): boolean {
  return Boolean(planCode && planCode.startsWith("ai_"));
}

export async function getOrgSubscription(organizationId: string) {
  return loadSubscription(db, organizationId);
}

const asCycle = (value: string | null | undefined): BillingCycle => (value === "yearly" ? "yearly" : "monthly");

async function enableOperatorModules(organizationId: string) {
  await storage.updateOrganization(organizationId, {
    tenanciesEnabled: true,
    rentalsEnabled: true,
    complianceEnabled: true,
    maintenanceEnabled: true,
    hmoComplianceEnabled: true,
  } as any);
}

async function createUnpaidSubscription(organizationId: string, capacity: number) {
  const pricing = await getActivePricing();
  await db
    .insert(billingSubscriptions)
    .values({
      organizationId,
      planCode: "pm_managed_unit",
      cycle: "monthly",
      status: "incomplete",
      pricingModel: "managed_unit",
      customerSegment: "operator",
      subscribedCapacity: capacity,
      amountMinorFrozen: publicAmountOrNull(capacity, "monthly", pricing.configJson),
      managedPricingVersionId: pricing.id,
    })
    .onConflictDoNothing({ target: billingSubscriptions.organizationId });
  await enableOperatorModules(organizationId);
  return getOrgSubscription(organizationId);
}

export async function provisionNewOperatorCapacity(organizationId: string) {
  return (
    (await getOrgSubscription(organizationId)) ||
    (await createUnpaidSubscription(organizationId, DEFAULT_NEW_OPERATOR_CAPACITY))
  );
}

/** Puts an operator workspace on managed-unit billing. Does nothing once it already is. */
export async function ensureOperatorOnManagedUnit(organizationId: string) {
  const sub = await getOrgSubscription(organizationId);
  if (sub && (isInspectionCompanyPlan(sub.planCode) || sub.customerSegment === "inspection_company")) {
    return sub;
  }
  if (sub?.pricingModel === "managed_unit" && sub.planCode === "pm_managed_unit") {
    const neverPaid = sub.status === "incomplete" && !sub.stripeSubscriptionId;
    if (!neverPaid || (sub.subscribedCapacity || 0) >= DEFAULT_NEW_OPERATOR_CAPACITY) return sub;
    const pricing = await getActivePricing();
    return updateSubscription(db, organizationId, {
      subscribedCapacity: DEFAULT_NEW_OPERATOR_CAPACITY,
      amountMinorFrozen: publicAmountOrNull(DEFAULT_NEW_OPERATOR_CAPACITY, asCycle(sub.cycle), pricing.configJson),
    });
  }

  const activeUnits = (await syncManagedUnits(organizationId)).billableCount;
  if (!sub) {
    return createUnpaidSubscription(organizationId, Math.max(DEFAULT_NEW_OPERATOR_CAPACITY, activeUnits));
  }
  return convertLegacyOperator(sub, activeUnits);
}

/**
 * Moves an operator from a retired fixed plan to managed units. A paying customer's Stripe price
 * changes from the next renewal, with no charge today.
 */
async function convertLegacyOperator(sub: BillingSubscription, activeUnits: number) {
  const { organizationId } = sub;
  const live = hasLiveSubscription(sub);
  const capacity = Math.max(1, sub.subscribedCapacity || activeUnits, live ? 1 : DEFAULT_NEW_OPERATOR_CAPACITY);
  const cycle = asCycle(sub.cycle);
  const pricing = await getActivePricing();
  const amountMinor = publicAmountOrNull(capacity, cycle, pricing.configJson);

  // Negotiated plans, and paying portfolios above the public list, have no price to convert to.
  if (sub.planCode === "pm_enterprise" || (live && amountMinor === null)) {
    await raiseBillingException({
      organizationId,
      type: "conversion_needs_contract",
      dedupeKey: `conversion_needs_contract:${organizationId}`,
      message: "This customer keeps their existing plan because only an enterprise contract can price it.",
      details: { planCode: sub.planCode, activeUnits, amountMinor: sub.amountMinorFrozen },
    });
    return sub;
  }

  const converted = await withOrgBillingLock(organizationId, async (tx) => {
    const current = await loadSubscription(tx, organizationId);
    if (!current || current.pricingModel === "managed_unit") return current;
    if (live) {
      const stripe = await getUncachableStripeClient();
      const stripeSub = await stripe.subscriptions.retrieve(sub.stripeSubscriptionId!);
      const price = await createManagedPrice(
        stripe,
        amountMinor!,
        { organizationId, capacity, cycle, pricingVersionId: pricing.id },
        `managed-conversion-price-${sub.id}-${pricing.id}-${capacity}-${cycle}`,
      );
      // Paid add-ons are included in managed units, so their items are removed.
      const [plan, ...addons] = stripeSub.items.data;
      await stripe.subscriptions.update(stripeSub.id, {
        items: [
          { id: plan.id, price: price.id, quantity: 1 },
          ...addons.map((item) => ({ id: item.id, deleted: true as const })),
        ],
        proration_behavior: "none",
        metadata: { billingV2: "true", managedUnit: "true", organizationId, capacity: String(capacity) },
      });
    }
    return updateSubscription(tx, organizationId, {
      pricingModel: "managed_unit",
      customerSegment: "operator",
      planCode: "pm_managed_unit",
      subscribedCapacity: capacity,
      amountMinorFrozen: amountMinor,
      managedPricingVersionId: pricing.id,
      pendingPlanCode: null,
      pendingCycle: null,
      scheduledPlanCode: null,
      scheduledCycle: null,
      subscriptionYearStart: current.subscriptionYearStart || current.periodStart,
      creditGrantAnchor: current.creditGrantAnchor || current.periodStart,
    });
  });
  await enableOperatorModules(organizationId);
  await catalog.writeBillingAudit({
    actorType: "system",
    organizationId,
    action: "managed_unit.cutover",
    before: { planCode: sub.planCode, pricingModel: sub.pricingModel, amountMinor: sub.amountMinorFrozen },
    after: { planCode: "pm_managed_unit", capacity, amountMinor, pricingVersion: pricing.label },
  });
  return converted;
}

export async function convertAllOperatorOrgsToManagedUnit() {
  const rows = await db
    .select({ id: organizations.id })
    .from(organizations)
    .leftJoin(billingSubscriptions, eq(billingSubscriptions.organizationId, organizations.id))
    .where(
      or(
        isNull(billingSubscriptions.id),
        and(
          eq(billingSubscriptions.customerSegment, "operator"),
          or(
            ne(billingSubscriptions.pricingModel, "managed_unit"),
            ne(billingSubscriptions.planCode, "pm_managed_unit"),
          ),
        ),
      ),
    );
  let converted = 0;
  for (const { id } of rows) {
    try {
      const sub = await ensureOperatorOnManagedUnit(id);
      if (sub?.pricingModel === "managed_unit") converted += 1;
    } catch (error) {
      // One customer's provider error must not stop the rest; the next hourly run retries.
      console.error(`[billing] managed-unit conversion failed for ${id}:`, error);
    }
  }
  return converted;
}

/** The homes, rooms and buildings that decide how many units a company uses. */
async function loadCountable(organizationId: string): Promise<Parameters<typeof countManagedUnits>[0]> {
  const props = await db.select().from(properties).where(eq(properties.organizationId, organizationId));
  const blockRows = await db.select().from(blocks).where(eq(blocks.organizationId, organizationId));
  const rooms = await db
    .select({ id: propertyRooms.id, name: propertyRooms.name, propertyId: propertyRooms.propertyId })
    .from(propertyRooms)
    .innerJoin(organizationRoomCategories, eq(organizationRoomCategories.id, propertyRooms.categoryId))
    .where(
      and(
        eq(propertyRooms.organizationId, organizationId),
        eq(organizationRoomCategories.nameNormalized, "bedroom"),
      ),
    );
  const roomsByProperty = new Map<string, Array<{ id: string; name: string }>>();
  for (const room of rooms) {
    const list = roomsByProperty.get(room.propertyId) || [];
    list.push({ id: room.id, name: room.name });
    roomsByProperty.set(room.propertyId, list);
  }

  return {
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
      letMode: p.billingLetMode,
      managementLevel: p.billingManagementLevel,
      lettableUnits: p.billingLettableUnits,
      bedrooms: p.bedrooms,
      rooms: roomsByProperty.get(p.id) || [],
    })),
  };
}

export async function syncManagedUnits(organizationId: string, actorId?: string | null) {
  const counted = countManagedUnits(await loadCountable(organizationId));
  await recordManagedUnits(organizationId, counted.units, actorId);
  return counted;
}

/** Keeps the unit register in step with the count, writing only rows that changed. */
async function recordManagedUnits(
  organizationId: string,
  units: ReturnType<typeof countManagedUnits>["units"],
  actorId?: string | null,
) {
  const now = billingNowUtc();
  const rows = await db
    .select()
    .from(billingManagedUnits)
    .where(eq(billingManagedUnits.organizationId, organizationId));
  const known = new Map(rows.map((row) => [`${row.sourceType}:${row.sourceId}`, row]));
  for (const unit of units) {
    const key = `${unit.sourceType}:${unit.sourceId}`;
    const row = known.get(key);
    known.delete(key);
    const values = {
      billable: unit.billable,
      status: unit.billable ? "active" : "excluded",
      exclusionReason: unit.exclusionReason,
      label: unit.label.slice(0, 255),
      managementLevel: unit.managementLevel,
      propertyId: unit.propertyId ?? null,
      blockId: unit.blockId ?? null,
    };
    const unchanged =
      row && (Object.keys(values) as Array<keyof typeof values>).every((field) => row[field] === values[field]);
    if (unchanged) continue;
    await db
      .insert(billingManagedUnits)
      .values({ organizationId, sourceType: unit.sourceType, sourceId: unit.sourceId, actorId, ...values })
      .onConflictDoUpdate({
        target: [
          billingManagedUnits.organizationId,
          billingManagedUnits.sourceType,
          billingManagedUnits.sourceId,
        ],
        set: { ...values, effectiveTo: null, actorId: actorId ?? null, updatedAt: now },
      });
  }
  // Whatever is left belongs to records that were deleted or are no longer let separately.
  const gone = [...known.values()].filter((row) => row.status !== "offboarded").map((row) => row.id);
  if (gone.length) {
    await db
      .update(billingManagedUnits)
      .set({ status: "offboarded", billable: false, exclusionReason: "removed", effectiveTo: now, updatedAt: now })
      .where(inArray(billingManagedUnits.id, gone));
  }
}

/** Everything the customer billing page needs. Contains no internal contract notes or margins. */
export async function getManagedUnitOverview(organizationId: string) {
  const sub = await ensureOperatorOnManagedUnit(organizationId);
  if (!sub || sub.pricingModel !== "managed_unit") {
    return { managed: false as const };
  }
  const counted = await syncManagedUnits(organizationId);
  const config = await getSubscriptionConfig(sub);
  const active = await getActivePricing();
  const contract = await getContract(sub.enterpriseContractId);
  const live = hasLiveSubscription(sub);
  const capacity = sub.subscribedCapacity || 0;
  const scheduled = live ? await loadScheduledQuote(db, organizationId) : null;
  const pending = await loadQuote(db, sub.pendingQuoteId);
  const until = paidUntil(sub);
  return {
    managed: true as const,
    status: sub.status,
    live,
    cycle: asCycle(sub.cycle),
    subscribedCapacity: capacity,
    amountMinor: sub.amountMinorFrozen,
    actualActiveUnits: counted.billableCount,
    overCapacity: counted.billableCount > capacity,
    approachingCapacity: capacity > 0 && counted.billableCount >= Math.max(1, Math.floor(capacity * 0.9)),
    nextInvoiceAt: live ? sub.periodEnd : null,
    cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
    graceUntil: sub.graceUntil,
    onCurrentPricing: sub.managedPricingVersionId === active.id,
    allowance: {
      inspectionsPerYear: capacity ? annualInspectionEntitlement(capacity, config) : 0,
      smsPerMonth: capacity * config.smsPerUnitPerMonth,
    },
    balances: await getBalances(organizationId),
    upcomingGrants: live && until && until > billingNowUtc() ? upcomingGrants(sub, config, billingNowUtc()) : [],
    scheduledChange: scheduled
      ? {
          capacity: scheduled.afterCapacity,
          cycle: asCycle(scheduled.cycle),
          amountMinor: scheduled.afterAmountMinor,
          effectiveAt: scheduled.payloadJson?.effectiveAt ?? sub.periodEnd,
        }
      : null,
    pendingPayment:
      pending?.status === "pending_payment"
        ? {
            quoteId: pending.id,
            capacity: pending.afterCapacity,
            cycle: asCycle(pending.cycle),
            totalMinor: pending.totalMinor,
            paymentUrl: await pendingPaymentUrl(pending).catch(() => null),
          }
        : null,
    contract: contract
      ? {
          reference: contract.reference,
          capacity: contract.capacity,
          cycle: asCycle(contract.cycle),
          amountMinor: contract.amountMinor,
          inspectionsPerUnitPerYear: contract.inspectionsPerUnitPerYear,
          smsPerUnitPerMonth: contract.smsPerUnitPerMonth,
          paymentTerms: contract.paymentTerms,
          termMonths: contract.termMonths,
          activatedAt: contract.activatedAt,
        }
      : null,
    units: counted.units,
    /** Public price list, omitted for contract customers. */
    pricing: contract ? null : active.configJson,
  };
}

/** Charges one AI inspection credit for a report, exactly once however often it is called. */
export async function commitManagedUnitCredit(input: { organizationId: string; reportScopeId: string }) {
  return db.transaction(async (tx) => {
    const scope = and(
      eq(billingCreditReservations.organizationId, input.organizationId),
      eq(billingCreditReservations.reportScopeId, input.reportScopeId),
    );
    await tx
      .insert(billingCreditReservations)
      .values({ ...input, quantity: 1, status: "reserved" })
      .onConflictDoNothing();
    const [row] = await tx.select().from(billingCreditReservations).where(scope).for("update");
    if (row.status === "committed") return { credits: 1, duplicate: true };
    await subscriptionService.consumeInspectionCredits(input.organizationId, 1, input.reportScopeId, tx);
    await tx
      .update(billingCreditReservations)
      .set({ status: "committed", expiresAt: null, updatedAt: billingNowUtc() })
      .where(eq(billingCreditReservations.id, row.id));
    return { credits: 1, duplicate: false };
  });
}

/** What each managed-unit customer pays today against a chosen pricing version. Changes nothing. */
export async function buildPricingImpactReport(versionId?: string) {
  const versions = await listPricingVersions();
  const version = versionId ? versions.find((v) => v.id === versionId) : versions.find((v) => v.status === "active");
  if (!version) throw new BillingError(404, "Pricing version not found");
  const subs = await db.select().from(billingSubscriptions);
  const orgs = new Map(
    (await db.select({ id: organizations.id, name: organizations.name }).from(organizations)).map((o) => [o.id, o.name]),
  );
  const rows = [];
  for (const sub of subs) {
    if (isInspectionCompanyPlan(sub.planCode) || sub.customerSegment === "inspection_company") continue;
    const cycle = asCycle(sub.cycle);
    const capacity = sub.subscribedCapacity || 0;
    const newAmountMinor = capacity ? publicAmountOrNull(capacity, cycle, version.configJson) : null;
    rows.push({
      organizationId: sub.organizationId,
      organizationName: orgs.get(sub.organizationId) ?? null,
      status: sub.status,
      live: hasLiveSubscription(sub),
      cycle,
      capacity,
      activeUnits: (await syncManagedUnits(sub.organizationId)).billableCount,
      currentAmountMinor: sub.amountMinorFrozen,
      currentVersion: versions.find((v) => v.id === sub.managedPricingVersionId)?.label ?? null,
      newAmountMinor,
      differenceMinor:
        newAmountMinor !== null && sub.amountMinorFrozen !== null ? newAmountMinor - sub.amountMinorFrozen : null,
      outcome: sub.enterpriseContractId
        ? "enterprise_contract"
        : newAmountMinor === null
          ? "protected_current_price"
          : "moves_at_next_confirmed_change",
    });
  }
  return { version: { id: version.id, label: version.label }, rows };
}

type ReconciliationFinding = { organizationId?: string; type: string; [key: string]: unknown };

/** Differences between a subscription as we hold it and as Stripe runs it. */
async function compareWithProvider(stripe: Stripe, sub: BillingSubscription): Promise<ReconciliationFinding[]> {
  const { organizationId } = sub;
  const findings: ReconciliationFinding[] = [];
  const compare = (field: string, local: unknown, remote: unknown) => {
    if (remote !== null && local !== remote) {
      findings.push({ organizationId, type: "stripe_mismatch", field, local, stripe: remote });
    }
  };
  const listed = sub.stripeCustomerId
    ? (await stripe.subscriptions.list({ customer: sub.stripeCustomerId, limit: 100 })).data
    : [];
  // Stripe leaves cancelled subscriptions out of the list.
  const provider =
    listed.find((s) => s.id === sub.stripeSubscriptionId) ??
    (await stripe.subscriptions.retrieve(sub.stripeSubscriptionId!));
  if (sub.pricingModel === "managed_unit") {
    const terms = termsOfPrice(subscriptionItem(provider).price);
    compare("amountMinor", sub.amountMinorFrozen, terms.amountMinor);
    compare("cycle", sub.cycle, terms.cycle);
    compare("capacity", sub.subscribedCapacity, terms.capacity);
  } else {
    const { termsOfPlan } = await import("./planSubscription");
    const terms = termsOfPlan(provider);
    compare("plan", sub.planCode, terms.planCode);
    compare("amountMinor", sub.amountMinorFrozen, terms.amountMinor);
    compare("cycle", sub.cycle, terms.cycle);
  }
  compare("active", sub.status === "active", provider.status === "active");

  const running = listed.filter(
    (s) => s.id === provider.id || (s.metadata?.organizationId === organizationId && s.status !== "incomplete"),
  );
  if (running.length > 1) {
    findings.push({ organizationId, type: "several_subscriptions", subscriptions: running.map((s) => s.id).join(", ") });
  }
  return findings;
}

/**
 * Compares local billing with itself and, when asked, with Stripe. Reports differences without
 * correcting them; the scheduled jobs do the healing.
 */
export async function runBillingReconciliation(options: { compareWithStripe?: boolean } = {}) {
  const findings: ReconciliationFinding[] = [];
  const now = billingNowUtc();
  const stripe = options.compareWithStripe ? await getUncachableStripeClient() : null;
  const subs = await db
    .select()
    .from(billingSubscriptions)
    .where(or(eq(billingSubscriptions.pricingModel, "managed_unit"), like(billingSubscriptions.planCode, "ai\\_%")));
  for (const sub of subs) {
    const { organizationId } = sub;
    if (sub.pricingModel === "managed_unit") {
      const activeUnits = (await syncManagedUnits(organizationId)).billableCount;
      if (sub.subscribedCapacity != null && activeUnits > sub.subscribedCapacity) {
        findings.push({ organizationId, type: "capacity_exceeded", activeUnits, subscribed: sub.subscribedCapacity });
      }
    }
    if (!hasLiveSubscription(sub)) continue;
    if (sub.amountMinorFrozen === null) findings.push({ organizationId, type: "missing_price" });
    if (sub.status === "active" && (!paidUntil(sub) || paidUntil(sub)! < now)) {
      findings.push({ organizationId, type: "active_without_payment", paidThrough: paidUntil(sub) });
    }
  }
  if (stripe) {
    const live = subs.filter(hasLiveSubscription);
    // A few at a time: one by one is too slow for many customers, all at once is over Stripe's limit.
    for (let i = 0; i < live.length; i += 8) {
      const results = await Promise.all(
        live.slice(i, i + 8).map((sub) =>
          compareWithProvider(stripe, sub).catch((error: any): ReconciliationFinding[] => [
            { organizationId: sub.organizationId, type: "stripe_unavailable", error: String(error?.message || error) },
          ]),
        ),
      );
      findings.push(...results.flat());
    }
    try {
      const { findUnrecordedMoney } = await import("./invoiceHistory");
      findings.push(...(await findUnrecordedMoney(stripe)));
    } catch (error: any) {
      findings.push({ type: "stripe_unavailable", error: String(error?.message || error) });
    }
  }
  const failedEvents = await db
    .select({ id: billingWebhookEvents.stripeEventId, type: billingWebhookEvents.eventType })
    .from(billingWebhookEvents)
    .where(and(isNull(billingWebhookEvents.processedAt), isNotNull(billingWebhookEvents.error)));
  for (const event of failedEvents) findings.push({ type: "webhook_not_processed", eventId: event.id, eventType: event.type });

  await db.insert(billingReconciliationRuns).values({
    status: findings.length ? "mismatches" : "completed",
    mismatchCount: findings.length,
    findingsJson: findings,
  });
  const involved = [...new Set(findings.flatMap((f) => f.organizationId ?? []))];
  const names = involved.length
    ? await db.select({ id: organizations.id, name: organizations.name }).from(organizations).where(inArray(organizations.id, involved))
    : [];
  const nameOf = new Map(names.map((o) => [o.id, o.name]));
  return {
    checked: subs.length,
    mismatchCount: findings.length,
    findings: findings.map((f) => ({ ...f, organizationName: nameOf.get(f.organizationId ?? "") })),
  };
}

const UNITS_PAUSED = { code: "read_only", message: "Billing is restricted. Update payment to add managed units." };
const additionsPaused = (sub: BillingSubscription) => ["read_only", "grace_expired", "canceled"].includes(sub.status);

function unitLimit(sub: BillingSubscription) {
  const capacity = sub.subscribedCapacity || 0;
  // A booked reduction already limits additions, so the renewal cannot leave units uncovered.
  const reducingTo = sub.pendingCapacity && sub.pendingCapacity < capacity ? sub.pendingCapacity : null;
  return { capacity, reducingTo, limit: reducingTo ?? capacity };
}

/**
 * Refuses a change to a home or building that would use more units than the company pays for.
 * Changes that use the same or fewer always pass, even when the company is already over.
 */
export async function assertUnitChange(
  organizationId: string,
  change: { property: Partial<CountableProperty> & { id: string } } | { block: { id: string; status: string | null } },
): Promise<void> {
  const sub = await getOrgSubscription(organizationId);
  if (!sub || sub.pricingModel !== "managed_unit") return;
  const now = await loadCountable(organizationId);
  const next = { ...now };
  if ("property" in change) {
    next.properties = now.properties.map((p) => (p.id === change.property.id ? { ...p, ...change.property } : p));
  } else {
    const { id, status } = change.block;
    next.blocks = now.blocks.map((b) =>
      b.id === id ? { ...b, status, offboarded: b.offboarded && b.status !== "archived" } : b,
    );
  }
  const units = countManagedUnits(next).billableCount;
  if (units <= countManagedUnits(now).billableCount) return;
  if (additionsPaused(sub)) throw new BillingError(403, UNITS_PAUSED.message, UNITS_PAUSED.code);
  const { limit, reducingTo } = unitLimit(sub);
  if (limit <= 0 || units <= limit) return;
  throw new BillingError(
    403,
    reducingTo
      ? `This would use ${units} units and your capacity reduces to ${reducingTo} at renewal. Cancel the scheduled change first.`
      : `This would use ${units} units and your plan covers ${limit}. Increase capacity first.`,
    "capacity_exceeded",
  );
}

const ARCHIVED_HOME =
  "This home is in an archived building, so it can only be viewed. Restore the building or move the home out of it first.";

export async function isBlockArchived(blockId: string | null | undefined): Promise<boolean> {
  if (!blockId) return false;
  const [block] = await db.select({ status: blocks.status }).from(blocks).where(eq(blocks.id, blockId)).limit(1);
  return block?.status === "archived";
}

/** Homes in an archived building are not paid for, so they can be viewed but not edited or inspected. */
export async function assertHomeNotArchived(home: { blockId?: string | null }): Promise<void> {
  if (await isBlockArchived(home.blockId)) throw new BillingError(409, ARCHIVED_HOME, "building_archived");
}

export async function assertCanAddManagedCapacity(organizationId: string): Promise<{
  ok: boolean;
  message?: string;
  code?: string;
}> {
  const sub = await getOrgSubscription(organizationId);
  if (!sub || sub.pricingModel !== "managed_unit") return { ok: true };
  if (additionsPaused(sub)) return { ok: false, ...UNITS_PAUSED };
  const counted = await syncManagedUnits(organizationId);
  const { capacity, reducingTo, limit } = unitLimit(sub);
  if (limit > 0 && counted.billableCount >= limit) {
    return {
      ok: false,
      code: "capacity_exceeded",
      message: reducingTo
        ? `Your capacity reduces to ${reducingTo} at renewal and ${counted.billableCount} units are in use. Cancel the scheduled change before adding more units.`
        : `Managed-unit capacity reached (${counted.billableCount}/${capacity}). Increase capacity before adding more units.`,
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
      throw new BillingError(404, "Property not found");
    }
    await db
      .update(properties)
      .set({ billingOffboardedAt: now, updatedAt: now })
      .where(eq(properties.id, input.id));
  } else {
    const [row] = await db.select().from(blocks).where(eq(blocks.id, input.id)).limit(1);
    if (!row || row.organizationId !== input.organizationId) {
      throw new BillingError(404, "Block not found");
    }
    await db
      .update(blocks)
      .set({ billingOffboardedAt: now, updatedAt: now })
      .where(eq(blocks.id, input.id));
  }
  return syncManagedUnits(input.organizationId, input.actorId);
}

const LET_MODES = ["joint", "individual"] as const;

/** How a property counts towards managed units: one home, or its separately let rooms or beds. */
export async function classifyManagedProperty(input: {
  organizationId: string;
  propertyId: string;
  letMode: unknown;
  managementLevel?: unknown;
  lettableUnits?: unknown;
  actorId: string;
}) {
  const letMode = LET_MODES.find((mode) => mode === input.letMode);
  if (!letMode) throw new BillingError(400, "Choose joint or individual letting");
  const individual = letMode === "individual";
  const managementLevel = !individual ? "whole_home" : input.managementLevel === "bed" ? "bed" : "room";
  const lettableUnits =
    individual && input.lettableUnits != null && input.lettableUnits !== ""
      ? parseWholeUnits(input.lettableUnits)
      : null;
  if (lettableUnits && lettableUnits > 1000) throw new BillingError(400, "Enter 1,000 rooms or beds at most");
  const [property] = await db
    .select()
    .from(properties)
    .where(and(eq(properties.id, input.propertyId), eq(properties.organizationId, input.organizationId)))
    .limit(1);
  if (!property) throw new BillingError(404, "Property not found");
  await assertUnitChange(input.organizationId, { property: { id: property.id, letMode, managementLevel, lettableUnits } });
  await db
    .update(properties)
    .set({ billingLetMode: letMode, billingManagementLevel: managementLevel, billingLettableUnits: lettableUnits, updatedAt: new Date() })
    .where(eq(properties.id, property.id));
  await catalog.writeBillingAudit({
    actorType: "user",
    actorId: input.actorId,
    organizationId: input.organizationId,
    action: "managed_unit.property_classified",
    entityType: "property",
    entityId: property.id,
    before: {
      letMode: property.billingLetMode,
      managementLevel: property.billingManagementLevel,
      lettableUnits: property.billingLettableUnits,
    },
    after: { letMode, managementLevel, lettableUnits },
  });
  return syncManagedUnits(input.organizationId, input.actorId);
}

/** Undoes a pending cancellation. An ended subscription needs a new checkout instead. */
export async function reactivateManagedSubscription(organizationId: string, userId: string) {
  const sub = await getOrgSubscription(organizationId);
  if (!sub || !hasLiveSubscription(sub)) {
    throw new BillingError(409, "This subscription has ended. Choose a capacity to subscribe again.", "ENDED");
  }
  const stripe = await getUncachableStripeClient();
  await stripe.subscriptions.update(sub.stripeSubscriptionId!, { cancel_at_period_end: false });
  await syncManagedSubscription(organizationId);
  await catalog.writeBillingAudit({
    actorType: "user",
    actorId: userId,
    organizationId,
    action: "subscription.reactivated",
  });
  return getOrgSubscription(organizationId);
}

/**
 * The previous release recorded capacity reductions without telling Stripe, and booked cycle
 * switches that Stripe would have applied without charging for the new period. Books both properly.
 */
async function rebookEarlierChanges() {
  const quotes = await db
    .select()
    .from(billingQuotes)
    .where(
      and(
        inArray(billingQuotes.kind, ["capacity_change", "cycle_change"]),
        eq(billingQuotes.status, "scheduled"),
        isNull(billingQuotes.providerPriceId),
      ),
    );
  const organizationIds = [...new Set(quotes.map((q) => q.organizationId!))];
  await forEachOrg("re-booking an earlier change", organizationIds, async (organizationId) => {
    const stripe = await getUncachableStripeClient();
    await withOrgBillingLock(organizationId, async (tx) => {
      const sub = await loadSubscription(tx, organizationId);
      if (sub?.status !== "active" || !sub.stripeSubscriptionId || sub.cancelAtPeriodEnd) return;
      const mine = quotes.filter((q) => q.organizationId === organizationId);
      const quote =
        mine.find((q) => q.kind === "capacity_change" && q.afterCapacity === sub.pendingCapacity) ??
        mine.find((q) => q.kind === "cycle_change" && q.cycle === sub.scheduledCycle);
      if (!quote) return;
      const cycle = asCycle(sub.scheduledCycle || sub.cycle);
      const capacity = sub.pendingCapacity || sub.subscribedCapacity!;
      const agreed = quote.cycle === cycle && quote.afterCapacity === capacity;
      const amountMinor = agreed
        ? quote.afterAmountMinor
        : publicAmountOrNull(capacity, cycle, await getSubscriptionConfig(sub, tx));
      if (amountMinor === null) return;
      const change = { cycle, afterCapacity: capacity, afterAmountMinor: amountMinor };
      await updateQuote(tx, quote.id, change);
      const stripeSub = await stripe.subscriptions.retrieve(sub.stripeSubscriptionId);
      await bookAtRenewal(tx, stripe, stripeSub, sub, {
        ...quote,
        ...change,
        pricingVersionId: sub.managedPricingVersionId,
      });
    });
  });
}

/** Closes checkouts the customer walked away from. */
export async function closeExpiredCheckout(session: { id: string }) {
  const [quote] = await db
    .update(billingQuotes)
    .set({ status: "expired", updatedAt: new Date() })
    .where(and(eq(billingQuotes.providerSessionId, session.id), eq(billingQuotes.status, "pending_payment")))
    .returning();
  if (!quote) return false;
  await db
    .update(billingSubscriptions)
    .set({ pendingQuoteId: null, updatedAt: new Date() })
    .where(eq(billingSubscriptions.pendingQuoteId, quote.id));
  if (quote.enterpriseContractId) {
    await db
      .update(enterpriseContracts)
      .set({ status: "sent", acceptedAt: null, acceptedBy: null, updatedAt: new Date() })
      .where(and(eq(enterpriseContracts.id, quote.enterpriseContractId), eq(enterpriseContracts.status, "accepted")));
  }
  return true;
}

async function forEachOrg(label: string, organizationIds: string[], work: (id: string) => Promise<unknown>) {
  for (const id of organizationIds) {
    try {
      await work(id);
    } catch (error) {
      console.error(`[billing] ${label} failed for ${id}:`, error);
    }
  }
}

/** Hourly upkeep. Each step is repeatable and recovers anything a missed webhook left behind. */
export async function runManagedUnitJobs() {
  await convertAllOperatorOrgsToManagedUnit();
  const { runPlanSubscriptionJobs } = await import("./planSubscription");
  await runPlanSubscriptionJobs();
  await rebookEarlierChanges();
  const now = billingNowUtc();
  const subs = (
    await db.select().from(billingSubscriptions).where(eq(billingSubscriptions.pricingModel, "managed_unit"))
  ).filter((sub) => sub.stripeSubscriptionId && sub.status !== "canceled");
  const needsProvider = subs.filter(
    (sub) => sub.status !== "active" || sub.pendingQuoteId || !sub.periodEnd || sub.periodEnd <= now,
  );
  await forEachOrg("Stripe sync", needsProvider.map((s) => s.organizationId), (id) => syncManagedSubscription(id));
  await forEachOrg("entitlement sync", subs.map((s) => s.organizationId), (id) => syncEntitlements(id));

  await db
    .update(billingQuotes)
    .set({ status: "expired", updatedAt: new Date() })
    .where(and(eq(billingQuotes.status, "review"), lt(billingQuotes.expiresAt, now)));
  const { settleTopups } = await import("./creditPacks");
  await settleTopups();
  const { flagEndingContracts } = await import("./enterpriseContracts");
  await flagEndingContracts();
  return runBillingReconciliation();
}
