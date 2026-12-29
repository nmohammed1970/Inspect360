/** External Inventory: settings, stock owners, stores, items, batches and reorder levels. */
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { blocks, contacts, users } from "@shared/schema";
import { blockLocations } from "@shared/blockManagementSchema";
import {
  stockBalances, stockExceptions, stockItems, stockLocations, stockLots, stockPolicies, stockPoolBlocks, stockPools, stockSettings,
  type StockItem, type StockLocation,
} from "@shared/stockSchema";
import { LOCATION_TYPES, STOCK_ACTIONS, STOCK_ROLES, STOCK_TYPES, TRACEABILITY_MODES, fitsPrecision } from "@shared/stock";
import {
  assertUnits, fail, getStore, need, newScanCode, runCommand, seesLocation, zCost, zOperationId, zQty, zQtyOrZero, zText,
  type Command, type StockActor, type Tx,
} from "./core";
import { rows } from "./state";

const keysOf = <T extends object>(value: T) => Object.keys(value) as [string, ...string[]];
const zId = z.string().trim().min(1).max(80);
const zMaybeId = zId.nullish().or(z.literal("").transform(() => null));

// ---- Settings ----

export const settingsInput = z.object({
  operationId: zOperationId,
  roleActions: z.record(z.enum(keysOf(STOCK_ROLES)), z.array(z.enum(keysOf(STOCK_ACTIONS)))),
  approvalLimits: z.record(z.enum(keysOf(STOCK_ROLES)), z.number().int().min(0).nullable()),
  allowSelfApproval: z.boolean(),
  countEveryDays: z.number().int().min(0).max(3650),
  agedAfterDays: z.number().int().min(1).max(365),
  ivyDrafts: z.boolean(),
  escalationUserIds: z.array(zId).max(10),
  contractorsSeeAccess: z.boolean(),
});

export function saveSettings(actor: StockActor, body: unknown) {
  if (actor.role !== "owner") fail(403, "Only an owner can change these settings", "STOCK_FORBIDDEN");
  const { operationId, ...settings } = settingsInput.parse(body);
  return runCommand(actor, "settings", operationId, settings, async (command) => {
    if (settings.escalationUserIds.length) {
      const known = await command.tx.select({ id: users.id }).from(users)
        .where(and(eq(users.organizationId, actor.organizationId), inArray(users.id, settings.escalationUserIds), ne(users.role, "tenant"), ne(users.role, "contractor")));
      if (known.length !== new Set(settings.escalationUserIds).size) fail(400, "Choose people from your own team", "UNKNOWN_USER");
    }
    const value = { ...settings, approvalLimits: { ...settings.approvalLimits, owner: null } } as any;
    await command.tx.insert(stockSettings).values({ organizationId: actor.organizationId, settings: value, updatedBy: actor.userId })
      .onConflictDoUpdate({ target: stockSettings.organizationId, set: { settings: value, updatedBy: actor.userId, updatedAt: command.now } });
    await command.audit("settings", actor.organizationId, "update", "Changed External Inventory settings", { metadata: { before: actor.settings, after: value } });
    return { settings: value };
  });
}

// ---- Shared checks ----

export async function assertContact(tx: Tx, organizationId: string, id: string | null | undefined, label = "Supplier") {
  if (!id) return;
  const [row] = await tx.select({ id: contacts.id }).from(contacts).where(and(eq(contacts.id, id), eq(contacts.organizationId, organizationId)));
  if (!row) fail(404, `${label} not found`, "CONTACT_NOT_FOUND");
}
export async function assertColleague(tx: Tx, organizationId: string, id: string | null | undefined) {
  if (!id) return;
  const [row] = await tx.select({ role: users.role }).from(users).where(and(eq(users.id, id), eq(users.organizationId, organizationId)));
  if (!row || row.role === "tenant") fail(404, "Person not found", "UNKNOWN_USER");
}
async function assertBlocks(tx: Tx, actor: StockActor, ids: string[]) {
  if (!ids.length) return;
  const found = await tx.select({ id: blocks.id }).from(blocks).where(and(eq(blocks.organizationId, actor.organizationId), inArray(blocks.id, ids)));
  if (found.length !== new Set(ids).size || (actor.blockIds && ids.some((id) => !actor.blockIds!.has(id)))) fail(404, "Block not found", "BLOCK_NOT_FOUND");
}

