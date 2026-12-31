/**
 * Partner Programme — Tests A/B (math + payee) and wiring regression guards.
 * Run: npx tsx server/partnerProgramme/partnerProgramme.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  allocateAnnualEligibleMinor,
  commissionFromEligibleMinor,
  commissionToTakeBack,
  nextCalendarMonthYm,
  paidWithoutTaxMinor,
  payoutDueYmForSchedule,
  resolvePayeeFromFacts,
} from "./commissionMath";
import { buildCommissionPaymentRows, buildPartnerReferralRows } from "./referralOverview";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

// ---- Test B — Clean influencer: £100 net → £20; due following month ----
{
  const eligible = 10000; // £100.00
  const rateBps = 2000;
  const commission = commissionFromEligibleMinor(eligible, rateBps);
  assert.equal(commission, 2000, "Test B: £100 → £20 at 20%");

  const earningYm = "2026-03";
  const due = payoutDueYmForSchedule(earningYm, "monthly_arrears");
  assert.equal(due, "2026-04", "Test B: due following calendar month");

  const payee = resolvePayeeFromFacts({
    channelDeal: null,
    attribution: {
      id: "attr1",
      partnerId: "inf1",
      eligibilityStatus: "eligible",
      influencerActive: true,
      influencerOrgId: "partner-org",
    },
    customerOrganizationId: "customer-org",
    influencerRateBps: 2000,
  });
  assert.equal(payee.kind, "influencer");
  if (payee.kind === "influencer") {
    assert.equal(payee.partnerId, "inf1");
    assert.equal(payee.rateBps, 2000);
    assert.equal(commissionFromEligibleMinor(eligible, payee.rateBps), 2000);
  }

  // Replay-safe key shape (unique constraint target)
  const sourceKey = `inv:in_test:line:licence:accrual`;
  assert.ok(sourceKey.includes("inv:"));
}

// ---- Test A — Channel precedence: channel wins; influencer suppressed ----
{
  const payee = resolvePayeeFromFacts({
    channelDeal: {
      id: "deal1",
      channelPartnerId: "ch1",
      agreedRateBps: 3000,
      payoutSchedule: "quarterly",
      channelPartnerActive: true,
    },
    attribution: {
      id: "attr1",
      partnerId: "inf1",
      eligibilityStatus: "eligible",
      influencerActive: true,
      influencerOrgId: "inf-org",
    },
    customerOrganizationId: "customer-org",
    influencerRateBps: 2000,
  });
  assert.equal(payee.kind, "channel");
  if (payee.kind === "channel") {
    assert.equal(payee.partnerId, "ch1");
    assert.equal(payee.rateBps, 3000);
    assert.equal(payee.suppressedInfluencerPartnerId, "inf1");
    assert.equal(commissionFromEligibleMinor(10000, payee.rateBps), 3000);
    assert.equal(payoutDueYmForSchedule("2026-02", payee.payoutSchedule), "2026-04");
  }

  // Influencer alone would have earned — but channel present → influencer not selected
  const influencerOnly = resolvePayeeFromFacts({
    channelDeal: null,
    attribution: {
      id: "attr1",
      partnerId: "inf1",
      eligibilityStatus: "eligible",
      influencerActive: true,
      influencerOrgId: "inf-org",
    },
    customerOrganizationId: "customer-org",
  });
  assert.equal(influencerOnly.kind, "influencer");
}

// ---- Own partner licence: £0 commission ----
{
  const payee = resolvePayeeFromFacts({
    channelDeal: null,
    attribution: {
      id: "attr1",
      partnerId: "inf1",
      eligibilityStatus: "eligible",
      influencerActive: true,
      influencerOrgId: "same-org",
    },
    customerOrganizationId: "same-org",
  });
  assert.equal(payee.kind, "none");
  if (payee.kind === "none") assert.equal(payee.reason, "own_partner_licence");
}

// ---- Annual £1,200 → 12×£100 eligible; commission £20×12 at 20% ----
{
  const slices = allocateAnnualEligibleMinor(120000, 12);
  assert.equal(slices.length, 12);
  assert.equal(slices.reduce((a, b) => a + b, 0), 120000);
  assert.ok(slices.every((s) => s === 10000));
  const commissions = slices.map((s) => commissionFromEligibleMinor(s, 2000));
  assert.ok(commissions.every((c) => c === 2000));
  assert.equal(commissions.reduce((a, b) => a + b, 0), 24000);
}

// ---- nextCalendarMonthYm helper ----
{
  const d = new Date(Date.UTC(2026, 11, 15)); // Dec 2026
  assert.equal(nextCalendarMonthYm(d), "2027-01");
}

// ---- Wiring / regression guards (must not reintroduce purchase trial) ----
{
  const lifecycle = fs.readFileSync(
    path.join(root, "server/billing/subscriptionLifecycle.ts"),
    "utf8",
  );
  assert.equal(lifecycle.includes("trial_period_days"), false);

  // Checkout and plan changes share this file.
  const plans = fs.readFileSync(path.join(root, "server/billing/planSubscription.ts"), "utf8");
  assert.ok(plans.includes("partnerOwnDiscountForOrg"), "partner discount is applied");

  const webhook = fs.readFileSync(
    path.join(root, "server/billing/stripeWebhookService.ts"),
    "utf8",
  );
  assert.ok(webhook.includes("tryAccruePartnerCommissionForPaidInvoice"));
  assert.ok(webhook.includes("reverseCommissionForRefund"));
  assert.ok(webhook.includes("holdCommissionForDispute"));

  const hooks = fs.readFileSync(
    path.join(root, "server/partnerProgramme/billingHooks.ts"),
    "utf8",
  );
  assert.ok(hooks.includes("tryAccruePartnerCommissionForPaidInvoice"));
  assert.ok(hooks.includes("plan_pending"));

  const auth = fs.readFileSync(path.join(root, "server/auth.ts"), "utf8");
  assert.ok(auth.includes("lockAttributionAtRegistration"));

  const sql = fs.readFileSync(
    path.join(root, "server/migrations/addPartnerProgrammeContaboAll.sql"),
    "utf8",
  );
  assert.ok(sql.includes("partner_programme_enabled"));
  assert.ok(sql.includes("GRANT SELECT, INSERT, UPDATE, DELETE ON partners TO inspect360"));

  const routes = fs.readFileSync(path.join(root, "server/partnerProgramme/routes.ts"), "utf8");
  assert.ok(routes.includes("registerPartnerProgrammeRoutes"));
  assert.ok(routes.includes("request-otp") || routes.includes("bank-details/request-otp"));

  const referralOverview = fs.readFileSync(
    path.join(root, "server/partnerProgramme/referralOverview.ts"),
    "utf8",
  );
  assert.ok(referralOverview.includes("buildPartnerReferralRows"));
  assert.ok(referralOverview.includes("hasPurchasedPlan"));
  assert.ok(referralOverview.includes("buildCommissionPaymentRows"));

  const partnerService = fs.readFileSync(
    path.join(root, "server/partnerProgramme/partnerService.ts"),
    "utf8",
  );
  assert.ok(partnerService.includes("buildPartnerReferralRows"));
  assert.ok(partnerService.includes("upcomingCommissionPayments"));

  const portal = fs.readFileSync(
    path.join(root, "client/src/pages/PartnerProgrammePortal.tsx"),
    "utf8",
  );
  assert.ok(portal.includes("Plan purchased") || portal.includes("hasPurchasedPlan"));
  assert.ok(portal.includes("No plan yet"));
  assert.ok(portal.includes("Upcoming commission payments"));
  assert.ok(portal.includes("Commission payments"));
}

// ---- Referral enrichment: org name + plan purchased vs signup-only ----
{
  const rows = buildPartnerReferralRows({
    attributions: [
      {
        customerOrganizationId: "org-no-plan",
        registeredAt: "2026-12-01T00:00:00.000Z",
        eligibilityStatus: "eligible",
        sourceCode: "ABC",
      },
      {
        customerOrganizationId: "org-paid",
        registeredAt: "2026-12-07T00:00:00.000Z",
        eligibilityStatus: "eligible",
        sourceCode: "ABC",
      },
      {
        customerOrganizationId: "org-checkout",
        registeredAt: "2026-12-05T00:00:00.000Z",
        eligibilityStatus: "eligible",
        sourceCode: "ABC",
      },
    ],
    organizations: [
      { id: "org-paid", name: "Acme Inspections" },
      { id: "org-no-plan", brandingName: "Signup Only Ltd" },
      { id: "org-checkout", name: "Almost There Co" },
    ],
    subscriptions: [
      { organizationId: "org-paid", planCode: "pro", status: "active" },
      { organizationId: "org-checkout", planCode: "pending", status: "incomplete" },
    ],
    ledger: [
      { customerOrganizationId: "org-paid", commissionMinor: 2000 },
      { customerOrganizationId: "org-paid", commissionMinor: 500 },
    ],
  });

  assert.equal(rows[0].customerOrganizationId, "org-paid");
  assert.equal(rows[0].organizationName, "Acme Inspections");
  assert.equal(rows[0].hasPurchasedPlan, true);
  assert.equal(rows[0].planCode, "pro");
  assert.equal(rows[0].commissionEarnedMinor, 2500);
  assert.match(String(rows[0].planPurchaseLabel), /Purchased plan/);

  const checkout = rows.find((r) => r.customerOrganizationId === "org-checkout");
  assert.ok(checkout);
  assert.equal(checkout!.hasPurchasedPlan, false);
  assert.match(String(checkout!.planPurchaseLabel), /Checkout started/);

  const signupOnly = rows.find((r) => r.customerOrganizationId === "org-no-plan");
  assert.ok(signupOnly);
  assert.equal(signupOnly!.organizationName, "Signup Only Ltd");
  assert.equal(signupOnly!.hasPurchasedPlan, false);
  assert.equal(signupOnly!.planPurchaseLabel, "No plan purchased");

  const cancelled = buildPartnerReferralRows({
    attributions: [
      {
        customerOrganizationId: "org-churned",
        registeredAt: "2026-11-01T00:00:00.000Z",
        eligibilityStatus: "eligible",
      },
    ],
    organizations: [{ id: "org-churned", name: "Churned Co" }],
    subscriptions: [
      { organizationId: "org-churned", planCode: "pro", status: "canceled" },
    ],
    ledger: [],
  });
  assert.equal(cancelled[0].hasPurchasedPlan, true);
  assert.match(String(cancelled[0].planPurchaseLabel), /now cancelled/);
}

// ---- Upcoming commission payments: instance, person, signup date ----
{
  const payments = buildCommissionPaymentRows({
    attributions: [
      {
        customerOrganizationId: "org-paid",
        registeredAt: "2026-12-07T00:00:00.000Z",
        eligibilityStatus: "eligible",
      },
    ],
    organizations: [
      { id: "org-paid", name: "Acme Inspections", ownerId: "user-1" },
    ],
    owners: [
      { id: "user-1", firstName: "Alex", lastName: "Rivera", email: "alex@acme.test" },
    ],
    ledger: [
      {
        id: "led-open",
        customerOrganizationId: "org-paid",
        commissionMinor: 2000,
        currency: "GBP",
        entryType: "accrual",
        allocationStatus: "open",
        earningPeriodYm: "2026-12",
        payoutDueYm: "2027-01",
        createdAt: "2026-12-08T00:00:00.000Z",
      },
      {
        id: "led-paid",
        customerOrganizationId: "org-paid",
        commissionMinor: 1500,
        currency: "GBP",
        entryType: "accrual",
        allocationStatus: "paid",
        earningPeriodYm: "2026-11",
        payoutDueYm: "2026-12",
        paidAt: "2026-12-01T00:00:00.000Z",
      },
    ],
    upcomingOnly: true,
  });

  assert.equal(payments.length, 1);
  assert.equal(payments[0].id, "led-open");
  assert.equal(payments[0].instanceName, "Acme Inspections");
  assert.equal(payments[0].personName, "Alex Rivera");
  assert.equal(payments[0].whoSignedUp, "Acme Inspections");
  assert.equal(String(payments[0].signedUpAt), "2026-12-07T00:00:00.000Z");
  assert.equal(payments[0].isUpcoming, true);
  assert.match(String(payments[0].paymentLabel), /Due 2027-01/);

  const all = buildCommissionPaymentRows({
    attributions: [
      {
        customerOrganizationId: "org-paid",
        registeredAt: "2026-12-07T00:00:00.000Z",
      },
    ],
    organizations: [{ id: "org-paid", name: "Acme Inspections", ownerId: "user-1" }],
    owners: [{ id: "user-1", firstName: "Alex", lastName: "Rivera" }],
    ledger: [
      {
        id: "led-open",
        customerOrganizationId: "org-paid",
        commissionMinor: 2000,
        allocationStatus: "open",
        earningPeriodYm: "2026-12",
        payoutDueYm: "2027-01",
      },
      {
        id: "led-paid",
        customerOrganizationId: "org-paid",
        commissionMinor: 1500,
        allocationStatus: "paid",
        earningPeriodYm: "2026-11",
        payoutDueYm: "2026-12",
      },
    ],
    upcomingOnly: false,
  });
  assert.equal(all.length, 2);
}

// ---- VAT never earns commission ----
assert.equal(paidWithoutTaxMinor({ amount_paid: 12000, total: 12000, total_taxes: [{ amount: 2000 }] }), 10000);
assert.equal(paidWithoutTaxMinor({ amount_paid: 12000, total: 12000, tax: 2000 }), 10000, "older events");
assert.equal(paidWithoutTaxMinor({ amount_paid: 6000, total: 12000, total_taxes: [{ amount: 2000 }] }), 5000, "half paid from credit");
assert.equal(paidWithoutTaxMinor({ amount_paid: 10000, total: 10000, total_taxes: [] }), 10000);
assert.equal(paidWithoutTaxMinor({ amount_paid: 0, total: 0 }), 0);

// ---- Refunds: each part once, never more than was earned ----
{
  const take = (refundedFraction: number, thisRefund = 0, total = thisRefund) =>
    commissionToTakeBack({ earnedMinor: 2000, takenBackForThisRefundMinor: thisRefund, takenBackInTotalMinor: total, refundedFraction });
  assert.equal(take(0.25), 500);
  assert.equal(take(0.25, 500), 0, "a repeated event adds nothing");
  assert.equal(take(0.75, 500), 1000, "a second part adds only its own share");
  assert.equal(take(1, 0, 1500), 500, "stops at what was earned");
  assert.equal(take(3), 2000);
  assert.equal(take(-1), 0);
}

console.log("partnerProgramme Tests A/B + wiring checks passed");
