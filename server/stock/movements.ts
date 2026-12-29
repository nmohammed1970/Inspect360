/** External Inventory: receiving, quarantine, adjustments, recalls and transfers. */
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import {
  stockAdjustments, stockBalances, stockItems, stockLots, stockMovements, stockOrderLines, stockOrders, stockPools, stockReservations, stockTransfers,
  type StockBalance, type StockItem,
} from "@shared/stockSchema";
import { ADJUST_REASONS, QTY_SCALE, fromMilli } from "@shared/stock";
import {
  assertIndependent, assertUnits, ensureBalance, fail, getBalance, getStore, move, need, readBalance, runCommand, seesLocation, systemActor, newOperationId,
  zCost, zDate, zEvidence, zOperationId, zQty, zText, type Command, type StockActor, type Tx,
} from "./core";
import { assertContact, assertLotUsable, getItem, lotFor } from "./catalogue";
import { at, rows } from "./state";

const zId = z.string().trim().min(1).max(80);

// ---- Receiving ----

const receiveInput = z.object({
  operationId: zOperationId,
  itemId: zId,
  locationId: zId,
  qty: zQty,
  /** The quantity and cost are given in purchase packs. */
  packs: z.boolean().default(false),
  outcome: z.enum(["usable", "quarantine"]).default("usable"),
  unitCost: zCost.nullish(),
  currency: z.string().trim().toUpperCase().length(3).nullish(),
  supplierId: zId.nullish(),
  reference: zText(160),
  receivedAt: zDate.nullish(),
  lotCode: zText(80),
  expiresAt: zDate.nullish(),
  orderLineId: zId.nullish(),
  note: zText(2000),
  evidenceUrls: zEvidence,
});
type Receipt = Omit<z.infer<typeof receiveInput>, "operationId">;

/** Packs become base units exactly, or not at all. */
export function toBaseUnits(item: StockItem, qty: number, unitCost: number | null, packs: boolean) {
  if (!packs) return { qty, unitCost };
  if (!item.purchaseQty) fail(400, `${item.name} has no pack size`, "NO_PACK_SIZE");
  const base = (BigInt(qty) * BigInt(item.purchaseQty)) / BigInt(QTY_SCALE);
  if (base * BigInt(QTY_SCALE) !== BigInt(qty) * BigInt(item.purchaseQty)) fail(400, "That many packs isn't an exact quantity", "WRONG_PRECISION");
  return { qty: Number(base), unitCost: unitCost === null ? null : Math.round((unitCost * QTY_SCALE) / item.purchaseQty) };
}

