import type Stripe from "stripe";
import type { BillingQuote } from "@shared/billingCatalogSchema";
import type { BillingCycle } from "@shared/managedUnitPricing";
import { BillingError } from "./billingErrors";

export type ManagedPriceTerms = {
  organizationId: string;
  capacity: number;
  cycle: BillingCycle;
  quoteId?: string | null;
  pricingVersionId?: string | null;
  contractId?: string | null;
};

export function stripeId(value: unknown): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : ((value as { id?: string }).id ?? null);
}

export function fromUnix(seconds: number | null | undefined): Date | null {
  return seconds ? new Date(seconds * 1000) : null;
}

const interval = (cycle: BillingCycle) => (cycle === "yearly" ? "year" : "month");
export const cycleOfPrice = (price: Stripe.Price): BillingCycle =>
  price.recurring?.interval === "year" ? "yearly" : "monthly";

/**
 * Every managed-unit price carries the terms it stands for. Whatever price Stripe says the
 * subscription is on is therefore the whole truth about capacity, cycle and contract.
 */
export function termsOfPrice(price: Stripe.Price) {
  const md = price.metadata || {};
  const capacity = Number(md.capacity);
  return {
    capacity: Number.isInteger(capacity) && capacity > 0 ? capacity : null,
    cycle: cycleOfPrice(price),
    amountMinor: price.unit_amount ?? 0,
    quoteId: md.quoteId || null,
    pricingVersionId: md.pricingVersionId || null,
    contractId: md.contractId || null,
  };
}

export async function createManagedPrice(
  stripe: Stripe,
  amountMinor: number,
  terms: ManagedPriceTerms,
  idempotencyKey: string,
): Promise<Stripe.Price> {
  const metadata: Record<string, string> = {
    billingV2: "true",
    managedUnit: "true",
    organizationId: terms.organizationId,
    capacity: String(terms.capacity),
    cycle: terms.cycle,
  };
  if (terms.quoteId) metadata.quoteId = terms.quoteId;
  if (terms.pricingVersionId) metadata.pricingVersionId = terms.pricingVersionId;
  if (terms.contractId) metadata.contractId = terms.contractId;
  return stripe.prices.create(
    {
      currency: "gbp",
      unit_amount: amountMinor,
      recurring: { interval: interval(terms.cycle) },
      tax_behavior: "exclusive",
      product_data: { name: `Inspect360 + IVY · ${terms.capacity} managed units` },
      metadata,
    },
    { idempotencyKey },
  );
}

export function subscriptionItem(sub: Stripe.Subscription): Stripe.SubscriptionItem {
  const item = sub.items.data[0];
  if (!item) throw new Error(`Stripe subscription ${sub.id} has no price item`);
  return item;
}

/** Subscription an invoice bills, for current and older webhook payload shapes. */
export function invoiceSubscriptionId(invoice: any): string | null {
  return (
    stripeId(invoice?.parent?.subscription_details?.subscription) || stripeId(invoice?.subscription) || null
  );
}

function isProration(line: any): boolean {
  return Boolean(
    line?.parent?.subscription_item_details?.proration ??
      line?.parent?.invoice_item_details?.proration ??
      line?.proration,
  );
}

function isSubscriptionLine(line: any): boolean {
  return Boolean(line?.parent?.subscription_item_details || line?.type === "subscription");
}

/** The regular (non-proration) period an invoice pays for, or null for upgrades and one-off charges. */
export function invoiceServicePeriod(invoice: any): { start: Date; end: Date } | null {
  const line = (invoice?.lines?.data || []).find((l: any) => isSubscriptionLine(l) && !isProration(l));
  return line?.period?.end
    ? { start: new Date(line.period.start * 1000), end: new Date(line.period.end * 1000) }
    : null;
}

export const taxOf = (invoice: Stripe.Invoice) =>
  (invoice.total_taxes || []).reduce((sum, tax) => sum + tax.amount, 0);

/** Provider-calculated cost of switching a live subscription to a new amount now. */
export async function previewChangeNow(
  stripe: Stripe,
  stripeSub: Stripe.Subscription,
  input: { amountMinor: number; cycle: BillingCycle; prorationDate: number },
) {
  const item = subscriptionItem(stripeSub);
  const invoice = await stripe.invoices.createPreview({
    customer: stripeId(stripeSub.customer)!,
    subscription: stripeSub.id,
    subscription_details: {
      items: [
        {
          id: item.id,
          price_data: {
            currency: "gbp",
            product: stripeId(item.price.product)!,
            unit_amount: input.amountMinor,
            recurring: { interval: interval(input.cycle) },
            tax_behavior: "exclusive",
          },
        },
      ],
      proration_behavior: "always_invoice",
      proration_date: input.prorationDate,
    },
  });
  const taxMinor = taxOf(invoice);
  return {
    id: invoice.id ?? null,
    netMinor: invoice.total - taxMinor,
    taxMinor,
    totalMinor: invoice.total,
    amountDueMinor: Math.max(0, invoice.amount_due),
  };
}

