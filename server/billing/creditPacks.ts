import type Stripe from "stripe";
import { and, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { db } from "../db";
import {
  billingOrgSettings,
  billingQuotes,
  billingTopupPacks,
  type BillingQuote,
  type BillingSubscription,
} from "@shared/billingCatalogSchema";
import {
  describeInspectionPacks,
  describeSmsPacks,
  priceInspectionPack,
  priceSmsPack,
  type PackPrice,
} from "@shared/managedUnitPricing";
import { addBillingMonthsUtc, billingNowUtc } from "@shared/billingClock";
import { getUncachableStripeClient } from "../stripeClient";
import { subscriptionService } from "../subscriptionService";
import { BillingError } from "./billingErrors";
import { getBalances, type CreditKind } from "./creditRules";
import { stripeId } from "./managedUnitStripe";
import { hasLiveSubscription, loadSubscription, updateQuote } from "./managedUnitSubscription";
import { withOrgBillingLock } from "./orgLock";
import { alertOwners } from "./ownerAlerts";
import { getActivePricing } from "./pricingVersions";
import * as catalog from "./catalogService";

export const PURCHASED_EXPIRY_MONTHS = 12;
const TOPUP_KINDS = ["inspection_topup", "sms_topup", "auto_topup"];
const AUTO_RETRY_HOURS = 24;

export function parseCreditKind(value: unknown): CreditKind {
  if (value === undefined || value === "inspection") return "inspection";
  if (value === "sms") return "sms";
  throw new BillingError(400, "Choose AI inspection or SMS credits");
}

/** Packs sold to managed-unit customers. An empty SMS list means the general catalogue applies. */
export async function getCreditPacks() {
  const { configJson, id } = await getActivePricing();
  return {
    pricingVersionId: id,
    inspection: describeInspectionPacks(configJson),
    sms: describeSmsPacks(configJson),
    singleInspectionMinor: configJson.extraInspectionMinor,
    /** With no pack list, any whole quantity is sold at the single price. */
    anyInspectionQuantity: configJson.inspectionPacks.length === 0,
    expiryMonths: PURCHASED_EXPIRY_MONTHS,
  };
}

async function pricePack(kind: CreditKind, quantity: unknown): Promise<PackPrice & { pricingVersionId: string }> {
  const { configJson, id } = await getActivePricing();
  if (kind === "sms" && configJson.smsPackSizes.length === 0) {
    throw new BillingError(400, "Choose an SMS pack from the credit pack list");
  }
  const pack = kind === "sms" ? priceSmsPack(quantity, configJson) : priceInspectionPack(quantity, configJson);
  return { ...pack, pricingVersionId: id };
}

export async function quoteTopup(input: { organizationId: string; kind: CreditKind; quantity: unknown }) {
  const pack = await pricePack(input.kind, input.quantity);
  const balances = await getBalances(input.organizationId);
  const currentBalance = balances[input.kind];
  return {
    kind: input.kind,
    ...pack,
    currency: "GBP" as const,
    currentBalance,
    balanceAfter: currentBalance + pack.quantity,
    expiresAt: addBillingMonthsUtc(billingNowUtc(), PURCHASED_EXPIRY_MONTHS).toISOString(),
  };
}

const describePack = (kind: CreditKind, quantity: number) =>
  `${quantity.toLocaleString("en-GB")} ${kind === "sms" ? "SMS" : "AI inspection"} credit${quantity === 1 ? "" : "s"}`;

/** Starts a purchase the customer has explicitly agreed to. Credits arrive only once it is paid. */
export async function createTopupCheckout(input: {
  organizationId: string;
  actorId: string;
  email: string;
  kind: CreditKind;
  quantity: unknown;
  consent: unknown;
  successUrl: string;
  cancelUrl: string;
}) {
  if (input.consent !== true) throw new BillingError(400, "Confirm the purchase before paying", "CONSENT_REQUIRED");
  const pack = await pricePack(input.kind, input.quantity);
  const [quote] = await db
    .insert(billingQuotes)
    .values({
      organizationId: input.organizationId,
      kind: `${input.kind}_topup`,
      afterAmountMinor: pack.amountMinor,
      totalMinor: pack.amountMinor,
      additionalCredits: pack.quantity,
      pricingVersionId: pack.pricingVersionId,
      createdBy: input.actorId,
      acceptedBy: input.actorId,
      acceptedAt: new Date(),
      status: "pending_payment",
      payloadJson: { creditKind: input.kind },
    })
    .returning();
  const stripe = await getUncachableStripeClient();
  const { createCheckoutSessionWithOptionalTax, ensureStripeCustomer } = await import("./subscriptionLifecycle");
  const metadata = {
    billingV2: "true",
    purpose: "credit_pack",
    organizationId: input.organizationId,
    quoteId: quote.id,
  };
  const name = describePack(input.kind, pack.quantity);
  const session = await createCheckoutSessionWithOptionalTax(
    stripe,
    {
      mode: "payment",
      // Customers are quoted and charged in pounds, wherever they pay from.
      adaptive_pricing: { enabled: false },
      customer: await ensureStripeCustomer(input.organizationId, input.email),
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "gbp",
            unit_amount: pack.amountMinor,
            tax_behavior: "exclusive",
            product_data: { name },
          },
        },
      ],
      invoice_creation: { enabled: true, invoice_data: { metadata, description: name } },
      payment_intent_data: { metadata },
      metadata,
    },
    { idempotencyKey: `credit-pack-${quote.id}` },
  );
  await updateQuote(db, quote.id, { providerSessionId: session.id });
  return { url: session.url, sessionId: session.id, quoteId: quote.id };
}