/** Turns a unique-index clash into a sentence. */
async function unique<T>(message: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error: any) {
    if ((error?.code ?? error?.cause?.code) === "23505") fail(409, message, "DUPLICATE");
    throw error;
  }
}

/** Anything still tying stock to a store, item or owner. Archiving waits until this is empty. */
export async function openTies(tx: Tx, organizationId: string, by: { itemId?: string; locationIds?: string[]; poolId?: string }): Promise<string[]> {
  const item = by.itemId ?? null;
  const pool = by.poolId ?? null;
  const places = by.locationIds ? sql`in (${sql.join(by.locationIds.map((id) => sql`${id}`), sql`, `)})` : sql`is not null`;
  const [r] = await rows<any>(tx, sql`select
    (select count(*) from stock_balances where organization_id = ${organizationId} and (usable + quarantined + reserved) > 0
      and (${item}::varchar is null or item_id = ${item}) and (${pool}::varchar is null or pool_id = ${pool}) and location_id ${places})::int stock,
    (select count(*) from stock_transfers t join stock_balances b on b.id = t.from_balance_id where t.organization_id = ${organizationId} and t.status in ('requested', 'dispatched', 'part_received')
      and (${item}::varchar is null or t.item_id = ${item}) and (${pool}::varchar is null or t.pool_id = ${pool}) and (t.to_location_id ${places} or b.location_id ${places}))::int transfers,
    (select count(*) from stock_order_lines l join stock_orders o on o.id = l.order_id where l.organization_id = ${organizationId} and o.status in ('draft', 'submitted', 'approved', 'ordered', 'part_received')
      and (${item}::varchar is null or l.item_id = ${item}) and (${pool}::varchar is null or o.pool_id = ${pool}) and l.location_id ${places})::int orders,
    (select count(*) from stock_issues i join stock_balances b on b.id = i.balance_id where i.organization_id = ${organizationId} and i.qty > i.consumed + i.returned + i.written_off
      and (${item}::varchar is null or i.item_id = ${item}) and (${pool}::varchar is null or i.pool_id = ${pool}) and b.location_id ${places})::int custody,
    (select count(*) from stock_counts c where c.organization_id = ${organizationId} and c.status in ('counting', 'review') and ${item}::varchar is null
      and (${pool}::varchar is null or c.pool_id = ${pool}) and c.location_id ${places})::int counts,
    (select count(*) from stock_adjustments a join stock_balances b on b.id = a.balance_id where a.organization_id = ${organizationId} and a.status = 'pending'
      and (${item}::varchar is null or b.item_id = ${item}) and (${pool}::varchar is null or b.pool_id = ${pool}) and b.location_id ${places})::int adjustments`);
  const words: Record<string, string> = { stock: "stock on the shelf", transfers: "open transfers", orders: "open orders", custody: "materials still out on jobs", counts: "an open stocktake", adjustments: "adjustments awaiting approval" };
  return Object.keys(words).filter((key) => r[key] > 0).map((key) => words[key]);
}
const assertUntied = (what: string, ties: string[]) => {
  if (ties.length) fail(409, `${what} still has ${ties.join(", ")}. Clear that first.`, "STILL_IN_USE", { ties });
};

// ---- Stock owners ----

const poolInput = z.object({
  operationId: zOperationId,
  name: z.string().trim().min(1).max(160),
  clientContactId: zMaybeId,
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default("GBP"),
  blockIds: z.array(zId).max(500),
  status: z.enum(["active", "archived"]).default("active"),
});