/**
 * Applies a new price immediately. Stripe keeps the old price until the invoice is paid, so an
 * unpaid upgrade never changes the plan or interrupts service. Approved invoice terms apply at once.
 */
export async function applyPriceNow(
  stripe: Stripe,
  stripeSub: Stripe.Subscription,
  input: { priceId: string; prorationDate: number; idempotencyKey: string; invoiceDueDays: number | null },
) {
  if (input.invoiceDueDays === null && stripeSub.collection_method === "send_invoice") {
    // Stripe does not accept this together with a change that waits for payment.
    await stripe.subscriptions.update(stripeSub.id, { collection_method: "charge_automatically" });
  }
  return stripe.subscriptions.update(
    stripeSub.id,
    {
      items: [{ id: subscriptionItem(stripeSub).id, price: input.priceId }],
      proration_behavior: "always_invoice",
      proration_date: input.prorationDate,
      ...(input.invoiceDueDays === null
        ? { payment_behavior: "pending_if_incomplete" as const }
        : { collection_method: "send_invoice" as const, days_until_due: input.invoiceDueDays }),
      expand: ["latest_invoice"],
    },
    { idempotencyKey: input.idempotencyKey },
  );
}

/** Removes any scheduled renewal change. The live subscription is unaffected. */
export async function releaseSchedule(stripe: Stripe, stripeSub: Stripe.Subscription): Promise<boolean> {
  const scheduleId = stripeId(stripeSub.schedule);
  if (!scheduleId) return false;
  const schedule = await stripe.subscriptionSchedules.retrieve(scheduleId);
  if (schedule.status !== "active" && schedule.status !== "not_started") return false;
  await stripe.subscriptionSchedules.release(scheduleId);
  return true;
}

/** Switches the subscription to a new price at its next renewal, replacing any earlier schedule. */
export async function schedulePriceAtRenewal(
  stripe: Stripe,
  stripeSub: Stripe.Subscription,
  input: {
    priceId: string;
    cycle: BillingCycle;
    metadata: Record<string, string>;
    /** Copied onto the subscription when the new price starts. */
    renewalMetadata?: Record<string, string>;
    extraItems?: Array<{ price: string; quantity: number }>;
  },
): Promise<{ scheduleId: string; effectiveAt: Date }> {
  if (stripeSub.cancel_at_period_end) {
    throw new BillingError(409, "Reactivate the subscription before scheduling a change", "CANCELING");
  }
  await releaseSchedule(stripe, stripeSub);
  const schedule = await stripe.subscriptionSchedules.create({ from_subscription: stripeSub.id });
  const now = schedule.phases[0];
  const keep = {
    automatic_tax: now.automatic_tax ? { enabled: now.automatic_tax.enabled } : undefined,
    collection_method: now.collection_method ?? undefined,
    invoice_settings:
      now.invoice_settings?.days_until_due != null
        ? { days_until_due: now.invoice_settings.days_until_due }
        : undefined,
    discounts: now.discounts
      .map((d) =>
        d.discount
          ? { discount: stripeId(d.discount)! }
          : d.coupon
            ? { coupon: stripeId(d.coupon)! }
            : null,
      )
      .filter((d): d is { discount: string } | { coupon: string } => d !== null),
    default_payment_method: stripeId(now.default_payment_method) ?? undefined,
    metadata: now.metadata ?? undefined,
  };
  await stripe.subscriptionSchedules.update(schedule.id, {
    end_behavior: "release",
    proration_behavior: "none",
    metadata: input.metadata,
    phases: [
      {
        ...keep,
        items: now.items.map((i) => ({ price: stripeId(i.price)!, quantity: i.quantity ?? 1 })),
        start_date: now.start_date,
        end_date: now.end_date,
        proration_behavior: "none",
      },
      {
        ...keep,
        ...(input.renewalMetadata ? { metadata: input.renewalMetadata } : {}),
        items: [{ price: input.priceId, quantity: 1 }, ...(input.extraItems ?? [])],
        duration: { interval: interval(input.cycle), interval_count: 1 },
        proration_behavior: "none",
        // Without this Stripe backdates the new interval to the old anchor and never bills for it.
        ...(cycleOfPrice(subscriptionItem(stripeSub).price) !== input.cycle
          ? { billing_cycle_anchor: "phase_start" as const }
          : {}),
      },
    ],
  });
  return { scheduleId: schedule.id, effectiveAt: new Date(now.end_date * 1000) };
}

/** Where the customer can finish paying an outstanding invoice. */
export function paymentUrlOf(invoice: unknown): string | null {
  return typeof invoice === "object" && invoice
    ? ((invoice as Stripe.Invoice).hosted_invoice_url ?? null)
    : null;
}

export function quotePriceKey(quote: Pick<BillingQuote, "id">): string {
  return `managed-quote-price-${quote.id}`;
}