/** Adds the credits for a paid purchase. However many times payment is reported, they arrive once. */
export async function fulfilTopup(
  quoteId: string,
  payment: { paymentIntentId?: string | null; invoiceId?: string | null },
): Promise<boolean> {
  const fulfilled = await db.transaction(async (tx) => {
    const [quote] = await tx.select().from(billingQuotes).where(eq(billingQuotes.id, quoteId)).for("update");
    if (!quote?.organizationId || !TOPUP_KINDS.includes(quote.kind) || quote.status === "applied") return null;
    const kind = parseCreditKind(quote.payloadJson?.creditKind);
    const quantity = quote.additionalCredits!;
    await subscriptionService.grantCredits(
      quote.organizationId,
      quantity,
      "topup",
      addBillingMonthsUtc(billingNowUtc(), PURCHASED_EXPIRY_MONTHS),
      {
        grantKey: `credit-pack:${quote.id}`,
        creditKind: kind,
        kind,
        origin: "purchased",
        topupOrderId: quote.id,
        createdBy: quote.acceptedBy || undefined,
        paymentIntentId: payment.paymentIntentId || undefined,
        invoiceId: payment.invoiceId || undefined,
        amountMinor: quote.afterAmountMinor,
      },
      Math.round(quote.afterAmountMinor! / quantity),
      tx,
    );
    await updateQuote(tx, quote.id, {
      status: "applied",
      providerInvoiceId: payment.invoiceId ?? quote.providerInvoiceId,
      payloadJson: { ...(quote.payloadJson || {}), paymentIntentId: payment.paymentIntentId ?? null },
    });
    return { organizationId: quote.organizationId, kind, quantity, automatic: quote.kind === "auto_topup" };
  });
  if (!fulfilled) return false;
  await catalog.writeBillingAudit({
    actorType: "system",
    organizationId: fulfilled.organizationId,
    action: "credit_pack.fulfilled",
    entityType: "billing_quote",
    entityId: quoteId,
    after: { kind: fulfilled.kind, quantity: fulfilled.quantity, automatic: fulfilled.automatic },
  });
  await alertOwners(fulfilled.organizationId, {
    type: `credits_added:${quoteId}`,
    title: "Credits added",
    message: `${describePack(fulfilled.kind, fulfilled.quantity)} added to your account.`,
  });
  return true;
}

export async function fulfilTopupSession(session: Stripe.Checkout.Session): Promise<boolean> {
  const quoteId = session.metadata?.quoteId;
  if (!quoteId || session.payment_status !== "paid") return false;
  return fulfilTopup(quoteId, {
    paymentIntentId: stripeId(session.payment_intent),
    invoiceId: stripeId(session.invoice),
  });
}

// ---------------------------------------------------------------------------------------------
// Automatic top-up
// ---------------------------------------------------------------------------------------------

type AutoPack = { code: string; quantity: number; amountMinor: number };