export async function applyReceipt(command: Command, input: Receipt) {
  const { tx, actor, organizationId, now } = command;
  const item = await getItem(tx, organizationId, input.itemId, true);
  const store = await getStore(tx, actor, input.locationId);
  const [pool] = await tx.select().from(stockPools).where(eq(stockPools.id, store.poolId));
  if (input.currency && input.currency !== pool.currency) fail(400, `${pool.name} records costs in ${pool.currency}. Leave the cost blank or convert it first.`, "WRONG_CURRENCY");
  const { qty, unitCost } = toBaseUnits(item, input.qty, input.unitCost ?? null, input.packs);
  assertUnits(item, qty);
  if (input.receivedAt && +input.receivedAt > +now + 86_400_000) fail(400, "The delivery date is in the future", "FUTURE_DATE");
  await assertContact(tx, organizationId, input.supplierId);

  let line: typeof stockOrderLines.$inferSelect | undefined;
  let order: typeof stockOrders.$inferSelect | undefined;
  if (input.orderLineId) {
    [line] = await tx.select().from(stockOrderLines).where(and(eq(stockOrderLines.id, input.orderLineId), eq(stockOrderLines.organizationId, organizationId)));
    if (!line || line.itemId !== item.id || line.locationId !== store.id) fail(404, "Order line not found", "ORDER_NOT_FOUND");
    [order] = await tx.select().from(stockOrders).where(eq(stockOrders.id, line.orderId));
    if (order.status !== "ordered" && order.status !== "part_received") fail(409, "Record the order as placed before receiving it", "ORDER_NOT_PLACED");
    const outstanding = line.ordered! - line.receivedUsable - line.receivedQuarantined - line.cancelled;
    if (qty > outstanding) fail(409, `Only ${fromMilli(outstanding)} is outstanding on this order. Receive the extra separately, without the order.`, "OVER_DELIVERY", { outstanding: fromMilli(outstanding) });
  }

  const lot = await lotFor(tx, item, store.poolId, { code: input.lotCode, expiresAt: input.expiresAt }, now);
  if (item.traceability === "serial") {
    const [held] = await rows<any>(tx, sql`select 1 from stock_movements where item_id = ${item.id} and lot_id = ${lot!.id} limit 1`);
    if (qty !== QTY_SCALE || held) fail(409, held ? `Serial number ${lot!.code} is already recorded` : "Receive serial-numbered items one at a time", "SERIAL_CLASH");
  }
  const expired = !!lot?.expiresAt && lot.expiresAt <= now;
  const quarantine = input.outcome === "quarantine" || expired;

  const balance = await ensureBalance(tx, item, store, lot?.id ?? null);
  const moved = await move(command, balance, {
    type: "receipt",
    [quarantine ? "quarantined" : "usable"]: qty,
    supplierId: input.supplierId ?? order?.supplierId ?? null,
    reference: input.reference ?? null,
    orderLineId: line?.id ?? null,
    effectiveAt: input.receivedAt ?? now,
    note: expired && input.outcome === "usable" ? [input.note, "Already expired on arrival, so placed in quarantine."].filter(Boolean).join(" ") : input.note ?? null,
    evidenceUrls: input.evidenceUrls ?? null,
    blockId: store.blockId,
    costCentre: order?.costCentre ?? null,
  }, unitCost === null ? { valuedQty: 0, unitCost: 0 } : { valuedQty: qty, unitCost });

  if (line) {
    await tx.update(stockOrderLines)
      .set(quarantine ? { receivedQuarantined: line.receivedQuarantined + qty } : { receivedUsable: line.receivedUsable + qty })
      .where(eq(stockOrderLines.id, line.id));
    await settleOrder(command, line.orderId);
  }
  await command.emit("stock.received", moved.movementId, { itemId: item.id, locationId: store.id, usable: !quarantine });
  await command.audit("receipt", moved.movementId, "receive", `Received ${fromMilli(qty)} ${item.sku} at ${store.name}${quarantine ? " into quarantine" : ""}`, { blockId: store.blockId });
  return { movementId: moved.movementId, balance: moved.balance, quarantined: quarantine };
}

/** Moves an order on once its deliveries or cancellations change what is outstanding. */
export async function settleOrder(command: Command, orderId: string) {
  const { tx } = command;
  const lines = await tx.select().from(stockOrderLines).where(eq(stockOrderLines.orderId, orderId));
  const received = lines.some((l) => l.receivedUsable + l.receivedQuarantined > 0);
  const outstanding = lines.some((l) => (l.ordered ?? 0) > l.receivedUsable + l.receivedQuarantined + l.cancelled);
  const status = outstanding ? (received ? "part_received" : "ordered") : received ? "received" : "cancelled";
  await tx.update(stockOrders).set({ status, updatedAt: command.now }).where(eq(stockOrders.id, orderId));
  for (const line of lines) command.touched.add(line.itemId);
  return status;
}

export function receive(actor: StockActor, body: unknown) {
  need(actor, "inventory.receive");
  const { operationId, ...input } = receiveInput.parse(body);
  return runCommand(actor, "receive", operationId, input, (command) => applyReceipt(command, input));
}

// ---- Quarantine ----

