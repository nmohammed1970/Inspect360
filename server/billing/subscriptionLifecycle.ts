import { eq, sql } from "drizzle-orm";
import { db } from "../db";
import { getUncachableStripeClient } from "../stripeClient";
import {
  billingSubscriptions,
  billingTopupPacks,
} from "@shared/billingCatalogSchema";
import { storage as appStorage } from "../storage";
import * as catalog from "./catalogService";
import { BillingError } from "./billingErrors";
import { grantPdfCredits } from "./creditRules";
import { stripeId } from "./managedUnitStripe";
import {
  getPurchasablePlan,
  partnerDiscounts,
  planMetadata,
  stripePriceForPlan,
  syncPlanSubscription,
  withOnlyOneCheckout,
} from "./planSubscription";
import { ensureCataloguePrice } from "./stripePrices";

function requireUrl(url: string, label: string) {
  if (!url || !/^https?:\/\//i.test(url)) {
    const err: any = new Error(`${label} must be an absolute URL`);
    err.status = 400;
    throw err;
  }
}

function isStripeTaxConfigError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || "").toLowerCase();
  return (
    msg.includes("head office address") ||
    msg.includes("automatic tax") ||
    msg.includes("tax calculation") ||
    ((err as any)?.code === "tax_settings_invalid" ||
      (err as any)?.raw?.code === "tax_settings_invalid")
  );
}

function isStripeIdempotencyMismatch(err: unknown): boolean {
  const msg = String((err as any)?.message || err || "").toLowerCase();
  return msg.includes("keys for idempotent requests can only be used with the same parameters");
}

function checkoutRequestOptions(
  requestOptions: { idempotencyKey?: string } | undefined,
  suffix: string,
) {
  if (!requestOptions?.idempotencyKey) return requestOptions;
  return { idempotencyKey: `${requestOptions.idempotencyKey}-${suffix}` };
}

/**
 * Create a Checkout Session with Stripe Tax when available.
 * - STRIPE_AUTOMATIC_TAX=false → never enable tax
 * - STRIPE_AUTOMATIC_TAX=true → require tax (fail if Stripe Tax is not configured)
 * - unset → try tax, then fall back without tax if Stripe Tax head-office/settings are missing
 */
export async function createCheckoutSessionWithOptionalTax(
  stripe: Awaited<ReturnType<typeof getUncachableStripeClient>>,
  params: Record<string, unknown>,
  requestOptions?: { idempotencyKey?: string },
) {
  const flag = (process.env.STRIPE_AUTOMATIC_TAX || "").trim().toLowerCase();
  const forceOff = flag === "false" || flag === "0" || flag === "off";
  const forceOn = flag === "true" || flag === "1" || flag === "on";

  const withoutTax = { ...params };
  const withTax = {
    ...params,
    automatic_tax: { enabled: true },
    customer_update: { address: "auto", name: "auto" },
    tax_id_collection: { enabled: true },
  };

  const createSession = async (
    sessionParams: Record<string, unknown>,
    suffix: string,
  ) => {
    try {
      return await stripe.checkout.sessions.create(
        sessionParams as any,
        checkoutRequestOptions(requestOptions, suffix),
      );
    } catch (err) {
      if (!isStripeIdempotencyMismatch(err) || !requestOptions?.idempotencyKey) throw err;
      return stripe.checkout.sessions.create(
        sessionParams as any,
        checkoutRequestOptions(requestOptions, `${suffix}-${Date.now()}`),
      );
    }
  };

  if (forceOff) {
    return createSession(withoutTax, "notax");
  }

  try {
    return await createSession(withTax, "tax");
  } catch (err) {
    if (forceOn || !isStripeTaxConfigError(err)) throw err;
    console.warn(
      "[billing] Stripe Tax not configured (head office / tax settings). Creating checkout without automatic_tax. Set STRIPE_AUTOMATIC_TAX=false to silence, or configure https://dashboard.stripe.com/test/settings/tax",
    );
    return createSession(withoutTax, "notax");
  }
}