/** Managed-unit customers buy from their packs; inspection companies keep the general catalogue. */
export async function listAutoTopupPacks(sub: BillingSubscription | null): Promise<AutoPack[]> {
  if (sub?.pricingModel === "managed_unit") {
    return (await getCreditPacks()).inspection.map((p) => ({
      code: `inspection:${p.quantity}`,
      quantity: p.quantity,
      amountMinor: p.amountMinor,
    }));
  }
  const rows = await db
    .select()
    .from(billingTopupPacks)
    .where(and(eq(billingTopupPacks.kind, "inspection"), eq(billingTopupPacks.enabled, true)))
    .orderBy(billingTopupPacks.sortOrder);
  return rows.map(({ code, quantity, amountMinor }) => ({ code, quantity, amountMinor }));
}

async function loadSettings(organizationId: string) {
  const [row] = await db
    .select()
    .from(billingOrgSettings)
    .where(eq(billingOrgSettings.organizationId, organizationId))
    .limit(1);
  return row ?? null;
}

function monthStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** Purchases this calendar month that were paid or are being paid. */
async function autoSpendThisMonth(organizationId: string) {
  const [row] = await db
    .select({
      count: sql<number>`count(*)::int`,
      spentMinor: sql<number>`coalesce(sum(${billingQuotes.afterAmountMinor}), 0)::int`,
    })
    .from(billingQuotes)
    .where(
      and(
        eq(billingQuotes.organizationId, organizationId),
        eq(billingQuotes.kind, "auto_topup"),
        inArray(billingQuotes.status, ["applied", "pending_payment"]),
        gte(billingQuotes.createdAt, monthStart(billingNowUtc())),
      ),
    );
  return row;
}

const maxPerMonth = async () => Number(await catalog.getConfigValue("auto_topup_max_per_month", "3")) || 3;

export async function getAutoTopup(organizationId: string) {
  const settings = await loadSettings(organizationId);
  const sub = await loadSubscription(db, organizationId);
  const spend = await autoSpendThisMonth(organizationId);
  return {
    enabled: Boolean(settings?.autoTopupEnabled),
    packCode: settings?.autoTopupPackCode ?? null,
    threshold: settings?.autoTopupThreshold ?? 5,
    monthlyCapMinor: settings?.autoTopupMonthlyCapMinor ?? null,
    pausedReason: settings?.autoTopupPausedReason ?? null,
    spentThisMonthMinor: spend.spentMinor,
    purchasesThisMonth: spend.count,
    maxPurchasesPerMonth: await maxPerMonth(),
    packs: await listAutoTopupPacks(sub),
    canEnable: hasLiveSubscription(sub),
  };
}

export async function updateAutoTopup(input: {
  organizationId: string;
  actorId: string;
  enabled: unknown;
  packCode?: unknown;
  threshold?: unknown;
  monthlyCapMinor?: unknown;
  consent?: unknown;
}) {
  const enabled = input.enabled === true;
  let set: Partial<typeof billingOrgSettings.$inferInsert> = { autoTopupEnabled: false };
  if (enabled) {
    const sub = await loadSubscription(db, input.organizationId);
    if (!hasLiveSubscription(sub)) {
      throw new BillingError(409, "Start a paid subscription before turning on automatic top-up");
    }
    if (input.consent !== true) {
      throw new BillingError(400, "Confirm that you authorise automatic payments", "CONSENT_REQUIRED");
    }
    const pack = (await listAutoTopupPacks(sub)).find((p) => p.code === input.packCode);
    if (!pack) throw new BillingError(400, "Choose a pack to buy automatically");
    const { threshold, monthlyCapMinor } = input;
    if (!Number.isInteger(threshold) || (threshold as number) < 0 || (threshold as number) > 10_000) {
      throw new BillingError(400, "Enter the balance that triggers a purchase, between 0 and 10,000");
    }
    if (!Number.isInteger(monthlyCapMinor) || (monthlyCapMinor as number) < pack.amountMinor) {
      throw new BillingError(400, "The monthly limit must cover at least one pack");
    }
    set = {
      autoTopupEnabled: true,
      autoTopupPackCode: pack.code,
      autoTopupThreshold: threshold as number,
      autoTopupMonthlyCapMinor: monthlyCapMinor as number,
      autoTopupConsentAt: new Date(),
      autoTopupConsentBy: input.actorId,
      autoTopupPausedReason: null,
    };
  }
  const before = await loadSettings(input.organizationId);
  await db
    .insert(billingOrgSettings)
    .values({ organizationId: input.organizationId, ...set })
    .onConflictDoUpdate({ target: billingOrgSettings.organizationId, set: { ...set, updatedAt: new Date() } });
  await catalog.writeBillingAudit({
    actorType: "user",
    actorId: input.actorId,
    organizationId: input.organizationId,
    action: enabled ? "auto_topup.enabled" : "auto_topup.disabled",
    before: before && { enabled: before.autoTopupEnabled, packCode: before.autoTopupPackCode },
    after: set,
  });
  return getAutoTopup(input.organizationId);
}