const quarantineInput = z.object({
  operationId: zOperationId,
  balanceId: zId,
  qty: zQty,
  direction: z.enum(["in", "out"]),
  reason: z.string().trim().min(3).max(1000),
  /** Reservations that must give way. They reopen as shortages on their jobs. */
  releaseReservations: z.boolean().default(false),
  evidenceUrls: zEvidence,
});

/** Frees reserved units, newest reservation first, and tells the jobs affected. */
async function freeReserved(command: Command, balance: StockBalance, qty: number, reason: string) {
  const { tx } = command;
  let left = qty;
  let current = balance;
  const held = await tx.select().from(stockReservations)
    .where(and(eq(stockReservations.balanceId, balance.id), gt(stockReservations.qty, sql`${stockReservations.issued} + ${stockReservations.released}`)))
    .orderBy(desc(stockReservations.createdAt));
  for (const reservation of held) {
    if (left <= 0) break;
    const take = Math.min(left, reservation.qty - reservation.issued - reservation.released);
    await tx.update(stockReservations).set({ released: reservation.released + take, updatedAt: command.now }).where(eq(stockReservations.id, reservation.id));
    ({ balance: current } = await move(command, current, { type: "release", reserved: -take, workOrderId: reservation.workOrderId, requirementId: reservation.requirementId, reservationId: reservation.id, reason: "stock_unusable", note: reason }));
    await command.emit("reservation.released", reservation.id, { workOrderId: reservation.workOrderId, reason: "stock_unusable" });
    left -= take;
  }
  return current;
}

export async function applyQuarantine(command: Command, input: Omit<z.infer<typeof quarantineInput>, "operationId">) {
  const { tx, actor, organizationId } = command;
  let balance = await getBalance(tx, actor, input.balanceId);
  const item = await getItem(tx, organizationId, balance.itemId);
  assertUnits(item, input.qty);
  if (input.direction === "in") {
    if (input.qty > balance.usable) fail(409, `Only ${fromMilli(balance.usable)} usable`, "INSUFFICIENT_STOCK");
    const short = input.qty - (balance.usable - balance.reserved);
    if (short > 0) {
      if (!input.releaseReservations) {
        const affected = await rows<any>(tx, sql`
          select mr.title, r.work_order_id from stock_reservations r join stock_requirements q on q.id = r.requirement_id join maintenance_requests mr on mr.id = q.maintenance_request_id
          where r.balance_id = ${balance.id} and r.qty > r.issued + r.released`);
        fail(409, `${fromMilli(short)} of these are reserved for jobs. Release them to continue.`, "RESERVED_STOCK", { short: fromMilli(short), jobs: affected.map((r) => ({ title: r.title, workOrderId: r.work_order_id })) });
      }
      balance = await freeReserved(command, balance, short, input.reason);
    }
  } else {
    await assertLotUsable(tx, item, balance.lotId, command.now);
  }
  const sign = input.direction === "in" ? 1 : -1;
  const moved = await move(command, balance, {
    type: input.direction === "in" ? "quarantine" : "quarantine_release",
    usable: -sign * input.qty, quarantined: sign * input.qty, note: input.reason, evidenceUrls: input.evidenceUrls ?? null,
  });
  await command.emit("stock.quarantined", moved.movementId, { itemId: item.id, direction: input.direction });
  await command.audit("balance", balance.id, input.direction === "in" ? "quarantine" : "quarantine_release", `${input.direction === "in" ? "Quarantined" : "Released"} ${fromMilli(input.qty)} ${item.sku}`, { metadata: { reason: input.reason } });
  return { movementId: moved.movementId, balance: moved.balance };
}

export function quarantine(actor: StockActor, body: unknown) {
  const { operationId, ...input } = quarantineInput.parse(body);
  need(actor, input.direction === "in" ? "inventory.adjust.request" : "inventory.adjust.approve");
  return runCommand(actor, "quarantine", operationId, input, (command) => applyQuarantine(command, input));
}