export async function ensureStripeCustomer(orgId: string, email: string): Promise<string> {
  const [sub] = await db
    .select()
    .from(billingSubscriptions)
    .where(eq(billingSubscriptions.organizationId, orgId))
    .limit(1);
  if (sub?.stripeCustomerId) return sub.stripeCustomerId;

  const org = await appStorage.getOrganization(orgId);
  const stripe = await getUncachableStripeClient();
  const customer = await stripe.customers.create({
    email,
    name: org?.name || undefined,
    metadata: { organizationId: orgId },
  });

  // If two requests got here together, both use whichever customer was saved first.
  const [saved] = await db
    .insert(billingSubscriptions)
    .values({
      organizationId: orgId,
      // Placeholder until checkout.session.completed sets the real plan
      planCode: "pending",
      cycle: "yearly",
      status: "incomplete",
      stripeCustomerId: customer.id,
    })
    .onConflictDoUpdate({
      target: billingSubscriptions.organizationId,
      set: {
        stripeCustomerId: sql`coalesce(${billingSubscriptions.stripeCustomerId}, ${customer.id})`,
        updatedAt: new Date(),
      },
    })
    .returning();

  return saved.stripeCustomerId!;
}

export async function createCheckoutSession(input: {
  organizationId: string;
  userId: string;
  email: string;
  planCode: string;
  cycle: "monthly" | "yearly";
  successUrl: string;
  cancelUrl: string;
}) {
  requireUrl(input.successUrl, "successUrl");
  requireUrl(input.cancelUrl, "cancelUrl");
  if (input.planCode.startsWith("pm_")) {
    const err: any = new Error("Operator checkout uses managed-unit pricing. Choose a unit quantity instead of a plan.");
    err.status = 400;
    throw err;
  }
  const choice = { planCode: input.planCode, cycle: input.cycle };
  const target = await getPurchasablePlan(choice);
  await db
    .insert(billingSubscriptions)
    .values({
      organizationId: input.organizationId,
      planCode: "pending",
      cycle: input.cycle,
      status: "incomplete",
      pricingModel: "legacy",
      customerSegment: "inspection_company",
    })
    .onConflictDoNothing({ target: billingSubscriptions.organizationId });
  const customerId = await ensureStripeCustomer(input.organizationId, input.email);
  const metadata = planMetadata(input.organizationId, choice, target.priceVersionId);
  const discounts = await partnerDiscounts(input.organizationId);

  const session = await withOnlyOneCheckout(input.organizationId, customerId, async (stripe) => {
    const price = await stripePriceForPlan(stripe, choice, target);
    // No purchase/subscribe trial — paid billing starts immediately (signup org trial is separate).
    return createCheckoutSessionWithOptionalTax(stripe, {
      mode: "subscription",
      customer: customerId,
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      line_items: [{ price: price.id, quantity: 1 }],
      subscription_data: { metadata },
      metadata: { ...metadata, amountMinor: String(target.amountMinor), purpose: "plan_subscribe" },
      ...discounts,
    });
  });

  await catalog.writeBillingAudit({
    actorType: "user",
    actorId: input.userId,
    organizationId: input.organizationId,
    action: "checkout.created",
    entityType: "checkout_session",
    entityId: session.id,
    after: { planCode: input.planCode, cycle: input.cycle },
  });

  return { url: session.url, sessionId: session.id };
}

