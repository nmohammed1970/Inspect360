/**
 * IVY Charlie Parity Stage 1 — attention rules (dedupe, cap, high-count, role-gating).
 * Run: npx tsx server/ivy/ivyCharlieParityStage1.test.ts
 */
import assert from "node:assert/strict";
import { buildIvyAttention, scopeForHref, isHighSeverity } from "./attentionRules";

{
  assert.equal(scopeForHref("/compliance/docs"), "compliance");
  assert.equal(scopeForHref("/inspections/1"), "compliance");
  assert.equal(scopeForHref("/maintenance?tab=work-orders"), "maintenance");
  assert.equal(scopeForHref("/rent"), "finance");
  assert.equal(scopeForHref("/maintenance/finance"), "finance");
  assert.equal(scopeForHref("/ivy/watch"), "workspace");
  assert.equal(scopeForHref("/dashboard"), "dashboard");
}

{
  assert.equal(isHighSeverity("safety"), true);
  assert.equal(isHighSeverity("urgent"), true);
  assert.equal(isHighSeverity("high"), true);
  assert.equal(isHighSeverity("medium"), false);
  assert.equal(isHighSeverity("info"), false);
}

{
  const result = buildIvyAttention({
    priorities: [
      {
        id: "p1",
        entityKey: "maint:1",
        title: "Urgent leak",
        severity: "safety",
        href: "/maintenance/1",
      },
      {
        id: "p2",
        entityKey: "comp:2",
        title: "Expired gas safe",
        severity: "high",
        href: "/compliance",
      },
      { id: "p3", title: "Completed job", severity: "info", href: "/ivy" },
    ],
    alerts: [
      {
        id: "a1",
        title: "Urgent leak (alert)",
        severity: "safety",
        href: "/maintenance/1",
        status: "open",
        recordType: "maint",
        recordId: "1",
      },
      {
        id: "a2",
        title: "Snoozed noise",
        severity: "medium",
        href: "/ivy/watch",
        status: "snoozed",
        snoozedUntil: new Date(Date.now() + 60_000),
      },
      {
        id: "a3",
        title: "Resolved gone",
        severity: "high",
        href: "/ivy/watch",
        status: "resolved",
      },
    ],
    limit: 20,
  });

  // Alert wins over briefing for same entityKey maint:1
  assert.equal(result.items.some((i) => i.id === "a1" && i.source === "alert"), true);
  assert.equal(result.items.some((i) => i.entityKey === "maint:1" && i.source === "briefing"), false);
  // Snoozed and resolved excluded
  assert.equal(result.items.some((i) => i.id === "a2" || i.id === "a3"), false);
  // High count includes safety + high
  assert.ok(result.highCount >= 2);
  // Sorted high-first
  assert.ok(
    ["safety", "urgent", "high"].includes(result.items[0]?.severity || ""),
  );
}

{
  const capped = buildIvyAttention({
    priorities: Array.from({ length: 30 }, (_, i) => ({
      id: `p${i}`,
      title: `Item ${i}`,
      severity: i < 5 ? "high" : "info",
      href: "/ivy",
    })),
    limit: 10,
  });
  assert.equal(capped.items.length, 10);
  assert.equal(capped.highCount, 5);
}

{
  const gated = buildIvyAttention({
    priorities: [
      { id: "f1", title: "Arrears", severity: "high", href: "/rent" },
      { id: "m1", title: "Repair", severity: "medium", href: "/maintenance/1" },
    ],
    canViewFinance: false,
  });
  assert.equal(gated.items.some((i) => i.scope === "finance"), false);
  assert.equal(gated.items.some((i) => i.id === "m1"), true);
}

console.log("ivyCharlieParityStage1.test.ts: all assertions passed");