const recallInput = z.object({ operationId: zOperationId, reason: z.string().trim().min(3).max(1000) });

/** A recalled batch is blocked everywhere the organisation holds it. */
export function recallLot(actor: StockActor, lotId: string, body: unknown) {
  need(actor, "inventory.manage_catalogue");
  const { operationId, reason } = recallInput.parse(body);
  return runCommand(actor, "lot.recall", operationId, { lotId, reason }, async (command) => {
    const { tx, organizationId } = command;
    const [lot] = await tx.select().from(stockLots).where(and(eq(stockLots.id, lotId), eq(stockLots.organizationId, organizationId)));
    if (!lot) fail(404, "Batch not found", "LOT_NOT_FOUND");
    await tx.update(stockLots).set({ status: "recalled", notes: reason }).where(eq(stockLots.id, lotId));
    const held = await tx.select().from(stockBalances).where(eq(stockBalances.lotId, lotId));
    for (const balance of held) {
      if (balance.usable > 0) await applyQuarantine(command, { balanceId: balance.id, qty: balance.usable, direction: "in", reason: `Recalled: ${reason}`, releaseReservations: true });
    }
    command.touched.add(lot.itemId);
    await command.audit("lot", lotId, "recall", `Recalled batch ${lot.code}`, { metadata: { reason } });
    return { id: lotId };
  });
}

/** Moves unreserved stock from expired batches into quarantine. Reserved units raise a warning instead. */
export async function quarantineExpired(organizationId: string) {
  const actor = await systemActor(organizationId);
  return runCommand(actor, "lots.expire", newOperationId("expiry"), {}, async (command) => {
    const expired = await rows<{ id: string; code: string }>(command.tx, sql`
      select b.id, l.code from stock_balances b join stock_lots l on l.id = b.lot_id
      where b.organization_id = ${organizationId} and l.expires_at <= ${at(command.now)} and b.usable > b.reserved`);
    for (const row of expired) {
      const balance = await readBalance(command.tx, row.id);
      await applyQuarantine(command, { balanceId: row.id, qty: balance.usable - balance.reserved, direction: "in", reason: `Batch ${row.code} has expired`, releaseReservations: false });
    }
    return { quarantinedLines: expired.length };
  });
}

// ---- Adjustments ----

const adjustInput = z.object({
  operationId: zOperationId,
  balanceId: zId.nullish(),
  itemId: zId.nullish(),
  locationId: zId.nullish(),
  lotCode: zText(80),
  expiresAt: zDate.nullish(),
  bucket: z.enum(["usable", "quarantined"]).default("usable"),
  direction: z.enum(["add", "remove"]),
  qty: zQty,
  reason: z.enum(Object.keys(ADJUST_REASONS) as [string, ...string[]]),
  note: zText(2000),
  evidenceUrls: zEvidence,
  unitCost: zCost.nullish(),
  reversalOf: zId.nullish(),
});

export async function postAdjustment(command: Command, id: string) {
  const { tx } = command;
  const [request] = await tx.select().from(stockAdjustments).where(eq(stockAdjustments.id, id));
  const balance = await readBalance(tx, request.balanceId);
  const moved = await move(command, balance, {
    type: request.reason === "opening" ? "opening" : "adjustment", [request.bucket]: request.delta, adjustmentId: id, reason: request.reason, note: request.note, evidenceUrls: request.evidenceUrls, reversalOf: request.reversalOf,
  }, request.unitCost === null ? undefined : { valuedQty: Math.max(0, request.delta), unitCost: request.unitCost });
  await tx.update(stockAdjustments).set({ status: "posted", decidedBy: command.actor.userId, decidedAt: command.now }).where(eq(stockAdjustments.id, id));
  await command.emit("stock.adjusted", moved.movementId, { itemId: balance.itemId, reason: request.reason });
  return moved;
}