export function savePool(actor: StockActor, id: string | null, body: unknown) {
  need(actor, "inventory.manage_locations");
  const { operationId, blockIds, ...input } = poolInput.parse(body);
  return runCommand(actor, "pool.save", operationId, { id, blockIds, ...input }, async (command) => {
    const { tx, organizationId } = command;
    await assertBlocks(tx, actor, blockIds);
    await assertContact(tx, organizationId, input.clientContactId, "Client");
    let poolId = id;
    if (id) {
      const [current] = await tx.select().from(stockPools).where(and(eq(stockPools.id, id), eq(stockPools.organizationId, organizationId)));
      if (!current) fail(404, "Stock owner not found", "POOL_NOT_FOUND");
      const [used] = await tx.select({ id: stockBalances.id }).from(stockBalances).where(eq(stockBalances.poolId, id)).limit(1);
      if (current.currency !== input.currency && used) fail(409, "The currency can't change once stock has been recorded", "CURRENCY_FIXED");
      if (input.status === "archived" && current.status !== "archived") assertUntied(current.name, await openTies(tx, organizationId, { poolId: id }));
      const kept = new Set(blockIds);
      const removed = (await tx.select().from(stockPoolBlocks).where(eq(stockPoolBlocks.poolId, id))).filter((link) => !kept.has(link.blockId));
      for (const link of removed) {
        const [store] = await tx.select().from(stockLocations).where(and(eq(stockLocations.poolId, id), eq(stockLocations.blockId, link.blockId), eq(stockLocations.status, "active"))).limit(1);
        if (store) fail(409, `${store.name} is in that block. Archive the store before removing the block.`, "BLOCK_IN_USE");
        const [waiting] = await rows<any>(tx, sql`select 1 from stock_reservations r join stock_requirements q on q.id = r.requirement_id where q.pool_id = ${id} and q.block_id = ${link.blockId} and r.qty > r.issued + r.released limit 1`);
        if (waiting) fail(409, "Stock is still reserved for a job in that block", "BLOCK_IN_USE");
      }
      await tx.update(stockPools).set({ ...input, updatedAt: command.now }).where(eq(stockPools.id, id));
      await tx.delete(stockPoolBlocks).where(eq(stockPoolBlocks.poolId, id));
    } else {
      const [made] = await unique("There is already a stock owner with that name", () =>
        tx.insert(stockPools).values({ ...input, organizationId, createdBy: actor.userId }).returning(),
      );
      poolId = made.id;
    }
    if (blockIds.length) await tx.insert(stockPoolBlocks).values([...new Set(blockIds)].map((blockId) => ({ poolId: poolId!, blockId, organizationId })));
    await command.audit("pool", poolId!, id ? "update" : "create", `${id ? "Changed" : "Added"} stock owner ${input.name}`, { metadata: { blockIds, status: input.status } });
    return { id: poolId! };
  });
}

// ---- Stores ----

const locationInput = z.object({
  operationId: zOperationId,
  poolId: zId,
  blockId: zMaybeId,
  blockLocationId: zMaybeId,
  parentId: zMaybeId,
  code: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(160),
  type: z.enum(keysOf(LOCATION_TYPES)).default("store"),
  stockable: z.boolean().default(true),
  responsibleUserId: zMaybeId,
  accessNotes: zText(2000),
});
export type LocationInput = Omit<z.infer<typeof locationInput>, "operationId">;

