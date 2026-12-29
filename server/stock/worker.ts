/**
 * External Inventory: the hourly check. Everything it does can be repeated safely, and it works
 * without IVY. Set EXTERNAL_INVENTORY_WORKER=off to stop it for every organisation.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { ivyDecisions } from "@shared/ivySchema";
import { organizations } from "@shared/schema";
import { stockExceptions, stockItems, stockLocations, stockOrderLines, stockOrders } from "@shared/stockSchema";
import { OPEN_ORDER_STATUSES } from "@shared/stock";
import { inventoryEnabled, newOperationId, runCommand, systemActor } from "./core";
import { closeEndedJobs } from "./jobs";
import { quarantineExpired } from "./movements";
import { calculationFor, closeDecision, estimate, writeOrder } from "./orders";
import { loadPositions, refreshExceptions } from "./state";
import "./events";

export async function sweepOrganization(organizationId: string) {
  if (!(await inventoryEnabled(organizationId))) return { skipped: true as const };
  const closedJobs = await closeEndedJobs(organizationId);
  await quarantineExpired(organizationId);
  const actor = await systemActor(organizationId);
  const checked = await runCommand(actor, "sweep", newOperationId("sweep"), {}, async (command) => ({ ...(await refreshExceptions(command)) }));
  const drafts = await draftReplenishment(organizationId);
  return { skipped: false as const, closedJobs, opened: checked.opened, resolved: checked.resolved, ...drafts };
}

/**
 * IVY's part: one draft order for each warning that needs one, with the figures behind it. She only
 * drafts. A person submits or approves, places the order, and receives the goods.
 */