export async function requestAdjustment(command: Command, input: Omit<z.infer<typeof adjustInput>, "operationId">) {
  const { tx, actor, organizationId, now } = command;
  let balance: StockBalance;
  let item: StockItem;
  if (input.balanceId) {
    balance = await getBalance(tx, actor, input.balanceId);
    item = await getItem(tx, organizationId, balance.itemId);
  } else {
    if (!input.itemId || !input.locationId) fail(400, "Choose the item and store", "STOCK_NOT_FOUND");
    item = await getItem(tx, organizationId, input.itemId, true);
    const store = await getStore(tx, actor, input.locationId);
    const lot = await lotFor(tx, item, store.poolId, { code: input.lotCode, expiresAt: input.expiresAt }, now);
    balance = await ensureBalance(tx, item, store, lot?.id ?? null);
  }
  assertUnits(item, input.qty);
  const delta = input.direction === "add" ? input.qty : -input.qty;
  if (item.traceability === "serial" && delta > 0 && balance.usable + balance.quarantined + delta > QTY_SCALE) fail(409, "A serial number can only be held once", "SERIAL_CLASH");
  if (input.reversalOf) {
    const [original] = await tx.select().from(stockMovements).where(and(eq(stockMovements.id, input.reversalOf), eq(stockMovements.balanceId, balance.id)));
    if (!original) fail(404, "Movement not found", "MOVEMENT_NOT_FOUND");
  }
  const opening = input.reason === "opening";
  if (opening) {
    const earlier = await tx.select().from(stockMovements).where(eq(stockMovements.balanceId, balance.id));
    if (delta < 0 || earlier.some((m) => m.type !== "opening" || (input.bucket === "usable" ? m.usable : m.quarantined) !== 0)) {
      fail(409, "An opening balance can only be recorded before any other movement. Use a correction instead.", "ALREADY_OPENED");
    }
  } else if (!input.note) {
    fail(400, "Say why the stock is being adjusted", "NOTE_NEEDED");
  }
  const [request] = await tx.insert(stockAdjustments).values({
    organizationId, balanceId: balance.id, bucket: input.bucket, delta, reason: input.reason, note: input.note ?? null,
    evidenceUrls: input.evidenceUrls ?? null, unitCost: delta > 0 ? (input.unitCost ?? null) : null, reversalOf: input.reversalOf ?? null, requestedBy: actor.userId,
  }).returning();
  // A first count has nothing to overstate, so whoever sets up stores may record it directly.
  const direct = opening ? actor.actions.has("inventory.manage_locations") : actor.actions.has("inventory.adjust.approve") && actor.settings.allowSelfApproval;
  if (direct) {
    const moved = await postAdjustment(command, request.id);
    await command.audit("adjustment", request.id, "post", `${ADJUST_REASONS[input.reason as keyof typeof ADJUST_REASONS]}: ${fromMilli(delta)} ${item.sku}`);
    return { id: request.id, status: "posted", balance: moved.balance };
  }
  command.touched.add(item.id);
  await command.emit("adjustment.requested", request.id, { itemId: item.id, reason: input.reason });
  await command.audit("adjustment", request.id, "request", `Asked to adjust ${item.sku} by ${fromMilli(delta)}`, { metadata: { reason: input.reason } });
  return { id: request.id, status: "pending", balance };
}

export function adjust(actor: StockActor, body: unknown) {
  need(actor, "inventory.adjust.request");
  const { operationId, ...input } = adjustInput.parse(body);
  if (input.unitCost != null) need(actor, "inventory.cost.view");
  return runCommand(actor, "adjust", operationId, input, (command) => requestAdjustment(command, input));
}

const decisionInput = z.object({ operationId: zOperationId, approve: z.boolean(), note: zText(1000) });

