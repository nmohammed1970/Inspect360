/**
 * External Inventory: stock requests, their approval, and the external orders recorded against them.
 * Nothing here contacts a supplier or pays anyone.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { ivyDecisions } from "@shared/ivySchema";
import { stockOrderLines, stockOrders, type StockItem } from "@shared/stockSchema";
import { OPEN_ORDER_STATUSES, STOCK_ROLES, fromMilli, valueMinor, type StockRole } from "@shared/stock";
import {
  assertIndependent, assertUnits, fail, getStore, loadActor, need, runCommand, seesLocation, zCost, zDate, zOperationId, zQty, zText,
  type Command, type StockActor, type Tx,
} from "./core";
import { assertContact, getItem } from "./catalogue";
import { settleOrder } from "./movements";
import { loadPositions, type Position } from "./state";

const zId = z.string().trim().min(1).max(80);
type Order = typeof stockOrders.$inferSelect;
type Line = typeof stockOrderLines.$inferSelect;

export async function loadOrder(tx: Tx, actor: StockActor, id: string): Promise<{ order: Order; lines: Line[] }> {
  const [order] = await tx.select().from(stockOrders).where(and(eq(stockOrders.id, id), eq(stockOrders.organizationId, actor.organizationId)));
  const lines = order ? await tx.select().from(stockOrderLines).where(eq(stockOrderLines.orderId, id)) : [];
  if (!order || !lines.every((line) => seesLocation(actor, line.locationId))) fail(404, "Order not found", "ORDER_NOT_FOUND");
  return { order, lines };
}

/** Known estimate in pennies, and whether any line has no price. */
export function estimate(lines: Array<Pick<Line, "requested" | "approved" | "ordered" | "estimatedUnitCost">>) {
  let estimateMinor = 0;
  let unpriced = 0;
  for (const line of lines) {
    if (line.estimatedUnitCost === null) unpriced++;
    else estimateMinor += valueMinor(line.ordered ?? line.approved ?? line.requested, line.estimatedUnitCost);
  }
  return { estimateMinor, unpriced };
}

/** The figures behind a suggested quantity, kept with the order. */
export const calculationFor = (p: Position | undefined, now: Date) =>
  p
    ? {
        onHand: p.onHand, usable: p.usable, quarantined: p.quarantined, reserved: p.reserved, free: p.free, inbound: p.inbound, unmet: p.unmet, position: p.position,
        reorderLevel: p.policy?.reorderLevel ?? null, targetLevel: p.policy?.targetLevel ?? null, packSize: p.policy?.packSize ?? null, minOrderQty: p.policy?.minOrderQty ?? null, suggested: p.suggested,
        policyVersion: p.policy?.version ?? null, at: now.toISOString(),
      }
    : null;

const lineInput = z.object({ itemId: zId, locationId: zId, qty: zQty, estimatedUnitCost: zCost.nullish(), note: zText(500) });
const orderInput = z.object({
  operationId: zOperationId,
  version: z.number().int().nullish(),
  supplierId: zId.nullish(),
  costCentre: zText(80),
  notes: zText(2000),
  lines: z.array(lineInput).min(1).max(100),
  exceptionId: zId.nullish(),
  /** Confirms a second order although one is already open for the same stock. */
  allowSecond: z.boolean().default(false),
  reason: zText(1000),
});
type OrderInput = Omit<z.infer<typeof orderInput>, "operationId">;