export async function createTopupCheckout(input: {
  organizationId: string;
  userId: string;
  email: string;
  packCode: string;
  successUrl: string;
  cancelUrl: string;
}) {
  requireUrl(input.successUrl, "successUrl");
  requireUrl(input.cancelUrl, "cancelUrl");

  const [pack] = await db
    .select()
    .from(billingTopupPacks)
    .where(eq(billingTopupPacks.code, input.packCode))
    .limit(1);
  // Managed-unit customers have their own price list; the general catalogue only fills its gaps.
  const [orgSub] = await db
    .select()
    .from(billingSubscriptions)
    .where(eq(billingSubscriptions.organizationId, input.organizationId))
    .limit(1);
  if (pack && orgSub?.pricingModel === "managed_unit") {
    const { getCreditPacks } = await import("./creditPacks");
    const own = await getCreditPacks();
    if (pack.kind !== "sms" || own.sms.length > 0) {
      throw new BillingError(400, "Choose one of the credit packs shown for your subscription");
    }
  }
  if (!pack || !pack.enabled) {
    const err: any = new Error("Top-up pack not found");
    err.status = 404;
    throw err;
  }

  const stripe = await getUncachableStripeClient();
  const price = await ensureCataloguePrice(stripe, {
    lookupKey: pack.stripeLookupKey || pack.code,
    amountMinor: pack.amountMinor,
    cycle: null,
    productName: pack.name,
    metadata: { packCode: pack.code, kind: pack.kind },
  });

  const customerId = await ensureStripeCustomer(input.organizationId, input.email);
  const session = await createCheckoutSessionWithOptionalTax(stripe, {
    mode: "payment",
    customer: customerId,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    line_items: [{ price: price.id, quantity: 1 }],
    metadata: {
      organizationId: input.organizationId,
      packCode: pack.code,
      creditKind: pack.kind,
      quantity: String(pack.quantity),
      amountMinor: String(pack.amountMinor),
      billingV2: "true",
      purpose: "topup",
    },
  });

  return { url: session.url, sessionId: session.id };
}

export async function createPortalSession(input: {
  organizationId: string;
  returnUrl: string;
}) {
  requireUrl(input.returnUrl, "returnUrl");
  const [sub] = await db
    .select()
    .from(billingSubscriptions)
    .where(eq(billingSubscriptions.organizationId, input.organizationId))
    .limit(1);
  if (!sub?.stripeCustomerId) {
    const err: any = new Error("No Stripe customer for this organization");
    err.status = 400;
    throw err;
  }
  const stripe = await getUncachableStripeClient();
  const session = await stripe.billingPortal.sessions.create({
    customer: sub.stripeCustomerId,
    return_url: input.returnUrl,
  });
  return { url: session.url };
}

/**
 * Finalize a Checkout Session after the user returns from Stripe.
 * Used when webhooks are delayed/missing (common on localhost).
 * Idempotent with applyCheckoutCompletedFromStripe / grantKeys.
 */
export async function confirmCheckoutSessionFromClient(input: {
  organizationId: string;
  sessionId: string;
}) {
  if (!input.sessionId || !/^cs_[a-zA-Z0-9]+/.test(input.sessionId)) {
    const err: any = new Error("Invalid checkout session id");
    err.status = 400;
    throw err;
  }
  const stripe = await getUncachableStripeClient();
  const session = await stripe.checkout.sessions.retrieve(input.sessionId);
  if (!session) {
    const err: any = new Error("Checkout session not found");
    err.status = 404;
    throw err;
  }
  const metaOrg = session.metadata?.organizationId;
  if (metaOrg !== input.organizationId) {
    const err: any = new Error("Checkout session does not belong to this organization");
    err.status = 403;
    throw err;
  }
  if (session.status !== "complete" && session.payment_status === "unpaid" && session.mode !== "subscription") {
    const err: any = new Error("Checkout is not complete yet");
    err.status = 409;
    throw err;
  }
  // Subscriptions can be complete with payment_status "no_payment_required" (legacy) or paid immediately.
  if (session.status && session.status !== "complete") {
    const err: any = new Error(`Checkout status is ${session.status}`);
    err.status = 409;
    throw err;
  }

  const result = await applyCheckoutCompletedFromStripe(session);
  if (result.status === "incomplete") {
    throw new BillingError(409, "This payment has not finished yet. Try again in a minute.");
  }
  if (result.status === "duplicate") {
    throw new BillingError(409, "You already have a subscription. We have asked our team to review this second payment.");
  }
  if (result.status === "ended") throw new BillingError(409, "That subscription has ended.");
  return {
    ...result,
    sessionStatus: session.status,
    paymentStatus: session.payment_status,
    mode: session.mode,
  };
}

