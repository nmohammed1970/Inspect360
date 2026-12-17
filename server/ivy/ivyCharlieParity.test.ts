/**
 * IVY Charlie assistant parity — attention, dock queue, snooze presets,
 * email digest rules, and mascot moods.
 * Run: npx tsx server/ivy/ivyCharlieParity.test.ts
 */
import assert from "node:assert/strict";
import dotenv from "dotenv";

dotenv.config();

const { buildIvyAttention, scopeForHref, isHighSeverity } = await import("./attentionRules");

// ── Stage 1: attention rules ────────────────────────────────────────────────
{
  assert.equal(scopeForHref("/compliance/123"), "compliance");
  assert.equal(scopeForHref("/inspections"), "compliance");
  assert.equal(scopeForHref("/maintenance?tab=work-orders"), "maintenance");
  assert.equal(scopeForHref("/work-orders/9"), "maintenance");
  assert.equal(scopeForHref("/rent"), "finance");
  assert.equal(scopeForHref("/maintenance/finance"), "maintenance");
  assert.equal(scopeForHref("/ivy/watch"), "workspace");
  assert.equal(scopeForHref("/"), "dashboard");
  assert.equal(scopeForHref(null), "dashboard");

  assert.equal(isHighSeverity("safety"), true);
  assert.equal(isHighSeverity("URGENT"), true);
  assert.equal(isHighSeverity("high"), true);
  assert.equal(isHighSeverity("medium"), false);
  assert.equal(isHighSeverity(null), false);
}

{
  // Dedupe: an alert and a briefing card for the same entity collapse to one,
  // and the alert (live) wins.
  const result = buildIvyAttention({
    priorities: [
      { entityKey: "maintenance_request:m1", title: "Bo