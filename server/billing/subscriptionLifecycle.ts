import { eq } from "drizzle-orm";
import { db } from "../db";
import { getUncachableStripeClient } from "../stripeClient";
import {
  billingOrgSettings,
  billingPlanPrices,
  billingPlans,
  billingSubscriptions,
  billingTopupPacks,
} from "@shared/billingCatalogSchema";
import { storage as appStorage } from "../storage";
import * as catalog from "./catalogService";
import {
  grantPdfCredits,
  grantPlanIncludedCredits,
  planPeriodGrantKey,
  expireTrialCredits,
} from "./creditRules";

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

async function ensureStripeCustomer(orgId: string, email: string): Promise<string> {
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

  await db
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
      set: { stripeCustomerId: customer.id, updatedAt: new Date() },
    });

  return customer.id;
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
  if (input.planCode.startsWith("ai_")) {
    const [existingForAi] = await db
      .select()
      .from(billingSubscriptions)
      .where(eq(billingSubscriptions.organizationId, input.organizationId))
      .limit(1);
    if (!existingForAi) {
      await db.insert(billingSubscriptions).values({
        organizationId: input.organizationId,
        planCode: "pending",
        cycle: input.cycle,
        status: "incomplete",
        pricingModel: "legacy",
        customerSegment: "inspection_company",
      });
    }
  }

  // Existing paid/trial subscribers must change plan in-place — a second Checkout
  // session creates a duplicate Stripe subscription and often fails payment.
  const [existingSub] = await db
    .select()
    .from(billingSubscriptions)
    .where(eq(billingSubscriptions.organizationId, input.organizationId))
    .limit(1);
  if (
    existingSub?.stripeSubscriptionId &&
    (existingSub.status === "active" || existingSub.status === "trialing") &&
    existingSub.planCode &&
    existingSub.planCode !== "pending"
  ) {
    const err: any = new Error(
      "You already have an active subscription. Use change-plan to upgrade or downgrade.",
    );
    err.status = 409;
    err.code = "USE_CHANGE_PLAN";
    throw err;
  }

  const [plan] = await db
    .select()
    .from(billingPlans)
    .where(eq(billingPlans.code, input.planCode))
    .limit(1);
  if (!plan || !plan.enabled) {
    const err: any = new Error("Plan not found");
    err.status = 404;
    throw err;
  }
  if (plan.enquireOnly) {
    const err: any = new Error("This plan requires an enquiry");
    err.status = 400;
    throw err;
  }
  if (plan.code === "ai_payg") {
    const err: any = new Error("Use top-up checkout for Pay as you go packs");
    err.status = 400;
    throw err;
  }

  const published = await catalog.getPublishedVersion();
  if (!published) {
    const err: any = new Error("No published price version");
    err.status = 400;
    throw err;
  }

  const priceRows = await db
    .select()
    .from(billingPlanPrices)
    .where(eq(billingPlanPrices.versionId, published.id));
  const price = priceRows.find(
    (r) => r.planCode === input.planCode && r.cycle === input.cycle,
  );

  if (!price || !price.stripeLookupKey) {
    const err: any = new Error("Price or Stripe lookup key missing for plan");
    err.status = 400;
    throw err;
  }

  const stripe = await getUncachableStripeClient();
  const prices = await stripe.prices.list({ lookup_keys: [price.stripeLookupKey], limit: 1 });
  let stripePriceId = prices.data[0]?.id;
  if (!stripePriceId) {
    // Dev fallback: create product+price from catalog so checkout works without manual Stripe setup
    const product = await stripe.products.create({
      name: `${plan.name} (${input.cycle})`,
      metadata: { planCode: plan.code, cycle: input.cycle },
    });
    const created = await stripe.prices.create({
      product: product.id,
      currency: "gbp",
      unit_amount: price.amountMinor,
      recurring: { interval: input.cycle === "yearly" ? "year" : "month" },
      lookup_key: price.stripeLookupKey,
      tax_behavior: "exclusive",
      metadata: { planCode: plan.code, cycle: input.cycle, priceVersionId: published.id },
    });
    stripePriceId = created.id;
  }

  const customerId = await ensureStripeCustomer(input.organizationId, input.email);

  // No purchase/subscribe trial — paid billing starts immediately (signup org trial is separate).
  const sessionParams: Record<string, unknown> = {
    mode: "subscription",
    customer: customerId,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    line_items: [{ price: stripePriceId, quantity: 1 }],
    subscription_data: {
      metadata: {
        organizationId: input.organizationId,
        planCode: input.planCode,
        cycle: input.cycle,
        priceVersionId: published.id,
        amountMinor: String(price.amountMinor),
        billingV2: "true",
      },
    },
    metadata: {
      organizationId: input.organizationId,
      planCode: input.planCode,
      cycle: input.cycle,
      priceVersionId: published.id,
      billingV2: "true",
      purpose: "plan_subscribe",
    },
  };

  // Partner own-licence 20% discount (private coupon; never a public promo code).
  try {
    const { partnerOwnDiscountForOrg } = await import("../partnerProgramme/discountService");
    const discount = await partnerOwnDiscountForOrg(input.organizationId);
    if (discount?.coupon) {
      sessionParams.discounts = [{ coupon: discount.coupon }];
    }
  } catch (e) {
    console.warn("[billing] partner discount skipped:", e);
  }

  const session = await createCheckoutSessionWithOptionalTax(stripe, sessionParams);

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
  auto?: boolean;
}) {
  requireUrl(input.successUrl, "successUrl");
  requireUrl(input.cancelUrl, "cancelUrl");

  const [pack] = await db
    .select()
    .from(billingTopupPacks)
    .where(eq(billingTopupPacks.code, input.packCode))
    .limit(1);
  if (!pack || !pack.enabled) {
    const err: any = new Error("Top-up pack not found");
    err.status = 404;
    throw err;
  }

  if (input.auto) {
    const max = Number(await catalog.getConfigValue("auto_topup_max_per_month", "3"));
    const monthKey = new Date().toISOString().slice(0, 7);
    const [settings] = await db
      .select()
      .from(billingOrgSettings)
      .where(eq(billingOrgSettings.organizationId, input.organizationId))
      .limit(1);
    const count =
      settings?.autoTopupMonthKey === monthKey ? settings.autoTopupCountThisMonth || 0 : 0;
    if (count >= max) {
      const err: any = new Error(`Auto top-up limited to ${max} purchases per month`);
      err.status = 400;
      throw err;
    }
  }

  const stripe = await getUncachableStripeClient();
  let stripePriceId: string | undefined;
  if (pack.stripeLookupKey) {
    const prices = await stripe.prices.list({ lookup_keys: [pack.stripeLookupKey], limit: 1 });
    stripePriceId = prices.data[0]?.id;
  }
  if (!stripePriceId) {
    const product = await stripe.products.create({
      name: pack.name,
      metadata: { packCode: pack.code, kind: pack.kind },
    });
    const created = await stripe.prices.create({
      product: product.id,
      currency: "gbp",
      unit_amount: pack.amountMinor,
      lookup_key: pack.stripeLookupKey || undefined,
      tax_behavior: "exclusive",
    });
    stripePriceId = created.id;
  }

  const customerId = await ensureStripeCustomer(input.organizationId, input.email);
  const session = await createCheckoutSessionWithOptionalTax(stripe, {
    mode: "payment",
    customer: customerId,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    line_items: [{ price: stripePriceId, quantity: 1 }],
    metadata: {
      organizationId: input.organizationId,
      packCode: pack.code,
      creditKind: pack.kind,
      quantity: String(pack.quantity),
      amountMinor: String(pack.amountMinor),
      auto: input.auto ? "true" : "false",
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
  if (metaOrg && metaOrg !== input.organizationId) {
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
  return {
    ...result,
    sessionStatus: session.status,
    paymentStatus: session.payment_status,
    mode: session.mode,
  };
}

export async function applyCheckoutCompletedFromStripe(session: any) {
  if (session?.metadata?.billingV2 !== "true") return { handled: false };
  const orgId = session.metadata.organizationId as string;
  if (!orgId) return { handled: false };

  if (session.metadata.managedUnitTopup === "true") {
    const quantity = Number(session.metadata.quantity || 0);
    const { grantPurchasedInspections } = await import("./managedUnitService");
    const existing = await (await import("../storage")).storage.getCreditBatchesByOrganization(orgId);
    const already = existing.some((b: any) => {
      const meta = (b.metadataJson || {}) as Record<string, unknown>;
      return meta.sessionId === session.id || meta.grantKey === `managed-topup:${session.id}`;
    });
    if (!already && quantity > 0) {
      await grantPurchasedInspections(orgId, quantity, session.id);
    }
    return { handled: true, type: "managed_topup" };
  }

  if (session.metadata.purpose === "topup") {
    const quantity = Number(session.metadata.quantity || 0);
    const kind = (session.metadata.creditKind || "inspection") as "inspection" | "sms";
    const packCode = session.metadata.packCode as string;
    // Idempotent: skip if this session already granted
    const existing = await (await import("../storage")).storage.getCreditBatchesByOrganization(orgId);
    const already = existing.some((b: any) => {
      const meta = (b.metadataJson || {}) as Record<string, unknown>;
      return meta.sessionId === session.id;
    });
    if (!already) {
      await grantPdfCredits({
        organizationId: orgId,
        kind,
        quantity,
        source: "topup",
        expiryMonths: 12,
        metadata: { packCode, sessionId: session.id, grantKey: `topup:${session.id}` },
      });
    }
    if (session.metadata.auto === "true") {
      const monthKey = new Date().toISOString().slice(0, 7);
      const [settings] = await db
        .select()
        .from(billingOrgSettings)
        .where(eq(billingOrgSettings.organizationId, orgId))
        .limit(1);
      const prev =
        settings?.autoTopupMonthKey === monthKey ? settings.autoTopupCountThisMonth || 0 : 0;
      await db
        .insert(billingOrgSettings)
        .values({
          organizationId: orgId,
          autoTopupCountThisMonth: prev + 1,
          autoTopupMonthKey: monthKey,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: billingOrgSettings.organizationId,
          set: {
            autoTopupCountThisMonth: prev + 1,
            autoTopupMonthKey: monthKey,
            updatedAt: new Date(),
          },
        });
    }
    return { handled: true, type: "topup" };
  }

  if (session.metadata.managedUnit === "true") {
    const capacity = Number(session.metadata.capacity || 0);
    const cycle = (session.metadata.cycle || "monthly") as "monthly" | "yearly";
    const stripeSubId =
      typeof session.subscription === "string"
        ? session.subscription
        : session.subscription?.id || null;
    const now = new Date();
    await db
      .insert(billingSubscriptions)
      .values({
        organizationId: orgId,
        planCode: "pm_managed_unit",
        cycle,
        status: "active",
        pricingModel: "managed_unit",
        customerSegment: "operator",
        subscribedCapacity: capacity,
        periodStart: now,
        creditGrantAnchor: now,
        subscriptionYearStart: now,
        stripeCustomerId:
          typeof session.customer === "string" ? session.customer : session.customer?.id,
        stripeSubscriptionId: stripeSubId,
        amountMinorFrozen: Number(session.amount_total || 0) || null,
        currency: "GBP",
      })
      .onConflictDoUpdate({
        target: billingSubscriptions.organizationId,
        set: {
          planCode: "pm_managed_unit",
          cycle,
          status: "active",
          pricingModel: "managed_unit",
          customerSegment: "operator",
          subscribedCapacity: capacity,
          periodStart: now,
          creditGrantAnchor: now,
          subscriptionYearStart: now,
          stripeSubscriptionId: stripeSubId,
          updatedAt: now,
        },
      });
    return { handled: true, type: "managed_unit" };
  }

  if (session.metadata.purpose === "plan_subscribe" || session.mode === "subscription") {
    const planCode = session.metadata.planCode as string;
    const cycle = (session.metadata.cycle || "yearly") as "monthly" | "yearly";
    const priceVersionId = session.metadata.priceVersionId as string;
    const amountMinor = Number(session.metadata.amountMinor || 0);

    const stripeSubId =
      typeof session.subscription === "string"
        ? session.subscription
        : session.subscription?.id || null;

    let periodStart = new Date();
    let periodEnd: Date | null = null;
    let mappedStatus = "active";

    if (stripeSubId) {
      try {
        const stripe = await getUncachableStripeClient();
        let stripeSub: any = await stripe.subscriptions.retrieve(stripeSubId);
        // End any Stripe-managed purchase trial immediately (legacy or misconfigured).
        if (stripeSub.status === "trialing") {
          stripeSub = await stripe.subscriptions.update(stripeSubId, { trial_end: "now" });
        }
        if (stripeSub.current_period_start) {
          periodStart = new Date(stripeSub.current_period_start * 1000);
        }
        if (stripeSub.current_period_end) {
          periodEnd = new Date(stripeSub.current_period_end * 1000);
        }
        if (stripeSub.status === "active") mappedStatus = "active";
        else if (stripeSub.status === "past_due") mappedStatus = "past_due";
        else if (stripeSub.status === "incomplete") mappedStatus = "incomplete";
        else if (stripeSub.status === "canceled") mappedStatus = "canceled";
        else mappedStatus = stripeSub.status === "trialing" ? "active" : mappedStatus;
      } catch (e) {
        console.warn("[billing] retrieve/end Stripe subscription after checkout failed:", e);
      }
    }

    await db
      .insert(billingSubscriptions)
      .values({
        organizationId: orgId,
        planCode,
        cycle,
        priceVersionId,
        status: mappedStatus,
        trialEnd: null,
        periodStart,
        periodEnd,
        stripeCustomerId:
          typeof session.customer === "string" ? session.customer : session.customer?.id,
        stripeSubscriptionId: stripeSubId,
        amountMinorFrozen: amountMinor,
        currency: "GBP",
        pricingModel: "legacy",
        customerSegment: String(planCode || "").startsWith("ai_") ? "inspection_company" : "operator",
      })
      .onConflictDoUpdate({
        target: billingSubscriptions.organizationId,
        set: {
          planCode,
          cycle,
          priceVersionId,
          status: mappedStatus,
          trialEnd: null,
          periodStart,
          periodEnd,
          stripeSubscriptionId: stripeSubId,
          amountMinorFrozen: amountMinor,
          pricingModel: "legacy",
          customerSegment: String(planCode || "").startsWith("ai_") ? "inspection_company" : "operator",
          updatedAt: new Date(),
        },
      });

    // AI Inspections plans cannot use Property Internal Modules — force them OFF.
    try {
      const { enforceAiPlanCompanyModuleLocks } = await import("./companyModulePlanLocks");
      await enforceAiPlanCompanyModuleLocks(orgId);
    } catch (lockErr) {
      console.error("[Checkout] AI plan company-module lock failed:", lockErr);
    }

    // Expire any leftover purchase-trial bonus batches, then grant plan inclusion.
    await expireTrialCredits(orgId);
    if (stripeSubId && planCode && planCode !== "pending" && mappedStatus === "active") {
      const planCycle = (cycle === "monthly" ? "monthly" : "yearly") as "monthly" | "yearly";
      const expiresAt =
        planCycle === "yearly"
          ? periodEnd
          : (() => {
              const d = new Date();
              d.setMonth(d.getMonth() + 3);
              return d;
            })();
      await grantPlanIncludedCredits({
        organizationId: orgId,
        planCode,
        cycle: planCycle,
        expiresAt: expiresAt || null,
        grantKey: planPeriodGrantKey(stripeSubId, periodStart),
      });
    }

    try {
      const { applyPlanModulesToOrg } = await import("./planLimits");
      await applyPlanModulesToOrg(orgId);
    } catch (modErr) {
      console.warn("[billing] applyPlanModulesToOrg failed:", modErr);
    }

    const moneyBackDays = Number(await catalog.getConfigValue("money_back_days", "30"));
    const moneyBackEnabled = (await catalog.getConfigValue("money_back_enabled", "true")) === "true";
    if (moneyBackEnabled) {
      const until = new Date();
      until.setDate(until.getDate() + moneyBackDays);
      await db
        .insert(billingOrgSettings)
        .values({
          organizationId: orgId,
          moneyBackEligibleUntil: until,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: billingOrgSettings.organizationId,
          set: { moneyBackEligibleUntil: until, updatedAt: new Date() },
        });
    }

    // Retry partner commission after planCode is written — covers invoice.paid racing
    // ahead while local billing_subscriptions.planCode was still "pending".
    if (stripeSubId && planCode && planCode !== "pending") {
      try {
        const stripe = await getUncachableStripeClient();
        const paidInvoices = await stripe.invoices.list({
          subscription: stripeSubId,
          status: "paid",
          limit: 3,
        });
        const { tryAccruePartnerCommissionForPaidInvoice } = await import(
          "../partnerProgramme/billingHooks"
        );
        for (const inv of paidInvoices.data || []) {
          if (Number(inv.amount_paid || 0) <= 0) continue;
          await tryAccruePartnerCommissionForPaidInvoice({
            invoice: inv,
            organizationId: orgId,
            planCode,
            cycle: cycle === "monthly" ? "monthly" : "yearly",
            periodStart,
            periodEnd,
          });
        }
      } catch (e) {
        console.warn("[billing] partner commission retry after checkout failed:", e);
      }
    }

    return { handled: true, type: "subscribe" };
  }

  return { handled: false };
}
