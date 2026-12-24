import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { billingQuotes, billingSubscriptions } from "@shared/billingCatalogSchema";
import { subscriptionNetMinor } from "@shared/managedUnitPricing";
import { billingNowUtc } from "@shared/billingClock";
import * as catalog from "./catalogService";
import { getUncachableStripeClient } from "../stripeClient";
import {
  getOrgSubscription,
  loadManagedUnitRates,
} from "./managedUnitService";

const PAID_STATUSES = new Set(["active", "trialing", "past_due", "grace"]);

export type ManagedCycle = "monthly" | "yearly";

function asCycle(value: unknown): ManagedCycle | null {
  if (value === "yearly" || value === "monthly") return value;
  return null;
}

function cycleLabel(cycle: ManagedCycle) {
  return cycle === "yearly" ? "Annual" : "Monthly";
}

function stripePriceId(item: { price?: string | { id?: string } | null }) {
  if (!item?.price) return null;
  return typeof item.price === "string" ? item.price : item.price.id || null;
}

function stripeProductId(item: { price?: string | { product?: string | { id?: string } } | null }) {
  const product = typeof item?.price === "object" ? item.price?.product : null;
  if (!product) return null;
  return typeof product === "string" ? product : product.id || null;
}

async function latestScheduledCycleQuote(organizationId: string) {
  const rows = await db
    .select()
    .from(billingQuotes)
    .where(
      and(
        eq(billingQuotes.organizationId, organizationId),
        eq(billingQuotes.kind, "cycle_change"),
        eq(billingQuotes.status, "scheduled"),
      ),
    );
  return rows.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))[0] || null;
}

async function markScheduledCycleQuotes(organizationId: string, status: "canceled" | "applied") {
  await db
    .update(billingQuotes)
    .set({ status, updatedAt: billingNowUtc() })
    .where(
      and(
        eq(billingQuotes.organizationId, organizationId),
        eq(billingQuotes.kind, "cycle_change"),
        eq(billingQuotes.status, "scheduled"),
      ),
    );
}

async function ensureStripeSchedule(stripe: Awaited<ReturnType<typeof getUncachableStripeClient>>, subscriptionId: string) {
  const stripeSub = await stripe.subscriptions.retrieve(subscriptionId);
  const existingScheduleId =
    typeof stripeSub.schedule === "string" ? stripeSub.schedule : stripeSub.schedule?.id || null;
  if (existingScheduleId) {
    return {
      stripeSub,
      schedule: await stripe.subscriptionSchedules.retrieve(existingScheduleId),
    };
  }
  const schedule = await stripe.subscriptionSchedules.create(
    { from_subscription: subscriptionId },
    { idempotencyKey: `cycle-schedule-create-${subscriptionId}` },
  );
  return { stripeSub, schedule };
}

async function writeStripeCycleSchedule(input: {
  organizationId: string;
  subscriptionId: string;
  nextCycle: ManagedCycle;
  nextAmountMinor: number;
  capacity: number;
}) {
  const stripe = await getUncachableStripeClient();
  const { stripeSub, schedule } = await ensureStripeSchedule(stripe, input.subscriptionId);
  const item = stripeSub.items.data[0];
  const currentPriceId = stripePriceId(item);
  const productId = stripeProductId(item);
  if (!item || !currentPriceId || !productId) {
    const err: any = new Error("Stripe subscription is missing a price item");
    err.status = 500;
    throw err;
  }

  const currentPhase = schedule.phases[0];
  const periodEnd =
    currentPhase?.end_date ||
    (stripeSub as { current_period_end?: number }).current_period_end ||
    null;
  if (!currentPhase || !periodEnd) {
    const err: any = new Error("Stripe subscription period end is unavailable");
    err.status = 500;
    throw err;
  }
  const nextPrice = await stripe.prices.create(
    {
      currency: "gbp",
      unit_amount: input.nextAmountMinor,
      recurring: { interval: input.nextCycle === "yearly" ? "year" : "month" },
      product: productId,
      nickname: `Inspect360 managed units · ${input.capacity} · ${input.nextCycle}`,
      metadata: {
        organizationId: input.organizationId,
        managedUnit: "true",
        cycle: input.nextCycle,
        capacity: String(input.capacity),
      },
    },
    {
      idempotencyKey: `cycle-price-${input.organizationId}-${input.nextCycle}-${input.nextAmountMinor}-${input.capacity}`,
    },
  );

  await stripe.subscriptionSchedules.update(
    schedule.id,
    {
      end_behavior: "release",
      proration_behavior: "none",
      phases: [
        {
          items: [{ price: currentPriceId, quantity: item.quantity || 1 }],
          start_date: currentPhase.start_date,
          end_date: periodEnd,
          proration_behavior: "none",
        },
        {
          items: [{ price: nextPrice.id, quantity: 1 }],
          proration_behavior: "none",
        },
      ],
    },
    {
      idempotencyKey: `cycle-schedule-${input.organizationId}-${input.nextCycle}-${input.nextAmountMinor}-${periodEnd}`,
    },
  );

  return schedule.id;
}

