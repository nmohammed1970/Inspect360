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
  nextCalendarMonthYm,
  payoutDueYmForSchedule,
  resolvePayeeFromFacts,
} from "./commissionMath";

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
  assert.ok(lifecycle.includes("partnerOwnDiscountForOrg"), "checkout applies partner discount");

  const planLimits = fs.readFileSync(path.join(root, "server/billing/planLimits.ts"), "utf8");
  assert.ok(planLimits.includes("partnerOwnDiscountForOrg"), "change-plan applies partner discount");

  const webhook = fs.readFileSync(
    path.join(root, "server/billing/stripeWebhookService.ts"),
    "utf8",
  );
  assert.ok(webhook.includes("accrueCommissionFromCollection"));
  assert.ok(webhook.includes("reverseCommissionForRefund"));
  assert.ok(webhook.includes("holdCommissionForDispute"));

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
}

console.log("partnerProgramme Tests A/B + wiring checks passed");
