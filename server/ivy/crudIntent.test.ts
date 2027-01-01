/**
 * IVY CRUD instruct intent + forbidden contacts/team.
 * Run: npx tsx server/ivy/crudIntent.test.ts
 */
import assert from "node:assert/strict";
import dotenv from "dotenv";

dotenv.config();

const {
  tryRouteCreateBlock,
  tryRouteCreateInspection,
  tryRouteCreateMaintenance,
  tryRouteCreateProperty,
  tryRouteUpdateProperty,
} = await import("./intentRouter");
const { evaluateAskGuardrails, isCrudActIntent } = await import("./askGuardrails");
const { detectForbiddenCrudDomain, isActCrudIntent } = await import("./crudPolicy");
const { EMPLOYEE_DEFAULT_ACTIONS, getActionDefinition } = await import("./actions/registry");

const blocks = [
  { id: "block-a-id", name: "Block A", address: "123 Sample Street" },
  { id: "block-b-id", name: "Block B", address: "456 Other Road" },
];

const properties = [
  { id: "prop-1", name: "TEmp unit", address: "1 High St", blockId: "block-a-id" },
  { id: "prop-2", name: "Flat 2", address: "2 High St", blockId: "block-a-id" },
];

{
  assert.equal(detectForbiddenCrudDomain("add a new contact John Smith"), "contacts");
  assert.equal(detectForbiddenCrudDomain("delete contact Jane"), "contacts");
  assert.equal(detectForbiddenCrudDomain("invite a new team member"), "team");
  assert.equal(detectForbiddenCrudDomain("change user role to owner"), "team");
  assert.equal(detectForbiddenCrudDomain("add unit in block A"), null);
  assert.equal(detectForbiddenCrudDomain("how many contacts do we have?"), null);
  assert.equal(detectForbiddenCrudDomain("assign maintenance to a user"), null);

  const refuseContact = evaluateAskGuardrails("create contact for landlord");
  assert.equal(refuseContact.allowed, false);
  if (!refuseContact.allowed) {
    assert.equal(refuseContact.reason, "forbidden_contacts");
    assert.ok(/contacts/i.test(refuseContact.refusal));
  }

  const refuseTeam = evaluateAskGuardrails("add team member with email x@y.com");
  assert.equal(refuseTeam.allowed, false);
  if (!refuseTeam.allowed) {
    assert.equal(refuseTeam.reason, "forbidden_team");
  }
}