export async function writeLocation(command: Command, id: string | null, input: LocationInput) {
  const { tx, actor, organizationId } = command;
  const all = await tx.select().from(stockLocations).where(eq(stockLocations.organizationId, organizationId));
  const byId = new Map(all.map((row) => [row.id, row]));
  const current = id ? byId.get(id) : undefined;
  if (id && (!current || !seesLocation(actor, id))) fail(404, "Store not found", "STORE_NOT_FOUND");

  const [pool] = await tx.select().from(stockPools).where(and(eq(stockPools.id, input.poolId), eq(stockPools.organizationId, organizationId)));
  if (!pool || pool.status !== "active") fail(404, "Stock owner not found", "POOL_NOT_FOUND");
  if (input.blockId) {
    await assertBlocks(tx, actor, [input.blockId]);
    const [link] = await tx.select().from(stockPoolBlocks).where(and(eq(stockPoolBlocks.poolId, pool.id), eq(stockPoolBlocks.blockId, input.blockId)));
    if (!link) fail(409, `${pool.name} doesn't cover that block. Add the block to the stock owner first.`, "BLOCK_NOT_COVERED");
  } else if (actor.locationIds) {
    fail(403, "Only an owner or maintenance admin can add a central store", "STOCK_FORBIDDEN");
  }
  if (input.blockLocationId) {
    const [place] = await tx.select().from(blockLocations).where(and(eq(blockLocations.id, input.blockLocationId), eq(blockLocations.organizationId, organizationId)));
    if (!place || place.blockId !== input.blockId) fail(400, "Choose a place in the same block", "PLACE_NOT_IN_BLOCK");
  }
  await assertColleague(tx, organizationId, input.responsibleUserId);

  if (input.parentId) {
    const parent = byId.get(input.parentId);
    if (!parent || !seesLocation(actor, parent.id)) fail(404, "Store not found", "STORE_NOT_FOUND");
    if (parent.poolId !== input.poolId || parent.blockId !== (input.blockId ?? null)) fail(400, "A shelf or bin must belong to the same owner and block as the place it is in", "PARENT_MISMATCH");
    if (parent.status !== "active") fail(409, `${parent.name} is archived`, "STORE_ARCHIVED");
    for (let step: StockLocation | undefined = parent; step; step = step.parentId ? byId.get(step.parentId) : undefined) {
      if (step.id === id) fail(400, "A place can't be inside itself", "PARENT_CYCLE");
    }
    if (parent.stockable) {
      assertUntied(parent.name, await openTies(tx, organizationId, { locationIds: [parent.id] }));
      const [watched] = await tx.select().from(stockPolicies).where(and(eq(stockPolicies.locationId, parent.id), eq(stockPolicies.enabled, true))).limit(1);
      if (watched) fail(409, `${parent.name} has reorder levels set. Move them to a shelf or bin first.`, "STILL_IN_USE");
      await tx.update(stockLocations).set({ stockable: false, updatedAt: command.now }).where(eq(stockLocations.id, parent.id));
    }
  }

  const children = id ? all.filter((row) => row.parentId === id && row.status === "active") : [];
  if (children.length && input.stockable) fail(409, "Stock is kept in the places inside this one, not in it directly", "NOT_STOCKABLE");
  if (current && (current.poolId !== input.poolId || current.blockId !== (input.blockId ?? null) || (current.stockable && !input.stockable))) {
    if (children.length) fail(409, "Move or archive the places inside this one first", "HAS_CHILDREN");
    assertUntied(current.name, await openTies(tx, organizationId, { locationIds: [current.id] }));
    if (current.poolId !== input.poolId) {
      const [used] = await tx.select({ id: stockBalances.id }).from(stockBalances).where(eq(stockBalances.locationId, current.id)).limit(1);
      if (used) fail(409, "This store has history with its current owner. Add a new store for the other owner.", "STORE_HAS_HISTORY");
    }
  }

  const values = { ...input, blockId: input.blockId ?? null, blockLocationId: input.blockLocationId ?? null, parentId: input.parentId ?? null, responsibleUserId: input.responsibleUserId ?? null, accessNotes: input.accessNotes ?? null };
  const [saved] = await unique(`The reference ${input.code} is already used`, () =>
    id
      ? tx.update(stockLocations).set({ ...values, updatedAt: command.now }).where(eq(stockLocations.id, id)).returning()
      : tx.insert(stockLocations).values({ ...values, organizationId, scanCode: newScanCode(), createdBy: actor.userId }).returning(),
  );
  await command.audit("location", saved.id, id ? "update" : "create", `${id ? "Changed" : "Added"} store ${saved.name}`, { blockId: saved.blockId });
  return saved;
}

export function saveLocation(actor: StockActor, id: string | null, body: unknown) {
  need(actor, "inventory.manage_locations");
  const { operationId, ...input } = locationInput.parse(body);
  return runCommand(actor, "location.save", operationId, { id, ...input }, async (command) => ({ id: (await writeLocation(command, id, input)).id }));
}

const statusInput = z.object({ operationId: zOperationId, status: z.enum(["active", "archived"]) });

export function setLocationStatus(actor: StockActor, id: string, body: unknown) {
  need(actor, "inventory.manage_locations");
  const { operationId, status } = statusInput.parse(body);
  return runCommand(actor, "location.status", operationId, { id, status }, async (command) => {
    const { tx, organizationId } = command;
    const store = await getStore(tx, actor, id, false);
    if (status === "archived") {
      const [child] = await tx.select().from(stockLocations).where(and(eq(stockLocations.parentId, id), eq(stockLocations.status, "active"))).limit(1);
      if (child) fail(409, `Archive ${child.name} first`, "HAS_CHILDREN");
      assertUntied(store.name, await openTies(tx, organizationId, { locationIds: [id] }));
      await tx.update(stockPolicies).set({ enabled: false, updatedAt: command.now }).where(eq(stockPolicies.locationId, id));
      await tx.update(stockExceptions).set({ status: "resolved", resolvedAt: command.now }).where(and(eq(stockExceptions.locationId, id), eq(stockExceptions.status, "open")));
    }
    await tx.update(stockLocations).set({ status, updatedAt: command.now }).where(eq(stockLocations.id, id));
    await command.audit("location", id, status === "archived" ? "archive" : "restore", `${status === "archived" ? "Archived" : "Restored"} store ${store.name}`, { blockId: store.blockId });
    return { id, status };
  });
}