export function decideAdjustment(actor: StockActor, id: string, body: unknown) {
  need(actor, "inventory.adjust.approve");
  const { operationId, approve, note } = decisionInput.parse(body);
  return runCommand(actor, "adjust.decide", operationId, { id, approve, note }, async (command) => {
    const { tx, organizationId } = command;
    const [request] = await tx.select().from(stockAdjustments).where(and(eq(stockAdjustments.id, id), eq(stockAdjustments.organizationId, organizationId)));
    if (!request) fail(404, "Adjustment not found", "ADJUSTMENT_NOT_FOUND");
    await getBalance(tx, actor, request.balanceId);
    if (request.status !== "pending") fail(409, "This adjustment has already been decided", "ALREADY_DECIDED");
    if (approve) {
      assertIndependent(actor, [request.requestedBy]);
      await postAdjustment(command, id);
    } else if (!note) {
      fail(400, "Say why you are rejecting it", "NOTE_NEEDED");
    }
    await tx.update(stockAdjustments).set({ status: approve ? "posted" : "rejected", decidedBy: actor.userId, decidedAt: command.now, decisionNote: note ?? null }).where(eq(stockAdjustments.id, id));
    await command.audit("adjustment", id, approve ? "approve" : "reject", `${approve ? "Approved" : "Rejected"} a stock adjustment`, { metadata: { note } });
    return { id, status: approve ? "posted" : "rejected" };
  });
}

const revalueInput = z.object({ operationId: zOperationId, balanceId: zId, unitCost: zCost, note: z.string().trim().min(3).max(1000) });

/** Sets the cost of what is on the shelf, for when an invoice arrives later. Past issues keep their cost. */
export function revalue(actor: StockActor, body: unknown) {
  need(actor, "inventory.adjust.approve");
  need(actor, "inventory.cost.view");
  const { operationId, ...input } = revalueInput.parse(body);
  return runCommand(actor, "revalue", operationId, input, async (command) => {
    const balance = await getBalance(command.tx, actor, input.balanceId);
    const moved = await move(command, balance, { type: "revalue", note: input.note }, { valuedQty: balance.usable + balance.quarantined, unitCost: input.unitCost });
    await command.audit("balance", balance.id, "revalue", "Corrected the unit cost", { metadata: { before: { unitCost: balance.unitCost, valuedQty: balance.valuedQty }, after: input.unitCost, note: input.note } });
    return { movementId: moved.movementId, balance: moved.balance };
  });
}

// ---- Transfers ----

const transferInput = z.object({
  operationId: zOperationId,
  fromBalanceId: zId,
  toLocationId: zId,
  qty: zQty,
  mode: z.enum(["immediate", "dispatch", "request"]),
  expectedAt: zDate.nullish(),
  reason: zText(1000),
});

async function loadTransfer(tx: Tx, actor: StockActor, id: string) {
  const [transfer] = await tx.select().from(stockTransfers).where(and(eq(stockTransfers.id, id), eq(stockTransfers.organizationId, actor.organizationId)));
  const from = transfer && (await readBalance(tx, transfer.fromBalanceId));
  if (!transfer || (!seesLocation(actor, from.locationId) && !seesLocation(actor, transfer.toLocationId))) fail(404, "Transfer not found", "TRANSFER_NOT_FOUND");
  return { transfer, from };
}

async function dispatch(command: Command, id: string) {
  const { tx, actor } = command;
  const { transfer, from } = await loadTransfer(tx, actor, id);
  if (transfer.status !== "requested") fail(409, "This transfer has already been sent or cancelled", "WRONG_STATUS");
  await getStore(tx, actor, from.locationId);
  const [item] = await tx.select().from(stockItems).where(eq(stockItems.id, transfer.itemId));
  await assertLotUsable(tx, item, from.lotId, command.now);
  const moved = await move(command, from, { type: "transfer_out", usable: -transfer.qty, transit: transfer.qty, transferId: id, note: transfer.reason });
  await tx.update(stockTransfers)
    .set({ status: "dispatched", dispatchedBy: actor.userId, dispatchedAt: command.now, valuedLeft: moved.valuedQty, unitCost: moved.unitCost, updatedAt: command.now })
    .where(eq(stockTransfers.id, id));
  await command.emit("transfer.dispatched", id, { itemId: transfer.itemId, toLocationId: transfer.toLocationId });
}