async function releaseStripeCycleSchedule(subscriptionId: string | null | undefined) {
  if (!subscriptionId) return;
  const stripe = await getUncachableStripeClient();
  const stripeSub = await stripe.subscriptions.retrieve(subscriptionId);
  const scheduleId =
    typeof stripeSub.schedule === "string" ? stripeSub.schedule : stripeSub.schedule?.id || null;
  if (!scheduleId) return;
  await stripe.subscriptionSchedules.release(
    scheduleId,
    {},
    { idempotencyKey: `cycle-schedule-release-${scheduleId}` },
  );
}

export async function getScheduledCycleChange(organizationId: string) {
  const sub = await getOrgSubscription(organizationId);
  const scheduled = asCycle(sub?.scheduledCycle);
  const current = asCycle(sub?.cycle) || "monthly";
  if (!sub || !scheduled || scheduled === current) return null;
  const rates = await loadManagedUnitRates();
  const capacity = sub.subscribedCapacity || 1;
  const quote = await latestScheduledCycleQuote(organizationId);
  return {
    cycle: scheduled,
    frequency: cycleLabel(scheduled),
    amountMinor: quote?.afterAmountMinor ?? subscriptionNetMinor(capacity, scheduled, rates),
    effectiveAt: sub.periodEnd,
    currentCycle: current,
    currentFrequency: cycleLabel(current),
  };
}

export async function scheduleManagedUnitCycleChange(input: {
  organizationId: string;
  cycle: unknown;
  actorId?: string | null;
}) {
  const nextCycle = asCycle(input.cycle);
  if (!nextCycle) {
    const err: any = new Error("Choose Monthly or Annual");
    err.status = 400;
    throw err;
  }

  const sub = await getOrgSubscription(input.organizationId);
  if (!sub || sub.pricingModel !== "managed_unit") {
    const err: any = new Error("Managed-unit subscription required");
    err.status = 400;
    throw err;
  }
  if (!PAID_STATUSES.has(sub.status || "")) {
    const err: any = new Error("Start checkout before scheduling a billing-cycle change");
    err.status = 400;
    throw err;
  }

  const currentCycle = asCycle(sub.cycle) || "monthly";
  if (nextCycle === currentCycle) {
    return cancelManagedUnitCycleChange({
      organizationId: input.organizationId,
      actorId: input.actorId,
    });
  }

  const rates = await loadManagedUnitRates();
  if (nextCycle === "yearly" && !rates.annualEnabled) {
    const err: any = new Error("Annual managed-unit billing is disabled");
    err.status = 400;
    throw err;
  }

  const capacity = sub.subscribedCapacity || 1;
  const nextAmountMinor = subscriptionNetMinor(capacity, nextCycle, rates);
  let stripeScheduleId: string | null = null;
  if (sub.stripeSubscriptionId) {
    stripeScheduleId = await writeStripeCycleSchedule({
      organizationId: input.organizationId,
      subscriptionId: sub.stripeSubscriptionId,
      nextCycle,
      nextAmountMinor,
      capacity,
    });
  }

  await markScheduledCycleQuotes(input.organizationId, "canceled");
  const [quote] = await db
    .insert(billingQuotes)
    .values({
      organizationId: input.organizationId,
      kind: "cycle_change",
      cycle: nextCycle,
      beforeCapacity: capacity,
      afterCapacity: capacity,
      beforeAmountMinor: sub.amountMinorFrozen,
      afterAmountMinor: nextAmountMinor,
      prorationMinor: 0,
      totalMinor: nextAmountMinor,
      status: "scheduled",
      payloadJson: {
        previousCycle: currentCycle,
        effectiveAt: sub.periodEnd,
        stripeScheduleId,
        capacity,
      },
    })
    .returning();

  await db
    .update(billingSubscriptions)
    .set({
      scheduledCycle: nextCycle,
      updatedAt: billingNowUtc(),
    })
    .where(eq(billingSubscriptions.organizationId, input.organizationId));

  await catalog.writeBillingAudit({
    actorType: "user",
    actorId: input.actorId || undefined,
    organizationId: input.organizationId,
    action: "managed_unit.cycle_change_scheduled",
    before: { cycle: currentCycle, amountMinor: sub.amountMinorFrozen },
    after: {
      scheduledCycle: nextCycle,
      amountMinor: nextAmountMinor,
      effectiveAt: sub.periodEnd,
      quoteId: quote.id,
    },
  });

  return getScheduledCycleChange(input.organizationId);
}

