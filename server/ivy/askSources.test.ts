/**
 * Run: npx tsx server/ivy/askSources.test.ts
 */
import assert from "node:assert/strict";
import { selectRelevantAskSources, selectSourcesForReply } from "./askSources";

const sources = [
  { type: "inspection", id: "u1", label: "Unassigned inspection · Property C", href: "/inspections/u1" },
  { type: "inspection", id: "i1", label: "Overdue inspection · Property A", href: "/inspections/i1" },
  { type: "inspection", id: "i2", label: "Overdue inspection · Property B", href: "/inspections/i2" },
  { type: "compliance", id: "c1", label: "Expired Gas", href: "/compliance" },
  { type: "maintenance", id: "m1", label: "Urgent leak", href: "/maintenance" },
  { type: "property", id: "b1", label: "Block · North", href: "/blocks/b1" },
  { type: "tenant", id: "t1", label: "Tenant · Ada", href: "/tenants/t1" },
  { type: "finance", id: "f1", label: "Rent arrears · Ada", href: "/properties/p1" },
  { type: "communications", id: "c2", label: "Inbox · Leak", href: "/communications/cases/c2" },
  { type: "task", id: "k1", label: "Task · Chase quote", href: "/ivy?case=k1" },
  { type: "document", id: "d1", label: "Document · Fire risk", href: "/compliance" },
  { type: "organisation", id: "o1", label: "User · Ops Lead", href: "/team" },
];

{
  const vacant = selectRelevantAskSources("How many units are vacant?", "blocks", sources);
  assert.ok(vacant.every((s) => s.type === "property"), "vacancy questions attach property cards only");
  assert.ok(!vacant.some((s) => s.type === "inspection"), "vacancy questions must not attach overdue cards");
}

{
  const tenants = selectRelevantAskSources("List active tenants", "tenants", sources);
  assert.ok(tenants.some((s) => s.type === "tenant"));
}

{
  const finance = selectRelevantAskSources("Show rent arrears", "rent", sources);
  assert.ok(finance.some((s) => s.type === "finance"));
}

{
  const overdue = selectRelevantAskSources("What inspections are overdue?", "blocks", sources);
  assert.ok(overdue.every((s) => s.type === "inspection"));
  assert.ok(overdue.length >= 1);
}

{
  const unassigned = selectRelevantAskSources("give me unassigned inspections", "inspections", sources);
  assert.ok(unassigned.length >= 1, "unassigned inspections should attach cards");
  assert.ok(
    unassigned.every((s) => s.type === "inspection" && /unassigned/i.test(s.label)),
    "unassigned inspection asks must not dump overdue or maintenance cards",
  );
  assert.ok(!unassigned.some((s) => s.type === "maintenance"));
}

{
  const explain = selectRelevantAskSources("Explain this page", "blocks", sources, {
    preferDeterministicExplain: true,
  });
  assert.ok(explain.every((s) => s.type === "property"), "blocks explain attaches property/block cards");
  assert.ok(!explain.some((s) => s.type === "inspection"), "blocks explain should not dump overdue inspections");
}

{
  const maint = selectRelevantAskSources("Show urgent maintenance", "maintenance_list", sources);
  assert.ok(maint.every((s) => s.type === "maintenance"));
}

{
  const attention = selectRelevantAskSources("What needs my attention?", "dashboard", sources);
  assert.ok(attention.length > 0);
  assert.ok(!attention.some((s) => s.type === "finance"), "attention cards are not a rent list");
}

{
  const cards = selectSourcesForReply({
    message: "What needs attention?",
    pageKey: "dashboard",
    reply: "Start with the overdue inspection at Property B.",
    sources,
  });
  assert.deepEqual(cards.map((s) => s.id), ["i2"], "cards follow the answer");
}

console.log("askSources.test.ts: all assertions passed");