/** Reserves one automatic purchase, or says why none is due. */
async function claimAutoTopup(organizationId: string): Promise<BillingQuote | { reason: string }> {
  return withOrgBillingLock(organizationId, async (tx) => {
    const settings = await loadSettings(organizationId);
    if (!settings?.autoTopupEnabled || !settings.autoTopupPackCode) return { reason: "disabled" };
    const balances = await getBalances(organizationId);
    if (balances.inspection > settings.autoTopupThreshold) return { reason: "balance_ok" };
    const sub = await loadSubscription(tx, organizationId);
    if (!sub?.stripeCustomerId || sub.status !== "active") return { reason: "no_active_subscription" };
    const pack = (await listAutoTopupPacks(sub)).find((p) => p.code === settings.autoTopupPackCode);
    if (!pack) return { reason: "pack_unavailable" };

    const spend = await autoSpendThisMonth(organizationId);
    if (spend.count >= (await maxPerMonth())) return { reason: "monthly_count_reached" };
    const cap = settings.autoTopupMonthlyCapMinor;
    if (cap !== null && spend.spentMinor + pack.amountMinor > cap) return { reason: "monthly_cap_reached" };
    const [recentFailure] = await tx
      .select({ id: billingQuotes.id })
      .from(billingQuotes)
      .where(
        and(
          eq(billingQuotes.organizationId, organizationId),
          eq(billingQuotes.kind, "auto_topup"),
          eq(billingQuotes.status, "failed"),
          gte(billingQuotes.updatedAt, new Date(Date.now() - AUTO_RETRY_HOURS * 60 * 60 * 1000)),
        ),
      )
      .limit(1);
    if (recentFailure) return { reason: "recent_failure" };

    // A partial unique index allows one open automatic purchase per organisation.
    const [quote] = await tx
      .insert(billingQuotes)
      .values({
        organizationId,
        kind: "auto_topup",
        afterAmountMinor: pack.amountMinor,
        totalMinor: pack.amountMinor,
        additionalCredits: pack.quantity,
        status: "pending_payment",
        acceptedBy: settings.autoTopupConsentBy,
        acceptedAt: settings.autoTopupConsentAt,
        payloadJson: { creditKind: "inspection", packCode: pack.code, stripeSubscriptionId: sub.stripeSubscriptionId },
      })
      .onConflictDoNothing()
      .returning();
    return quote ?? { reason: "already_in_progress" };
  });
}

async function closeAutoTopup(quote: BillingQuote, reason: string) {
  await updateQuote(db, quote.id, {
    status: "failed",
    payloadJson: { ...(quote.payloadJson || {}), failure: reason },
  });
  await db
    .update(billingOrgSettings)
    .set({ autoTopupPausedReason: "The last automatic payment failed. We will try again after 24 hours.", updatedAt: new Date() })
    .where(eq(billingOrgSettings.organizationId, quote.organizationId!));
  await alertOwners(quote.organizationId!, {
    type: "auto_topup_failed",
    title: "Automatic top-up failed",
    message: "We could not take payment for more AI inspection credits. Check your payment method in Billing.",
  });
}

