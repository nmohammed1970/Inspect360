/**
 * Which record a question is about, and what IVY is told about it.
 * Run: npx tsx server/ivy/askFocus.test.ts
 */
import assert from "node:assert/strict";
import { buildAskFocus, type AskFocusData } from "./askFocus";

const data: AskFocusData = {
  now: new Date("2026-06-01"),
  blocks: [
    { id: "b1", name: "Westfield House" },
    { id: "b2", name: "Oak Court" },
  ],
  properties: [
    ...[1, 2, 10].map((n) => ({ id: `w${n}`, name: `Westfield House, Flat ${n}`, blockId: "b1" })),
    ...[1, 2, 3].map((n) => ({ id: `o${n}`, name: `Oak Court, Flat ${n}`, blockId: "b2" })),
    ...["A", "B"].map((n) => ({ id: `x${n}`, name: `Mill ${n}, Flat 1`, blockId: null })),
  ],
  tenants: [{ id: "t1", tenantId: "u1", propertyId: "w1", isActive: true, tenantFirstName: "Ada", tenantLastName: "Byron" }],
  inspections: [{ id: "i1", propertyId: "w2", type: "routine", status: "scheduled", scheduledDate: "2026-05-01" }],
  compliance: Array.from({ length: 5 }, (_, i) => ({
    id: `c${i}`,
    propertyId: "w1",
    documentType: `Doc ${i}`,
    expiryDate: i === 0 ? "2026-01-01" : "2027-01-01",
  })),
  maintenance: [{ id: "m1", blockId: "b1", title: "Lift fault", status: "open", priority: "high" }],
  workOrders: [],
  arrears: [{ id: "r1", propertyId: "w1", tenantName: "Ada Byron", amountOutstanding: "10.50", currency: "GBP", dueDate: "2026-05-01" }],
};
const names = (focus: ReturnType<typeof buildAskFocus>) => focus?.records.map((r) => r.name);

{
  const focus = buildAskFocus({ message: "What compliance do we hold for Westfield House, Flat 1?" }, data);
  assert.deepEqual(names(focus), ["Westfield House, Flat 1"]);
  const record = focus!.records[0];
  assert.equal(record.counts.complianceDocuments, 5);
  assert.equal(record.counts.expiredDocuments, 1);
  assert.equal(record.complianceDocuments[0].status, "expired", "soonest expiry first");
  assert.equal(record.occupied, true);
  assert.deepEqual(record.rentArrears.outstanding, { GBP: 10.5 });
}
assert.deepEqual(names(buildAskFocus({ message: "Is flat 10 at Westfield House empty?" }, data)), ["Westfield House, Flat 10"]);
assert.deepEqual(names(buildAskFocus({ message: "How is Westfield House doing?" }, data)), ["Westfield House"]);
assert.deepEqual(names(buildAskFocus({ message: "When does Ada Byron's lease end?" }, data)), ["Westfield House, Flat 1"]);
{
  const focus = buildAskFocus({ message: "Is Flat 1 occupied?" }, data);
  assert.equal(focus!.records.length, 0);
  assert.equal(focus!.candidates.length, 4, "four flats are called Flat 1");
}
assert.deepEqual(names(buildAskFocus({ message: "any documents?", location: "/properties/w1?tab=x" }, data)), ["Westfield House, Flat 1"]);
assert.deepEqual(names(buildAskFocus({ message: "what is this?", location: "/inspections/i1" }, data)), ["Westfield House, Flat 2"]);
assert.equal(buildAskFocus({ message: "What needs attention?", location: "/dashboard" }, data), null);

console.log("askFocus.test.ts: all assertions passed");
