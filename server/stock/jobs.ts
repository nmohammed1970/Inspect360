/**
 * External Inventory on work orders and planned maintenance: what a job needs, what is set aside,
 * what was taken, and what happened to it.
 */
import { and, asc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { assetInventory, blocks, maintenanceRequests, properties, users, workOrders } from "@shared/schema";
import { ppmPlans } from "@shared/blockManagementSchema";
import {
  ppmPlanMaterials, stockBalances, stockIssues, stockItems, stockLocations, stockLots, stockMovements, stockPoolBlocks, stockPools, stockRequirements, stockReservations,
  type StockIssue, type StockItem, type StockLocation,
} from "@shared/stockSchema";
import { fromMilli } from "@shared/stock";
import { isAssigneeMatch } from "../workOrderAccess";
import {
  assertIndependent, assertUnits, ensureBalance, fail, getBalance, getStore, inventoryEnabled, move, need, newOperationId, readBalance, runCommand, systemActor,
  zDate, zEvidence, zOperationId, zQty, zText, type Command, type Db, type StockActor, type Tx,
} from "./core";
import { assertColleague, assertLotUsable, getItem } from "./catalogue";
import { loadPositions, milli, requirementState, rows } from "./state";

const zId = z.string().trim().min(1).max(80);
const CLOSED = ["completed", "rejected"];

export type Job = {
  workOrder: typeof workOrders.$inferSelect;
  request: typeof maintenanceRequests.$inferSelect;
  blockId: string | null;
  open: boolean;
};

/** The job, if this person works on it or manages its block. Otherwise it doesn't exist for them. */
export async function loadJob(conn: Db, actor: StockActor, workOrderId: string): Promise<Job> {
  const [row] = await conn
    .select({ workOrder: workOrders, request: maintenanceRequests, propertyBlock: properties.blockId })
    .from(workOrders)
    .innerJoin(maintenanceRequests, eq(maintenanceRequests.id, workOrders.maintenanceRequestId))
    .leftJoin(properties, eq(properties.id, maintenanceRequests.propertyId))
    .where(and(eq(workOrders.id, workOrderId), eq(workOrders.organizationId, actor.organizationId), eq(maintenanceRequests.organizationId, actor.organizationId)));
  const blockId = row ? (row.request.blockId ?? row.propertyBlock) : null;
  const mine = !!row && !!actor.userId && isAssigneeMatch({ userId: actor.userId, contactIds: actor.contactIds }, row.workOrder);
  const allowed = !!row && (actor.role === "contractor" ? mine : mine || !actor.blockIds || (!!blockId && actor.blockIds.has(blockId)));
  if (!allowed) fail(404, "Job not found", "JOB_NOT_FOUND");
  return { workOrder: row.workOrder, request: row.request, blockId, open: !CLOSED.includes(row.workOrder.status) };
}

async function openJob(tx: Tx, actor: StockActor, workOrderId: string) {
  const job = await loadJob(tx, actor, workOrderId);
  if (!job.open) fail(409, "This job is closed", "JOB_CLOSED");
  if (!job.blockId) fail(409, "This job isn't linked to a block, so block stores can't be used", "NO_BLOCK");
  return { ...job, blockId: job.blockId };
}

/** Stores a job in this block may draw on: its own, and its owner's central stores. */
export async function storesForBlock(conn: Db, organizationId: string, blockId: string): Promise<StockLocation[]> {
  const found = await conn
    .select({ store: stockLocations })
    .from(stockLocations)
    .innerJoin(stockPools, eq(stockPools.id, stockLocations.poolId))
    .innerJoin(stockPoolBlocks, eq(stockPoolBlocks.poolId, stockPools.id))
    .where(and(
      eq(stockLocations.organizationId, organizationId), eq(stockPoolBlocks.blockId, blockId), eq(stockPools.status, "active"),
      eq(stockLocations.status, "active"), eq(stockLocations.stockable, true), sql`(${stockLocations.blockId} is null or ${stockLocations.blockId} = ${blockId})`,
    ));
  return found.map((row) => row.store);
}

/** The store with most free stock, or the one that normally keeps the item. */
async function bestStore(tx: Tx, organizationId: string, blockId: string, itemId: string) {
  const stores = await storesForBlock(tx, organizationId, blockId);
  if (!stores.length) return null;
  const positions = await loadPositions(tx, organizationId, { itemIds: [itemId], locationIds: stores.map((s) => s.id) });
  const best = positions.sort((a, b) => b.free - a.free || Number(!!b.policy) - Number(!!a.policy))[0];
  return best ? stores.find((s) => s.id === best.locationId)! : null;
}

async function assertAsset(tx: Tx, organizationId: string, assetId: string | null | undefined, blockId: string | null) {
  if (!assetId) return;
  const [row] = await tx
    .select({ blockId: assetInventory.blockId, viaProperty: properties.blockId })
    .from(assetInventory)
    .leftJoin(properties, eq(properties.id, assetInventory.propertyId))
    .where(and(eq(assetInventory.id, assetId), eq(assetInventory.organizationId, organizationId)));
  if (!row || (blockId && (row.blockId ?? row.viaProperty) !== blockId)) fail(404, "Asset not found in this block", "ASSET_NOT_FOUND");
}

/** One of the job's needs, claimed for this work order if it came from the request. */
async function loadNeed(tx: Tx, job: Job, requirementId: string) {
  const [found] = await tx.select().from(stockRequirements).where(and(eq(stockRequirements.id, requirementId), eq(stockRequirements.maintenanceRequestId, job.request.id)));
  if (!found || (found.workOrderId && found.workOrderId !== job.workOrder.id)) fail(404, "Material not found on this job", "NEED_NOT_FOUND");
  if (!found.workOrderId) {
    await tx.update(stockRequirements).set({ workOrderId: job.workOrder.id }).where(eq(stockRequirements.id, found.id));
    found.workOrderId = job.workOrder.id;
  }
  if (found.status !== "open") fail(409, "This material is no longer needed", "NEED_CLOSED");
  return found;
}

async function unmetFor(tx: Tx, organizationId: string, requirementId: string): Promise<number> {
  const [row] = await rows<any>(tx, sql`select ${milli(sql`unmet`)} unmet from (${requirementState(organizationId)}) n where id = ${requirementId}`);
  return row?.unmet ?? 0;
}

// ---- What the job needs ----

const needInput = z.object({
  operationId: zOperationId,
  itemId: zId,
  qty: zQty,
  locationId: zId.nullish(),
  assetId: zId.nullish(),
  needBy: zDate.nullish(),
  source: z.enum(["manual", "inspection"]).default("manual"),
  note: zText(1000),
});

export function addNeed(actor: StockActor, workOrderId: string, body: unknown) {
  need(actor, "inventory.request_material");
  const { operationId, ...input } = needInput.parse(body);
  return runCommand(actor, "need.add", operationId, { workOrderId, ...input }, async (command) => {
    const { tx, organizationId } = command;
    const job = await openJob(tx, actor, workOrderId);
    const item = await getItem(tx, organizationId, input.itemId, true);
    assertUnits(item, input.qty);
    const assetId = input.assetId ?? job.request.assetId;
    await assertAsset(tx, organizationId, assetId, job.blockId);
    const stores = await storesForBlock(tx, organizationId, job.blockId);
    if (input.locationId && !stores.some((s) => s.id === input.locationId)) fail(404, "Store not found", "STORE_NOT_FOUND");
    const store = input.locationId ? stores.find((s) => s.id === input.locationId)! : await bestStore(tx, organizationId, job.blockId, item.id);
    const [made] = await tx.insert(stockRequirements).values({
      organizationId, maintenanceRequestId: job.request.id, workOrderId, blockId: job.blockId, poolId: store?.poolId ?? null, itemId: item.id, locationId: store?.id ?? null,
      assetId, qty: input.qty, needBy: input.needBy ?? null, source: input.source, note: input.note ?? null, createdBy: actor.userId,
    }).returning();
    command.touched.add(item.id);
    await command.emit("material_requirement.changed", made.id, { workOrderId, itemId: item.id });
    await command.audit("requirement", made.id, "create", `Job needs ${fromMilli(input.qty)} ${item.sku} ${item.name}`, { blockId: job.blockId, metadata: { workOrderId } });
    return { id: made.id };
  });
}

const needChangeInput = z.object({ operationId: zOperationId, version: z.number().int(), qty: zQty.nullish(), needBy: zDate.nullish(), locationId: zId.nullish(), cancel: z.boolean().default(false), note: zText(1000) });

export function changeNeed(actor: StockActor, workOrderId: string, requirementId: string, body: unknown) {
  need(actor, "inventory.reserve");
  const { operationId, ...input } = needChangeInput.parse(body);
  return runCommand(actor, "need.change", operationId, { workOrderId, requirementId, ...input }, async (command) => {
    const { tx, organizationId } = command;
    const job = await openJob(tx, actor, workOrderId);
    const current = await loadNeed(tx, job, requirementId);
    if (current.version !== input.version) fail(409, "Someone else changed this. Reload and try again.", "STALE_VERSION");
    const item = await getItem(tx, organizationId, current.itemId);
    const issued = (await tx.select().from(stockIssues).where(eq(stockIssues.requirementId, requirementId))).reduce((sum, i) => sum + i.qty - i.returned - i.writtenOff, 0);
    if (input.cancel) {
      await releaseReservations(command, eq(stockReservations.requirementId, requirementId), "need_cancelled");
      await tx.update(stockRequirements).set({ status: "cancelled", version: current.version + 1, note: input.note ?? current.note, updatedAt: command.now }).where(eq(stockRequirements.id, requirementId));
    } else {
      if (input.qty) assertUnits(item, input.qty);
      const reserved = (await tx.select().from(stockReservations).where(eq(stockReservations.requirementId, requirementId))).reduce((sum, r) => sum + r.qty - r.issued - r.released, 0);
      if (input.qty && input.qty < issued + reserved) fail(409, `${fromMilli(issued + reserved)} is already reserved or taken. Release or return some first.`, "NEED_BELOW_USED");
      if (input.locationId && !(await storesForBlock(tx, organizationId, job.blockId)).some((s) => s.id === input.locationId)) fail(404, "Store not found", "STORE_NOT_FOUND");
      await tx.update(stockRequirements).set({
        qty: input.qty ?? current.qty, needBy: input.needBy === undefined ? current.needBy : input.needBy, locationId: input.locationId ?? current.locationId,
        note: input.note ?? current.note, version: current.version + 1, updatedAt: command.now,
      }).where(eq(stockRequirements.id, requirementId));
    }
    command.touched.add(current.itemId);
    await command.emit("material_requirement.changed", requirementId, { workOrderId, itemId: current.itemId });
    await command.audit("requirement", requirementId, input.cancel ? "cancel" : "update", `${input.cancel ? "Cancelled" : "Changed"} the need for ${item.sku}`, { blockId: job.blockId, metadata: { workOrderId, before: { qty: current.qty }, after: { qty: input.qty ?? current.qty } } });
    return { id: requirementId };
  });
}

// ---- Setting stock aside ----

const reserveInput = z.object({ operationId: zOperationId, requirementId: zId, balanceId: zId, qty: zQty, reviewAt: zDate.nullish() });

/** Stock this job is allowed to draw on. Another owner's stock looks the same as stock that isn't there. */
async function jobBalance(tx: Tx, job: Job & { blockId: string }, organizationId: string, balanceId: string) {
  const balance = await readBalance(tx, balanceId);
  if (!balance || balance.organizationId !== organizationId) fail(404, "Stock not found", "STOCK_NOT_FOUND");
  const store = (await storesForBlock(tx, organizationId, job.blockId)).find((s) => s.id === balance.locationId);
  if (!store) fail(404, "Stock not found", "STOCK_NOT_FOUND");
  return { balance, store };
}

export function reserve(actor: StockActor, workOrderId: string, body: unknown) {
  need(actor, "inventory.reserve");
  const { operationId, ...input } = reserveInput.parse(body);
  return runCommand(actor, "reserve", operationId, { workOrderId, ...input }, async (command) => {
    const { tx, organizationId } = command;
    const job = await openJob(tx, actor, workOrderId);
    const requirement = await loadNeed(tx, job, input.requirementId);
    const { balance, store } = await jobBalance(tx, job, organizationId, input.balanceId);
    if (balance.itemId !== requirement.itemId) fail(400, "That stock is a different item", "WRONG_ITEM");
    const item = await getItem(tx, organizationId, balance.itemId, true);
    assertUnits(item, input.qty);
    await assertLotUsable(tx, item, balance.lotId, command.now);
    const unmet = await unmetFor(tx, organizationId, requirement.id);
    if (input.qty > unmet) fail(409, unmet ? `The job only needs ${fromMilli(unmet)} more` : "Everything this job needs is already covered", "MORE_THAN_NEEDED", { unmet: fromMilli(unmet) });
    const free = balance.usable - balance.reserved;
    if (input.qty > free) fail(409, `Only ${fromMilli(free)} is free at ${store.name}`, "INSUFFICIENT_STOCK", { free: fromMilli(free) });
    const [made] = await tx.insert(stockReservations).values({ organizationId, requirementId: requirement.id, workOrderId, balanceId: balance.id, qty: input.qty, reviewAt: input.reviewAt ?? null, createdBy: actor.userId }).returning();
    const moved = await move(command, balance, { type: "reserve", reserved: input.qty, workOrderId, maintenanceRequestId: job.request.id, requirementId: requirement.id, reservationId: made.id, blockId: job.blockId });
    await tx.update(stockRequirements).set({ locationId: store.id, poolId: store.poolId, updatedAt: command.now }).where(eq(stockRequirements.id, requirement.id));
    await command.emit("reservation.created", made.id, { workOrderId, itemId: item.id });
    await command.audit("reservation", made.id, "reserve", `Reserved ${fromMilli(input.qty)} ${item.sku} at ${store.name}`, { blockId: job.blockId, metadata: { workOrderId } });
    return { id: made.id, balance: moved.balance, stillNeeded: fromMilli(unmet - input.qty) };
  });
}

/** Gives back whatever is still set aside. Stock already taken is never touched. */
async function releaseReservations(command: Command, where: ReturnType<typeof eq>, reason: string, limit?: number) {
  const { tx } = command;
  const held = await tx.select().from(stockReservations).where(and(where, eq(stockReservations.organizationId, command.organizationId), gt(stockReservations.qty, sql`${stockReservations.issued} + ${stockReservations.released}`))).orderBy(asc(stockReservations.createdAt));
  let total = 0;
  for (const reservation of held) {
    const qty = Math.min(limit ?? Infinity, reservation.qty - reservation.issued - reservation.released);
    await tx.update(stockReservations).set({ released: reservation.released + qty, updatedAt: command.now }).where(eq(stockReservations.id, reservation.id));
    await move(command, await readBalance(tx, reservation.balanceId), { type: "release", reserved: -qty, workOrderId: reservation.workOrderId, requirementId: reservation.requirementId, reservationId: reservation.id, reason });
    await command.emit("reservation.released", reservation.id, { workOrderId: reservation.workOrderId, reason });
    total += qty;
  }
  return total;
}

const releaseInput = z.object({ operationId: zOperationId, reservationId: zId, qty: zQty.nullish(), reason: z.enum(["job_cancelled", "need_changed", "expired", "manual"]).default("manual"), note: zText(500) });

export function release(actor: StockActor, workOrderId: string, body: unknown) {
  need(actor, "inventory.reserve");
  const { operationId, ...input } = releaseInput.parse(body);
  return runCommand(actor, "release", operationId, { workOrderId, ...input }, async (command) => {
    const { tx } = command;
    const job = await loadJob(tx, actor, workOrderId);
    const [reservation] = await tx.select().from(stockReservations).where(and(eq(stockReservations.id, input.reservationId), eq(stockReservations.workOrderId, workOrderId)));
    if (!reservation) fail(404, "Reservation not found", "RESERVATION_NOT_FOUND");
    const left = reservation.qty - reservation.issued - reservation.released;
    if (!left || (input.qty && input.qty > left)) fail(409, `Only ${fromMilli(left)} is still reserved`, "MORE_THAN_RESERVED");
    const balance = await readBalance(tx, reservation.balanceId);
    if (input.qty) assertUnits(await getItem(tx, command.organizationId, balance.itemId), input.qty);
    await releaseReservations(command, eq(stockReservations.id, reservation.id), input.reason, input.qty ?? undefined);
    await command.audit("reservation", reservation.id, "release", `Released ${fromMilli(input.qty ?? left)}`, { blockId: job.blockId, metadata: { workOrderId, reason: input.reason, note: input.note } });
    return { id: reservation.id, balance: await readBalance(tx, balance.id) };
  });
}

// ---- Taking stock ----

const issueInput = z.object({
  operationId: zOperationId,
  requirementId: zId,
  reservationId: zId.nullish(),
  balanceId: zId.nullish(),
  qty: zQty,
  issuedTo: zId.nullish(),
  assetId: zId.nullish(),
  compatibilityConfirmed: z.boolean().default(false),
  dueBackAt: zDate.nullish(),
  note: zText(1000),
  evidenceUrls: zEvidence,
});

async function takeStock(command: Command, input: {
  item: StockItem; balanceId: string; qty: number; job?: Job & { blockId: string }; requirementId?: string; reservationId?: string; issuedTo: string | null; assetId?: string | null; confirmed: boolean; dueBackAt?: Date | null; note?: string | null; evidenceUrls?: string[];
}) {
  const { tx, organizationId, now } = command;
  const { item, job } = input;
  assertUnits(item, input.qty);
  const balance = await readBalance(tx, input.balanceId);
  await assertLotUsable(tx, item, balance.lotId, now);
  if (item.safetyCheck && !input.confirmed) fail(400, `${item.name} is safety-critical. Confirm it is the right part for this job.`, "COMPATIBILITY_NEEDED");
  const [pool] = await tx.select().from(stockPools).where(eq(stockPools.id, balance.poolId));
  const [made] = await tx.insert(stockIssues).values({
    organizationId, poolId: balance.poolId, itemId: item.id, balanceId: balance.id, requirementId: input.requirementId ?? null, reservationId: input.reservationId ?? null,
    workOrderId: job?.workOrder.id ?? null, maintenanceRequestId: job?.request.id ?? null, blockId: job?.blockId ?? null, assetId: input.assetId ?? null, qty: input.qty, currency: pool.currency,
    compatibilityConfirmed: input.confirmed, issuedTo: input.issuedTo, issuedBy: command.actor.userId, dueBackAt: input.dueBackAt ?? null, issuedAt: now,
  }).returning();
  const moved = await move(command, balance, {
    type: "issue", usable: -input.qty, reserved: input.reservationId ? -input.qty : 0, custody: input.qty, workOrderId: made.workOrderId, maintenanceRequestId: made.maintenanceRequestId, requirementId: made.requirementId,
    reservationId: made.reservationId, issueId: made.id, blockId: made.blockId, assetId: made.assetId, note: input.note ?? null, evidenceUrls: input.evidenceUrls ?? null,
  });
  await tx.update(stockIssues).set({ valuedLeft: moved.valuedQty, unitCost: moved.unitCost }).where(eq(stockIssues.id, made.id));
  await command.emit("stock.issued", made.id, { itemId: item.id, workOrderId: made.workOrderId });
  await command.audit("issue", made.id, "issue", `Issued ${fromMilli(input.qty)} ${item.sku}`, { blockId: made.blockId, metadata: { workOrderId: made.workOrderId, issuedTo: input.issuedTo, compatibilityConfirmed: input.confirmed } });
  return { id: made.id, balance: moved.balance };
}

export function issue(actor: StockActor, workOrderId: string, body: unknown) {
  need(actor, "inventory.issue");
  const { operationId, ...input } = issueInput.parse(body);
  return runCommand(actor, "issue", operationId, { workOrderId, ...input }, async (command) => {
    const { tx, organizationId } = command;
    const job = await openJob(tx, actor, workOrderId);
    const requirement = await loadNeed(tx, job, input.requirementId);
    const item = await getItem(tx, organizationId, requirement.itemId);
    const assetId = input.assetId ?? requirement.assetId;
    await assertAsset(tx, organizationId, assetId, job.blockId);
    await assertColleague(tx, organizationId, input.issuedTo);
    let balanceId = input.balanceId ?? undefined;
    if (input.reservationId) {
      const [reservation] = await tx.select().from(stockReservations).where(and(eq(stockReservations.id, input.reservationId), eq(stockReservations.requirementId, requirement.id), eq(stockReservations.workOrderId, workOrderId)));
      if (!reservation) fail(404, "Reservation not found", "RESERVATION_NOT_FOUND");
      const left = reservation.qty - reservation.issued - reservation.released;
      if (input.qty > left) fail(409, `Only ${fromMilli(left)} is still reserved`, "MORE_THAN_RESERVED");
      if (balanceId && balanceId !== reservation.balanceId) fail(400, "The reservation is for stock in another place", "WRONG_STORE");
      balanceId = reservation.balanceId;
      await tx.update(stockReservations).set({ issued: reservation.issued + input.qty, updatedAt: command.now }).where(eq(stockReservations.id, reservation.id));
      if (reservation.issued + input.qty + reservation.released === reservation.qty) await command.emit("reservation.fulfilled", reservation.id, { workOrderId });
    } else {
      need(actor, "inventory.reserve");
      if (!balanceId) fail(400, "Choose where the stock is taken from", "STOCK_NOT_FOUND");
      const { balance } = await jobBalance(tx, job, organizationId, balanceId);
      if (balance.itemId !== item.id) fail(400, "That stock is a different item", "WRONG_ITEM");
      const unmet = await unmetFor(tx, organizationId, requirement.id);
      if (input.qty > unmet) fail(409, `The job only needs ${fromMilli(unmet)} more`, "MORE_THAN_NEEDED", { unmet: fromMilli(unmet) });
    }
    // A contractor can only take stock into their own hands.
    const issuedTo = actor.role === "contractor" ? actor.userId : (input.issuedTo ?? job.workOrder.assignedToId ?? actor.userId);
    return takeStock(command, { item, balanceId: balanceId!, qty: input.qty, job, requirementId: requirement.id, reservationId: input.reservationId ?? undefined, issuedTo, assetId, confirmed: input.compatibilityConfirmed, dueBackAt: input.dueBackAt, note: input.note, evidenceUrls: input.evidenceUrls });
  });
}

const checkoutInput = z.object({ operationId: zOperationId, balanceId: zId, qty: zQty, issuedTo: zId, dueBackAt: zDate, note: zText(1000), compatibilityConfirmed: z.boolean().default(false) });

/** Lends a tool to a person, without a job. */
export function checkout(actor: StockActor, body: unknown) {
  need(actor, "inventory.issue");
  const { operationId, ...input } = checkoutInput.parse(body);
  return runCommand(actor, "checkout", operationId, input, async (command) => {
    const { tx, organizationId } = command;
    const balance = await getBalance(tx, actor, input.balanceId);
    await getStore(tx, actor, balance.locationId);
    const item = await getItem(tx, organizationId, balance.itemId, true);
    if (item.stockType !== "tool") fail(409, "Only tools can be lent without a job", "JOB_NEEDED");
    await assertColleague(tx, organizationId, input.issuedTo);
    return takeStock(command, { item, balanceId: balance.id, qty: input.qty, issuedTo: input.issuedTo, dueBackAt: input.dueBackAt, note: input.note, confirmed: input.compatibilityConfirmed });
  });
}

// ---- Used, returned, lost ----

/** Material someone holds. Contractors and operatives reach it through their job. */
async function loadIssue(tx: Tx, actor: StockActor, issueId: string): Promise<{ issue: StockIssue; item: StockItem }> {
  const [found] = await tx.select().from(stockIssues).where(and(eq(stockIssues.id, issueId), eq(stockIssues.organizationId, actor.organizationId)));
  if (!found) fail(404, "Material not found", "ISSUE_NOT_FOUND");
  if (found.workOrderId) await loadJob(tx, actor, found.workOrderId);
  else if (found.issuedTo !== actor.userId) await getBalance(tx, actor, found.balanceId);
  return { issue: found, item: await getItem(tx, actor.organizationId, found.itemId) };
}
const outstanding = (row: StockIssue) => row.qty - row.consumed - row.returned - row.writtenOff;

const consumeInput = z.object({ operationId: zOperationId, issueId: zId, qty: zQty, assetId: zId.nullish(), usedAt: zDate.nullish(), note: zText(1000), evidenceUrls: zEvidence });

export function consume(actor: StockActor, body: unknown) {
  need(actor, "inventory.consume");
  const { operationId, ...input } = consumeInput.parse(body);
  return runCommand(actor, "consume", operationId, input, async (command) => {
    const { tx, organizationId } = command;
    const { issue: held, item } = await loadIssue(tx, actor, input.issueId);
    if (item.stockType === "tool") fail(409, `${item.name} is a tool. Return it instead.`, "TOOL_NOT_CONSUMED");
    if (!held.workOrderId) fail(409, "Record use on a job", "JOB_NEEDED");
    assertUnits(item, input.qty);
    if (input.qty > outstanding(held)) fail(409, `Only ${fromMilli(outstanding(held))} is still out`, "MORE_THAN_HELD", { outstanding: fromMilli(outstanding(held)) });
    const assetId = input.assetId ?? held.assetId;
    await assertAsset(tx, organizationId, assetId, held.blockId);
    const valuedQty = Math.min(held.valuedLeft, input.qty);
    await tx.update(stockIssues).set({ consumed: held.consumed + input.qty, valuedLeft: held.valuedLeft - valuedQty, assetId }).where(eq(stockIssues.id, held.id));
    const moved = await move(command, await readBalance(tx, held.balanceId), {
      type: "consume", custody: -input.qty, workOrderId: held.workOrderId, maintenanceRequestId: held.maintenanceRequestId, requirementId: held.requirementId, reservationId: held.reservationId, issueId: held.id,
      blockId: held.blockId, assetId, note: input.note ?? null, evidenceUrls: input.evidenceUrls ?? null, effectiveAt: input.usedAt ?? command.now,
    }, { valuedQty, unitCost: held.unitCost });
    await command.emit("stock.consumed", moved.movementId, { itemId: item.id, workOrderId: held.workOrderId });
    await command.audit("issue", held.id, "consume", `Used ${fromMilli(input.qty)} ${item.sku}`, { blockId: held.blockId, metadata: { workOrderId: held.workOrderId, assetId } });
    return { id: held.id, movementId: moved.movementId, outstanding: outstanding(held) - input.qty };
  });
}

const returnInput = z.object({ operationId: zOperationId, issueId: zId, qty: zQty, condition: z.enum(["usable", "damaged"]), locationId: zId.nullish(), note: zText(1000), evidenceUrls: zEvidence });

export function returnStock(actor: StockActor, body: unknown) {
  need(actor, "inventory.return");
  const { operationId, ...input } = returnInput.parse(body);
  return runCommand(actor, "return", operationId, input, async (command) => {
    const { tx, organizationId } = command;
    const { issue: held, item } = await loadIssue(tx, actor, input.issueId);
    assertUnits(item, input.qty);
    if (input.qty > outstanding(held)) fail(409, `Only ${fromMilli(outstanding(held))} is still out`, "MORE_THAN_HELD", { outstanding: fromMilli(outstanding(held)) });
    let balance = await readBalance(tx, held.balanceId);
    if (input.locationId && input.locationId !== balance.locationId) {
      const store = held.blockId
        ? (await storesForBlock(tx, organizationId, held.blockId)).find((s) => s.id === input.locationId)
        : await getStore(tx, actor, input.locationId);
      if (!store || store.poolId !== held.poolId) fail(404, "Store not found", "STORE_NOT_FOUND");
      balance = await ensureBalance(tx, item, store, balance.lotId);
    }
    const [lot] = balance.lotId ? await tx.select().from(stockLots).where(eq(stockLots.id, balance.lotId)) : [];
    const blocked = !!lot && (lot.status === "recalled" || (!!lot.expiresAt && lot.expiresAt <= command.now));
    const quarantine = input.condition === "damaged" || blocked;
    const valuedQty = Math.min(held.valuedLeft, input.qty);
    await tx.update(stockIssues).set({ returned: held.returned + input.qty, returnedDamaged: held.returnedDamaged + (input.condition === "damaged" ? input.qty : 0), valuedLeft: held.valuedLeft - valuedQty }).where(eq(stockIssues.id, held.id));
    const moved = await move(command, balance, {
      type: "return", [quarantine ? "quarantined" : "usable"]: input.qty, custody: -input.qty, workOrderId: held.workOrderId, maintenanceRequestId: held.maintenanceRequestId, requirementId: held.requirementId,
      issueId: held.id, blockId: held.blockId, reason: input.condition, note: input.note ?? null, evidenceUrls: input.evidenceUrls ?? null,
    }, { valuedQty, unitCost: held.unitCost });
    await command.emit("stock.returned", moved.movementId, { itemId: item.id, workOrderId: held.workOrderId, condition: input.condition });
    await command.audit("issue", held.id, "return", `Returned ${fromMilli(input.qty)} ${item.sku} (${input.condition})`, { blockId: held.blockId, metadata: { workOrderId: held.workOrderId } });
    return { id: held.id, movementId: moved.movementId, outstanding: outstanding(held) - input.qty, balance: actor.role === "contractor" ? undefined : moved.balance };
  });
}

const reverseInput = z.object({ operationId: zOperationId, movementId: zId, qty: zQty, note: z.string().trim().min(3).max(1000) });

/** Corrects a mistaken "used". The material goes back to being held for the job, not onto the shelf. */
export function reverseUse(actor: StockActor, body: unknown) {
  need(actor, "inventory.consume");
  need(actor, "inventory.adjust.request");
  const { operationId, ...input } = reverseInput.parse(body);
  return runCommand(actor, "consume.reverse", operationId, input, async (command) => {
    const { tx, organizationId } = command;
    const [original] = await tx.select().from(stockMovements).where(and(eq(stockMovements.id, input.movementId), eq(stockMovements.organizationId, organizationId), eq(stockMovements.type, "consume")));
    if (!original?.issueId) fail(404, "Movement not found", "MOVEMENT_NOT_FOUND");
    const { issue: held, item } = await loadIssue(tx, actor, original.issueId);
    assertUnits(item, input.qty);
    const earlier = await tx.select().from(stockMovements).where(eq(stockMovements.reversalOf, original.id));
    const left = -original.custody - earlier.reduce((sum, m) => sum + m.custody, 0);
    if (input.qty > left) fail(409, `Only ${fromMilli(left)} of that use can be corrected`, "MORE_THAN_USED");
    const valuedQty = Math.min(original.valuedQty - earlier.reduce((sum, m) => sum + m.valuedQty, 0), input.qty);
    await tx.update(stockIssues).set({ consumed: held.consumed - input.qty, valuedLeft: held.valuedLeft + valuedQty }).where(eq(stockIssues.id, held.id));
    const moved = await move(command, await readBalance(tx, held.balanceId), {
      type: "consume_reversal", custody: input.qty, reversalOf: original.id, workOrderId: held.workOrderId, maintenanceRequestId: held.maintenanceRequestId, requirementId: held.requirementId, issueId: held.id,
      blockId: original.blockId, assetId: original.assetId, note: input.note,
    }, { valuedQty, unitCost: held.unitCost });
    await command.emit("stock.consumed", moved.movementId, { itemId: item.id, reversalOf: original.id });
    await command.audit("issue", held.id, "consume_reversal", `Corrected use of ${fromMilli(input.qty)} ${item.sku}`, { blockId: held.blockId, metadata: { note: input.note } });
    return { id: held.id, movementId: moved.movementId };
  });
}

const writeOffInput = z.object({ operationId: zOperationId, issueId: zId, qty: zQty, note: z.string().trim().min(3).max(1000) });

export function writeOffCustody(actor: StockActor, body: unknown) {
  need(actor, "inventory.adjust.approve");
  const { operationId, ...input } = writeOffInput.parse(body);
  return runCommand(actor, "custody.write_off", operationId, input, async (command) => {
    const { tx } = command;
    const { issue: held, item } = await loadIssue(tx, actor, input.issueId);
    assertIndependent(actor, [held.issuedTo]);
    assertUnits(item, input.qty);
    if (input.qty > outstanding(held)) fail(409, `Only ${fromMilli(outstanding(held))} is still out`, "MORE_THAN_HELD");
    const valuedQty = Math.min(held.valuedLeft, input.qty);
    await tx.update(stockIssues).set({ writtenOff: held.writtenOff + input.qty, valuedLeft: held.valuedLeft - valuedQty }).where(eq(stockIssues.id, held.id));
    const moved = await move(command, await readBalance(tx, held.balanceId), { type: "custody_write_off", custody: -input.qty, workOrderId: held.workOrderId, maintenanceRequestId: held.maintenanceRequestId, requirementId: held.requirementId, issueId: held.id, blockId: held.blockId, note: input.note }, { valuedQty, unitCost: held.unitCost });
    await command.audit("issue", held.id, "write_off", `Wrote off ${fromMilli(input.qty)} ${item.sku} that was out on a job`, { blockId: held.blockId, metadata: { note: input.note } });
    return { id: held.id, movementId: moved.movementId };
  });
}

// ---- When a job ends ----

/** Materials still out on a job that nobody in authority has accepted yet. */
export async function unreconciled(workOrderId: string, conn: Db = db) {
  return rows<{ sku: string; name: string; qty: number }>(conn, sql`
    select i.sku, i.name, ${milli(sql`sum(s.qty - s.consumed - s.returned - s.written_off)`)} qty from stock_issues s join stock_items i on i.id = s.item_id
    where s.work_order_id = ${workOrderId} and s.qty > s.consumed + s.returned + s.written_off and s.exception_by is null group by 1, 2`);
}

export async function completionBlock(workOrder: { id: string; organizationId: string }) {
  if (!(await inventoryEnabled(workOrder.organizationId))) return null;
  const left = await unreconciled(workOrder.id);
  if (!left.length) return null;
  return {
    code: "materials_unreconciled" as const,
    message: `Record what happened to the materials taken for this job first: ${left.map((r) => `${r.qty / 1000} × ${r.name}`).join(", ")}.`,
  };
}

const exceptionInput = z.object({ operationId: zOperationId, note: z.string().trim().min(5).max(1000) });

/** Lets a job close with materials still out. The warning stays open until they are accounted for. */
export function allowCompletion(actor: StockActor, workOrderId: string, body: unknown) {
  if (actor.role !== "owner" && actor.role !== "maintenance_admin") fail(403, "Only an owner or maintenance admin can allow this", "STOCK_FORBIDDEN");
  const { operationId, note } = exceptionInput.parse(body);
  return runCommand(actor, "job.allow_completion", operationId, { workOrderId, note }, async (command) => {
    const job = await openJob(command.tx, actor, workOrderId);
    const held = await command.tx.update(stockIssues).set({ exceptionBy: actor.userId, exceptionNote: note })
      .where(and(eq(stockIssues.workOrderId, workOrderId), isNull(stockIssues.exceptionBy), gt(stockIssues.qty, sql`${stockIssues.consumed} + ${stockIssues.returned} + ${stockIssues.writtenOff}`))).returning();
    for (const row of held) command.touched.add(row.itemId);
    await command.audit("job", workOrderId, "allow_completion", "Allowed the job to close with materials still out", { blockId: job.blockId, metadata: { note, issues: held.map((r) => r.id) } });
    return { id: workOrderId, lines: held.length };
  });
}

/** Frees stock set aside for a job that has ended. Safe to run again. */
export async function closeJobStock(organizationId: string, workOrderId: string) {
  if (!(await inventoryEnabled(organizationId))) return;
  const actor = await systemActor(organizationId);
  await runCommand(actor, "job.close", newOperationId("close"), { workOrderId }, async (command) => {
    const { tx } = command;
    const job = await loadJob(tx, actor, workOrderId);
    if (job.open) return { released: 0 };
    const released = await releaseReservations(command, eq(stockReservations.workOrderId, workOrderId), "job_closed");
    const needs = await tx.select().from(stockRequirements).where(and(eq(stockRequirements.workOrderId, workOrderId), eq(stockRequirements.status, "open")));
    for (const row of needs) {
      command.touched.add(row.itemId);
      const [taken] = await tx.select({ id: stockIssues.id }).from(stockIssues).where(eq(stockIssues.requirementId, row.id)).limit(1);
      // A rejected job may be given to someone else, so an untouched need goes back to the request.
      const handBack = job.workOrder.status === "rejected" && !taken;
      await tx.update(stockRequirements).set(handBack ? { workOrderId: null, updatedAt: command.now } : { status: "closed", updatedAt: command.now }).where(eq(stockRequirements.id, row.id));
    }
    for (const row of await tx.select().from(stockIssues).where(eq(stockIssues.workOrderId, workOrderId))) command.touched.add(row.itemId);
    if (needs.length || released) await command.audit("job", workOrderId, "close", "Closed the job's material needs and released reserved stock", { blockId: job.blockId });
    return { released };
  });
}

/** Called wherever a work order's status is saved. A failure here is picked up by the hourly check. */
export async function onWorkOrderStatus(workOrder: { id: string; organizationId: string; status: string } | undefined) {
  if (!workOrder || !CLOSED.includes(workOrder.status)) return;
  await closeJobStock(workOrder.organizationId, workOrder.id).catch((error) => console.error("[inventory] could not close job stock", error));
}

export async function closeEndedJobs(organizationId: string) {
  const ended = await rows<{ id: string }>(db, sql`
    select wo.id from work_orders wo where wo.organization_id = ${organizationId} and wo.status in ('completed', 'rejected') and (
      exists (select 1 from stock_requirements r where r.work_order_id = wo.id and r.status = 'open')
      or exists (select 1 from stock_reservations s where s.work_order_id = wo.id and s.qty > s.issued + s.released))`);
  for (const row of ended) await closeJobStock(organizationId, row.id);
  return ended.length;
}

// ---- Planned maintenance ----

const planInput = z.object({
  operationId: zOperationId,
  materials: z.array(z.object({ itemId: zId, qty: zQty, locationId: zId.nullish(), note: zText(500) })).max(50),
});

async function loadPlan(tx: Db, actor: StockActor, planId: string) {
  const [plan] = await tx.select().from(ppmPlans).where(and(eq(ppmPlans.id, planId), eq(ppmPlans.organizationId, actor.organizationId)));
  if (!plan || (actor.blockIds && !actor.blockIds.has(plan.blockId))) fail(404, "Plan not found", "PLAN_NOT_FOUND");
  return plan;
}

export function savePlanMaterials(actor: StockActor, planId: string, body: unknown) {
  need(actor, "inventory.reserve");
  const { operationId, materials } = planInput.parse(body);
  return runCommand(actor, "plan.materials", operationId, { planId, materials }, async (command) => {
    const { tx, organizationId } = command;
    const plan = await loadPlan(tx, actor, planId);
    if (new Set(materials.map((m) => m.itemId)).size !== materials.length) fail(400, "Each item can only be listed once", "DUPLICATE");
    const stores = new Set((await storesForBlock(tx, organizationId, plan.blockId)).map((s) => s.id));
    for (const material of materials) {
      assertUnits(await getItem(tx, organizationId, material.itemId, true), material.qty);
      if (material.locationId && !stores.has(material.locationId)) fail(404, "Store not found", "STORE_NOT_FOUND");
      command.touched.add(material.itemId);
    }
    const removed = await tx.delete(ppmPlanMaterials).where(eq(ppmPlanMaterials.planId, planId)).returning();
    for (const row of removed) command.touched.add(row.itemId);
    if (materials.length) await tx.insert(ppmPlanMaterials).values(materials.map((m) => ({ ...m, organizationId, planId, locationId: m.locationId ?? null, note: m.note ?? null })));
    await command.audit("plan_materials", planId, "update", `Set materials for ${plan.title}`, { blockId: plan.blockId, metadata: { items: materials.length } });
    return { id: planId };
  });
}

export async function planMaterials(actor: StockActor, planId: string) {
  need(actor, "inventory.view");
  const plan = await loadPlan(db, actor, planId);
  const stores = await storesForBlock(db, actor.organizationId, plan.blockId);
  const found = await db.select({ material: ppmPlanMaterials, sku: stockItems.sku, name: stockItems.name, baseUnit: stockItems.baseUnit })
    .from(ppmPlanMaterials).innerJoin(stockItems, eq(stockItems.id, ppmPlanMaterials.itemId)).where(eq(ppmPlanMaterials.planId, planId));
  return { plan: { id: plan.id, title: plan.title, blockId: plan.blockId }, materials: found.map((r) => ({ ...r.material, sku: r.sku, name: r.name, baseUnit: r.baseUnit })), stores: stores.map((s) => ({ id: s.id, name: s.name, code: s.code })) };
}

/** Copies a plan's materials onto the job for one visit. The unique index makes a second copy impossible. */
export async function copyPlanMaterials(command: Command, plan: { id: string; blockId: string; assetId: string | null }, occurrence: { id: string; scheduledWindowStart: Date }, requestId: string) {
  const { tx, organizationId } = command;
  for (const material of await tx.select().from(ppmPlanMaterials).where(eq(ppmPlanMaterials.planId, plan.id))) {
    const store = material.locationId ? undefined : await bestStore(tx, organizationId, plan.blockId, material.itemId);
    const [chosen] = material.locationId ? await tx.select().from(stockLocations).where(eq(stockLocations.id, material.locationId)) : [store];
    await tx.insert(stockRequirements).values({
      organizationId, maintenanceRequestId: requestId, blockId: plan.blockId, poolId: chosen?.poolId ?? null, itemId: material.itemId, locationId: chosen?.id ?? null, assetId: plan.assetId,
      qty: material.qty, needBy: occurrence.scheduledWindowStart, source: "ppm", ppmOccurrenceId: occurrence.id, note: material.note,
    }).onConflictDoNothing();
    command.touched.add(material.itemId);
  }
}

// ---- The Materials section of a work order ----

export async function jobMaterials(actor: StockActor, workOrderId: string) {
  const contractor = actor.role === "contractor";
  if (!contractor) need(actor, "inventory.view");
  const job = await loadJob(db, actor, workOrderId);
  const organizationId = actor.organizationId;
  const [block] = job.blockId ? await db.select({ name: blocks.name }).from(blocks).where(eq(blocks.id, job.blockId)) : [];
  const needs = await rows<any>(db, sql`
    select n.id, n.item_id "itemId", n.location_id "locationId", n.asset_id "assetId", n.need_by "needBy", n.source, n.status, n.note, n.version,
      ${milli(sql`n.qty`)} qty, ${milli(sql`n.reserved_left`)} reserved, ${milli(sql`n.unmet`)} unmet,
      i.sku, i.name, i.base_unit "baseUnit", i.precision, i.stock_type "stockType", i.safety_check "safetyCheck", i.handling_notes "handlingNotes", i.photo_url "photoUrl"
    from (${requirementState(organizationId)}) n join stock_items i on i.id = n.item_id
    where n.maintenance_request_id = ${job.request.id} and (n.work_order_id = ${workOrderId} or n.work_order_id is null) and n.status <> 'cancelled' order by n.created_at`);
  const reservations = await rows<any>(db, sql`
    select r.id, r.requirement_id "requirementId", r.balance_id "balanceId", ${milli(sql`r.qty - r.issued - r.released`)} remaining, b.location_id "locationId", l.name "storeName", l.code "storeCode", l.access_notes "accessNotes",
      l.responsible_user_id "responsibleUserId", lot.code "lotCode"
    from stock_reservations r join stock_balances b on b.id = r.balance_id join stock_locations l on l.id = b.location_id left join stock_lots lot on lot.id = b.lot_id
    where r.work_order_id = ${workOrderId} and r.qty > r.issued + r.released order by r.created_at`);
  const issues = await rows<any>(db, sql`
    select s.id, s.requirement_id "requirementId", s.issued_at "issuedAt", s.due_back_at "dueBackAt", s.asset_id "assetId", s.exception_note "exceptionNote", concat_ws(' ', u.first_name, u.last_name) "issuedToName",
      ${milli(sql`s.qty`)} qty, ${milli(sql`s.consumed`)} consumed, ${milli(sql`s.returned`)} returned, ${milli(sql`s.written_off`)} "writtenOff", ${milli(sql`s.qty - s.consumed - s.returned - s.written_off`)} outstanding, l.name "storeName", lot.code "lotCode"
    from stock_issues s join stock_balances b on b.id = s.balance_id join stock_locations l on l.id = b.location_id left join stock_lots lot on lot.id = b.lot_id left join users u on u.id = s.issued_to
    where s.work_order_id = ${workOrderId} order by s.issued_at`);
  const uses = await rows<any>(db, sql`
    select m.id, m.issue_id "issueId", m.effective_at "usedAt", m.asset_id "assetId", m.note, m.evidence_urls "evidenceUrls",
      ${milli(sql`-m.custody - coalesce((select sum(x.custody) from stock_movements x where x.reversal_of = m.id), 0)`)} used
    from stock_movements m where m.work_order_id = ${workOrderId} and m.type = 'consume' order by m.effective_at`);

  const stores = job.blockId && !contractor ? await storesForBlock(db, organizationId, job.blockId) : [];
  const itemIds = [...new Set(needs.map((n) => n.itemId))];
  const options = stores.length && itemIds.length
    ? await db.select({ balance: stockBalances, lot: stockLots }).from(stockBalances).leftJoin(stockLots, eq(stockLots.id, stockBalances.lotId))
        .where(and(inArray(stockBalances.itemId, itemIds), inArray(stockBalances.locationId, stores.map((s) => s.id)), gt(stockBalances.usable, stockBalances.reserved)))
    : [];
  const positions = stores.length && itemIds.length ? await loadPositions(db, organizationId, { itemIds, locationIds: stores.map((s) => s.id) }) : [];
  const now = new Date();
  const [asset] = job.request.assetId ? await db.select({ id: assetInventory.id, name: assetInventory.name, category: assetInventory.category }).from(assetInventory).where(eq(assetInventory.id, job.request.assetId)) : [];
  const suggestions = asset?.category && !contractor && job.open
    ? await rows<any>(db, sql`select id, sku, name, safety_check "safetyCheck" from stock_items where organization_id = ${organizationId} and status = 'active' and lower(${asset.category}) = any(select lower(c) from unnest(compatible_categories) c) order by name limit 10`)
    : [];
  const showAccess = !contractor || actor.settings.contractorsSeeAccess;
  const keepers = reservations.length ? await db.select({ id: users.id, firstName: users.firstName, lastName: users.lastName }).from(users).where(and(eq(users.organizationId, organizationId), inArray(users.id, reservations.map((r) => r.responsibleUserId ?? "")))) : [];

  return {
    job: { id: workOrderId, title: job.request.title, status: job.workOrder.status, open: job.open, blockId: job.blockId, blockName: block?.name ?? null, assetId: job.request.assetId, assetName: asset?.name ?? null },
    needs: needs.map((n) => ({
      ...n,
      reservations: reservations.filter((r) => r.requirementId === n.id).map(({ accessNotes, responsibleUserId, ...r }) => {
        const keeper = keepers.find((k) => k.id === responsibleUserId);
        return { ...r, accessNotes: showAccess ? accessNotes : null, keeperName: keeper ? [keeper.firstName, keeper.lastName].filter(Boolean).join(" ") : null };
      }),
      issues: issues.filter((s) => s.requirementId === n.id).map((s) => ({ ...s, uses: uses.filter((u) => u.issueId === s.id && u.used > 0) })),
      options: options.filter((o) => o.balance.itemId === n.itemId && o.lot?.status !== "recalled" && !(o.lot?.expiresAt && o.lot.expiresAt <= now)).map((o) => {
        const store = stores.find((s) => s.id === o.balance.locationId)!;
        return { balanceId: o.balance.id, locationId: store.id, storeName: store.name, storeCode: store.code, central: !store.blockId, lotCode: o.lot?.code ?? null, expiresAt: o.lot?.expiresAt ?? null, free: o.balance.usable - o.balance.reserved };
      }).sort((a, b) => Number(b.locationId === n.locationId) - Number(a.locationId === n.locationId) || (a.expiresAt && b.expiresAt ? +a.expiresAt - +b.expiresAt : 0) || b.free - a.free),
      eta: positions.filter((p) => p.itemId === n.itemId && p.nextEta).map((p) => p.nextEta).sort()[0] ?? null,
    })),
    suggestions,
    stores: stores.map((s) => ({ id: s.id, name: s.name, code: s.code })),
    cost: contractor ? null : await usageCost(db, sql`m.work_order_id = ${workOrderId}`),
    canAllowCompletion: actor.role === "owner" || actor.role === "maintenance_admin",
    asOf: now,
  };
}

/** Cost of what was used, once each, with anything of unknown cost kept separate. */
export async function usageCost(conn: Db, where: ReturnType<typeof sql>) {
  const found = await rows<any>(conn, sql`
    select p.currency, coalesce(sum(case when m.type = 'consume' then 1 else -1 end * round(m.valued_qty * coalesce(m.unit_cost, 0) * 100)), 0)::float8 "costMinor",
      count(*) filter (where abs(m.custody) > m.valued_qty)::int "unknownLines"
    from stock_movements m join stock_pools p on p.id = m.pool_id where m.type in ('consume', 'consume_reversal') and ${where} group by 1 order by 1`);
  return found as Array<{ currency: string; costMinor: number; unknownLines: number }>;
}
