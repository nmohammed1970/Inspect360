import { inventoryEnabled, systemActor, wire } from "./core";
import { overview, filterInput, stockRegister } from "./queries";

/** Read-only stock facts for IVY's answers on the inventory pages. Costs are left out. */
export async function stockFactsForIvy(organizationId: string) {
  if (!(await inventoryEnabled(organizationId))) return { enabled: false };
  const actor = await systemActor(organizationId);
  actor.actions.delete("inventory.cost.view");
  const summary = await overview(actor, filterInput.parse({}));
  const attention = await stockRegister(actor, filterInput.parse({ level: "attention", sort: "level", pageSize: 40 }));
  return wire({
    asOf: summary.asOf,
    counts: summary.counts,
    warnings: summary.exceptions.slice(0, 30).map((e) => ({ kind: e.kind, severity: e.severity, title: e.title, detail: e.detail, store: e.path, dueAt: e.dueAt, blockId: e.blockId })),
    attention: attention.rows.map((r) => ({ sku: r.sku, name: r.name, store: r.path, free: r.free, reserved: r.reserved, onHand: r.onHand, reorderLevel: r.reorderLevel, targetLevel: r.targetLevel, inbound: r.inbound, unmet: r.unmet, suggested: r.suggested, blockId: r.blockId })),
  }, actor);
}
