/**
 * Guards: purchase/subscribe trial must not be reintroduced.
 * Run: npx tsx server/billing/purchaseTrialRemoval.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const lifecycle = fs.readFileSync(
  path.join(root, "server/billing/subscriptionLifecycle.ts"),
  "utf8",
);
const adminUi = fs.readFileSync(
  path.join(root, "client/src/pages/AdminBillingPricing.tsx"),
  "utf8",
);
const pricing = fs.readFileSync(path.join(root, "client/src/pages/Pricing.tsx"), "utf8");
const routes = fs.readFileSync(
  path.join(root, "server/billing/registerBillingRoutes.ts"),
  "utf8",
);

assert.equal(
  lifecycle.includes("trial_period_days"),
  false,
  "checkout must not set Stripe trial_period_days",
);
assert.equal(
  lifecycle.includes('getConfigValue("trial_days"'),
  false,
  "checkout must not read trial_days config",
);
assert.equal(
  lifecycle.includes("trial_inspection_credits"),
  false,
  "checkout must not grant trial inspection credits",
);
assert.equal(
  lifecycle.includes("trial_sms_credits"),
  false,
  "checkout must not grant trial SMS credits",
);
assert.equal(
  lifecycle.includes('status: "trialing"'),
  false,
  "checkout must not force local status trialing",
);
assert.ok(
  fs.readFileSync(path.join(root, "server/billing/planSubscription.ts"), "utf8").includes("money_back_days"),
  "money-back window must remain",
);

assert.equal(adminUi.includes("trial_days"), false, "admin UI must not expose trial_days");
assert.equal(
  adminUi.includes("Trial inspection credits"),
  false,
  "admin UI must not expose trial inspection credits",
);
assert.equal(pricing.includes("Start trial"), false, "Pricing CTA must not say Start trial");
assert.ok(pricing.includes('"Subscribe"'), "Pricing CTA should say Subscribe");

assert.ok(
  routes.includes("removedPurchaseTrialKeys"),
  "admin config API must reject purchase-trial keys",
);
assert.ok(
  routes.includes('"trial_days"') && routes.includes("continue"),
  "trial_days must be denylisted (ignored), not writable",
);

// Signup org trial must remain.
const auth = fs.readFileSync(path.join(root, "server/auth.ts"), "utf8");
assert.ok(auth.includes("getDefaultTrialDays"), "signup trial helper must remain");
assert.ok(auth.includes("trialEnforced: true"), "signup still sets org trial");

console.log("purchaseTrialRemoval checks passed");
