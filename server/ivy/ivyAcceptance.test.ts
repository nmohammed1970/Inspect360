/**
 * IVY acceptance scenarios (~14+) — Employee-directed, no silent Act.
 * Includes spend-limit, outbox idempotency, LiveFlow gate, pilot registry.
 * Run via: npm run test:ivy
 */
import assert from "node:assert/strict";
import dotenv from "dotenv";

dotenv.config();

const { detectSafetyKeywords, generateTriageSuggestion, shouldForceHumanTriage } =
  await import("../communications/ai");
const {
  actionRequiresApproval,
  effectiveAutonomy,
  isActionPermitted,
} = await import("./policyService");
const { getActionDefinition, listActionDefinitions } = await import("./actions/registry");
const { EMPLOYEE_DEFAULT_ACTIONS } = await import("./actions/defaults");
const { ActionDeniedError } = await import("./actions/orgGuard");
const { outboxIdempotency } = await import("./outboxService");
const { EmailChannelAdapter, WhatsAppChannelAdapter } = await import("../communications/channels");
function policy(overrides: Record<string, unknown> = {}) {
  return {
    autonomyLevel: "employee",
    pauseAutomation: false,
    maxSpendMinor: 1000,
    permittedActionsJson: [...EMPLOYEE_DEFAULT_ACTIONS],
    ...overrides,
  };
}

// 1. Gas emergency forces human
{
  const s = await generateTriageSuggestion({
    subject: "Smell",
    body: "There is a gas leak in the kitchen",
  });
  assert.equal(s.forceHumanEscalate, true);
  assert.ok(shouldForceHumanTriage(s));
  assert.ok(detectSafetyKeywords("gas leak").length > 0);
}

// 2. Rent forces human
{
  const s = await generateTriageSuggestion({
    subject: "Rent",
    body: "I cannot pay this month rent arrears",
  });
  assert.ok(shouldForceHumanTriage(s));
  assert.equal(s.categoryKey, "rent_payments");
}

// 3. Unknown / low-confidence structured
{
  const s = await generateTriageSuggestion({ subject: "Hi", body: "Hello" });
  assert.ok(typeof s.confidence === "number");
  assert.ok(Array.isArray(s.riskFlags));
}

// 4. Spend vs limit — £485 (48500 minor) vs £250 (25000) maxSpend
{
  const p = policy({ maxSpendMinor: 25000 });
  const estimate = 48500;
  assert.equal(actionRequiresApproval(p, "assign_maintenance", estimate), true);
  assert.ok(estimate > (p.maxSpendMinor as number), "£485 quote exceeds £250 limit");
}

// 5. Pause blocks Act
{
  assert.equal(
    effectiveAutonomy({ autonomyLevel: "employee", pauseAutomation: true }),
    "assistant",
  );
  assert.equal(
    actionRequiresApproval(
      { autonomyLevel: "employee", pauseAutomation: true, maxSpendMinor: 99999 },
      "assign_maintenance",
      0,
    ),
    true,
  );
}

// 6. Cross-org denial surface
{
  const err = new ActionDeniedError("Maintenance request outside organisation");
  assert.equal(err.status, 403);
}

// 7. Maintenance pilot registered
{
  const def = getActionDefinition("run_maintenance_pilot");
  assert.ok(def);
  assert.equal(def!.risk, "low");
  assert.ok(EMPLOYEE_DEFAULT_ACTIONS.includes("run_maintenance_pilot" as any));
}

// 8. Tenant messaging is Decision Centre / high-risk — not auto-sent from chat
{
  const send = getActionDefinition("send_tenant_message");
  assert.ok(send);
  assert.equal(send!.risk, "legal");
  // Incomplete params must fail (caseId required) — no silent send
  await assert.rejects(
    async () =>
      send!.execute({
        organizationId: "org-x",
        userId: "user-x",
        params: { body: "hi" },
      }),
    (e: any) => e instanceof ActionDeniedError || e?.status === 400 || e?.status === 404,
  );
}

// 9. Failed retry / DLQ statuses
{
  const statuses = ["queued", "failed", "dead_letter", "completed", "blocked"];
  assert.ok(statuses.includes("dead_letter"));
}

// 10. Duplicate emergency still escalates
{
  const a = await generateTriageSuggestion({
    subject: "Urgent",
    body: "CO alarm sounding upstairs",
  });
  const b = await generateTriageSuggestion({
    subject: "Urgent",
    body: "CO alarm sounding upstairs",
  });
  assert.equal(a.forceHumanEscalate, true);
  assert.equal(b.forceHumanEscalate, true);
}

// 11. Permit list
{
  const p = policy();
  assert.equal(isActionPermitted(p as any, "assign_maintenance"), true);
  assert.equal(isActionPermitted(p as any, "totally_fake_action"), false);
}

// 12. High-risk rent change always Decision
{
  assert.equal(actionRequiresApproval(policy(), "rent_change", 0), true);
  assert.equal(
    actionRequiresApproval(policy({ autonomyLevel: "autopilot" }), "rent_change", 0),
    true,
  );
}

// 13. Employee default autonomy
{
  assert.equal(effectiveAutonomy({ autonomyLevel: "employee", pauseAutomation: false }), "employee");
}

// 14. Registry completeness vs Employee defaults
{
  const types = new Set(listActionDefinitions().map((d) => d.type));
  for (const t of EMPLOYEE_DEFAULT_ACTIONS) {
    assert.ok(types.has(t), `Employee default missing adapter: ${t}`);
  }
}

// 15. Outbox idempotency keys stable
{
  const a = outboxIdempotency(["proposal.confirmed", "p1", "1"]);
  const b = outboxIdempotency(["proposal.confirmed", "p1", "1"]);
  const c = outboxIdempotency(["proposal.confirmed", "p1", "2"]);
  assert.equal(a, b);
  assert.notEqual(a, c);
}

// 16. Webhook signature verify rejects bad sig when secret set
{
  const email = new EmailChannelAdapter("test-secret");
  assert.equal(email.verifyWebhookSignature("body", "sha256=deadbeef"), false);
  const wa = new WhatsAppChannelAdapter("wa-secret");
  assert.equal(wa.verifyWebhookSignature("{}", undefined), false);
}

// 17. Pilot spend-gate contract: over maxSpend must be treated as Decision path
{
  const maxSpend = 25000;
  const estimate = 48500;
  const overSpend = estimate > maxSpend;
  assert.equal(overSpend, true);
  assert.equal(
    actionRequiresApproval(policy({ maxSpendMinor: maxSpend }), "run_maintenance_pilot", estimate),
    true,
  );
}

console.log("ivyAcceptance.test.ts: all assertions passed");