// ---- Items ----

const itemInput = z.object({
  operationId: zOperationId,
  version: z.number().int().optional(),
  sku: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(200),
  category: z.string().trim().min(1).max(80),
  stockType: z.enum(keysOf(STOCK_TYPES)).default("consumable"),
  baseUnit: z.string().trim().min(1).max(24).default("each"),
  precision: z.number().int().min(0).max(3).default(0),
  purchaseUnit: zText(24),
  purchaseQty: zQty.nullish(),
  description: zText(4000),
  photoUrl: zText(1000),
  manufacturer: zText(160),
  model: zText(160),
  partNumber: zText(160),
  supplierSku: zText(160),
  barcode: zText(80),
  supplierId: zMaybeId,
  alternateSupplierIds: z.array(zId).max(20).default([]),
  leadTimeDays: z.number().int().min(0).max(730).nullish(),
  estimatedUnitCost: zCost.nullish(),
  compatibleCategories: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
  critical: z.boolean().default(false),
  safetyCheck: z.boolean().default(false),
  handlingNotes: zText(4000),
  traceability: z.enum(keysOf(TRACEABILITY_MODES)).default("none"),
  expiryRequired: z.boolean().default(false),
});
export type ItemInput = Omit<z.infer<typeof itemInput>, "operationId" | "version">;

export async function writeItem(command: Command, id: string | null, input: ItemInput, version?: number): Promise<StockItem> {
  const { tx, actor, organizationId } = command;
  if (input.expiryRequired && input.traceability === "none") fail(400, "Items with an expiry date need batch or serial tracking", "TRACEABILITY_NEEDED");
  if (input.traceability === "serial" && input.precision !== 0) fail(400, "Items tracked by serial number are counted in whole units", "WRONG_PRECISION");
  if (!!input.purchaseUnit !== !!input.purchaseQty) fail(400, "Give both the pack name and how many are in it", "PACK_INCOMPLETE");
  if (input.purchaseQty && !fitsPrecision(input.purchaseQty, input.precision)) fail(400, "The pack size doesn't fit how this item is counted", "WRONG_PRECISION");
  for (const supplier of [input.supplierId, ...input.alternateSupplierIds]) await assertContact(tx, organizationId, supplier);

  let current: StockItem | undefined;
  if (id) {
    [current] = await tx.select().from(stockItems).where(and(eq(stockItems.id, id), eq(stockItems.organizationId, organizationId)));
    if (!current) fail(404, "Item not found", "ITEM_NOT_FOUND");
    if (version !== undefined && version !== current.version) fail(409, "Someone else changed this item. Reload it and try again.", "STALE_VERSION");
    const [used] = await tx.select({ id: stockBalances.id }).from(stockBalances).where(eq(stockBalances.itemId, id)).limit(1);
    const fixed = current.baseUnit !== input.baseUnit || current.precision !== input.precision || current.traceability !== input.traceability || current.expiryRequired !== input.expiryRequired;
    if (used && fixed) fail(409, "The unit and tracking can't change once stock has been recorded. Add a new item instead.", "UNIT_FIXED");
  }
  const values = { ...input, supplierId: input.supplierId ?? null };
  const [saved] = await unique(`The SKU ${input.sku}${input.barcode ? " or barcode" : ""} is already used`, () =>
    id
      ? tx.update(stockItems).set({ ...values, version: current!.version + 1, updatedAt: command.now }).where(eq(stockItems.id, id)).returning()
      : tx.insert(stockItems).values({ ...values, organizationId, scanCode: newScanCode(), createdBy: actor.userId }).returning(),
  );
  if (id) command.touched.add(id);
  await command.audit("item", saved.id, id ? "update" : "create", `${id ? "Changed" : "Added"} item ${saved.sku} ${saved.name}`, {
    metadata: current ? { before: Object.fromEntries(Object.entries(values).filter(([k, v]) => JSON.stringify((current as any)[k] ?? null) !== JSON.stringify(v ?? null)).map(([k]) => [k, (current as any)[k]])) } : {},
  });
  return saved;
}

