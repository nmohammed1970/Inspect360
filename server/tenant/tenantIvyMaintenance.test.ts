/**
 * Tenant IVY maintenance merge: issue detection, offer/yes intake, no property questions.
 * Run: npx tsx server/tenant/tenantIvyMaintenance.test.ts
 */
import assert from "node:assert/strict";
import {
  IVY_MAINTENANCE_OFFER,
  detectTenantMaintenanceIssue,
  isMaintenanceStatusQuestion,
  seedIntakeFromIssue,
  tenantWantsMaintenanceLogged,
  tenantDeclinesMaintenanceLog,
  intakeAsksForPropertyOrBlock,
  buildSuggestionReply,
  startIntakeReply,
} from "./tenantIvyMaintenance";
import { emptyIntakeDraft } from "../maintenance/intakeCollector";

{
  assert.equal(detectTenantMaintenanceIssue("my washroom tap is broken"), true);
  assert.equal(detectTenantMaintenanceIssue("my washroom tab he broken"), true);
  assert.equal(detectTenantMaintenanceIssue("the kitchen sink is leaking"), true);
  assert.equal(detectTenantMaintenanceIssue("What is my monthly rent?"), false);
  assert.equal(isMaintenanceStatusQuestion("What is the status of my maintenance request?"), true);
  assert.equal(detectTenantMaintenanceIssue("What is the status of my maintenance request?"), false);
}

{
  assert.equal(tenantWantsMaintenanceLogged("yes"), true);
  assert.equal(tenantWantsMaintenanceLogged("Yes please"), true);
  assert.equal(tenantWantsMaintenanceLogged("I want to log it as maintenance"), true);
  assert.equal(tenantWantsMaintenanceLogged("add it as a maintenance request"), true);
  assert.equal(tenantDeclinesMaintenanceLog("no"), true);
  assert.equal(tenantDeclinesMaintenanceLog("not now"), true);
  assert.equal(tenantWantsMaintenanceLogged("what is my rent?"), false);
}

{
  const reply = buildSuggestionReply("Try isolating the tap and checking the washer.");
  assert.match(reply, /washer/);
  assert.match(reply, /maintenance request/i);
  assert.match(reply, /yes/i);
  assert.equal(reply.includes(IVY_MAINTENANCE_OFFER), true);
}

{
  const draft = seedIntakeFromIssue("my washroom tap is broken", ["Plumbing", "Electrical"]);
  assert.equal(draft.title?.toLowerCase().includes("washroom") || draft.description?.toLowerCase().includes("tap"), true);
  assert.equal(draft.description?.toLowerCase().includes("broken"), true);
  const started = startIntakeReply(draft, ["Plumbing", "Electrical"]);
  assert.equal(intakeAsksForPropertyOrBlock(started.reply), false);
  assert.doesNotMatch(started.reply, /what is your property/i);
  assert.doesNotMatch(started.reply, /which block/i);
}

{
  const empty = emptyIntakeDraft();
  assert.equal(intakeAsksForPropertyOrBlock("What is the issue? A short title is enough."), false);
  assert.equal(intakeAsksForPropertyOrBlock("Which property is this for?"), true);
  assert.equal(intakeAsksForPropertyOrBlock("Which block is the property in?"), true);
  assert.ok(empty.pendingField);
}

console.log("tenantIvyMaintenance.test.ts: all assertions passed");
