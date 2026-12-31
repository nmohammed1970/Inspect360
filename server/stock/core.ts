/**
 * External Inventory: who may do what, and the one safe way to change stock.
 *
 * Every change runs through `runCommand`: one database transaction, one organisation at a time,
 * recorded under the caller's operation id so a repeat returns the first result. Inside it, stock
 * only moves through `move`, which writes the ledger row and its projection together.
 */
import { createHash, randomBytes } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { bmAuditEvents } from "@shared/blockManagementSchema";
import { ivyEvents } from "@shared/ivySchema";
import { blocks, contacts, organizations, users } from "@shared/schema";
import {
  stockBalances, stockLocations, stockMovements, stockOperations, stockPoolBlocks, stockPools, stockSettings,
  type StockBalance, type StockItem, type StockLocation,
} from "@shared/stockSchema";
import {
  DEFAULT_STOCK_SETTINGS, actionsForRole, averageCost, fitsPrecision, fromCost, fromMilli, toCost, toMilli,
  type MovementType, type StockAction, type StockSettings,
} from "@shared/stock";
import { contactIdsForUser } from "../workOrderAccess";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Db = Tx | typeof db;

export function fail(status: number, message: string, code?: string, details?: unknown): never {
  throw Object.assign(new Error(message), { status, code, details });
}

// ---- Who is asking ----

export type StockActor = {
  /** Null = the system itself. */
  userId: string | null;
  organizationId: string;
  role: string;
  actions: Set<StockAction>;
  settings: StockSettings;
  /** Blocks this person manages. Null = every block. */
  blockIds: Set<string> | null;
  /** Stores this person may work in. Null = every store. */
  locationIds: Set<string> | null;
  contactIds: string[];
};

export async function loadSettings(organizationId: string, conn: Db = db): Promise<StockSettings> {
  const [row] = await conn.select().from(stockSettings).where(eq(stockSettings.organizationId, organizationId));
  return { ...DEFAULT_STOCK_SETTINGS, ...(row?.settings ?? {}) };
}

export async function inventoryEnabled(organizationId: string, conn: Db = db): Promise<boolean> {
  const [org] = await conn
    .select({ on: sql<boolean>`${organizations.blockManagementEnabled} and ${organizations.bmInventoryEnabled}` })
    .from(organizations)
    .where(eq(organizations.id, organizationId));
  return !!org?.on;
}

export const systemActor = async (organizationId: string): Promise<StockActor> => ({
  userId: null,
  organizationId,
  role: "system",
  actions: actionsForRole("owner", { roleActions: {} }),
  settings: await loadSettings(organizationId),
  blockIds: null,
  locationIds: null,
  contactIds: [],
});

/** Reads the person's current role and stores on every request, so a removed right stops at once. */
export async function loadActor(userId: string): Promise<StockActor> {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user?.organizationId) fail(403, "No organization found");
  const organizationId = user.organizationId;
  if (!(await inventoryEnabled(organizationId))) fail(403, "External Inventory is turned off", "BM_SUBFLAG_OFF");
  const role = user.role ?? "";
  const settings = await loadSettings(organizationId);
  const base = { userId, organizationId, role, settings, actions: actionsForRole(role, settings), contactIds: [] as string[] };
  if (role === "owner" || role === "maintenance_admin" || role === "compliance") {
    return { ...base, blockIds: null, locationIds: null };
  }
  const managed = await db
    .select({ id: blocks.id })
    .from(blocks)
    .where(and(eq(blocks.organizationId, organizationId), eq(blocks.managerUserId, userId)));
  const blockIds = new Set(managed.map((block) => block.id));
  const staffContacts = await db.select().from(contacts).where(eq(contacts.organizationId, organizationId));
  return {
    ...base,
    blockIds,
    locationIds: role === "clerk" ? await storesFor(organizationId, userId, blockIds) : new Set(),
    contactIds: contactIdsForUser(userId, user.email, staffContacts),
  };
}