export async function writeOrder(command: Command, id: string | null, input: OrderInput, source: "person" | "ivy" = "person") {
  const { tx, actor, organizationId, now } = command;
  await assertContact(tx, organizationId, input.supplierId);
  const checked: Array<{ item: StockItem; poolId: string; input: z.infer<typeof lineInput> }> = [];
  for (const line of input.lines) {
    const item = await getItem(tx, organizationId, line.itemId, true);
    assertUnits(item, line.qty);
    const store = await getStore(tx, actor, line.locationId);
    checked.push({ item, poolId: store.poolId, input: line });
  }
  if (new Set(checked.map((c) => c.poolId)).size > 1) fail(400, "One order can't mix stock belonging to different owners", "MIXED_OWNERS");
  if (new Set(input.lines.map((l) => `${l.itemId}:${l.locationId}`)).size !== input.lines.length) fail(400, "Each item can only be listed once for a store", "DUPLICATE");
  const poolId = checked[0].poolId;

  const previous = id ? await loadOrder(tx, actor, id) : null;
  if (previous) {
    if (input.version !== previous.order.version) fail(409, "Someone else changed this order. Reload and try again.", "STALE_VERSION");
    if (!["draft", "submitted", "approved", "rejected"].includes(previous.order.status)) fail(409, "This order has been placed, so it can't be edited. Cancel what isn't needed and raise a new one.", "WRONG_STATUS");
    if (previous.order.poolId !== poolId) fail(400, "The order must stay with the same stock owner", "MIXED_OWNERS");
  }
  const others = await tx.select({ line: stockOrderLines, order: stockOrders }).from(stockOrderLines).innerJoin(stockOrders, eq(stockOrders.id, stockOrderLines.orderId))
    .where(and(eq(stockOrderLines.organizationId, organizationId), inArray(stockOrders.status, OPEN_ORDER_STATUSES), inArray(stockOrderLines.itemId, input.lines.map((l) => l.itemId))));
  const clash = others.find(({ line, order }) => order.id !== id && input.lines.some((l) => l.itemId === line.itemId && l.locationId === line.locationId));
  if (clash && !input.allowSecond) fail(409, `Order ${clash.order.number} is already open for ${checked.find((c) => c.item.id === clash.line.itemId)!.item.name}`, "ALREADY_OPEN", { orderId: clash.order.id, number: clash.order.number });

  const header = { supplierId: input.supplierId ?? null, costCentre: input.costCentre ?? null, notes: input.notes ?? null };
  let order: Order;
  if (previous) {
    [order] = await tx.update(stockOrders).set({
      ...header, status: "draft", version: previous.order.version + 1, approvedVersion: null, decidedBy: null, decidedAt: null, decisionReason: null, submittedBy: null, submittedAt: null,
      createdBy: previous.order.createdBy ?? actor.userId, refreshedAt: now, updatedAt: now,
    }).where(eq(stockOrders.id, previous.order.id)).returning();
    await tx.delete(stockOrderLines).where(eq(stockOrderLines.orderId, order.id));
  } else {
    const [{ next }] = await tx.select({ next: sql<number>`coalesce(max(${stockOrders.number}), 1000)::int + 1` }).from(stockOrders).where(eq(stockOrders.organizationId, organizationId));
    [order] = await tx.insert(stockOrders).values({ ...header, organizationId, poolId, number: next, source, exceptionId: input.exceptionId ?? null, createdBy: actor.userId, refreshedAt: now }).returning();
  }
  const positions = await loadPositions(tx, organizationId, { itemIds: input.lines.map((l) => l.itemId) });
  await tx.insert(stockOrderLines).values(checked.map(({ item, input: line }) => ({
    orderId: order.id, organizationId, itemId: item.id, locationId: line.locationId, requested: line.qty, estimatedUnitCost: line.estimatedUnitCost ?? null, note: line.note ?? null,
    calculation: calculationFor(positions.find((p) => p.itemId === item.id && p.locationId === line.locationId), now),
  })));
  for (const { item } of checked) command.touched.add(item.id);
  await command.audit("order", order.id, previous ? "update" : "create", `${previous ? "Changed" : "Drafted"} order ${order.number}`, {
    metadata: { source, version: order.version, reason: input.reason, before: previous?.lines.map((l) => ({ itemId: l.itemId, qty: l.requested })), after: input.lines.map((l) => ({ itemId: l.itemId, qty: l.qty })) },
  });
  return order;
}

export function saveOrder(actor: StockActor, id: string | null, body: unknown) {
  need(actor, "inventory.replenish.request");
  const { operationId, ...input } = orderInput.parse(body);
  return runCommand(actor, "order.save", operationId, { id, ...input }, async (command) => {
    const order = await writeOrder(command, id, input);
    return { id: order.id, number: order.number, version: order.version, status: order.status };
  });
}

/** Keeps IVY's Decisions list in step with what happened to the order. */
export async function closeDecision(tx: Tx, order: Pick<Order, "ivyDecisionId">, status: "approved" | "rejected" | "expired", userId: string | null, reason: string | null, now: Date) {
  if (!order.ivyDecisionId) return;
  await tx.update(ivyDecisions).set({ status, decidedByUserId: userId, decisionReason: reason, decidedAt: now, updatedAt: now, recordVersion: sql`${ivyDecisions.recordVersion} + 1` })
    .where(and(eq(ivyDecisions.id, order.ivyDecisionId), inArray(ivyDecisions.status, ["pending", "info_requested", "referred"])));
}