/** Puts transferred stock on a shelf, carrying the cost it left with. */
async function arrive(command: Command, id: string, toLocationId: string, usable: number, quarantined: number, note: string | null, settle: boolean) {
  const { tx, organizationId } = command;
  const [transfer] = await tx.select().from(stockTransfers).where(eq(stockTransfers.id, id));
  const from = await readBalance(tx, transfer.fromBalanceId);
  const total = usable + quarantined;
  const item = await getItem(tx, organizationId, transfer.itemId);
  assertUnits(item, usable, quarantined);
  const left = transfer.qty - transfer.received - transfer.settled;
  if (total <= 0) fail(400, "Enter how many arrived", "QTY_NEEDED");
  if (total > left) fail(409, `Only ${fromMilli(left)} is still on its way`, "OVER_DELIVERY");
  const store = await getStore(tx, settle ? await systemActor(organizationId) : command.actor, toLocationId);
  const balance = await ensureBalance(tx, item, store, from.lotId);
  const valuedQty = Math.min(transfer.valuedLeft, total);
  const moved = await move(command, balance, { type: "transfer_in", usable, quarantined, transit: -total, transferId: id, note }, { valuedQty, unitCost: transfer.unitCost });
  const received = transfer.received + (settle ? 0 : total);
  const settled = transfer.settled + (settle ? total : 0);
  await tx.update(stockTransfers).set({
    received, settled, valuedLeft: transfer.valuedLeft - valuedQty, status: received + settled === transfer.qty ? "received" : "part_received",
    ...(settle ? { discrepancyNote: note } : { receivedBy: command.actor.userId, receivedAt: command.now }), updatedAt: command.now,
  }).where(eq(stockTransfers.id, id));
  await command.emit("transfer.received", id, { itemId: transfer.itemId });
  return moved;
}

export function transfer(actor: StockActor, body: unknown) {
  const { operationId, ...input } = transferInput.parse(body);
  need(actor, input.mode === "request" ? "inventory.replenish.request" : "inventory.transfer.dispatch");
  if (input.mode === "immediate") need(actor, "inventory.transfer.receive");
  return runCommand(actor, "transfer", operationId, input, async (command) => {
    const { tx, organizationId } = command;
    const from = await getBalance(tx, actor, input.fromBalanceId);
    const item = await getItem(tx, organizationId, from.itemId, true);
    assertUnits(item, input.qty);
    const source = await getStore(tx, actor, from.locationId);
    const target = await getStore(tx, actor, input.toLocationId);
    // Same words whether the store is unknown or belongs to another owner.
    if (target.poolId !== from.poolId) fail(404, "Store not found", "STORE_NOT_FOUND");
    if (target.id === from.locationId) fail(400, "Choose a different store", "SAME_STORE");
    if (input.qty > from.usable - from.reserved) fail(409, `Only ${fromMilli(from.usable - from.reserved)} is free to move`, "INSUFFICIENT_STOCK", { free: fromMilli(from.usable - from.reserved) });
    const [made] = await tx.insert(stockTransfers).values({
      organizationId, poolId: from.poolId, itemId: item.id, fromBalanceId: from.id, toLocationId: target.id, qty: input.qty, expectedAt: input.expectedAt ?? null, reason: input.reason ?? null, requestedBy: actor.userId,
    }).returning();
    if (input.mode !== "request") await dispatch(command, made.id);
    if (input.mode === "immediate") await arrive(command, made.id, target.id, input.qty, 0, null, false);
    command.touched.add(item.id);
    await command.audit("transfer", made.id, input.mode, `Transfer of ${fromMilli(input.qty)} ${item.sku} from ${source.name} to ${target.name}`, { blockId: source.blockId, metadata: { toBlockId: target.blockId } });
    const [saved] = await tx.select().from(stockTransfers).where(eq(stockTransfers.id, made.id));
    return { id: made.id, status: saved.status };
  });
}

