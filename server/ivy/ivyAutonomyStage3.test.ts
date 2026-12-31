import assert from "node:assert/strict";

process.env.DATABASE_URL ||= "postgres://ivy-test:ivy-test@127.0.0.1:1/ivy_stage3";

const {
  evidenceTransition,
  selectEffectiveComplianceRule,
} = await import("./complianceRules");
const { zonedLocalDateTimeToUtc } = await import("./retrieval/windows");

assert.equal(
  evidenceTransition({
    current: "scheduled",
    event: "evidence_received",
    evidenceValid: false,
    authorisedVerifier: false,
  }),
  "evidence_received",
);
assert.equal(
  evidenceTransition({
    current: "evidence_received",
    event: "verify",
    evidenceValid: true,
    authorisedVerifier: false,
  }),
  "evidence_received",
);
assert.equal(
  evidenceTransition({
    current: "evidence_received",
    event: "verify",
    evidenceValid: true,
    authorisedVerifier: true,
  }),
  "verified",
);
assert.equal(
  evidenceTransition({
    current: "scheduled",
    event: "verify",
    evidenceValid: true,
    authorisedVerifier: true,
  }),
  "scheduled",
  "verification cannot skip evidence receipt",
);

const selected = selectEffectiveComplianceRule(
  [
    { id: "v1", effectiveFrom: "2026-01-01", effectiveTo: "2026-12-31" },
    { id: "v2", effectiveFrom: "2027-01-01", effectiveTo: null },
  ],
  "2027-03-28",
);
assert.equal(selected?.id, "v2");

assert.equal(
  zonedLocalDateTimeToUtc(
    { year: 2027, month: 3, day: 28, hour: 2, minute: 30 },
    "Europe/London",
  ).toISOString(),
  "2027-03-28T01:30:00.000Z",
);
assert.equal(
  zonedLocalDateTimeToUtc(
    { year: 2027, month: 10, day: 31, hour: 2, minute: 30 },
    "Europe/London",
  ).toISOString(),
  "2027-10-31T02:30:00.000Z",
);

console.log("ivyAutonomyStage3.test.ts: all assertions passed");
