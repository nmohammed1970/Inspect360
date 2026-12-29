/**
 * IVY Charlie assistant parity — attention, dock queue, snooze presets,
 * email digest rules, and mascot moods.
 * Run: npx tsx server/ivy/ivyCharlieParity.test.ts
 */
import assert from "node:assert/strict";
import dotenv from "dotenv";

dotenv.config();

const { mostPressing, buildIvyAttention, scopeForHref, isHighSeverity } = await import("./attentionRules");

// ── Stage 1: attention rules ────────────────────────────────────────────────
{
  assert.equal(scopeForHref("/compliance/123"), "compliance");
  assert.equal(scopeForHref("/inspections"), "compliance");
  assert.equal(scopeForHref("/maintenance?tab=work-orders"), "maintenance");
  assert.equal(scopeForHref("/work-orders/9"), "maintenance");
  assert.equal(scopeForHref("/rent"), "finance");
  assert.equal(scopeForHref("/maintenance/finance"), "finance"); // money: hidden without finance access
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
      { entityKey: "maintenance_request:m1", title: "Boiler fault", severity: "urgent", href: "/maintenance" },
      { entityKey: "compliance:c1", title: "Gas safety expired", severity: "high", href: "/compliance" },
    ],
    alerts: [
      {
        id: "a1",
        title: "Boiler fault (live)",
        severity: "urgent",
        href: "/maintenance",
        status: "open",
        recordType: "maintenance_request",
        recordId: "m1",
        alertKind: "urgent_open",
      },
    ],
  });
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].source, "alert");
  assert.equal(result.items.some((i) => i.source === "briefing" && i.entityKey === "maintenance_request:m1"), false);
  assert.equal(result.highCount, 2);
}

{
  // Equal severity: people and buildings before money, then longest overdue first.
  const alert = (id: string, module: string, severity: string, dueAt: string) => ({
    id, title: id, severity, href: "/x", status: "open", recordType: module, recordId: id, dueAt, metadataJson: { module },
  });
  const { items } = buildIvyAttention({
    alerts: [
      alert("rent", "rent", "high", "2026-01-01"),
      alert("gas-new", "compliance", "high", "2026-03-01"),
      alert("warranty", "assets", "low", "2025-01-01"),
      alert("gas-old", "compliance", "high", "2026-02-01"),
      alert("fire", "maintenance", "safety", "2026-04-01"),
    ],
  });
  assert.deepEqual(items.map((i) => i.id), ["fire", "gas-old", "gas-new", "rent", "warranty"]);
}

{
  // One kind of problem cannot fill the whole list
  const many = buildIvyAttention({
    limit: 1000,
    alerts: Array.from({ length: 100 }, (_, i) => ({
      id: `a${i}`, title: `a${i}`, severity: i < 80 ? "urgent" : "high", href: "/x", status: "open",
      recordType: "r", recordId: `a${i}`, metadataJson: { module: i < 80 ? "compliance" : "rent" },
    })),
  }).items;
  const list = mostPressing(many, 20);
  assert.equal(list.length, 20);
  assert.ok(list.some((i) => i.module === "rent"));
  assert.equal(list[0].module, "compliance");
}

console.log("ivyCharlieParity.test.ts: all assertions passed");
