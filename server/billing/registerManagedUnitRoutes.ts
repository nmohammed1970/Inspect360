import type { Express, RequestHandler } from "express";
import { ilike } from "drizzle-orm";
import { organizations } from "@shared/schema";
import { isAuthenticated, requireRole } from "../auth";
import { db } from "../db";
import { adminIdOf, requireAdminPermission } from "./adminPermissions";
import { getAiUsageToday, updateAiLimits } from "./aiLimits";
import { sendBillingError } from "./billingErrors";
import { listBillingExceptions, resolveBillingException } from "./billingExceptions";
import * as catalog from "./catalogService";
import { buildMarginReport, listRecentCostEvents, updateCostAssumptions } from "./costEvents";
import * as packs from "./creditPacks";
import * as contracts from "./enterpriseContracts";
import * as enquiries from "./enterpriseEnquiries";
import * as quotes from "./managedUnitQuotes";
import { listInvoiceHistory } from "./invoiceHistory";
import * as managed from "./managedUnitService";
import { cancelPendingPayment, cancelScheduledChange } from "./managedUnitSubscription";
import { getActivePricing, createPricingDraft, listPricingVersions, activatePricingVersion, updatePricingDraft } from "./pricingVersions";
import { blockIfBillingReadOnly } from "./readOnlyGuard";

const orgId = (req: any): string => req.user.organizationId;
const isOwner = (req: any): boolean => req.user?.role === "owner";

/** Sends whatever the handler returns, and turns errors into safe responses. */
const reply =
  (fallback: string, work: (req: any) => Promise<unknown>, status = 200): RequestHandler =>
  async (req, res) => {
    try {
      res.status(status).json(await work(req));
    } catch (error) {
      sendBillingError(res, error, fallback);
    }
  };

const returnUrls = (req: any) => ({
  successUrl: String(req.body?.successUrl || ""),
  cancelUrl: String(req.body?.cancelUrl || ""),
});

export function registerManagedUnitRoutes(app: Express) {
  registerPublicRoutes(app);
  registerCustomerRoutes(app);
  registerAdminRoutes(app);
}

function registerPublicRoutes(app: Express) {
  app.get(
    "/api/billing/managed-unit/pricing",
    reply("Failed to load pricing", async () => {
      const { configJson, label } = await getActivePricing();
      return { pricing: configJson, version: label, creditPacks: await packs.getCreditPacks() };
    }),
  );

  app.post(
    "/api/billing/managed-unit/quote",
    reply("Failed to price this portfolio", (req) =>
      quotes.quoteSubscription({ units: req.body?.units, cycle: req.body?.cycle }),
    ),
  );

  app.post(
    "/api/billing/enterprise/enquiries",
    reply(
      "Your enquiry could not be sent. Please try again.",
      (req) =>
        enquiries.submitEnquiry(req.body, {
          ip: req.ip || "unknown",
          userId: req.user?.id,
          organizationId: req.user?.organizationId,
        }),
      201,
    ),
  );
}