export async function cancelManagedUnitCycleChange(input: {
  organizationId: string;
  actorId?: string | null;
}) {
  const sub = await getOrgSubscription(input.organizationId);
  if (!sub || sub.pricingModel !== "managed_unit") {
    const err: any = new Error("Managed-unit subscription required");
    err.status = 400;
    throw err;
  }

  if (sub.stripeSubscriptionId) {
    await releaseStripeCycleSchedule(sub.stripeSubscriptionId);
  }
  await markScheduledCycleQuotes(input.organizationId, "canceled");
  await db
    .update(billingSubscriptions)
    .set({
      scheduledCycle: null,
      updatedAt: billingNowUtc(),
    })
    .where(eq(billingSubscriptions.organizationId, input.organizationId));

  await catalog.writeBillingAudit({
    actorType: "user",
    actorId: input.actorId || undefined,
    organizationId: input.organizationId,
    action: "managed_unit.cycle_change_canceled",
    before: { scheduledCycle: sub.scheduledCycle, cycle: sub.cycle },
    after: { scheduledCycle: null, cycle: sub.cycle },
  });

  return { canceled: true, cycle: sub.cycle };
}

export async function refreshScheduledCyclePrice(organizationId: string) {
  const sub = await getOrgSubscription(organizationId);
  const scheduled = asCycle(sub?.scheduledCycle);
  const current = asCycle(sub?.cycle) || "monthly";
  if (!sub || !scheduled || scheduled === current) return null;
  const rates = await loadManagedUnitRates();
  const capacity = sub.subscribedCapacity || 1;
  const nextAmountMinor = subscriptionNetMinor(capacity, scheduled, rates);
  if (sub.stripeSubscriptionId) {
    await writeStripeCycleSchedule({
      organizationId,
      subscriptionId: sub.stripeSubscriptionId,
      nextCycle: scheduled,
      nextAmountMinor,
      capacity,
    });
  }
  const quote = await latestScheduledCycleQuote(organizationId);
  if (quote) {
    await db
      .update(billingQuotes)
      .set({
        afterAmountMinor: nextAmountMinor,
        totalMinor: nextAmountMinor,
        afterCapacity: capacity,
        payloadJson: {
          ...((quote.payloadJson || {}) as Record<string, unknown>),
          capacity,
        },
        updatedAt: billingNowUtc(),
      })
      .where(eq(billingQuotes.id, quote.id));
  }
  return getScheduledCycleChange(organizationId);
}

export async function applyScheduledManagedUnitCycleAfterPaidInvoice(input: {
  organizationId: string;
  invoiceId: string;
  billingReason: string;
  amountPaid: number;
}) {
  const sub = await getOrgSubscription(input.organizationId);
  const scheduled = asCycle(sub?.scheduledCycle);
  const current = asCycle(sub?.cycle) || "monthly";
  if (!sub || sub.pricingModel !== "managed_unit" || !scheduled) {
    return { applied: false as const };
  }
  if (scheduled === current) {
    await db
      .update(billingSubscriptions)
      .set({ scheduledCycle: null, updatedAt: billingNowUtc() })
      .where(eq(billingSubscriptions.organizationId, input.organizationId));
    await markScheduledCycleQuotes(input.organizationId, "applied");
    return { applied: false as const, alreadyApplied: true as const, cycle: current };
  }

  const isRenewal = input.billingReason === "subscription_cycle";
  const isZeroChargeUpdate =
    input.amountPaid === 0 &&
    (input.billingReason === "subscription_update" || input.billingReason === "");
  if (!isRenewal && !isZeroChargeUpdate) {
    return { applied: false as const };
  }

  const rates = await loadManagedUnitRates();
  const capacity = sub.subscribedCapacity || 1;
  const amountMinor = subscriptionNetMinor(capacity, scheduled, rates);
  await db
    .update(billingSubscriptions)
    .set({
      cycle: scheduled,
      amountMinorFrozen: amountMinor,
      scheduledCycle: null,
      updatedAt: billingNowUtc(),
    })
    .where(eq(billingSubscriptions.organizationId, input.organizationId));
  await markScheduledCycleQuotes(input.organizationId, "applied");
  await catalog.writeBillingAudit({
    actorType: "system",
    organizationId: input.organizationId,
    action: "managed_unit.cycle_change_applied",
    entityType: "invoice",
    entityId: input.invoiceId,
    before: { cycle: current },
    after: { cycle: scheduled, amountMinor },
  });
  return { applied: true as const, cycle: scheduled };
}