{
  assert.ok(isActCrudIntent("add unit for me in the block A, with name TEmp unit"));
  assert.ok(isActCrudIntent("create maintenance for unit Flat 2 titled boiler leak"));
  assert.ok(isActCrudIntent("schedule check in inspection for block A"));
  assert.ok(!isActCrudIntent("delete block b"));
  assert.ok(!isActCrudIntent("How many units are vacant?"));
  assert.ok(!isActCrudIntent("add a contact"));
  assert.ok(isCrudActIntent("raise repair on property Flat 2"));

  const g = evaluateAskGuardrails("create maintenance request for Flat 2");
  assert.equal(g.allowed, true);
  if (g.allowed) {
    assert.equal(g.reason, "crud_act");
    assert.ok(g.directReply && /can't touch contacts/i.test(g.directReply));
  }
}

{
  for (const t of [
    "create_property",
    "update_property",
    "create_block",
    "update_block",
    "create_maintenance",
    "create_inspection",
  ]) {
    assert.ok(EMPLOYEE_DEFAULT_ACTIONS.includes(t as any), `missing default ${t}`);
    assert.ok(getActionDefinition(t), `missing adapter ${t}`);
  }
}

{
  const routed = tryRouteCreateProperty(
    "add unit for me in the block A, with name TEmp unit",
    {},
    blocks,
  );
  assert.ok(routed);
  assert.ok(routed!.needsInput?.some((f) => f.field === "address"));
  assert.equal(routed!.params.name, "TEmp unit");
  assert.equal(routed!.params.blockId, "block-a-id");
}

{
  // With name+address+block, still asks for remaining form fields (type, layout, …)
  const routed = tryRouteCreateProperty(
    "add unit for me in the block A, with name TEmp unit",
    { address: "10 High Street, Sample City" },
    blocks,
  );
  assert.ok(routed);
  assert.ok(routed!.needsInput && routed!.needsInput.length > 0);
  assert.ok(routed!.needsInput!.some((f) => f.field === "propertyType"));
  assert.equal(routed!.params.blockId, "block-a-id");
}

{
  // User can finish optionals with acceptDefaults
  const routed = tryRouteCreateProperty(
    "add unit for me in the block A, with name TEmp unit\ndefaults",
    { address: "10 High Street, Sample City", acceptDefaults: true },
    blocks,
  );
  assert.ok(routed);
  assert.equal(routed!.needsInput, undefined);
  assert.equal(routed!.params.name, "TEmp unit");
  assert.equal(routed!.params.address, "10 High Street, Sample City");
  assert.equal(routed!.params.blockId, "block-a-id");
}

{
  const { isActionPermitted } = await import("./policyService");
  assert.equal(
    isActionPermitted({ permittedActionsJson: ["assign_maintenance"] }, "create_property"),
    false,
  );
}

{
  // IVY never deletes a property or block: it refuses and there is no action for it.
  assert.equal(detectForbiddenCrudDomain("delete unit TEmp unit"), "deleting");
  assert.equal(detectForbiddenCrudDomain("please remove the empty block B"), "deleting");
  assert.equal(detectForbiddenCrudDomain("delete the inspection for Flat 2"), null);
  assert.equal(getActionDefinition("delete_property"), undefined);
  assert.equal(getActionDefinition("delete_block"), undefined);
  const { isActionPermitted } = await import("./policyService");
  assert.equal(isActionPermitted({ permittedActionsJson: ["delete_block"] }, "delete_block"), false);
}

{
  const routed = tryRouteUpdateProperty(
    "rename unit TEmp unit to Temp Unit",
    {},
    properties,
    blocks,
  );
  assert.ok(routed);
  assert.equal(routed!.needsInput, undefined);
  assert.equal(routed!.params.propertyId, "prop-1");
  assert.equal(routed!.params.name, "Temp Unit");
}

{
  const routed = tryRouteCreateBlock("create block named North Wing", {});
  assert.ok(routed);
  assert.ok(routed!.needsInput?.some((f) => f.field === "address"));
}

{
  const routed = tryRouteCreateMaintenance(
    "create maintenance for unit Flat 2 titled boiler not heating",
    {},
    properties,
    blocks,
  );
  assert.ok(routed);
  assert.equal(routed!.actionType, "create_maintenance");
}

{
  const routed = tryRouteCreateInspection(
    "schedule check in inspection for block A",
    {},
    properties,
    blocks,
  );
  assert.ok(routed);
  assert.equal(routed!.actionType, "create_inspection");
  if (!routed!.needsInput) {
    assert.equal(routed!.params.type, "check_in");
    assert.equal(routed!.params.blockId, "block-a-id");
  }
}

{
  // Questions that happen to contain a "command" word stay questions
  for (const q of [
    "How many open work orders do we have?",
    "Which units have a change of tenant this month?",
    "Is the inspection for Flat 1 set for Monday?",
    "Show me open maintenance",
    "Any update on the boiler repair?",
    "open work orders",
    "Inspection schedule this week?",
    "Can you show me the open repairs?",
    "How many team members do we have set up?",
    "Did anyone close the leak case?",
  ]) {
    assert.ok(!isActCrudIntent(q), `should be a question: ${q}`);
    assert.equal(detectForbiddenCrudDomain(q), null, q);
  }
  for (const c of [
    "Can you create a repair for Flat 2?",
    "please add a unit in block A",
    "Hi IVY, open a new work order for the boiler repair",
    "I want to schedule an inspection for Flat 2",
    "How do I add a property?",
    "Find the leak repair and assign it to Sam",
  ]) {
    assert.ok(isActCrudIntent(c), `should be a command: ${c}`);
  }
}

console.log("crudIntent.test.ts: all assertions passed");