/** Whether this person may commit this much money. No limit set for the role means no. */
export function approvalProblem(actor: StockActor, lines: Line[]): string | null {
  if (!actor.actions.has("inventory.replenish.approve")) return "You don't have permission to approve orders";
  const limit = actor.role === "owner" ? null : actor.settings.approvalLimits[actor.role as StockRole];
  const role = STOCK_ROLES[actor.role as StockRole] ?? actor.role;
  if (limit === undefined) return `No approval limit is set for ${role}. An owner needs to approve this.`;
  const { estimateMinor, unpriced } = estimate(lines);
  if (limit === null) return null;
  if (unpriced) return "Some lines have no price, so someone without a limit needs to approve this";
  return estimateMinor > limit ? "This order is above your approval limit" : null;
}

const actionInput = z.discriminatedUnion("action", [
  z.object({ operationId: zOperationId, action: z.literal("submit"), version: z.number().int() }),
  z.object({ operationId: zOperationId, action: z.literal("approve"), version: z.number().int(), note: zText(1000) }),
  z.object({ operationId: zOperationId, action: z.literal("reject"), version: z.number().int(), note: z.string().trim().min(3).max(1000) }),
  z.object({
    operationId: zOperationId, action: z.literal("place"), version: z.number().int(), externalRef: z.string().trim().min(1).max(160), expectedAt: zDate.nullish(),
    lines: z.array(z.object({ id: zId, qty: zQty })).optional(),
  }),
  z.object({ operationId: zOperationId, action: z.literal("eta"), expectedAt: zDate, note: zText(1000) }),
  z.object({ operationId: zOperationId, action: z.literal("cancel"), lineId: zId.nullish(), qty: zQty.nullish(), note: z.string().trim().min(3).max(1000) }),
  z.object({ operationId: zOperationId, action: z.literal("refuse"), lineId: zId, qty: zQty, note: z.string().trim().min(3).max(1000) }),
  z.object({ operationId: zOperationId, action: z.literal("replacement"), lineId: zId, qty: zQty, note: zText(1000) }),
  z.object({ operationId: zOperationId, action: z.literal("close"), invoiceRef: zText(160), note: zText(1000) }),
]);