export async function draftReplenishment(organizationId: string) {
  const none = { drafted: 0, refreshed: 0, withdrawn: 0 };
  const { getCurrentPolicy, isIvyEnabledForOrg } = await import("../ivy/policyService");
  if (!(await isIvyEnabledForOrg(organizationId))) return none;
  const actor = await systemActor(organizationId);
  if (!actor.settings.ivyDrafts) return none;
  const policy = await getCurrentPolicy(organizationId);
  // A draft waits for a person, so it is also made in IVY's dry-run mode.
  if (policy.pauseAutomation) return none;

  return runCommand(actor, "ivy.draft", newOperationId("ivy"), {}, async (command) => {
    const { tx, now } = command;
    const result = { ...none };
    const positions = await loadPositions(tx, organizationId);
    const open = await tx.select({ order: stockOrders, line: stockOrderLines }).from(stockOrders).innerJoin(stockOrderLines, eq(stockOrderLines.orderId, stockOrders.id))
      .where(and(eq(stockOrders.organizationId, organizationId), inArray(stockOrders.status, OPEN_ORDER_STATUSES)));
    const warnings = await tx.select().from(stockExceptions).where(and(eq(stockExceptions.organizationId, organizationId), eq(stockExceptions.status, "open"), inArray(stockExceptions.kind, ["low_stock", "out_of_stock", "job_shortage"])));
    const items = new Map((await tx.select().from(stockItems).where(eq(stockItems.organizationId, organizationId))).map((row) => [row.id, row]));
    const stores = new Map((await tx.select().from(stockLocations).where(eq(stockLocations.organizationId, organizationId))).map((row) => [row.id, row]));

    for (const { order, line } of open) {
      if (order.status !== "draft" || order.source !== "ivy" || order.createdBy) continue;
      const position = positions.find((p) => p.itemId === line.itemId && p.locationId === line.locationId);
      if (!position?.needsOrder) {
        await tx.update(stockOrders).set({ status: "cancelled", decisionReason: "Stock recovered, so this is no longer needed", updatedAt: now }).where(eq(stockOrders.id, order.id));
        await closeDecision(tx, order, "expired", null, "Stock recovered", now);
        result.withdrawn++;
      } else if (position.suggested !== line.requested) {
        await tx.update(stockOrderLines).set({ requested: position.suggested, calculation: calculationFor(position, now) }).where(eq(stockOrderLines.id, line.id));
        await tx.update(stockOrders).set({ version: order.version + 1, refreshedAt: now, updatedAt: now }).where(eq(stockOrders.id, order.id));
        if (order.ivyDecisionId) await tx.update(ivyDecisions).set({ amountMinor: line.estimatedUnitCost === null ? null : estimate([{ ...line, requested: position.suggested }]).estimateMinor, updatedAt: now }).where(eq(ivyDecisions.id, order.ivyDecisionId));
        result.refreshed++;
      }
    }

    for (const position of positions.filter((p) => p.needsOrder && p.suggested > 0)) {
      if (open.some(({ line }) => line.itemId === position.itemId && line.locationId === position.locationId)) continue;
      const warning = warnings.filter((w) => w.itemId === position.itemId && w.locationId === position.locationId).sort((a, b) => +a.openedAt - +b.openedAt)[0];
      const item = items.get(position.itemId)!;
      const store = stores.get(position.locationId)!;
      if (!warning || item.status !== "active" || store.status !== "active") continue;
      const [earlier] = await tx.select({ id: stockOrders.id }).from(stockOrders).where(and(eq(stockOrders.organizationId, organizationId), eq(stockOrders.exceptionId, warning.id), eq(stockOrders.source, "ivy"), eq(stockOrders.status, "rejected"))).limit(1);
      if (earlier) continue;

      const supplierId = position.policy!.supplierId ?? item.supplierId;
      const order = await writeOrder(command, null, {
        lines: [{ itemId: item.id, locationId: store.id, qty: position.suggested, estimatedUnitCost: item.estimatedUnitCost, note: null }], supplierId, exceptionId: warning.id, allowSecond: false, costCentre: null, notes: null, reason: null, version: null,
      }, "ivy");
      const n = (qty: number) => String(qty / 1000);
      const affected = warnings.filter((w) => w.kind === "job_shortage" && w.itemId === item.id && w.locationId === store.id);
      const gaps = [!supplierId && "a supplier", item.estimatedUnitCost === null && "a price"].filter(Boolean).join(" and ");
      const spare = positions.filter((p) => p.itemId === item.id && p.poolId === position.poolId && p.locationId !== store.id && p.free > (p.policy?.enabled ? p.policy.reorderLevel : 0));
      const explanation = [
        `${item.sku} ${item.name} at ${store.name}: ${n(position.free)} free (${n(position.onHand)} on hand, ${n(position.reserved)} reserved, ${n(position.quarantined)} in quarantine), reorder level ${n(position.policy!.reorderLevel)}, ${position.inbound ? `${n(position.inbound)} on the way` : "none on the way"}.`,
        `Recommend ${n(position.suggested)} to reach ${n(position.policy!.targetLevel)}.`,
        position.unmet ? `Jobs still need ${n(position.unmet)}: ${affected.map((w) => w.title.split(":")[0]).slice(0, 3).join(", ")}.` : "",
        spare.length ? `The same owner has some free at ${spare.slice(0, 3).map((p) => `${stores.get(p.locationId)?.name} (${n(p.free)})`).join(", ")}, which could be transferred instead.` : "",
        gaps ? `It needs ${gaps} before ordering.` : "",
      ].filter(Boolean).join(" ");
      const [decision] = await tx.insert(ivyDecisions).values({
        organizationId, title: `Order ${n(position.suggested)} × ${item.name}`.slice(0, 500), decisionType: "stock_replenishment", severity: warning.severity === "urgent" ? "critical" : warning.severity, rationale: explanation,
        evidenceJson: [
          { type: "stock_order", id: order.id, label: `Order ${order.number}`, href: `/block-management/inventory/replenishment?order=${order.id}` },
          { type: "stock_item", id: item.id, label: item.name, href: `/block-management/inventory/items/${item.id}` },
          ...affected.filter((w) => w.workOrderId).slice(0, 5).map((w) => ({ type: "work_order", id: w.workOrderId!, label: w.title, href: `/maintenance/work-orders/${w.workOrderId}` })),
        ],
        amountMinor: item.estimatedUnitCost === null ? null : estimate([{ requested: position.suggested, approved: null, ordered: null, estimatedUnitCost: item.estimatedUnitCost }]).estimateMinor,
        policyVersionId: policy.id, dueAt: new Date(+now + 48 * 3_600_000),
      }).returning();
      await tx.update(stockOrders).set({ explanation, ivyDecisionId: decision.id }).where(eq(stockOrders.id, order.id));
      result.drafted++;
    }
    return result;
  });
}

let running = false;
export async function sweepAll() {
  if (running || process.env.EXTERNAL_INVENTORY_WORKER === "off") return;
  running = true;
  try {
    const enabled = await db.select({ id: organizations.id }).from(organizations).where(sql`${organizations.blockManagementEnabled} and ${organizations.bmInventoryEnabled}`);
    for (const org of enabled) {
      await sweepOrganization(org.id).catch((error) => console.error(`[inventory] check failed for ${org.id}`, error));
    }
  } finally {
    running = false;
  }
}

export function startInventoryWorker() {
  if (process.env.EXTERNAL_INVENTORY_WORKER === "off") return;
  setTimeout(() => void sweepAll().catch((error) => console.error("[inventory] check failed", error)), 60_000);
  setInterval(() => void sweepAll().catch((error) => console.error("[inventory] check failed", error)), 3_600_000);
}