function registerCustomerRoutes(app: Express) {
  const owner: RequestHandler[] = [isAuthenticated as RequestHandler, requireRole("owner") as RequestHandler];
  const ownerInGoodStanding = [...owner, blockIfBillingReadOnly as RequestHandler];

  app.get(
    "/api/billing/managed-unit/overview",
    isAuthenticated,
    reply("Failed to load billing", async (req) => {
      const overview = await managed.getManagedUnitOverview(orgId(req));
      if (!overview.managed || isOwner(req)) return overview;
      // Colleagues can see usage and allowances, not what the organisation pays.
      return { ...overview, amountMinor: null, contract: null, pendingPayment: null, scheduledChange: null };
    }),
  );

  app.post(
    "/api/billing/managed-unit/review",
    ...owner,
    reply("Failed to review this change", (req) =>
      quotes.reviewChange({
        organizationId: orgId(req),
        units: req.body?.units,
        cycle: req.body?.cycle,
        actorId: req.user.id,
      }),
    ),
  );

  app.post(
    "/api/billing/managed-unit/checkout",
    ...owner,
    reply("Checkout failed", (req) =>
      quotes.checkoutQuote({
        organizationId: orgId(req),
        quoteId: String(req.body?.quoteId || ""),
        email: req.user.email,
        actorId: req.user.id,
        ...returnUrls(req),
      }),
    ),
  );

  app.post(
    "/api/billing/managed-unit/confirm",
    ...ownerInGoodStanding,
    reply("The change could not be confirmed", (req) =>
      quotes.confirmChange({
        organizationId: orgId(req),
        quoteId: String(req.body?.quoteId || ""),
        actorId: req.user.id,
      }),
    ),
  );

  app.post(
    "/api/billing/managed-unit/scheduled-change/cancel",
    ...owner,
    reply("The scheduled change could not be cancelled", (req) => cancelScheduledChange(orgId(req), req.user.id)),
  );

  app.post(
    "/api/billing/managed-unit/pending-payment/cancel",
    ...owner,
    reply("The payment could not be cancelled", (req) => cancelPendingPayment(orgId(req), req.user.id)),
  );

  app.post(
    "/api/billing/managed-unit/reactivate",
    ...owner,
    reply("The subscription could not be reactivated", (req) =>
      managed.reactivateManagedSubscription(orgId(req), req.user.id),
    ),
  );

  app.post(
    "/api/billing/managed-unit/topup-quote",
    ...owner,
    reply("Failed to price this pack", (req) =>
      packs.quoteTopup({
        organizationId: orgId(req),
        kind: packs.parseCreditKind(req.body?.kind),
        quantity: req.body?.quantity,
      }),
    ),
  );

  app.post(
    "/api/billing/managed-unit/topup-checkout",
    ...ownerInGoodStanding,
    reply("Top-up failed", (req) =>
      packs.createTopupCheckout({
        organizationId: orgId(req),
        actorId: req.user.id,
        email: req.user.email,
        kind: packs.parseCreditKind(req.body?.kind),
        quantity: req.body?.quantity,
        consent: req.body?.consent,
        ...returnUrls(req),
      }),
    ),
  );

  app.post(
    "/api/billing/managed-unit/offboard",
    ...owner,
    reply("The record could not be offboarded", (req) =>
      managed.offboardManagedRecord({
        organizationId: orgId(req),
        kind: req.body?.kind === "block" ? "block" : "property",
        id: String(req.body?.id || ""),
        actorId: req.user.id,
      }),
    ),
  );

  app.post(
    "/api/billing/managed-unit/classify",
    ...owner,
    reply("The letting type could not be saved", (req) =>
      managed.classifyManagedProperty({
        organizationId: orgId(req),
        propertyId: String(req.body?.propertyId || ""),
        letMode: req.body?.letMode,
        managementLevel: req.body?.managementLevel,
        lettableUnits: req.body?.lettableUnits,
        actorId: req.user.id,
      }),
    ),
  );

  app.get(
    "/api/billing/enterprise/offer",
    ...owner,
    reply("Failed to load your offer", async (req) => ({ offer: await contracts.getOfferForCustomer(orgId(req)) })),
  );

  app.post(
    "/api/billing/enterprise/offer/:id/accept",
    ...owner,
    reply("The offer could not be accepted", (req) =>
      contracts.acceptOffer({
        organizationId: orgId(req),
        contractId: req.params.id,
        version: req.body?.version,
        consent: req.body?.consent,
        actorId: req.user.id,
        email: req.user.email,
        ...returnUrls(req),
      }),
    ),
  );

  app.post(
    "/api/billing/enterprise/offer/:id/decline",
    ...owner,
    reply("The offer could not be declined", (req) =>
      contracts.declineOffer({ organizationId: orgId(req), contractId: req.params.id, actorId: req.user.id }),
    ),
  );
}

