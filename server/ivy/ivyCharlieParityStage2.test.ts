/**
 * IVY Charlie Parity Stage 2 — dock queue rules.
 * Run: npx tsx server/ivy/ivyCharlieParityStage2.test.ts
 */
import assert from "node:assert/strict";
import {
  buildIvyDockQueue,
  attentionFingerprint,
  scopesForPageKey,
  type DockAttentionItem,
} from "../../client/src/components/ivy/ivyDockQueue";

const items: DockAttentionItem[] = [
  {
    id: "u1",
    title: "Safety leak",
    severity: "safety",
    href: "/maintenance/1",
    scope: "maintenance",
    source: "alert",
  },
  {
    id: "m1",
    title: "Quote waiting",
    severity: "medium",
    href: "/maintenance",
    scope: "maintenance",
    source: "briefing",
  },
  {
    id: "m2",
    title: "Cert due",
    severity: "medium",
    href: "/compliance",
    scope: "compliance",
    source: "briefing",
  },
  {
    id: "i1",
    title: "FYI",
    severity: "info",
    href: "/ivy",
    scope: "workspace",
    source: "briefing",
  },
];

{
  assert.ok(scopesForPageKey("maintenance").has("maintenance"));
  assert.ok(scopesForPageKey("compliance").has("compliance"));
}

{
  const q = buildIvyDockQueue(items, "compliance");
  // Safety always included
  assert.equal(q.some((i) => i.id === "u1"), true);
  // Medium compliance relevant on compliance page
  assert.equal(q.some((i) => i.id === "m2"), true);
  // Medium maintenance NOT preferred when relevant compliance exists
  // (still may appear only if no relevant — here m2 is relevant so m1 excluded from preferred set)
  assert.equal(q.some((i) => i.id === "m1"), false);
  // Info never
  assert.equal(q.some((i) => i.id === "i1"), false);
  // Urgent first
  assert.equal(q[0]?.id, "u1");
}

{
  const announced = new Map([["u1", attentionFingerprint(items[0])]]);
  const q = buildIvyDockQueue(items, "maintenance", announced);
  assert.equal(q.some((i) => i.id === "u1"), false);
  // Fingerprint change re-announces
  announced.set("u1", "old");
  const q2 = buildIvyDockQueue(items, "maintenance", announced);
  assert.equal(q2.some((i) => i.id === "u1"), true);
}

{
  // No page-relevant medium → fall back to any medium
  const onlyMaintMedium: DockAttentionItem[] = [
    {
      id: "m1",
      title: "Quote",
      severity: "medium",
      href: "/maintenance",
      scope: "maintenance",
      source: "briefing",
    },
  ];
  const q = buildIvyDockQueue(onlyMaintMedium, "rent");
  assert.equal(q.length, 1);
  assert.equal(q[0].id, "m1");
}

console.log("ivyCharlieParityStage2.test.ts: all assertions passed");