/** A block manager's stores: in their blocks, central stores serving those blocks, and any they run. */
async function storesFor(organizationId: string, userId: string, blockIds: Set<string>) {
  const [locations, links] = await Promise.all([
    db.select().from(stockLocations).where(eq(stockLocations.organizationId, organizationId)),
    db.select().from(stockPoolBlocks).where(eq(stockPoolBlocks.organizationId, organizationId)),
  ]);
  const pools = new Set(links.filter((link) => blockIds.has(link.blockId)).map((link) => link.poolId));
  const byId = new Map(locations.map((location) => [location.id, location]));
  const runs = (location: StockLocation | undefined): boolean =>
    !!location && (location.responsibleUserId === userId || (!!location.parentId && runs(byId.get(location.parentId))));
  return new Set(
    locations
      .filter((l) => (l.blockId ? blockIds.has(l.blockId) : pools.has(l.poolId)) || runs(l))
      .map((l) => l.id),
  );
}

export function need(actor: StockActor, action: StockAction) {
  if (!actor.actions.has(action)) fail(403, "You don't have permission to do that", "STOCK_FORBIDDEN");
}

/** The same answer for "doesn't exist" and "not yours", so nothing leaks. */
export const seesLocation = (actor: StockActor, locationId: string | null | undefined) =>
  !!locationId && (!actor.locationIds || actor.locationIds.has(locationId));

export async function getStore(tx: Db, actor: StockActor, locationId: string, forStock = true): Promise<StockLocation> {
  const [row] = seesLocation(actor, locationId)
    ? await tx
        .select()
        .from(stockLocations)
        .where(and(eq(stockLocations.id, locationId), eq(stockLocations.organizationId, actor.organizationId)))
    : [];
  if (!row) fail(404, "Store not found", "STORE_NOT_FOUND");
  if (forStock && row.status !== "active") fail(409, `${row.name} is archived`, "STORE_ARCHIVED");
  if (forStock && !row.stockable) fail(409, `${row.name} only groups other places. Choose the shelf or bin inside it.`, "NOT_STOCKABLE");
  return row;
}

export async function getBalance(tx: Db, actor: StockActor, balanceId: string): Promise<StockBalance> {
  const [row] = await tx
    .select()
    .from(stockBalances)
    .where(and(eq(stockBalances.id, balanceId), eq(stockBalances.organizationId, actor.organizationId)));
  if (!row || !seesLocation(actor, row.locationId)) fail(404, "Stock not found", "STOCK_NOT_FOUND");
  return row;
}

/** Another person must decide, unless the owner has allowed otherwise. */
export function assertIndependent(actor: StockActor, authors: Array<string | null | undefined>) {
  if (!actor.settings.allowSelfApproval && authors.includes(actor.userId)) {
    fail(403, "Someone else needs to approve this. An owner can allow self-approval in External Inventory settings.", "SELF_APPROVAL");
  }
}

// ---- Commands ----

export type Command = {
  tx: Tx;
  actor: StockActor;
  organizationId: string;
  operationId: string;
  now: Date;
  /** Items whose alerts need another look before the command commits. */
  touched: Set<string>;
  movementIds: string[];
  /** Adds a scoped event to the outbox, in this transaction. */
  emit(type: string, recordId: string, payload?: Record<string, unknown>): Promise<void>;
  audit(entity: string, entityId: string, action: string, summary: string, extra?: { blockId?: string | null; metadata?: Record<string, unknown> }): Promise<void>;
};

export const zOperationId = z.string().trim().min(8).max(80);
export const newOperationId = (prefix = "sys") => `${prefix}-${randomBytes(12).toString("hex")}`;
export const newScanCode = () => randomBytes(12).toString("base64url");