function registerAdminRoutes(app: Express) {
  const pricing = requireAdminPermission("pricing");
  const sales = requireAdminPermission("sales");
  const base = "/api/admin/billing";

  app.get(`${base}/pricing-versions`, pricing, reply("Failed to load pricing versions", listPricingVersions));
  app.post(
    `${base}/pricing-versions`,
    pricing,
    reply(
      "The draft could not be created",
      (req) =>
        createPricingDraft({
          label: String(req.body?.label || ""),
          copyFromId: typeof req.body?.copyFromId === "string" ? req.body.copyFromId : undefined,
          actorId: adminIdOf(req),
        }),
      201,
    ),
  );
  app.put(
    `${base}/pricing-versions/:id`,
    pricing,
    reply("The draft could not be saved", (req) =>
      updatePricingDraft({
        id: req.params.id,
        config: req.body?.config,
        notes: typeof req.body?.notes === "string" ? req.body.notes.slice(0, 2000) : undefined,
        actorId: adminIdOf(req),
      }),
    ),
  );
  app.post(
    `${base}/pricing-versions/:id/activate`,
    pricing,
    reply("The version could not be activated", (req) => activatePricingVersion(req.params.id, adminIdOf(req))),
  );
  app.get(
    `${base}/pricing-versions/:id/impact`,
    pricing,
    reply("The impact report failed", (req) => managed.buildPricingImpactReport(req.params.id)),
  );

  app.post(
    `${base}/reconcile`,
    pricing,
    reply("Reconciliation failed", (req) =>
      managed.runBillingReconciliation({ compareWithStripe: req.body?.compareWithStripe === true }),
    ),
  );
  app.get(
    `${base}/invoices`,
    pricing,
    reply("The invoices could not be loaded from Stripe", (req) =>
      listInvoiceHistory(typeof req.query.month === "string" ? req.query.month : undefined),
    ),
  );
  app.get(
    `${base}/margin`,
    pricing,
    reply("The margin report failed", (req) =>
      buildMarginReport(typeof req.query.month === "string" ? req.query.month : undefined),
    ),
  );
  app.put(
    `${base}/cost-assumptions`,
    pricing,
    reply("The assumptions could not be saved", (req) => updateCostAssumptions(req.body || {}, adminIdOf(req))),
  );
  app.get(`${base}/ai-limits`, pricing, reply("Failed to load the AI limits", getAiUsageToday));
  app.put(
    `${base}/ai-limits`,
    pricing,
    reply("The AI limits could not be saved", (req) => updateAiLimits(req.body || {}, adminIdOf(req))),
  );
  app.get(`${base}/cost-events`, pricing, reply("Failed to load cost events", listRecentCostEvents));
  app.get(
    `${base}/exceptions`,
    pricing,
    reply("Failed to load exceptions", (req) =>
      listBillingExceptions(req.query.status === "resolved" ? "resolved" : "open"),
    ),
  );
  app.post(
    `${base}/exceptions/:id/resolve`,
    pricing,
    reply("The exception could not be resolved", (req) =>
      resolveBillingException(req.params.id, adminIdOf(req), String(req.body?.note || "")),
    ),
  );
  app.get(`${base}/audit`, pricing, reply("Failed to load the audit history", () => catalog.listBillingAudit()));

  app.get(
    `${base}/enquiries`,
    sales,
    reply("Failed to load enquiries", (req) =>
      enquiries.listEnquiries({
        status: typeof req.query.status === "string" ? req.query.status : undefined,
        search: typeof req.query.search === "string" ? req.query.search : undefined,
      }),
    ),
  );
  app.get(`${base}/enquiries/:id`, sales, reply("Failed to load the enquiry", (req) => enquiries.getEnquiry(req.params.id)));
  app.patch(
    `${base}/enquiries/:id`,
    sales,
    reply("The enquiry could not be updated", (req) =>
      enquiries.updateEnquiry({
        id: req.params.id,
        status: req.body?.status,
        note: req.body?.note,
        actorId: adminIdOf(req),
      }),
    ),
  );

  app.get(
    `${base}/contracts`,
    pricing,
    reply("Failed to load contracts", async () => ({
      contracts: await contracts.listContracts(),
      salesGuide: contracts.getSalesGuide(),
    })),
  );
  app.get(
    `${base}/organizations`,
    pricing,
    reply("Failed to search organisations", (req) =>
      db
        .select({ id: organizations.id, name: organizations.name })
        .from(organizations)
        .where(ilike(organizations.name, `%${String(req.query.search || "").slice(0, 100).replace(/[\\%_]/g, "\\$&")}%`))
        .orderBy(organizations.name)
        .limit(20),
    ),
  );
  app.post(
    `${base}/contracts`,
    pricing,
    reply(
      "The contract could not be created",
      (req) =>
        contracts.createContract({
          organizationId: req.body?.organizationId,
          enquiryId: req.body?.enquiryId,
          terms: req.body?.terms,
          actorId: adminIdOf(req),
        }),
      201,
    ),
  );
  app.put(
    `${base}/contracts/:id`,
    pricing,
    reply("The contract could not be revised", (req) =>
      contracts.reviseContract({ id: req.params.id, terms: req.body?.terms, actorId: adminIdOf(req) }),
    ),
  );
  const steps = {
    approve: contracts.approveContract,
    send: contracts.sendContract,
    withdraw: contracts.withdrawContract,
  };
  for (const [step, run] of Object.entries(steps)) {
    app.post(
      `${base}/contracts/:id/${step}`,
      pricing,
      reply(`The contract could not be updated`, (req) => run(req.params.id, adminIdOf(req))),
    );
  }
}
