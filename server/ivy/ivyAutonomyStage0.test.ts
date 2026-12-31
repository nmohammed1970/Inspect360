import assert from "node:assert/strict";

process.env.DATABASE_URL ||= "postgres://ivy-test:ivy-test@127.0.0.1:1/ivy_stage0";
process.env.OPENAI_API_KEY = "";
process.env.AI_INTEGRATIONS_OPENAI_API_KEY = "";

const { detectSafetyKeywords, generateTriageSuggestion } = await import("../communications/ai");
const { isActionPermitted } = await import("./policyService");
const {
  nextEmergencyEscalationState,
  shouldEscalateEmergency,
} = await import("./emergencyEscalationService");
const { providerEffectDeliveryMode, recordProviderEffect } = await import("./providerEffectService");

assert.equal(isActionPermitted({}, "assign_maintenance"), false);
assert.equal(isActionPermitted({ permittedActionsJson: [] }, "assign_maintenance"), false);
assert.equal(
  isActionPermitted({ permittedActionsJson: ["assign_maintenance"] }, "assign_maintenance"),
  true,
);

for (const phrase of [
  "I can smell gas",
  "There is a gas smell in the hall",
  "The flat smells of gas",
]) {
  assert.ok(detectSafetyKeywords(phrase).length > 0, `missed emergency phrase: ${phrase}`);
  const suggestion = await generateTriageSuggestion({ subject: "Emergency", body: phrase });
  assert.equal(suggestion.priority, "urgent");
  assert.equal(suggestion.forceHumanEscalate, true);
}

assert.equal(shouldEscalateEmergency("safety", false), true);
assert.equal(shouldEscalateEmergency("medium", true), true);
assert.equal(shouldEscalateEmergency("medium", false), false);

const initial = nextEmergencyEscalationState({
  status: "pending",
  currentCoverIndex: 0,
  coverCount: 2,
  acknowledgementDueAt: new Date("2026-12-15T08:10:00Z"),
  now: new Date("2026-12-15T08:09:59Z"),
});
assert.equal(initial.action, "wait");

const fallback = nextEmergencyEscalationState({
  status: "delivered",
  currentCoverIndex: 0,
  coverCount: 2,
  acknowledgementDueAt: new Date("2026-12-15T08:10:00Z"),
  now: new Date("2026-12-15T08:10:00Z"),
});
assert.equal(fallback.action, "notify_next_cover");
assert.equal(fallback.nextCoverIndex, 1);

const acknowledged = nextEmergencyEscalationState({
  status: "acknowledged",
  currentCoverIndex: 0,
  coverCount: 2,
  acknowledgementDueAt: new Date("2026-12-15T08:10:00Z"),
  now: new Date("2026-12-15T08:30:00Z"),
});
assert.equal(acknowledged.action, "none");

assert.equal(providerEffectDeliveryMode({ enabled: false, providerVerified: false }), "fake");
assert.equal(providerEffectDeliveryMode({ enabled: true, providerVerified: false }), "fake");
assert.equal(providerEffectDeliveryMode({ enabled: true, providerVerified: true }), "live");
await assert.rejects(
  () =>
    recordProviderEffect({
      organizationId: "org-test",
      effectType: "test",
      channel: "email",
      recipientRef: "tenant-test",
      idempotencyKey: "live-must-stay-disabled",
      liveEnabled: true,
      providerVerified: true,
    }),
  /not implemented or authorised/,
);

console.log("ivyAutonomyStage0.test.ts: all assertions passed");