export function orderAction(actor: StockActor, id: string, body: unknown) {
  const { operationId, ...input } = actionInput.parse(body);
  need(actor, input.action === "approve" || input.action === "reject" ? "inventory.replenish.approve" : input.action === "submit" || input.action === "cancel" ? "inventory.replenish.request" : "inventory.replenish.record_order");
  return runCommand(actor, "order.action", operationId, { id, ...input }, async (command) => {
    const { tx, now } = command;
    const { order, lines } = await loadOrder(tx, actor, id);
    if ("version" in input && input.version !== order.version) fail(409, "This order changed since you opened it. Check it again before deciding.", "STALE_VERSION", { version: order.version });
    const save = (set: Partial<Order>) => tx.update(stockOrders).set({ ...set, updatedAt: now }).where(eq(stockOrders.id, id));
    const status = (...allowed: string[]) => {
      if (!allowed.includes(order.status)) fail(409, "That can't be done at this stage of the order", "WRONG_STATUS", { status: order.status });
    };
    const lineOf = (lineId: string) => lines.find((l) => l.id === lineId) ?? fail(404, "Order line not found", "ORDER_NOT_FOUND");
    const outstanding = (l: Line) => (l.ordered ?? 0) - l.receivedUsable - l.receivedQuarantined - l.cancelled;
    const placed = () => status("ordered", "part_received");

    if (input.action === "submit") {
      status("draft");
      await save({ status: "submitted", submittedBy: actor.userId, submittedAt: now });
      await command.emit("replenishment.submitted", id, { number: order.number });
    } else if (input.action === "approve") {
      // IVY's own draft may be approved straight away; a person's draft must be submitted by them first.
      const untouchedIvyDraft = order.status === "draft" && order.source === "ivy" && !order.createdBy;
      if (!untouchedIvyDraft) status("submitted");
      const problem = approvalProblem(actor, lines);
      if (problem) fail(403, problem, "APPROVAL_LIMIT");
      assertIndependent(actor, [order.createdBy, order.submittedBy]);
      for (const line of lines) await tx.update(stockOrderLines).set({ approved: line.requested }).where(eq(stockOrderLines.id, line.id));
      await save({ status: "approved", approvedVersion: order.version, decidedBy: actor.userId, decidedAt: now, decisionReason: input.note ?? null, ...(untouchedIvyDraft ? { submittedAt: now } : {}) });
      await closeDecision(tx, order, "approved", actor.userId, input.note ?? null, now);
      await command.emit("replenishment.approved", id, { number: order.number, version: order.version });
    } else if (input.action === "reject") {
      status("submitted", "draft");
      await save({ status: "rejected", decidedBy: actor.userId, decidedAt: now, decisionReason: input.note });
      await closeDecision(tx, order, "rejected", actor.userId, input.note, now);
      await command.emit("replenishment.rejected", id, { number: order.number });
    } else if (input.action === "place") {
      status("approved");
      if (order.approvedVersion !== order.version) fail(409, "The order changed after approval. It needs approving again.", "STALE_VERSION");
      for (const line of lines) {
        const qty = input.lines ? (input.lines.find((l) => l.id === line.id)?.qty ?? 0) : line.approved!;
        if (qty > line.approved!) fail(409, `Only ${fromMilli(line.approved!)} was approved. Change the order to have more approved.`, "MORE_THAN_APPROVED");
        assertUnits(await getItem(tx, command.organizationId, line.itemId), qty);
        await tx.update(stockOrderLines).set({ ordered: qty }).where(eq(stockOrderLines.id, line.id));
      }
      if (input.lines && !lines.some((l) => input.lines!.some((x) => x.id === l.id))) fail(400, "Enter how many were ordered", "QTY_NEEDED");
      await save({ status: "ordered", externalRef: input.externalRef, expectedAt: input.expectedAt ?? null, orderedBy: actor.userId, orderedAt: now });
      await command.emit("replenishment.ordered", id, { number: order.number });
    } else if (input.action === "eta") {
      placed();
      await save({ expectedAt: input.expectedAt });
    } else if (input.action === "cancel") {
      if (["draft", "submitted", "approved", "rejected"].includes(order.status)) {
        await save({ status: "cancelled", decisionReason: input.note });
        await closeDecision(tx, order, "rejected", actor.userId, input.note, now);
      } else {
        placed();
        const targets = input.lineId ? [lineOf(input.lineId)] : lines.filter((l) => outstanding(l) > 0);
        for (const line of targets) {
          const qty = input.lineId && input.qty ? input.qty : outstanding(line);
          if (qty > outstanding(line)) fail(409, `Only ${fromMilli(outstanding(line))} is outstanding`, "MORE_THAN_OUTSTANDING");
          await tx.update(stockOrderLines).set({ cancelled: line.cancelled + qty }).where(eq(stockOrderLines.id, line.id));
        }
        await settleOrder(command, id);
      }
      await command.emit("replenishment.cancelled", id, { number: order.number });
    } else if (input.action === "refuse") {
      placed();
      const line = lineOf(input.lineId);
      if (input.qty > outstanding(line)) fail(409, `Only ${fromMilli(outstanding(line))} is outstanding`, "MORE_THAN_OUTSTANDING");
      await tx.update(stockOrderLines).set({ refused: line.refused + input.qty }).where(eq(stockOrderLines.id, line.id));
    } else if (input.action === "replacement") {
      status("ordered", "part_received", "received");
      const line = lineOf(input.lineId);
      const alreadyReplaced = Math.max(0, line.ordered! - line.approved!);
      if (input.qty > line.receivedQuarantined - alreadyReplaced) fail(409, "Replacements can only cover stock from this order that went into quarantine", "MORE_THAN_QUARANTINED");
      await tx.update(stockOrderLines).set({ ordered: line.ordered! + input.qty }).where(eq(stockOrderLines.id, line.id));
      await settleOrder(command, id);
    } else {
      status("received", "cancelled");
      await save({ status: "closed", invoiceRef: input.invoiceRef ?? null });
    }
    for (const line of lines) command.touched.add(line.itemId);
    await command.audit("order", id, input.action, `Order ${order.number}: ${input.action}`, { metadata: { ...input, version: order.version, estimate: estimate(lines) } });
    const [saved] = await tx.select().from(stockOrders).where(eq(stockOrders.id, id));
    return { id, status: saved.status, version: saved.version };
  });
}

/** Approve or reject from IVY's Decisions list, under exactly the same rules as the order screen. */
export async function decideFromIvy(userId: string, decision: { id: string; organizationId: string }, action: "approve" | "reject", reason?: string) {
  const actor = await loadActor(userId);
  const [order] = await db.select().from(stockOrders).where(and(eq(stockOrders.ivyDecisionId, decision.id), eq(stockOrders.organizationId, actor.organizationId)));
  if (!order || actor.organizationId !== decision.organizationId) fail(404, "Order not found", "ORDER_NOT_FOUND");
  return orderAction(actor, order.id, { operationId: `ivy-${decision.id}-${order.version}-${action}`, action, version: order.version, note: reason || (action === "approve" ? null : "Rejected") });
}
