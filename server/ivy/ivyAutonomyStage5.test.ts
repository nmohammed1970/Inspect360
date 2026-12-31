import assert from "node:assert/strict";
import {
  buildEvidenceMetric,
  reconcileAggregateCount,
  simulateHolidayCover,
} from "./portfolioIntelligenceRules";

const now = new Date("2027-08-01T10:00:00Z");
const metric = buildEvidenceMetric({
  key: "compliance_verified",
  label: "Verified compliance",
  numerator: 8,
  denominator: 10,
  window: {
    from: new Date("2027-07-01T00:00:00Z"),
    to: new Date("2027-07-31T23:59:59Z"),
  },
  sourceLinks: ["/compliance?state=verified", "/compliance?state=expired"],
  observedAt: new Date("2027-08-01T09:55:00Z"),
  now,
  staleAfterMs: 60 * 60 * 1000,
});
assert.equal(metric.value, 80);
assert.equal(metric.freshnessState, "fresh");
assert.equal(metric.denominator, 10);
assert.equal(metric.sourceLinks.length, 2);

const unknown = buildEvidenceMetric({
  key: "contractor_outcomes",
  label: "Contractor outcomes",
  numerator: null,
  denominator: null,
  window: { from: now, to: now },
  sourceLinks: [],
  observedAt: null,
  now,
  staleAfterMs: 60_000,
});
assert.equal(unknown.value, null, "AT-15: missing data is unknown, never zero");
assert.equal(unknown.freshnessState, "unknown");

assert.deepEqual(
  reconcileAggregateCount({
    aggregateCount: 4,
    filteredRecordIds: ["c1", "c2", "c3"],
  }),
  { reconciled: false, aggregateCount: 4, filteredCount: 3, delta: 1 },
  "AT-16: dashboard and filtered counts expose mismatches",
);

assert.deepEqual(
  simulateHolidayCover({
    pauseAutomation: false,
    designatedCoverUserId: "cover-1",
    coverIsActive: true,
    enabledActions: ["create_maintenance_request"],
  }),
  {
    ready: true,
    effectiveMode: "employee",
    coverUserId: "cover-1",
    blockers: [],
  },
  "AT-19: active designated cover keeps enabled low-risk work operating",
);
assert.equal(
  simulateHolidayCover({
    pauseAutomation: false,
    designatedCoverUserId: null,
    coverIsActive: false,
    enabledActions: [],
  }).ready,
  false,
);

console.log("ivyAutonomyStage5.test.ts: all assertions passed");