/** Waits for any other stock change in the organisation to finish. Held until the transaction ends. */
export const lockStock = (tx: Tx, organizationId: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`stock:${organizationId}`}, 0))`);

function hashPayload(payload: unknown) {
  const stable = (value: any): any =>
    Array.isArray(value)
      ? value.map(stable)
      : value && typeof value === "object" && !(value instanceof Date)
        ? Object.fromEntries(Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => [k, stable(value[k])]))
        : value;
  return createHash("sha256").update(JSON.stringify(stable(payload)) ?? "").digest("hex");
}

/** Lets a test stop a command part-way, to prove nothing is left half done. */
export const faults: { beforeProjection?: () => void } = {};

type AfterChange = (command: Command) => Promise<void>;
let afterChange: AfterChange = async () => {};
/** state.ts registers the alert check here, so every command ends with it. */
export const onStockChange = (fn: AfterChange) => void (afterChange = fn);

let afterCommit: (organizationId: string) => void = () => {};
/** events.ts registers here to send urgent alerts without waiting for the next tick. */
export const onUrgentCommit = (fn: typeof afterCommit) => void (afterCommit = fn);

export async function runCommand<T extends Record<string, unknown>>(
  actor: StockActor,
  name: string,
  operationId: string,
  payload: unknown,
  work: (command: Command) => Promise<T>,
): Promise<T & { operationId: string; movementIds: string[]; replayed?: boolean }> {
  zOperationId.parse(operationId);
  const { organizationId } = actor;
  const payloadHash = hashPayload(payload);
  let urgent = false;
  const outcome = await db.transaction(async (tx) => {
    await lockStock(tx, organizationId);
    const [earlier] = await tx
      .select()
      .from(stockOperations)
      .where(and(eq(stockOperations.organizationId, organizationId), eq(stockOperations.operationId, operationId)));
    if (earlier) {
      if (earlier.command !== name || earlier.payloadHash !== payloadHash || earlier.actorUserId !== actor.userId) {
        fail(409, "This reference was already used for something else", "OPERATION_REUSED");
      }
      return { ...(earlier.result as any), replayed: true };
    }

    let events = 0;
    const command: Command = {
      tx,
      actor,
      organizationId,
      operationId,
      now: new Date(),
      touched: new Set(),
      movementIds: [],
      async emit(eventType, recordId, data = {}) {
        if (data.severity === "urgent") urgent = true;
        await tx
          .insert(ivyEvents)
          .values({
            organizationId,
            eventType: `inventory.${eventType}`,
            source: "external_inventory",
            sourceRecordId: recordId,
            actorType: actor.userId ? "user" : "system",
            actorId: actor.userId,
            correlationId: operationId,
            idempotencyKey: `stock:${operationId}:${events++}:${eventType}`,
            payloadJson: data,
            receivedAt: command.now,
          })
          .onConflictDoNothing();
      },
      async audit(entity, entityId, action, summary, extra = {}) {
        await tx.insert(bmAuditEvents).values({
          organizationId,
          blockId: extra.blockId ?? null,
          actorUserId: actor.userId,
          entityType: `stock_${entity}`,
          entityId,
          action,
          summary,
          metadata: { operationId, ...extra.metadata },
          createdAt: command.now,
        });
      },
    };
    const result = await work(command);
    await afterChange(command);
    const full = JSON.parse(JSON.stringify({ ...result, operationId, movementIds: command.movementIds }));
    await tx.insert(stockOperations).values({ organizationId, operationId, command: name, payloadHash, result: full, actorUserId: actor.userId });
    return full;
  });
  if (urgent) afterCommit(organizationId);
  return outcome;
}

// ---- Moving stock ----

export async function ensureBalance(tx: Tx, item: StockItem, location: StockLocation, lotId: string | null): Promise<StockBalance> {
  const match = and(
    eq(stockBalances.itemId, item.id),
    eq(stockBalances.locationId, location.id),
    sql`coalesce(${stockBalances.lotId}, '') = ${lotId ?? ""}`,
  );
  const [found] = await tx.select().from(stockBalances).where(match);
  if (found) return found;
  const [made] = await tx
    .insert(stockBalances)
    .values({ organizationId: item.organizationId, poolId: location.poolId, itemId: item.id, locationId: location.id, lotId })
    .returning();
  return made;
}

type Movement = Partial<typeof stockMovements.$inferInsert> & { type: MovementType };

/**
 * Writes one ledger row and applies it to the balance. `cost` says how much of the quantity has a
 * known cost; for stock leaving, leave it out and the balance's own average is used.
 */
export async function move(
  command: Command,
  balance: StockBalance,
  change: Movement,
  cost?: { valuedQty: number; unitCost: number },
): Promise<{ balance: StockBalance; movementId: string; valuedQty: number; unitCost: number }> {
  const { tx } = command;
  const usable = change.usable ?? 0;
  const quarantined = change.quarantined ?? 0;
  const reserved = change.reserved ?? 0;
  const physical = usable + quarantined;
  const next = {
    usable: balance.usable + usable,
    quarantined: balance.quarantined + quarantined,
    reserved: balance.reserved + reserved,
  };
  if (next.usable < 0 || next.quarantined < 0 || next.reserved < 0 || next.usable < next.reserved) {
    fail(409, "There isn't enough stock for that. The figures have been refreshed.", "INSUFFICIENT_STOCK", {
      usable: fromMilli(balance.usable),
      quarantined: fromMilli(balance.quarantined),
      reserved: fromMilli(balance.reserved),
      free: fromMilli(balance.usable - balance.reserved),
    });
  }

  let { valuedQty, unitCost } = cost ?? { valuedQty: 0, unitCost: 0 };
  let valuedAfter = balance.valuedQty;
  let costAfter = balance.unitCost;
  if (change.type === "revalue") {
    valuedAfter = valuedQty;
    costAfter = unitCost;
  } else if (physical > 0) {
    costAfter = valuedQty > 0 ? averageCost(balance.valuedQty, balance.unitCost, valuedQty, unitCost) : balance.unitCost;
    valuedAfter = balance.valuedQty + valuedQty;
  } else if (physical < 0) {
    valuedQty = Math.min(balance.valuedQty, -physical);
    unitCost = balance.unitCost;
    valuedAfter = balance.valuedQty - valuedQty;
  }

  const [row] = await tx
    .insert(stockMovements)
    .values({
      ...change,
      organizationId: command.organizationId,
      operationId: command.operationId,
      poolId: balance.poolId,
      itemId: balance.itemId,
      balanceId: balance.id,
      locationId: balance.locationId,
      lotId: balance.lotId,
      valuedQty,
      unitCost: valuedQty > 0 ? unitCost : null,
      actorUserId: command.actor.userId,
      effectiveAt: change.effectiveAt ?? command.now,
    })
    .returning({ id: stockMovements.id });
  faults.beforeProjection?.();
  const [updated] = await tx
    .update(stockBalances)
    .set({
      ...next,
      valuedQty: valuedAfter,
      unitCost: costAfter,
      version: balance.version + 1,
      physicalVersion: balance.physicalVersion + (usable || quarantined ? 1 : 0),
      updatedAt: command.now,
    })
    .where(and(eq(stockBalances.id, balance.id), eq(stockBalances.version, balance.version)))
    .returning();
  if (!updated) fail(409, "This stock changed at the same moment. Try again.", "STOCK_CHANGED");
  command.touched.add(balance.itemId);
  command.movementIds.push(row.id);
  return { balance: updated, movementId: row.id, valuedQty, unitCost };
}

export const readBalance = async (tx: Tx, id: string) =>
  (await tx.select().from(stockBalances).where(eq(stockBalances.id, id)))[0];

// ---- Input and output ----

/** A quantity above zero, turned into exact thousandths. */
export const zQty = z.union([z.string(), z.number()]).transform((value, ctx) => {
  const milli = toMilli(value);
  if (milli === null || milli <= 0) {
    ctx.addIssue({ code: "custom", message: "Enter a quantity above zero, with up to three decimal places" });
    return z.NEVER;
  }
  return milli;
});
export const zQtyOrZero = z.union([z.string(), z.number()]).transform((value, ctx) => {
  const milli = toMilli(value);
  if (milli === null || milli < 0) {
    ctx.addIssue({ code: "custom", message: "Enter zero or more, with up to three decimal places" });
    return z.NEVER;
  }
  return milli;
});
export const zCost = z.union([z.string(), z.number()]).transform((value, ctx) => {
  const cost = toCost(value);
  if (cost === null || cost < 0) {
    ctx.addIssue({ code: "custom", message: "Enter a cost of zero or more, with up to four decimal places" });
    return z.NEVER;
  }
  return cost;
});
export const zDate = z.union([z.string(), z.date()]).transform((value, ctx) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    ctx.addIssue({ code: "custom", message: "Enter a valid date" });
    return z.NEVER;
  }
  return date;
});
export const zText = (max = 1000) => z.string().trim().max(max).transform((value) => value || null).nullish();
/** Links to files kept by the app's own upload service. */
export const zEvidence = z.array(z.string().trim().max(1000).regex(/^(\/|https?:\/\/)/, "Use an uploaded file")).max(10).optional();

export function assertUnits(item: StockItem, ...quantities: number[]) {
  if (quantities.every((qty) => fitsPrecision(qty, item.precision))) return;
  fail(400, item.precision ? `${item.name} is counted to ${item.precision} decimal place${item.precision === 1 ? "" : "s"}` : `${item.name} is counted in whole units (${item.baseUnit})`, "WRONG_PRECISION");
}

const QTY_KEYS = new Set([
  "qty", "usable", "quarantined", "reserved", "free", "onHand", "inbound", "inTransit", "unmet", "position", "suggested",
  "reorderLevel", "targetLevel", "packSize", "minOrderQty", "purchaseQty", "custody", "transit", "requested", "approved",
  "ordered", "outstanding", "receivedUsable", "receivedQuarantined", "refused", "cancelled", "received", "settled", "issued",
  "released", "remaining", "consumed", "returned", "returnedDamaged", "writtenOff", "expectedUsable", "expectedQuarantined",
  "countedUsable", "countedQuarantined", "delta", "valuedQty", "unvaluedQty", "used", "upcoming", "variance",
]);
const COST_KEYS = new Set(["unitCost", "estimatedUnitCost"]);
/** Never sent to someone without the cost permission. */
const MONEY_KEYS = new Set([...COST_KEYS, "valueMinor", "costMinor", "estimateMinor", "receivedMinor", "varianceMinor", "valuedQty", "unvaluedQty", "valuedLeft", "costCoverage"]);

/** Turns exact internal figures into plain numbers, and removes costs the person may not see. */
export function wire(value: any, actor: StockActor): any {
  const costs = actor.actions.has("inventory.cost.view");
  const walk = (node: any): any => {
    if (Array.isArray(node)) return node.map(walk);
    if (!node || typeof node !== "object" || node instanceof Date) return node;
    const out: any = {};
    for (const [key, child] of Object.entries(node)) {
      if (!costs && MONEY_KEYS.has(key)) continue;
      if (key === "valuedLeft") continue;
      out[key] = typeof child !== "number" ? walk(child) : QTY_KEYS.has(key) ? fromMilli(child) : COST_KEYS.has(key) ? fromCost(child) : child;
    }
    return out;
  };
  return walk(value);
}

export async function poolIdsForBlock(conn: Db, organizationId: string, blockId: string): Promise<string[]> {
  const rows = await conn
    .select({ id: stockPools.id })
    .from(stockPoolBlocks)
    .innerJoin(stockPools, eq(stockPools.id, stockPoolBlocks.poolId))
    .where(and(eq(stockPoolBlocks.blockId, blockId), eq(stockPools.organizationId, organizationId), eq(stockPools.status, "active")));
  return rows.map((row) => row.id);
}
