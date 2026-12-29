/**
 * Runs all automated billing test scripts and prints an execution report.
 * Usage: node server/billing/runAllBillingTests.mjs
 *    or: npm run test:billing:all
 */
import { spawnSync } from "child_process";
import { existsSync, writeFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "../..");

const suites = [
  {
    id: "FIN-UNIT",
    name: "Financial math (photos, SMS, 10×, floor, proration, readonly, freeze)",
    phase: "A/C/E",
    script: "shared/billingFinancialMath.test.ts",
  },
  {
    id: "CAT-UNIT",
    name: "Catalog validation core",
    phase: "A",
    script: "server/billing/catalogValidation.test.ts",
  },
  {
    id: "CAT-BOUND",
    name: "Catalog validation boundaries + seed",
    phase: "A",
    script: "server/billing/catalogValidation.boundaries.test.ts",
  },
  {
    id: "WH-IDEM",
    name: "Webhook idempotency / duplicate / recovery",
    phase: "B",
    script: "server/billing/webhookIdempotency.test.ts",
  },
  {
    id: "WF-GUARD",
    name: "Workflow guards (capture, evidence, authz, freeze)",
    phase: "C/E/F",
    script: "server/billing/billingWorkflow.guards.test.ts",
  },
  {
    id: "ENT",
    name: "Entitlement + zero-credit capture",
    phase: "C",
    script: "shared/entitlement.test.ts",
  },
  { id: "MU-PRICE", name: "Tiered pricing and calendar rules", phase: "tiered", script: "tests/billing/pricing.unit.test.ts" },
  { id: "MU-CREDIT", name: "Credit grants, expiry and usage order", phase: "tiered", script: "tests/billing/entitlements.db.test.ts" },
  { id: "MU-RACE", name: "Concurrent grants and usage", phase: "tiered", script: "tests/billing/concurrency.db.test.ts" },
  { id: "MU-SUBS", name: "Subscriptions on the Stripe sandbox", phase: "tiered", script: "tests/billing/subscriptions.stripe.test.ts" },
  { id: "AI-PLANS", name: "Inspection-company plans on the Stripe sandbox", phase: "tiered", script: "tests/billing/plans.stripe.test.ts" },
  { id: "AI-E2E", name: "Buying an inspection plan in a browser", phase: "tiered", script: "tests/billing/plans.browser.test.ts" },
  { id: "MU-PACKS", name: "Packs, refunds and contracts on the Stripe sandbox", phase: "tiered", script: "tests/billing/creditsAndContracts.stripe.test.ts" },
  { id: "MU-HTTP", name: "Routes, roles and signed webhooks", phase: "tiered", script: "tests/billing/api.http.test.ts" },
  { id: "MU-E2E", name: "Browser journeys", phase: "tiered", script: "tests/billing/e2e.browser.test.ts" },
];

// The tiered suites use their own local database, built from the real migrations.
const setup = spawnSync("node", ["tests/billing/setupTestDb.mjs"], { cwd: root, stdio: "inherit", shell: true });
if (setup.status !== 0) process.exit(1);

const results = [];

for (const suite of suites) {
  const started = Date.now();
  const scriptPath = path.join(root, suite.script);
  if (!existsSync(scriptPath)) {
    const msg = `Missing test file: ${suite.script} (restore from git or add the suite — refusing silent skip)`;
    results.push({
      id: suite.id,
      name: suite.name,
      phase: suite.phase,
      result: "failed",
      ms: Date.now() - started,
      exitCode: 127,
      tail: msg,
    });
    console.log(`FAIL ${suite.id} (${suite.phase}) — ${suite.name}`);
    console.log(msg);
    continue;
  }

  const run = spawnSync("npx", ["tsx", suite.script], {
    cwd: root,
    encoding: "utf8",
    shell: true,
    env: process.env,
  });
  const ok = run.status === 0;
  results.push({
    id: suite.id,
    name: suite.name,
    phase: suite.phase,
    result: ok ? "passed" : "failed",
    ms: Date.now() - started,
    exitCode: run.status,
    tail: (run.stdout || run.stderr || "").trim().split("\n").slice(-5).join("\n"),
  });
  console.log(`${ok ? "PASS" : "FAIL"} ${suite.id} (${suite.phase}) — ${suite.name}`);
  if (!ok) {
    console.log(run.stdout || "");
    console.log(run.stderr || "");
  }
}

const passed = results.filter((r) => r.result === "passed").length;
const failed = results.filter((r) => r.result === "failed").length;

const manualUntested = [
  "Zero-credit offline capture on a device",
  "SMS delivery through the live provider",
  "Inspection-company checkout and trial credits",
  "Stripe webhook delivery to the deployed server",
];

const report = {
  generatedAt: new Date().toISOString(),
  summary: {
    automatedPassed: passed,
    automatedFailed: failed,
    blocked: 0,
    manualUntested: manualUntested.length,
  },
  automated: results,
  manualUntested: manualUntested.map((name) => ({
    name,
    result: "untested",
    type: "manual",
  })),
  notes: [
    "Happy-path alone is insufficient — see server/billing/TEST_PLAN.md",
    "Release steps and rollback: docs/BILLING_TIERED_PRICING.md",
  ],
};

const outPath = path.join(__dirname, "TEST_EXECUTION_REPORT.json");
writeFileSync(outPath, JSON.stringify(report, null, 2));

const md = [
  "# Billing test execution report",
  "",
  `Generated: ${report.generatedAt}`,
  "",
  `**Automated:** ${passed} passed, ${failed} failed, 0 blocked`,
  `**Manual / E2E untested:** ${manualUntested.length} (see TEST_PLAN.md)`,
  "",
  "| ID | Phase | Suite | Result | ms |",
  "|----|-------|-------|--------|----|",
  ...results.map(
    (r) => `| ${r.id} | ${r.phase} | ${r.name} | **${r.result}** | ${r.ms} |`,
  ),
  "",
  "## Untested (manual — do not skip)",
  ...manualUntested.map((n) => `- [ ] ${n}`),
  "",
];
writeFileSync(path.join(__dirname, "TEST_EXECUTION_REPORT.md"), md.join("\n"));

console.log("\n=== EXECUTION SUMMARY ===");
console.log(`Passed: ${passed}  Failed: ${failed}  Blocked: 0  Untested(manual): ${manualUntested.length}`);
console.log(`Wrote ${outPath}`);
console.log(`Wrote ${path.join(__dirname, "TEST_EXECUTION_REPORT.md")}`);

process.exit(failed > 0 ? 1 : 0);
