/**
 * IVY page catalog + Ask grounding helpers.
 * Run: npx tsx server/ivy/ivyUiParity.test.ts
 */
import assert from "node:assert/strict";
import { resolveIvyPageFromLocation } from "../../shared/ivyPageCatalog";
import {
  resolveIvyPageContext,
  defaultAskChips,
} from "../../client/src/components/ivy/IvyPageContext";
import {
  isExplainPageIntent,
  resolvePageKey,
  pagePurpose,
  formatWatchPageMarkdown,
} from "./pageAsk";

const mustResolve = (loc: string, key: string, labelIncludes?: string) => {
  const page = resolveIvyPageFromLocation(loc);
  assert.equal(page.key, key, `${loc} → key (got ${page.key})`);
  if (labelIncludes) {
    assert.ok(
      page.label.toLowerCase().includes(labelIncludes.toLowerCase()),
      `${loc} label ${page.label}`,
    );
  }
  assert.ok(page.purpose.length > 20, `${loc} needs a real purpose`);
  assert.ok(!/Operations Dashboard/i.test(page.purpose) || key === "dashboard");
};

{
  mustResolve("/dashboard", "dashboard");
  mustResolve("/blocks", "blocks", "Blocks");
  mustResolve("/blocks/abc", "block", "Block");
  mustResolve("/properties", "properties");
  mustResolve("/properties/xyz", "property");
  mustResolve("/inspections", "inspections");
  mustResolve("/inspections/1/capture", "inspection_workflow");
  mustResolve("/compliance", "compliance");
  mustResolve("/hmo", "hmo");
  mustResolve("/maintenance", "maintenance_list");
  mustResolve("/maintenance?tab=work-orders", "work_orders");
  mustResolve("/maintenance/finance", "maintenance_finance");
  mustResolve("/maintenance/req-1", "maintenance");
  mustResolve("/analytics", "analytics");
  mustResolve("/asset-inventory", "assets");
  mustResolve("/communications", "communications");
  mustResolve("/communications/analytics", "comms_analytics");
  mustResolve("/rent", "rent");
  mustResolve("/contacts", "contacts");
  mustResolve("/reports", "reports");
  mustResolve("/community-moderation", "community");
  mustResolve("/billing", "billing");
  mustResolve("/settings", "settings_app");
  mustResolve("/feedback", "feedback");
  mustResolve("/ivy", "workspace");
  mustResolve("/ivy/watch", "watch");
  mustResolve("/ivy/decisions", "decisions");
  mustResolve("/block-management", "bm_hub");
  mustResolve("/block-management/ppm", "bm_ppm");
  mustResolve("/block-management/legal", "bm_legal");
  mustResolve("/block-management/risk", "bm_risk");
  mustResolve("/comparisons", "comparisons");

  const unknown = resolveIvyPageFromLocation("/some-future-page");
  assert.equal(unknown.key, "unknown");
  assert.notEqual(unknown.label, "Inspect360");
}

{
  assert.equal(resolveIvyPageContext("/blocks").label, "Blocks & Buildings");
  assert.equal(resolveIvyPageContext("/blocks").pageKey, "blocks");
  assert.ok(defaultAskChips("blocks").some((c) => /Explain this page/i.test(c)));
}

{
  assert.equal(isExplainPageIntent("Explain this page"), true);
  assert.equal(resolvePageKey({ location: "/blocks" }), "blocks");
  assert.equal(
    resolvePageKey({ location: "/blocks", contextType: "dashboard", pageLabel: "Inspect360" }),
    "blocks",
  );
  assert.ok(/Blocks & Buildings/i.test(pagePurpose({ location: "/blocks" })));
  assert.ok(!/Operations Dashboard/i.test(pagePurpose({ location: "/compliance" })));

  const watchMd = formatWatchPageMarkdown({
    generatedAt: "2026-03-11T10:00:00.000Z",
    expiries: [{ documentType: "Building Insurance", expiryDate: "2026-03-01", status: "expired" }],
    unassigned: [{ title: "POS Leak", priority: "high" }],
    repeatedDefects: [],
    blockedDeps: [],
    workload: { uneven: [], unassignedCount: 15 },
  });
  assert.ok(watchMd.includes("Portfolio Watch"));
  assert.ok(watchMd.includes("Unassigned maintenance: 15"));
}

console.log("ivyUiParity.test.ts: all assertions passed");