async function chargeAutoTopup(quote: BillingQuote): Promise<"charged" | "failed"> {
  const stripe = await getUncachableStripeClient();
  let invoiceId: string | null = null;
  try {
    const stripeSub = quote.payloadJson?.stripeSubscriptionId
      ? await stripe.subscriptions.retrieve(quote.payloadJson.stripeSubscriptionId)
      : null;
    const customer = stripeId(stripeSub?.customer);
    if (!customer) throw new Error("The subscription has no Stripe customer");
    const metadata = {
      billingV2: "true",
      purpose: "credit_pack",
      organizationId: quote.organizationId!,
      quoteId: quote.id,
      auto: "true",
    };
    const invoice = await stripe.invoices.create(
      {
        customer,
        auto_advance: false,
        collection_method: "charge_automatically",
        pending_invoice_items_behavior: "exclude",
        default_payment_method: stripeId(stripeSub?.default_payment_method) ?? undefined,
        automatic_tax: { enabled: Boolean(stripeSub?.automatic_tax?.enabled) },
        metadata,
      },
      { idempotencyKey: `auto-topup-invoice-${quote.id}` },
    );
    invoiceId = invoice.id!;
    await updateQuote(db, quote.id, { providerInvoiceId: invoiceId });
    await stripe.invoiceItems.create(
      {
        customer,
        invoice: invoiceId,
        currency: "gbp",
        amount: quote.afterAmountMinor!,
        tax_behavior: "exclusive",
        description: `Automatic top-up: ${describePack("inspection", quote.additionalCredits!)}`,
      },
      { idempotencyKey: `auto-topup-item-${quote.id}` },
    );
    await stripe.invoices.finalizeInvoice(invoiceId, { auto_advance: false });
    const paid = await stripe.invoices.pay(invoiceId, { off_session: true });
    if (paid.status !== "paid") throw new Error(`Invoice is ${paid.status}`);
    await fulfilTopup(quote.id, { invoiceId });
    await db
      .update(billingOrgSettings)
      .set({ autoTopupPausedReason: null, updatedAt: new Date() })
      .where(eq(billingOrgSettings.organizationId, quote.organizationId!));
    return "charged";
  } catch (error: any) {
    console.error(`[billing] automatic top-up ${quote.id} failed:`, error?.message || error);
    return settleAutoTopup({ ...quote, providerInvoiceId: invoiceId }, String(error?.message || error));
  }
}

/** Asks Stripe what really happened, then either adds the credits or voids the bill. Never both. */
async function settleAutoTopup(quote: BillingQuote, reason: string): Promise<"charged" | "failed"> {
  if (quote.providerInvoiceId) {
    const stripe = await getUncachableStripeClient();
    const invoice = await stripe.invoices.retrieve(quote.providerInvoiceId);
    if (invoice.status === "paid") {
      await fulfilTopup(quote.id, { invoiceId: invoice.id });
      return "charged";
    }
    if (invoice.status === "open") await stripe.invoices.voidInvoice(invoice.id!);
    else if (invoice.status === "draft") await stripe.invoices.del(invoice.id!);
  }
  await closeAutoTopup(quote, reason);
  return "failed";
}

/** Buys the chosen pack when the balance has reached the trigger. Off unless an owner turned it on. */
export async function maybeAutoTopup(
  organizationId: string,
): Promise<{ triggered: boolean; charged: boolean; reason?: string }> {
  const claim = await claimAutoTopup(organizationId);
  if ("reason" in claim) return { triggered: false, charged: false, reason: claim.reason };
  const charged = (await chargeAutoTopup(claim)) === "charged";
  return { triggered: true, charged, reason: charged ? undefined : "payment_failed" };
}

/** Finishes purchases whose webhook or request was interrupted. */
export async function settleTopups() {
  const stuck = await db
    .select()
    .from(billingQuotes)
    .where(
      and(
        eq(billingQuotes.status, "pending_payment"),
        inArray(billingQuotes.kind, [...TOPUP_KINDS, "subscription", "enterprise"]),
        lt(billingQuotes.createdAt, new Date(Date.now() - 10 * 60 * 1000)),
      ),
    );
  const stripe = stuck.length ? await getUncachableStripeClient() : null;
  for (const quote of stuck) {
    try {
      if (quote.kind === "auto_topup") {
        await settleAutoTopup(quote, "interrupted");
      } else if (quote.providerSessionId) {
        const session = await stripe!.checkout.sessions.retrieve(quote.providerSessionId);
        if (session.status === "expired") {
          await (await import("./managedUnitService")).closeExpiredCheckout(session);
        } else if (session.status === "complete" && TOPUP_KINDS.includes(quote.kind)) {
          await fulfilTopupSession(session);
        } else if (session.status === "complete" && session.subscription) {
          const { syncManagedSubscription } = await import("./managedUnitSubscription");
          await syncManagedSubscription(quote.organizationId!, {
            stripeSubscriptionId: stripeId(session.subscription),
          });
        }
      }
    } catch (error) {
      console.error(`[billing] could not settle ${quote.kind} ${quote.id}:`, error);
    }
  }
}
