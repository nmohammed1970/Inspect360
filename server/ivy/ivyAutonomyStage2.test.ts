import assert from "node:assert/strict";

process.env.DATABASE_URL ||= "postgres://ivy-test:ivy-test@127.0.0.1:1/ivy_stage2";

const {
  assessInspectionFinding,
  calculateQuoteVariance,
  evaluateQuoteAuthority,
  validateInvoiceAgainstAuthorisation,
  quotePayloadHash,
} = await import("./financialDecisionRules");

assert.deepEqual(assessInspectionFinding("Loose socket in bedroom", false), {
  category: "electrical_safety",
  severity: "safety",
  action: "qualified_review",
});
assert.deepEqual(assessInspectionFinding("Smoke alarm present", true), {
  category: "missing_evidence",
  severity: "high",
  action: "request_clarification",
});
assert.equal(calculateQuoteVariance(48500, 42000), 15.5);

assert.deepEqual(
  evaluateQuoteAuthority({
    totalMinor: 25000,
    perCaseCapMinor: 25000,
    aggregateCapMinor: 40000,
    alreadyReservedMinor: 0,
    autoApprovalEnabled: true,
    quoteExpired: false,
  }),
  { eligible: true, reason: null },
);
assert.equal(
  evaluateQuoteAuthority({
    totalMinor: 25001,
    perCaseCapMinor: 25000,
    aggregateCapMinor: 40000,
    alreadyReservedMinor: 0,
    autoApprovalEnabled: true,
    quoteExpired: false,
  }).eligible,
  false,
);

assert.deepEqual(
  validateInvoiceAgainstAuthorisation({
    invoiceTotalMinor: 52500,
    authorisedTotalMinor: 48500,
    invoiceReference: "INV-1",
    existingReferences: ["INV-1"],
    completionEvidenceVerified: false,
  }),
  {
    valid: false,
    flags: ["duplicate_reference", "amount_variance", "completion_evidence_missing"],
  },
);

assert.equal(
  quotePayloadHash({
    quoteId: "q1",
    versionNumber: 2,
    totalMinor: 52500,
    workOrderId: "wo1",
  }),
  quotePayloadHash({
    quoteId: "q1",
    versionNumber: 2,
    totalMinor: 52500,
    workOrderId: "wo1",
  }),
);

console.log("ivyAutonomyStage2.test.ts: all assertions passed");
