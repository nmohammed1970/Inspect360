import assert from "node:assert/strict";
import {
  affectedAssignmentsForSharedAsset,
  rentReminderEligibility,
} from "./portfolioCoordinationRules";

const assignments = [
  { id: "ta-1", propertyId: "p-1", isActive: true },
  { id: "ta-2", propertyId: "p-2", isActive: true },
  { id: "ta-old", propertyId: "p-1", isActive: false },
];
assert.deepEqual(
  affectedAssignmentsForSharedAsset({
    assetScope: "block",
    sourcePropertyId: "p-1",
    blockPropertyIds: ["p-1", "p-2"],
    assignments,
  }),
  ["ta-1", "ta-2"],
  "AT-11/12: shared block assets affect active assignments across the block",
);
assert.deepEqual(
  affectedAssignmentsForSharedAsset({
    assetScope: "property",
    sourcePropertyId: "p-1",
    blockPropertyIds: ["p-1", "p-2"],
    assignments,
  }),
  ["ta-1"],
  "property-only issues must not leak to neighbouring households",
);

const overdue = {
  status: "due",
  amountDue: "1200.00",
  amountPaid: "0",
  dueDate: new Date("2027-01-01T00:00:00Z"),
};
assert.equal(
  rentReminderEligibility(overdue, [], new Date("2027-01-03T00:00:00Z")).eligible,
  true,
  "AT-21: reconciled overdue balance is reminder eligible",
);
assert.equal(
  rentReminderEligibility(
    overdue,
    [{ kind: "dispute", active: true }],
    new Date("2027-01-03T00:00:00Z"),
  ).eligible,
  false,
  "active disputes suppress reminders",
);
assert.equal(
  rentReminderEligibility(
    overdue,
    [{ kind: "payment_arrangement", active: true }],
    new Date("2027-01-03T00:00:00Z"),
  ).eligible,
  false,
  "active payment arrangements suppress reminders",
);
assert.equal(
  rentReminderEligibility(
    { ...overdue, amountPaid: "1200.00", status: "collected" },
    [],
    new Date("2027-01-03T00:00:00Z"),
  ).eligible,
  false,
  "paid ledger periods are never reminder eligible",
);

console.log("ivyAutonomyStage4.test.ts: all assertions passed");