export async function applyCheckoutCompletedFromStripe(
  session: any,
): Promise<{ handled: boolean; type?: string; fulfilled?: boolean; status?: string }> {
  if (session?.metadata?.billingV2 !== "true") return { handled: false };
  const orgId = session.metadata.organizationId as string;
  if (!orgId) return { handled: false };

  if (session.metadata.purpose === "credit_pack") {
    const { fulfilTopupSession } = await import("./creditPacks");
    return { handled: true, type: "credit_pack", fulfilled: await fulfilTopupSession(session) };
  }

  const isTopup = session.metadata.purpose === "topup" || session.metadata.managedUnitTopup === "true";
  // Slower payment methods complete checkout first; async_payment_succeeded follows once paid.
  if (isTopup && session.payment_status !== "paid") return { handled: true, type: "awaiting_payment" };

  // Checkouts opened before credit packs were introduced.
  if (session.metadata.managedUnitTopup === "true") {
    await grantPdfCredits({
      organizationId: orgId,
      kind: "inspection",
      quantity: Number(session.metadata.quantity),
      source: "topup",
      expiryMonths: 12,
      metadata: { grantKey: `managed-topup:${session.id}`, origin: "purchased", sessionId: session.id },
    });
    return { handled: true, type: "managed_topup" };
  }

  if (session.metadata.purpose === "topup") {
    const quantity = Number(session.metadata.quantity || 0);
    const kind = (session.metadata.creditKind || "inspection") as "inspection" | "sms";
    const packCode = session.metadata.packCode as string;
    await grantPdfCredits({
      organizationId: orgId,
      kind,
      quantity,
      source: "topup",
      expiryMonths: 12,
      metadata: {
        packCode,
        sessionId: session.id,
        paymentIntentId:
          typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id,
        grantKey: `topup:${session.id}`,
      },
    });
    return { handled: true, type: "topup" };
  }

  if (session.metadata.managedUnit === "true") {
    const { syncManagedSubscription } = await import("./managedUnitSubscription");
    const { ensureOperatorOnManagedUnit } = await import("./managedUnitService");
    await ensureOperatorOnManagedUnit(orgId);
    await syncManagedSubscription(orgId, {
      stripeSubscriptionId:
        typeof session.subscription === "string" ? session.subscription : session.subscription?.id,
    });
    return { handled: true, type: "managed_unit" };
  }

  if (session.metadata.purpose === "plan_subscribe" || session.mode === "subscription") {
    const stripeSubscriptionId = stripeId(session.subscription);
    if (!stripeSubscriptionId) return { handled: true, type: "subscribe", status: "incomplete" };
    const synced = await syncPlanSubscription(orgId, { stripeSubscriptionId });
    if (!synced) return { handled: false };
    if (synced.status === "synced") await accrueCommissionForPaidInvoices(orgId, stripeSubscriptionId);
    return { handled: true, type: "subscribe", status: synced.status };
  }

  return { handled: false };
}

/** Covers an invoice.paid that arrived before the plan was known. Repeatable, and never blocks billing. */
async function accrueCommissionForPaidInvoices(organizationId: string, stripeSubscriptionId: string) {
  try {
    const [sub] = await db
      .select()
      .from(billingSubscriptions)
      .where(eq(billingSubscriptions.organizationId, organizationId))
      .limit(1);
    const stripe = await getUncachableStripeClient();
    const paid = await stripe.invoices.list({ subscription: stripeSubscriptionId, status: "paid", limit: 3 });
    const { tryAccruePartnerCommissionForPaidInvoice } = await import("../partnerProgramme/billingHooks");
    for (const invoice of paid.data) {
      if (invoice.amount_paid <= 0) continue;
      await tryAccruePartnerCommissionForPaidInvoice({
        invoice,
        organizationId,
        planCode: sub.planCode,
        cycle: sub.cycle === "monthly" ? "monthly" : "yearly",
        periodStart: sub.periodStart,
        periodEnd: sub.periodEnd,
      });
    }
  } catch (error) {
    console.warn("[billing] partner commission retry after checkout failed:", error);
  }
}