export function saveItem(actor: StockActor, id: string | null, body: unknown) {
  need(actor, "inventory.manage_catalogue");
  const { operationId, version, ...input } = itemInput.parse(body);
  return runCommand(actor, "item.save", operationId, { id, version, ...input }, async (command) => ({ id: (await writeItem(command, id, input, version)).id }));
}

export function setItemStatus(actor: StockActor, id: string, body: unknown) {
  need(actor, "inventory.manage_catalogue");
  const { operationId, status } = statusInput.parse(body);
  return runCommand(actor, "item.status", operationId, { id, status }, async (command) => {
    const { tx, organizationId } = command;
    const item = await getItem(tx, organizationId, id);
    if (status === "archived") {
      assertUntied(item.name, await openTies(tx, organizationId, { itemId: id }));
      const [wanted] = await rows<any>(tx, sql`select 1 from stock_requirements where item_id = ${id} and status = 'open' limit 1`);
      if (wanted) fail(409, `${item.name} is still needed by an open job`, "STILL_IN_USE");
      const [planned] = await rows<any>(tx, sql`select 1 from ppm_plan_materials m join ppm_plans p on p.id = m.plan_id where m.item_id = ${id} and p.is_active limit 1`);
      if (planned) fail(409, `${item.name} is on a planned maintenance plan`, "STILL_IN_USE");
    }
    await tx.update(stockItems).set({ status, version: item.version + 1, updatedAt: command.now }).where(eq(stockItems.id, id));
    command.touched.add(id);
    await command.audit("item", id, status === "archived" ? "archive" : "restore", `${status === "archived" ? "Archived" : "Restored"} item ${item.sku}`);
    return { id, status };
  });
}

export async function getItem(tx: Tx, organizationId: string, id: string, active = false): Promise<StockItem> {
  const [item] = await tx.select().from(stockItems).where(and(eq(stockItems.id, id), eq(stockItems.organizationId, organizationId)));
  if (!item) fail(404, "Item not found", "ITEM_NOT_FOUND");
  if (active && item.status !== "active") fail(409, `${item.name} is archived`, "ITEM_ARCHIVED");
  return item;
}

// ---- Batches and serial numbers ----

export type LotInput = { code?: string | null; expiresAt?: Date | null };

/** The batch a receipt goes into. Refuses stock that must be tracked and isn't. */
export async function lotFor(tx: Tx, item: StockItem, poolId: string, input: LotInput, now: Date) {
  if (item.traceability === "none") {
    if (input.code) fail(400, `${item.name} isn't tracked by batch`, "LOT_NOT_USED");
    return null;
  }
  if (!input.code) fail(400, `Enter the ${item.traceability === "serial" ? "serial number" : "batch number"} for ${item.name}`, "LOT_NEEDED");
  const [known] = await tx.select().from(stockLots)
    .where(and(eq(stockLots.itemId, item.id), eq(stockLots.poolId, poolId), sql`upper(${stockLots.code}) = upper(${input.code})`));
  if (known) {
    if (input.expiresAt && known.expiresAt && +known.expiresAt !== +input.expiresAt) fail(409, `${known.code} is already recorded with a different expiry date`, "LOT_MISMATCH");
    if (known.status === "recalled") fail(409, `${known.code} has been recalled`, "LOT_BLOCKED");
    return known;
  }
  if (item.expiryRequired && !input.expiresAt) fail(400, `Enter the expiry date for ${item.name}`, "EXPIRY_NEEDED");
  const [made] = await tx.insert(stockLots).values({ organizationId: item.organizationId, poolId, itemId: item.id, code: input.code, expiresAt: input.expiresAt ?? null, createdAt: now }).returning();
  return made;
}

/** Stock from an expired or recalled batch never leaves the shelf for a job or another store. */
export async function assertLotUsable(tx: Tx, item: StockItem, lotId: string | null, now: Date) {
  if (!lotId) {
    if (item.traceability !== "none") fail(409, `${item.name} needs its batch or serial number recorded before it can be used`, "LOT_NEEDED");
    return;
  }
  const [lot] = await tx.select().from(stockLots).where(eq(stockLots.id, lotId));
  if (lot.status === "recalled") fail(409, `${lot.code} has been recalled and can't be used`, "LOT_BLOCKED");
  if (lot.expiresAt && lot.expiresAt <= now) fail(409, `${lot.code} has expired and can't be used`, "LOT_BLOCKED");
  if (item.expiryRequired && !lot.expiresAt) fail(409, `${lot.code} has no expiry date`, "EXPIRY_NEEDED");
}