const transferActionInput = z.discriminatedUnion("action", [
  z.object({ operationId: zOperationId, action: z.literal("dispatch") }),
  z.object({ operationId: zOperationId, action: z.literal("cancel"), note: zText(1000) }),
  z.object({ operationId: zOperationId, action: z.literal("receive"), usable: zQty.nullish(), quarantined: zQty.nullish(), note: zText(1000) }),
  z.object({ operationId: zOperationId, action: z.literal("returned"), usable: zQty.nullish(), quarantined: zQty.nullish(), note: z.string().trim().min(3).max(1000) }),
  z.object({ operationId: zOperationId, action: z.literal("lost"), qty: zQty, note: z.string().trim().min(3).max(1000) }),
]);

export function transferAction(actor: StockActor, id: string, body: unknown) {
  const { operationId, ...input } = transferActionInput.parse(body);
  need(actor, input.action === "receive" ? "inventory.transfer.receive" : input.action === "lost" ? "inventory.adjust.approve" : "inventory.transfer.dispatch");
  return runCommand(actor, "transfer.action", operationId, { id, ...input }, async (command) => {
    const { tx } = command;
    const { transfer, from } = await loadTransfer(tx, actor, id);
    const moving = transfer.status === "dispatched" || transfer.status === "part_received";
    if (input.action === "dispatch") await dispatch(command, id);
    else if (input.action === "cancel") {
      if (transfer.status !== "requested") fail(409, "This has already been sent. Record what arrived or came back instead.", "WRONG_STATUS");
      await tx.update(stockTransfers).set({ status: "cancelled", discrepancyNote: input.note ?? null, updatedAt: command.now }).where(eq(stockTransfers.id, id));
    } else {
      if (!moving) fail(409, "Nothing is on its way for this transfer", "WRONG_STATUS");
      if (input.action === "receive") await arrive(command, id, transfer.toLocationId, input.usable ?? 0, input.quarantined ?? 0, input.note ?? null, false);
      else if (input.action === "returned") {
        await getStore(tx, actor, from.locationId);
        await arrive(command, id, from.locationId, input.usable ?? 0, input.quarantined ?? 0, input.note, true);
        await command.emit("transfer.discrepancy", id, { itemId: transfer.itemId, outcome: "returned" });
      } else if (input.action === "lost") {
        assertIndependent(actor, [transfer.dispatchedBy]);
        const left = transfer.qty - transfer.received - transfer.settled;
        if (input.qty > left) fail(409, `Only ${fromMilli(left)} is still on its way`, "OVER_DELIVERY");
        assertUnits(await getItem(tx, command.organizationId, transfer.itemId), input.qty);
        const valuedQty = Math.min(transfer.valuedLeft, input.qty);
        await move(command, from, { type: "transfer_loss", transit: -input.qty, transferId: id, note: input.note }, { valuedQty, unitCost: transfer.unitCost });
        const settled = transfer.settled + input.qty;
        await tx.update(stockTransfers).set({ settled, valuedLeft: transfer.valuedLeft - valuedQty, discrepancyNote: input.note, status: transfer.received + settled === transfer.qty ? "received" : "part_received", updatedAt: command.now }).where(eq(stockTransfers.id, id));
        await command.emit("transfer.discrepancy", id, { itemId: transfer.itemId, outcome: "lost" });
      }
    }
    command.touched.add(transfer.itemId);
    await command.audit("transfer", id, input.action, `Transfer ${input.action}`, { metadata: { ...input } });
    const [saved] = await tx.select().from(stockTransfers).where(eq(stockTransfers.id, id));
    return { id, status: saved.status };
  });
}
