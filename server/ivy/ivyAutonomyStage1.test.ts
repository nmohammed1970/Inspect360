import assert from "node:assert/strict";

process.env.DATABASE_URL ||= "postgres://ivy-test:ivy-test@127.0.0.1:1/ivy_stage1";

const {
  resolveStage1Rules,
  DEFAULT_STAGE1_RULES,
} = await import("./policyRules");
const {
  classifyMaintenanceIntake,
  intakeIdempotencyKey,
  tenantAcknowledgementPayload,
} = await import("./tenantCoordinationService");
const {
  evaluateCompletionEvidence,
  nextContractorOffer,
} = await import("./maintenanceCoordinationRules");

assert.deepEqual(resolveStage1Rules({}), DEFAULT_STAGE1_RULES);
assert.equal(
  resolveStage1Rules({ stage1_tenant_coordination: true }).tenantCoordinationEnabled,
  true,
);

assert.equal(classifyMaintenanceIntake("I can smell gas", "medium").severity, "safety");
assert.equal(classifyMaintenanceIntake("Kitchen tap dripping", "medium").severity, "medium");
assert.equal(
  intakeIdempotencyKey("org-a", "maintenance-1"),
  intakeIdempotencyKey("org-a", "maintenance-1"),
);
assert.notEqual(
  intakeIdempotencyKey("org-a", "maintenance-1"),
  intakeIdempotencyKey("org-a", "maintenance-2"),
);

const ack = tenantAcknowledgementPayload({
  maintenanceRequestId: "maintenance-1",
  title: "Kitchen tap",
  severity: "medium",
});
assert.equal(ack.sent, false);
assert.equal(ack.deliveryMode, "fake");

assert.deepEqual(
  nextContractorOffer({
    eligibleContractorIds: ["c1", "c2"],
    attemptedContractorIds: ["c1"],
  }),
  { contractorId: "c2", exhausted: false },
);
assert.deepEqual(
  nextContractorOffer({
    eligibleContractorIds: ["c1"],
    attemptedContractorIds: ["c1"],
  }),
  { contractorId: null, exhausted: true },
);

assert.deepEqual(
  evaluateCompletionEvidence({
    workMarkedComplete: true,
    photoCount: 0,
    checklistRequired: true,
    checklistComplete: false,
    authorisedVerifierId: null,
  }),
  {
    canClose: false,
    missing: ["completion_photo", "completion_checklist", "authorised_verifier"],
  },
);
assert.equal(
  evaluateCompletionEvidence({
    workMarkedComplete: true,
    photoCount: 1,
    checklistRequired: true,
    checklistComplete: true,
    authorisedVerifierId: "verifier-1",
  }).canClose,
  true,
);

console.log("ivyAutonomyStage1.test.ts: all assertions passed");