// ---- Reorder levels ----

const policyInput = z.object({
  operationId: zOperationId,
  version: z.number().int().nullish(),
  itemId: zId,
  locationId: zId,
  enabled: z.boolean().default(true),
  reorderLevel: zQtyOrZero,
  targetLevel: zQtyOrZero,
  packSize: zQty.nullish(),
  minOrderQty: zQty.nullish(),
  leadTimeDays: z.number().int().min(0).max(730).nullish(),
  supplierId: zMaybeId,
  critical: z.boolean().default(false),
  ownerUserId: zMaybeId,
});
export type PolicyInput = Omit<z.infer<typeof policyInput>, "operationId" | "version">;

export async function writePolicy(command: Command, input: PolicyInput, version?: number | null) {
  const { tx, actor, organizationId } = command;
  const item = await getItem(tx, organizationId, input.itemId, true);
  const store = await getStore(tx, actor, input.locationId);
  if (input.enabled && input.targetLevel <= input.reorderLevel) fail(400, "The target must be higher than the reorder level", "TARGET_TOO_LOW");
  assertUnits(item, input.reorderLevel, input.targetLevel, input.packSize ?? 0, input.minOrderQty ?? 0);
  await assertContact(tx, organizationId, input.supplierId);
  await assertColleague(tx, organizationId, input.ownerUserId);
  const [current] = await tx.select().from(stockPolicies).where(and(eq(stockPolicies.itemId, item.id), eq(stockPolicies.locationId, store.id)));
  if (current && version != null && version !== current.version) fail(409, "Someone else changed these levels. Reload and try again.", "STALE_VERSION");
  const values = { ...input, supplierId: input.supplierId ?? null, ownerUserId: input.ownerUserId ?? null, updatedBy: actor.userId };
  const [saved] = current
    ? await tx.update(stockPolicies).set({ ...values, version: current.version + 1, updatedAt: command.now }).where(eq(stockPolicies.id, current.id)).returning()
    : await tx.insert(stockPolicies).values({ ...values, organizationId, poolId: store.poolId }).returning();
  command.touched.add(item.id);
  await command.audit("policy", saved.id, current ? "update" : "create", `Set reorder levels for ${item.sku} at ${store.name}`, {
    blockId: store.blockId,
    metadata: { before: current ? { reorderLevel: current.reorderLevel, targetLevel: current.targetLevel, enabled: current.enabled } : null, after: { reorderLevel: saved.reorderLevel, targetLevel: saved.targetLevel, enabled: saved.enabled } },
  });
  await command.emit("policy.changed", saved.id, { itemId: item.id, locationId: store.id, version: saved.version });
  return saved;
}

export function savePolicy(actor: StockActor, body: unknown) {
  need(actor, "inventory.policy.manage");
  const { operationId, version, ...input } = policyInput.parse(body);
  return runCommand(actor, "policy.save", operationId, { version, ...input }, async (command) => ({ id: (await writePolicy(command, input, version)).id }));
}

/** Deleting these records elsewhere in the app would orphan stock history. */
export async function stockUses(kind: "block" | "contact" | "asset" | "workOrder" | "maintenanceRequest", id: string): Promise<boolean> {
  const checks = {
    block: sql`exists (select 1 from stock_pool_blocks where block_id = ${id}) or exists (select 1 from stock_locations where block_id = ${id}) or exists (select 1 from stock_movements where block_id = ${id})`,
    contact: sql`exists (select 1 from stock_items where supplier_id = ${id} or ${id} = any(alternate_supplier_ids)) or exists (select 1 from stock_pools where client_contact_id = ${id}) or exists (select 1 from stock_orders where supplier_id = ${id}) or exists (select 1 from stock_policies where supplier_id = ${id}) or exists (select 1 from stock_movements where supplier_id = ${id})`,
    asset: sql`exists (select 1 from stock_movements where asset_id = ${id})`,
    workOrder: sql`exists (select 1 from stock_movements where work_order_id = ${id})`,
    maintenanceRequest: sql`exists (select 1 from stock_movements where maintenance_request_id = ${id})`,
  };
  const [row] = await rows<{ used: boolean }>(db, sql`select (${checks[kind]}) used`);
  return row.used;
}
