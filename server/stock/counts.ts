/** External Inventory: stocktakes. A count that went out of date while counting is refused, not merged. */
import { and, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { stockBalances, stockCountLines, stockCounts, stockItems, stockLocations, stockPolicies } from "@shared/stockSchema";
import { fromMilli } from "@shared/stock";
import {
  assertIndependent, assertUnits, ensureBalance, fail, getStore, move, need, readBalance, runCommand, seesLocation, zCost, zDate, zEvidence, zOperationId, zQtyOrZero, zText,
  type Command, type StockActor, type Tx,
} from "./core";
import { getItem, lotFor } from "./catalogue";

const zId = z.string().trim().min(1).max(80);

export async function loadCount(tx: Tx, actor: StockActor, id: string) {
  const [count] = await tx.select().from(stockCounts).where(and(eq(stockCounts.id, id), eq(stockCounts.organizationId, actor.organizationId)));
  if (!count || !seesLocation(actor, count.locationId)) fail(404, "Stocktake not found", "COUNT_NOT_FOUND");
  return { count, lines: await tx.select().from(stockCountLines).where(eq(stockCountLines.countId, id)) };
}

/** Records what the system expects now, for everything kept at the store. */
async function snapshot(command: Command, countId: string, locationId: string) {
  const { tx } = command;
  await tx.delete(stockCountLines).where(eq(stockCountLines.countId, countId));
  const watched = await tx.select().from(stockPolicies).innerJoin(stockItems, eq(stockItems.id, stockPolicies.itemId))
    .where(and(eq(stockPolicies.locationId, locationId), eq(stockPolicies.enabled, true), eq(stockItems.traceability, "none"), eq(stockItems.status, "active")));
  const [store] = await tx.select().from(stockLocations).where(eq(stockLocations.id, locationId));
  for (const row of watched) await ensureBalance(tx, row.stock_items, store, null);
  const balances = await tx.select().from(stockBalances).where(eq(stockBalances.locationId, locationId));
  const expected = balances.filter((b) => b.usable + b.quarantined > 0 || watched.some((w) => w.stock_items.id === b.itemId && !b.lotId));
  if (expected.length) {
    await tx.insert(stockCountLines).values(expected.map((b) => ({ countId, balanceId: b.id, expectedUsable: b.usable, expectedQuarantined: b.quarantined, physicalVersion: b.physicalVersion })));
  }
  return expected.length;
}

const startInput = z.object({ operationId: zOperationId, locationId: zId, scheduledFor: zDate.nullish(), note: zText(1000) });

export function startCount(actor: StockActor, body: unknown) {
  need(actor, "inventory.stocktake.count");
  const { operationId, ...input } = startInput.parse(body);
  return runCommand(actor, "count.start", operationId, input, async (command) => {
    const { tx, organizationId, now } = command;
    const store = await getStore(tx, actor, input.locationId);
    const later = !!input.scheduledFor && input.scheduledFor > now;
    if (!later) await assertNoneOpen(tx, store.id);
    const [count] = await tx.insert(stockCounts).values({
      organizationId, poolId: store.poolId, locationId: store.id, status: later ? "scheduled" : "counting", scheduledFor: input.scheduledFor ?? null, startedAt: later ? null : now, note: input.note ?? null, countedBy: later ? null : actor.userId, createdBy: actor.userId,
    }).returning();
    if (!later) await snapshot(command, count.id, store.id);
    await command.audit("count", count.id, later ? "schedule" : "start", `${later ? "Scheduled" : "Started"} a stocktake at ${store.name}`, { blockId: store.blockId });
    return { id: count.id, status: count.status };
  });
}

async function assertNoneOpen(tx: Tx, locationId: string, except = "") {
  const [open] = await tx.select().from(stockCounts).where(and(eq(stockCounts.locationId, locationId), inArray(stockCounts.status, ["counting", "review"]), ne(stockCounts.id, except)));
  if (open) fail(409, "A stocktake is already open for this store", "COUNT_OPEN", { countId: open.id });
}

const countActionInput = z.discriminatedUnion("action", [
  z.object({ operationId: zOperationId, action: z.literal("begin") }),
  z.object({
    operationId: zOperationId, action: z.literal("save"), submit: z.boolean().default(false),
    lines: z.array(z.object({ id: zId, usable: zQtyOrZero.nullable(), quarantined: zQtyOrZero.nullable(), reason: zText(500), evidenceUrls: zEvidence })).max(1000),
  }),
  /** Something on the shelf that the system didn't expect. */
  z.object({ operationId: zOperationId, action: z.literal("add"), itemId: zId, lotCode: zText(80), expiresAt: zDate.nullish() }),
  z.object({ operationId: zOperationId, action: z.literal("post"), note: zText(1000), unitCosts: z.record(z.string(), zCost).optional() }),
  z.object({ operationId: zOperationId, action: z.literal("reject"), note: z.string().trim().min(3).max(1000) }),
  z.object({ operationId: zOperationId, action: z.literal("cancel"), note: zText(1000) }),
]);

export function countAction(actor: StockActor, id: string, body: unknown) {
  const { operationId, ...input } = countActionInput.parse(body);
  need(actor, input.action === "post" || input.action === "reject" ? "inventory.stocktake.approve" : "inventory.stocktake.count");
  return runCommand(actor, "count.action", operationId, { id, ...input }, async (command) => {
    const { tx, organizationId, now } = command;
    const { count, lines } = await loadCount(tx, actor, id);
    const save = (set: Partial<typeof stockCounts.$inferInsert>) => tx.update(stockCounts).set({ ...set, updatedAt: now }).where(eq(stockCounts.id, id));
    const status = (...allowed: string[]) => {
      if (!allowed.includes(count.status)) fail(409, "That can't be done at this stage of the stocktake", "WRONG_STATUS", { status: count.status });
    };
    let outcome = count.status;

    if (input.action === "begin") {
      status("scheduled", "stale");
      await assertNoneOpen(tx, count.locationId, id);
      await getStore(tx, actor, count.locationId);
      await snapshot(command, id, count.locationId);
      await save({ status: (outcome = "counting"), startedAt: now, countedBy: actor.userId, submittedAt: null, reviewedBy: null });
    } else if (input.action === "add") {
      status("counting");
      const item = await getItem(tx, organizationId, input.itemId, true);
      const store = await getStore(tx, actor, count.locationId);
      const lot = await lotFor(tx, item, store.poolId, { code: input.lotCode, expiresAt: input.expiresAt }, now);
      const balance = await ensureBalance(tx, item, store, lot?.id ?? null);
      await tx.insert(stockCountLines).values({ countId: id, balanceId: balance.id, expectedUsable: balance.usable, expectedQuarantined: balance.quarantined, physicalVersion: balance.physicalVersion }).onConflictDoNothing();
      await save({});
    } else if (input.action === "save") {
      status("counting");
      const balances = await tx.select({ id: stockBalances.id, item: stockItems }).from(stockBalances).innerJoin(stockItems, eq(stockItems.id, stockBalances.itemId)).where(eq(stockBalances.locationId, count.locationId));
      for (const entry of input.lines) {
        const line = lines.find((l) => l.id === entry.id) ?? fail(404, "Line not found", "COUNT_NOT_FOUND");
        if ((entry.usable === null) !== (entry.quarantined === null)) fail(400, "Enter both figures for a line, or leave both empty", "COUNT_INCOMPLETE");
        assertUnits(balances.find((b) => b.id === line.balanceId)!.item, entry.usable ?? 0, entry.quarantined ?? 0);
        const changed = { countedUsable: entry.usable, countedQuarantined: entry.quarantined, reason: entry.reason ?? null, evidenceUrls: entry.evidenceUrls ?? line.evidenceUrls };
        await tx.update(stockCountLines).set(changed).where(eq(stockCountLines.id, line.id));
        Object.assign(line, changed);
      }
      await save({ countedBy: actor.userId });
      if (input.submit) {
        const counted = lines.filter((l) => l.countedUsable !== null);
        if (!counted.length) fail(400, "Count at least one line first", "NOTHING_COUNTED");
        const variances = counted.filter((l) => l.countedUsable !== l.expectedUsable || l.countedQuarantined !== l.expectedQuarantined);
        if (variances.some((l) => !l.reason)) fail(400, "Say why each different count differs", "REASON_NEEDED");
        if (await isStale(tx, counted)) outcome = "stale";
        else if (!variances.length) {
          // Nothing differs, so there is nothing to approve.
          await finish(command, count.locationId);
          outcome = "posted";
        } else outcome = "review";
        await save({ status: outcome, submittedAt: now, ...(outcome === "posted" ? { postedAt: now, reviewedBy: actor.userId } : {}) });
        await command.emit(`stocktake.${outcome === "posted" ? "posted" : outcome === "stale" ? "stale" : "discrepancy"}`, id, { locationId: count.locationId });
      }
    } else if (input.action === "post") {
      status("review");
      assertIndependent(actor, [count.countedBy]);
      const counted = lines.filter((l) => l.countedUsable !== null);
      if (await isStale(tx, counted)) {
        // Saved, so the screen shows why it can't be posted.
        await save({ status: (outcome = "stale"), reviewedBy: actor.userId });
        await command.emit("stocktake.stale", id, { locationId: count.locationId });
      } else {
        for (const line of counted) {
          const usable = line.countedUsable! - line.expectedUsable;
          const quarantined = line.countedQuarantined! - line.expectedQuarantined;
          if (!usable && !quarantined) continue;
          const balance = await readBalance(tx, line.balanceId);
          if (balance.usable + usable < balance.reserved) {
            const [item] = await tx.select().from(stockItems).where(eq(stockItems.id, balance.itemId));
            fail(409, `${fromMilli(balance.reserved)} × ${item.name} is reserved for jobs, more than was counted. Release reservations first.`, "BELOW_RESERVED", { balanceId: balance.id });
          }
          const cost = input.unitCosts?.[line.id];
          await move(command, balance, { type: "stocktake", usable, quarantined, countId: id, reason: "count", note: line.reason, evidenceUrls: line.evidenceUrls }, usable + quarantined > 0 && cost != null ? { valuedQty: usable + quarantined, unitCost: cost } : undefined);
        }
        await finish(command, count.locationId);
        await save({ status: (outcome = "posted"), reviewedBy: actor.userId, postedAt: now, note: input.note ?? count.note });
        await command.emit("stocktake.posted", id, { locationId: count.locationId });
      }
    } else if (input.action === "reject") {
      status("review");
      await snapshot(command, id, count.locationId);
      await save({ status: (outcome = "counting"), startedAt: now, submittedAt: null, note: input.note });
    } else {
      status("scheduled", "counting", "review", "stale");
      await save({ status: (outcome = "cancelled"), note: input.note ?? count.note });
    }
    await command.audit("count", id, input.action, `Stocktake: ${input.action}`, { metadata: { status: outcome } });
    return { id, status: outcome };
  });
}

/** True when any counted stock has physically moved since the count began. Reservations don't matter. */
async function isStale(tx: Tx, lines: Array<typeof stockCountLines.$inferSelect>) {
  const current = await tx.select().from(stockBalances).where(inArray(stockBalances.id, lines.map((l) => l.balanceId)));
  return lines.some((l) => current.find((b) => b.id === l.balanceId)!.physicalVersion !== l.physicalVersion);
}

async function finish(command: Command, locationId: string) {
  await command.tx.update(stockLocations).set({ lastCountedAt: command.now }).where(eq(stockLocations.id, locationId));
}
