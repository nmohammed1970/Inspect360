/** External Inventory: everything the screens read. Each function applies the person's own stores first. */
import { and, desc, eq, gte, inArray, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { blocks, contacts, users } from "@shared/schema";
import { bmAuditEvents } from "@shared/blockManagementSchema";
import {
  stockAdjustments, stockBalances, stockCountLines, stockCounts, stockDrafts, stockExceptions, stockItems, stockLocations, stockLots, stockMovements,
  stockOrderLines, stockOrders, stockPoolBlocks, stockPools, stockTransfers,
  type StockLocation,
} from "@shared/stockSchema";
import { OPEN_ORDER_STATUSES, suggestPolicy } from "@shared/stock";
import { fail, need, seesLocation, type StockActor } from "./core";
import { storesForBlock, usageCost } from "./jobs";
import { approvalProblem, estimate } from "./orders";
import { at, loadPositions, milli, requirementState, rows, type Position } from "./state";

export type Place = StockLocation & { path: string; blockName: string | null; poolName: string };
type Person = { id: string; firstName: string | null; lastName: string | null; email: string | null; role: string | null };
const nameOf = (person?: Pick<Person, "firstName" | "lastName" | "email">) => (person ? [person.firstName, person.lastName].filter(Boolean).join(" ") || person.email || "Unknown" : null);
export const contactName = (c?: { companyName: string | null; firstName: string; lastName: string } | null) => (c ? c.companyName || `${c.firstName} ${c.lastName}`.trim() : null);

/** Names for every id a screen may show, limited to the stores this person may see. */
export async function directory(actor: StockActor) {
  const org = actor.organizationId;
  const [pools, links, stores, items, blockRows, people, suppliers] = await Promise.all([
    db.select().from(stockPools).where(eq(stockPools.organizationId, org)),
    db.select().from(stockPoolBlocks).where(eq(stockPoolBlocks.organizationId, org)),
    db.select().from(stockLocations).where(eq(stockLocations.organizationId, org)),
    db.select().from(stockItems).where(eq(stockItems.organizationId, org)).orderBy(stockItems.name),
    db.select({ id: blocks.id, name: blocks.name }).from(blocks).where(eq(blocks.organizationId, org)).orderBy(blocks.name),
    db.select({ id: users.id, firstName: users.firstName, lastName: users.lastName, email: users.email, role: users.role }).from(users).where(eq(users.organizationId, org)),
    db.select().from(contacts).where(eq(contacts.organizationId, org)),
  ]);
  const poolById = new Map(pools.map((p) => [p.id, p]));
  const blockById = new Map(blockRows.map((b) => [b.id, b.name]));
  const rawById = new Map(stores.map((s) => [s.id, s]));
  const pathOf = (store: StockLocation): string => {
    const parent = store.parentId ? rawById.get(store.parentId) : undefined;
    return parent ? `${pathOf(parent)} › ${store.name}` : `${store.blockId ? blockById.get(store.blockId) : "Central store"} › ${store.name}`;
  };
  const places = stores
    .filter((store) => seesLocation(actor, store.id))
    .map((store): Place => ({ ...store, path: pathOf(store), blockName: store.blockId ? (blockById.get(store.blockId) ?? null) : null, poolName: poolById.get(store.poolId)?.name ?? "" }))
    .sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
  const visiblePools = new Set(places.map((p) => p.poolId));
  const personById = new Map(people.map((p) => [p.id, p]));
  const contactById = new Map(suppliers.map((c) => [c.id, c]));
  return {
    pools: pools.filter((p) => !actor.locationIds || visiblePools.has(p.id) || links.some((l) => l.poolId === p.id && actor.blockIds?.has(l.blockId))),
    links,
    places,
    placeById: new Map(places.map((p) => [p.id, p])),
    items,
    itemById: new Map(items.map((i) => [i.id, i])),
    poolById,
    blocks: blockRows.filter((b) => !actor.blockIds || actor.blockIds.has(b.id)),
    blockById,
    people,
    personName: (id: string | null | undefined) => (id ? nameOf(personById.get(id)) ?? "Former user" : null),
    suppliers,
    supplierName: (id: string | null | undefined) => contactName(id ? contactById.get(id) : null),
  };
}
type Directory = Awaited<ReturnType<typeof directory>>;

export const filterInput = z.object({
  q: z.string().trim().max(200).optional(),
  poolId: z.string().optional(),
  blockId: z.string().optional(),
  locationId: z.string().optional(),
  category: z.string().optional(),
  supplierId: z.string().optional(),
  itemId: z.string().optional(),
  level: z.enum(["out", "low", "healthy", "unmonitored", "shortage", "attention"]).optional(),
  critical: z.enum(["true"]).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  type: z.string().optional(),
  workOrderId: z.string().optional(),
  assetId: z.string().optional(),
  actorId: z.string().optional(),
  status: z.string().optional(),
  sort: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type Filter = z.infer<typeof filterInput>;

/** The stores a filter covers. "This block" includes the central stores that serve it. */
export function placesFor(actor: StockActor, dir: Directory, filter: Pick<Filter, "poolId" | "blockId" | "locationId">): Place[] {
  if (filter.blockId && actor.blockIds && !actor.blockIds.has(filter.blockId)) fail(404, "Block not found", "BLOCK_NOT_FOUND");
  const inside = new Set<string>();
  if (filter.locationId) {
    if (!dir.placeById.has(filter.locationId)) fail(404, "Store not found", "STORE_NOT_FOUND");
    const add = (id: string) => {
      inside.add(id);
      dir.places.filter((p) => p.parentId === id).forEach((p) => add(p.id));
    };
    add(filter.locationId);
  }
  const serving = new Set(dir.links.filter((l) => l.blockId === filter.blockId).map((l) => l.poolId));
  return dir.places.filter((p) =>
    (!filter.poolId || p.poolId === filter.poolId) && (!filter.locationId || inside.has(p.id)) && (!filter.blockId || p.blockId === filter.blockId || (!p.blockId && serving.has(p.poolId))));
}

const matches = (q: string | undefined, ...fields: Array<string | null | undefined>) => !q || q.toLowerCase().split(/\s+/).every((word) => fields.some((f) => f?.toLowerCase().includes(word)));

/** What stock is worth where the cost is known, and how much has no known cost. */
async function values(actor: StockActor, locationIds: string[]) {
  if (!actor.actions.has("inventory.cost.view") || !locationIds.length) return new Map<string, { valueMinor: number; unvaluedQty: number }>();
  const found = await rows<any>(db, sql`
    select item_id, location_id, sum(round(valued_qty * unit_cost * 100))::float8 value_minor, ${milli(sql`sum(usable + quarantined - valued_qty)`)} unvalued
    from stock_balances where organization_id = ${actor.organizationId} and location_id in (${sql.join(locationIds.map((id) => sql`${id}`), sql`, `)}) group by 1, 2`);
  return new Map(found.map((r) => [`${r.item_id}:${r.location_id}`, { valueMinor: r.value_minor as number, unvaluedQty: r.unvalued as number }]));
}

export async function stockRows(actor: StockActor, dir: Directory, filter: Filter) {
  const places = placesFor(actor, dir, filter);
  const positions = await loadPositions(db, actor.organizationId, { locationIds: places.map((p) => p.id), ...(filter.itemId ? { itemIds: [filter.itemId] } : {}) });
  const worth = await values(actor, places.map((p) => p.id));
  const placed = await openOrderIndex(actor.organizationId);
  return positions
    .map((p: Position) => {
      const item = dir.itemById.get(p.itemId)!;
      const place = dir.placeById.get(p.locationId)!;
      const supplierId = p.policy?.supplierId ?? item.supplierId;
      return {
        key: `${p.itemId}:${p.locationId}`, itemId: p.itemId, locationId: p.locationId, sku: item.sku, name: item.name, category: item.category, stockType: item.stockType, baseUnit: item.baseUnit, itemStatus: item.status, photoUrl: item.photoUrl,
        poolId: p.poolId, poolName: place.poolName, currency: dir.poolById.get(p.poolId)!.currency, blockId: p.blockId, path: place.path, storeName: place.name, storeStatus: place.status,
        onHand: p.onHand, usable: p.usable, quarantined: p.quarantined, reserved: p.reserved, free: p.free, inTransit: p.inTransit, ordered: p.ordered, inbound: p.inbound, unmet: p.unmet, position: p.position, suggested: p.suggested,
        reorderLevel: p.policy?.enabled ? p.policy.reorderLevel : null, targetLevel: p.policy?.enabled ? p.policy.targetLevel : null, level: p.level, needsOrder: p.needsOrder, allReserved: p.level === "out" && p.usable > 0,
        critical: item.critical || !!p.policy?.critical, supplierId, supplierName: dir.supplierName(supplierId), leadTimeDays: p.policy?.leadTimeDays ?? item.leadTimeDays, nextEta: p.nextEta, openOrder: placed.get(`${p.itemId}:${p.locationId}`) ?? null,
        ...(worth.get(`${p.itemId}:${p.locationId}`) ?? {}),
      };
    })
    .filter((r) =>
      (r.itemStatus === "active" || r.onHand > 0) && (!filter.category || r.category === filter.category) && (!filter.supplierId || r.supplierId === filter.supplierId) && (!filter.critical || r.critical) &&
      (!filter.level || (filter.level === "shortage" ? r.unmet > 0 : filter.level === "attention" ? r.level === "low" || r.level === "out" || r.unmet > 0 : r.level === filter.level)) &&
      matches(filter.q, r.sku, r.name, r.category, r.path, r.supplierName, dir.itemById.get(r.itemId)!.barcode, dir.itemById.get(r.itemId)!.partNumber));
}

async function openOrderIndex(organizationId: string) {
  const found = await db.select({ itemId: stockOrderLines.itemId, locationId: stockOrderLines.locationId, id: stockOrders.id, number: stockOrders.number, status: stockOrders.status }).from(stockOrderLines)
    .innerJoin(stockOrders, eq(stockOrders.id, stockOrderLines.orderId)).where(and(eq(stockOrders.organizationId, organizationId), inArray(stockOrders.status, OPEN_ORDER_STATUSES))).orderBy(stockOrders.createdAt);
  return new Map(found.map((r) => [`${r.itemId}:${r.locationId}`, { id: r.id, number: r.number, status: r.status }]));
}

const SORTS = ["name", "sku", "category", "path", "onHand", "reserved", "free", "ordered", "level"];
const LEVEL_ORDER = { out: 0, low: 1, healthy: 2, unmonitored: 3 };

export async function stockRegister(actor: StockActor, filter: Filter) {
  need(actor, "inventory.view");
  const found = await stockRows(actor, await directory(actor), filter);
  const [field, direction] = (filter.sort ?? "name").split(":");
  const key = SORTS.includes(field) ? field : "name";
  const value = (row: any) => (key === "level" ? LEVEL_ORDER[row.level as keyof typeof LEVEL_ORDER] : row[key]);
  found.sort((a, b) => {
    const [x, y] = [value(a), value(b)];
    const order = typeof x === "number" ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
    return (direction === "desc" ? -order : order) || a.path.localeCompare(b.path);
  });
  const start = (filter.page - 1) * filter.pageSize;
  return { rows: found.slice(start, start + filter.pageSize), total: found.length, page: filter.page, pageSize: filter.pageSize, asOf: new Date() };
}

/** Lists for menus and forms. */
export async function context(actor: StockActor) {
  const dir = await directory(actor);
  const staff = actor.role !== "contractor";
  return {
    role: actor.role, userId: actor.userId, actions: [...actor.actions], settings: actor.role === "owner" ? actor.settings : { allowSelfApproval: actor.settings.allowSelfApproval },
    pools: staff ? dir.pools.map((p) => ({ ...p, blockIds: dir.links.filter((l) => l.poolId === p.id).map((l) => l.blockId), clientName: dir.supplierName(p.clientContactId) })) : [],
    locations: staff ? dir.places.map((p) => ({ id: p.id, code: p.code, name: p.name, path: p.path, type: p.type, poolId: p.poolId, blockId: p.blockId, parentId: p.parentId, stockable: p.stockable, status: p.status })) : [],
    items: dir.items.map((i) => ({ id: i.id, sku: i.sku, name: i.name, category: i.category, baseUnit: i.baseUnit, precision: i.precision, stockType: i.stockType, traceability: i.traceability, expiryRequired: i.expiryRequired, purchaseUnit: i.purchaseUnit, purchaseQty: i.purchaseQty, safetyCheck: i.safetyCheck, supplierId: i.supplierId, estimatedUnitCost: i.estimatedUnitCost, status: i.status })),
    blocks: staff ? dir.blocks : [],
    suppliers: staff ? dir.suppliers.filter((c) => ["vendor", "company", "partner", "contractor", "other"].includes(c.type)).map((c) => ({ id: c.id, name: contactName(c) })) : [],
    clients: staff ? dir.suppliers.filter((c) => c.type !== "tenant").map((c) => ({ id: c.id, name: contactName(c) })) : [],
    people: staff ? dir.people.filter((p) => p.role !== "tenant").map((p) => ({ id: p.id, name: nameOf(p), role: p.role })) : [],
    categories: [...new Set(dir.items.map((i) => i.category))].sort(),
  };
}

/** Open warnings this person may see. A person's own snooze never hides an urgent one. */
export async function exceptionList(actor: StockActor, dir: Directory, filter: Partial<Filter> = {}) {
  const found = await db.select().from(stockExceptions).where(and(eq(stockExceptions.organizationId, actor.organizationId), eq(stockExceptions.status, "open"))).orderBy(stockExceptions.openedAt);
  const allowed = new Set(placesFor(actor, dir, filter).map((p) => p.id));
  const orders = await openOrderIndex(actor.organizationId);
  const rank = { urgent: 0, high: 1, medium: 2 } as Record<string, number>;
  return found
    .filter((e) => (e.locationId ? allowed.has(e.locationId) : !filter.locationId && !filter.poolId && (e.blockId ? (!filter.blockId || e.blockId === filter.blockId) && (!actor.blockIds || actor.blockIds.has(e.blockId)) : !actor.blockIds && !filter.blockId)))
    .filter((e) => !filter.type || e.kind === filter.type)
    .map((e) => {
      const item = e.itemId ? dir.itemById.get(e.itemId) : undefined;
      const place = e.locationId ? dir.placeById.get(e.locationId) : undefined;
      return {
        ...e, sku: item?.sku ?? null, itemName: item?.name ?? null, path: place?.path ?? null, blockName: e.blockId ? (dir.blockById.get(e.blockId) ?? null) : null, assigneeName: dir.personName(e.assigneeUserId),
        snoozed: e.severity !== "urgent" && !!e.snoozedUntil && e.snoozedUntil > new Date(), openOrder: orders.get(`${e.itemId}:${e.locationId}`) ?? null,
        supplierName: item ? dir.supplierName(item.supplierId) : null, leadTimeDays: item?.leadTimeDays ?? null,
      };
    })
    .sort((a, b) => Number(a.snoozed) - Number(b.snoozed) || rank[a.severity] - rank[b.severity] || +a.openedAt - +b.openedAt);
}

export async function snoozeException(actor: StockActor, id: string, body: unknown) {
  need(actor, "inventory.view");
  const { days } = z.object({ days: z.number().int().min(0).max(30) }).parse(body);
  const row = (await exceptionList(actor, await directory(actor))).find((e) => e.id === id) ?? fail(404, "Warning not found", "EXCEPTION_NOT_FOUND");
  await db.update(stockExceptions).set({ acknowledgedBy: actor.userId, snoozedUntil: days ? new Date(Date.now() + days * 86_400_000) : null }).where(eq(stockExceptions.id, row.id));
  return { id, days };
}

export async function overview(actor: StockActor, filter: Filter) {
  need(actor, "inventory.view");
  const dir = await directory(actor);
  const found = await stockRows(actor, dir, { ...filter, level: undefined, q: undefined });
  const warnings = await exceptionList(actor, dir, filter);
  const money = new Map<string, { currency: string; valueMinor: number; unvaluedLines: number }>();
  for (const row of found) {
    if (row.valueMinor === undefined) continue;
    const total = money.get(row.currency) ?? { currency: row.currency, valueMinor: 0, unvaluedLines: 0 };
    total.valueMinor += row.valueMinor;
    if (row.unvaluedQty) total.unvaluedLines++;
    money.set(row.currency, total);
  }
  return {
    counts: {
      skus: new Set(found.map((r) => r.itemId)).size,
      low: found.filter((r) => r.level === "low").length,
      out: found.filter((r) => r.level === "out").length,
      jobsShort: new Set(warnings.filter((w) => w.kind === "job_shortage" && !w.facts.enoughHere).map((w) => w.maintenanceRequestId)).size,
      ordersLate: new Set(warnings.filter((w) => w.kind === "inbound_overdue").map((w) => w.recordId)).size,
    },
    value: actor.actions.has("inventory.cost.view") ? [...money.values()] : null,
    exceptions: warnings,
    hasStores: dir.places.length > 0,
    asOf: new Date(),
  };
}

// ---- History ----

export async function movements(actor: StockActor, filter: Filter, limit = filter.pageSize) {
  need(actor, "inventory.view");
  const dir = await directory(actor);
  const allowed = placesFor(actor, dir, filter).map((p) => p.id);
  if (!allowed.length) return { rows: [], total: 0, page: 1, pageSize: limit };
  const itemIds = filter.q || filter.category ? dir.items.filter((i) => matches(filter.q, i.sku, i.name) && (!filter.category || i.category === filter.category)).map((i) => i.id) : null;
  if (itemIds && !itemIds.length) return { rows: [], total: 0, page: 1, pageSize: limit };
  const to = filter.to ? new Date(+filter.to + (+filter.to % 86_400_000 === 0 ? 86_399_999 : 0)) : undefined;
  const where = and(
    eq(stockMovements.organizationId, actor.organizationId), inArray(stockMovements.locationId, allowed), itemIds ? inArray(stockMovements.itemId, itemIds) : undefined,
    filter.itemId ? eq(stockMovements.itemId, filter.itemId) : undefined, filter.type ? eq(stockMovements.type, filter.type) : undefined, filter.workOrderId ? eq(stockMovements.workOrderId, filter.workOrderId) : undefined,
    filter.assetId ? eq(stockMovements.assetId, filter.assetId) : undefined, filter.actorId ? eq(stockMovements.actorUserId, filter.actorId) : undefined,
    filter.from ? gte(stockMovements.effectiveAt, filter.from) : undefined, to ? lte(stockMovements.effectiveAt, to) : undefined,
  );
  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(stockMovements).where(where);
  const found = await db.select().from(stockMovements).where(where).orderBy(desc(stockMovements.seq)).limit(limit).offset((filter.page - 1) * limit);
  const lots = await lotNames(found.map((m) => m.lotId));
  const jobs = await jobTitles(found.map((m) => m.workOrderId));
  return {
    rows: found.map((m) => ({
      ...m, ...itemLabel(dir, m.itemId), path: dir.placeById.get(m.locationId)?.path ?? "", poolName: dir.poolById.get(m.poolId)?.name, currency: dir.poolById.get(m.poolId)?.currency, lotCode: lots.get(m.lotId ?? "") ?? null,
      actorName: m.actorUserId ? dir.personName(m.actorUserId) : "System", jobTitle: jobs.get(m.workOrderId ?? "") ?? null, supplierName: dir.supplierName(m.supplierId),
    })),
    total, page: filter.page, pageSize: limit,
  };
}
const itemLabel = (dir: Directory, id: string) => {
  const item = dir.itemById.get(id);
  return { sku: item?.sku ?? "", itemName: item?.name ?? "", baseUnit: item?.baseUnit ?? "" };
};
async function lotNames(ids: Array<string | null>) {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  return new Map((wanted.length ? await db.select().from(stockLots).where(inArray(stockLots.id, wanted)) : []).map((l) => [l.id, l.code]));
}
export async function jobTitles(ids: Array<string | null>) {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (!wanted.length) return new Map<string, string>();
  const found = await rows<{ id: string; title: string }>(db, sql`select wo.id, mr.title from work_orders wo join maintenance_requests mr on mr.id = wo.maintenance_request_id where wo.id in (${sql.join(wanted.map((id) => sql`${id}`), sql`, `)})`);
  return new Map(found.map((r) => [r.id, r.title]));
}

export async function transfers(actor: StockActor, filter: Partial<Filter> = {}) {
  need(actor, "inventory.view");
  const dir = await directory(actor);
  const found = await db.select({ t: stockTransfers, fromLocationId: stockBalances.locationId, lotId: stockBalances.lotId }).from(stockTransfers).innerJoin(stockBalances, eq(stockBalances.id, stockTransfers.fromBalanceId))
    .where(and(eq(stockTransfers.organizationId, actor.organizationId), filter.itemId ? eq(stockTransfers.itemId, filter.itemId) : undefined)).orderBy(desc(stockTransfers.createdAt)).limit(500);
  return found.filter((r) => dir.placeById.has(r.fromLocationId) || dir.placeById.has(r.t.toLocationId))
    .filter((r) => !filter.status || (filter.status === "open" ? ["requested", "dispatched", "part_received"].includes(r.t.status) : r.t.status === filter.status))
    .map(({ t, fromLocationId }) => ({
      ...t, ...itemLabel(dir, t.itemId), fromLocationId, fromPath: dir.placeById.get(fromLocationId)?.path ?? "Another store", toPath: dir.placeById.get(t.toLocationId)?.path ?? "Another store",
      outstanding: ["requested", "cancelled"].includes(t.status) ? 0 : t.qty - t.received - t.settled, requestedByName: dir.personName(t.requestedBy), dispatchedByName: dir.personName(t.dispatchedBy), receivedByName: dir.personName(t.receivedBy),
      canSend: seesLocation(actor, fromLocationId), canReceive: seesLocation(actor, t.toLocationId),
    }));
}

export async function adjustments(actor: StockActor, status?: string) {
  need(actor, "inventory.view");
  const dir = await directory(actor);
  const found = await db.select({ a: stockAdjustments, b: stockBalances }).from(stockAdjustments).innerJoin(stockBalances, eq(stockBalances.id, stockAdjustments.balanceId))
    .where(and(eq(stockAdjustments.organizationId, actor.organizationId), status ? eq(stockAdjustments.status, status) : undefined)).orderBy(desc(stockAdjustments.createdAt)).limit(500);
  return found.filter(({ b }) => dir.placeById.has(b.locationId)).map(({ a, b }) => ({
    ...a, ...itemLabel(dir, b.itemId), itemId: b.itemId, locationId: b.locationId, path: dir.placeById.get(b.locationId)!.path, requestedByName: dir.personName(a.requestedBy), decidedByName: dir.personName(a.decidedBy),
  }));
}

/** Material in people's hands, on jobs or on loan. */
export async function custody(actor: StockActor) {
  need(actor, "inventory.view");
  const dir = await directory(actor);
  const found = await rows<any>(db, sql`
    select s.id, s.item_id "itemId", b.location_id "locationId", s.work_order_id "workOrderId", s.block_id "blockId", s.issued_to "issuedTo", s.issued_at "issuedAt", s.due_back_at "dueBackAt", s.exception_note "exceptionNote",
      ${milli(sql`s.qty`)} qty, ${milli(sql`s.qty - s.consumed - s.returned - s.written_off`)} outstanding, wo.status "jobStatus", mr.title "jobTitle"
    from stock_issues s join stock_balances b on b.id = s.balance_id left join work_orders wo on wo.id = s.work_order_id left join maintenance_requests mr on mr.id = s.maintenance_request_id
    where s.organization_id = ${actor.organizationId} and s.qty > s.consumed + s.returned + s.written_off order by s.issued_at limit 1000`);
  return found.filter((r) => dir.placeById.has(r.locationId)).map((r) => ({ ...r, ...itemLabel(dir, r.itemId), stockType: dir.itemById.get(r.itemId)?.stockType, path: dir.placeById.get(r.locationId)!.path, issuedToName: dir.personName(r.issuedTo) }));
}

// ---- Orders ----

export async function orders(actor: StockActor, filter: { ids?: string[]; itemId?: string; status?: string } = {}) {
  need(actor, "inventory.view");
  const dir = await directory(actor);
  const found = await db.select().from(stockOrders).where(and(eq(stockOrders.organizationId, actor.organizationId), filter.ids ? inArray(stockOrders.id, filter.ids) : undefined, filter.status ? eq(stockOrders.status, filter.status) : undefined)).orderBy(desc(stockOrders.number)).limit(1000);
  const lines = found.length ? await db.select().from(stockOrderLines).where(inArray(stockOrderLines.orderId, found.map((o) => o.id))) : [];
  const byOrder = new Map<string, typeof lines>();
  for (const line of lines) byOrder.set(line.orderId, [...(byOrder.get(line.orderId) ?? []), line]);
  return found.map((order) => ({ order, own: byOrder.get(order.id) ?? [] }))
    .filter(({ own }) => own.every((l) => seesLocation(actor, l.locationId)) && (!filter.itemId || own.some((l) => l.itemId === filter.itemId)))
    .map(({ order, own }) => {
      const { estimateMinor, unpriced } = estimate(own);
      const problem = approvalProblem(actor, own);
      const self = !actor.settings.allowSelfApproval && [order.createdBy, order.submittedBy].includes(actor.userId);
      return {
        ...order, poolName: dir.poolById.get(order.poolId)!.name, currency: dir.poolById.get(order.poolId)!.currency, supplierName: dir.supplierName(order.supplierId), estimateMinor, unpricedLines: unpriced,
        createdByName: order.createdBy ? dir.personName(order.createdBy) : "IVY", decidedByName: dir.personName(order.decidedBy), orderedByName: dir.personName(order.orderedBy), late: ["ordered", "part_received"].includes(order.status) && !!order.expectedAt && order.expectedAt < new Date(),
        approval: { allowed: !problem && !self, reason: problem ?? (self ? "Someone else needs to approve an order you raised" : null) },
        lines: own.map((l) => ({
          ...l, ...itemLabel(dir, l.itemId), path: dir.placeById.get(l.locationId)?.path ?? "", traceability: dir.itemById.get(l.itemId)?.traceability, expiryRequired: dir.itemById.get(l.itemId)?.expiryRequired,
          outstanding: l.ordered === null ? 0 : l.ordered - l.receivedUsable - l.receivedQuarantined - l.cancelled,
        })),
      };
    });
}

export async function orderDetail(actor: StockActor, id: string) {
  const [order] = await orders(actor, { ids: [id] });
  if (!order) fail(404, "Order not found", "ORDER_NOT_FOUND");
  const dir = await directory(actor);
  const receipts = order.lines.length ? await db.select().from(stockMovements).where(and(eq(stockMovements.type, "receipt"), inArray(stockMovements.orderLineId, order.lines.map((l) => l.id)))).orderBy(stockMovements.seq) : [];
  const current = await loadPositions(db, actor.organizationId, { itemIds: order.lines.map((l) => l.itemId), locationIds: order.lines.map((l) => l.locationId) });
  return {
    ...order,
    lines: order.lines.map((l) => {
      const p = current.find((c) => c.itemId === l.itemId && c.locationId === l.locationId);
      return { ...l, now: p ? { onHand: p.onHand, reserved: p.reserved, free: p.free, inbound: p.inbound, unmet: p.unmet, position: p.position, suggested: p.suggested } : null };
    }),
    receipts: receipts.map((m) => ({ id: m.id, at: m.effectiveAt, usable: m.usable, quarantined: m.quarantined, unitCost: m.unitCost, reference: m.reference, note: m.note, actorName: dir.personName(m.actorUserId), sku: dir.itemById.get(m.itemId)?.sku })),
    receivedMinor: (await rows<any>(db, sql`select coalesce(sum(round(valued_qty * coalesce(unit_cost, 0) * 100)), 0)::float8 total from stock_movements where type = 'receipt' and order_line_id in (select id from stock_order_lines where order_id = ${id})`))[0].total,
    history: await auditFor(actor, dir, "stock_order", [id]),
  };
}

async function auditFor(actor: StockActor, dir: Directory, entityType: string, ids: string[]) {
  if (!ids.length) return [];
  const found = await db.select().from(bmAuditEvents).where(and(eq(bmAuditEvents.organizationId, actor.organizationId), eq(bmAuditEvents.entityType, entityType), inArray(bmAuditEvents.entityId, ids))).orderBy(desc(bmAuditEvents.createdAt)).limit(100);
  return found.map((a) => ({ id: a.id, at: a.createdAt, action: a.action, summary: a.summary, actorName: a.actorUserId ? dir.personName(a.actorUserId) : "System" }));
}

// ---- Stocktakes ----

export async function counts(actor: StockActor) {
  need(actor, "inventory.view");
  const dir = await directory(actor);
  const found = await db.select().from(stockCounts).where(eq(stockCounts.organizationId, actor.organizationId)).orderBy(desc(stockCounts.createdAt)).limit(500);
  const totals = new Map((found.length ? await rows<any>(db, sql`
    select l.count_id, count(*)::int lines, count(l.counted_usable)::int counted, count(*) filter (where l.counted_usable is not null and (l.counted_usable <> l.expected_usable or l.counted_quarantined <> l.expected_quarantined))::int different,
      sum(case when l.counted_usable is not null then round((l.counted_usable + l.counted_quarantined - l.expected_usable - l.expected_quarantined) * b.unit_cost * 100) end)::float8 variance_minor
    from stock_count_lines l join stock_balances b on b.id = l.balance_id join stock_counts c on c.id = l.count_id where c.organization_id = ${actor.organizationId} group by 1`) : []).map((r) => [r.count_id, r]));
  return found.filter((c) => dir.placeById.has(c.locationId)).map((c) => ({
    ...c, path: dir.placeById.get(c.locationId)!.path, poolName: dir.placeById.get(c.locationId)!.poolName, countedByName: dir.personName(c.countedBy), reviewedByName: dir.personName(c.reviewedBy),
    lineCount: totals.get(c.id)?.lines ?? 0, countedLines: totals.get(c.id)?.counted ?? 0, differentLines: totals.get(c.id)?.different ?? 0, varianceMinor: totals.get(c.id)?.variance_minor ?? 0, currency: dir.poolById.get(c.poolId)!.currency,
  }));
}

export async function countDetail(actor: StockActor, id: string) {
  const count = (await counts(actor)).find((c) => c.id === id) ?? fail(404, "Stocktake not found", "COUNT_NOT_FOUND");
  const dir = await directory(actor);
  const lines = await db.select({ line: stockCountLines, balance: stockBalances }).from(stockCountLines).innerJoin(stockBalances, eq(stockBalances.id, stockCountLines.balanceId)).where(eq(stockCountLines.countId, id));
  const lots = await lotNames(lines.map((l) => l.balance.lotId));
  return {
    ...count, selfApproval: !actor.settings.allowSelfApproval && count.countedBy === actor.userId,
    lines: lines.map(({ line, balance }) => ({
      ...line, itemId: balance.itemId, ...itemLabel(dir, balance.itemId), lotCode: lots.get(balance.lotId ?? "") ?? null, reserved: balance.reserved, moved: ["counting", "review"].includes(count.status) && balance.physicalVersion !== line.physicalVersion,
    })).sort((a, b) => a.itemName.localeCompare(b.itemName)),
  };
}

// ---- Details ----

const USAGE_DAYS = 90;

export async function itemDetail(actor: StockActor, id: string) {
  need(actor, "inventory.view");
  const dir = await directory(actor);
  const item = dir.itemById.get(id) ?? fail(404, "Item not found", "ITEM_NOT_FOUND");
  const places = dir.places.map((p) => p.id);
  const stock = await stockRows(actor, dir, filterInput.parse({ itemId: id }));
  const balances = places.length ? await db.select({ b: stockBalances, lot: stockLots }).from(stockBalances).leftJoin(stockLots, eq(stockLots.id, stockBalances.lotId)).where(and(eq(stockBalances.itemId, id), inArray(stockBalances.locationId, places))) : [];
  const needs = await rows<any>(db, sql`
    select n.id, n.work_order_id "workOrderId", n.maintenance_request_id "maintenanceRequestId", n.location_id "locationId", n.block_id "blockId", n.job_title "jobTitle", n.need_by "needBy", n.due_date "dueDate", n.work_order_status "jobStatus", n.status, n.source,
      ${milli(sql`n.qty`)} requested, ${milli(sql`n.reserved_left`)} reserved, ${milli(sql`n.issued_net`)} issued, ${milli(sql`n.unmet`)} unmet
    from (${requirementState(actor.organizationId)}) n where n.item_id = ${id} order by n.status = 'open' desc, n.created_at desc limit 100`);
  const used = places.length ? await rows<any>(db, sql`
    select location_id, ${milli(sql`-sum(custody)`)} used from stock_movements where item_id = ${id} and type in ('consume', 'consume_reversal') and effective_at > ${at(new Date(Date.now() - USAGE_DAYS * 86_400_000))} group by 1`) : [];
  const policies = await loadPositions(db, actor.organizationId, { itemIds: [id], locationIds: places });
  return {
    item: { ...item, supplierName: dir.supplierName(item.supplierId), alternateSuppliers: item.alternateSupplierIds.map((s) => ({ id: s, name: dir.supplierName(s) })) },
    stock: stock.map((row) => {
      const usage = used.find((u) => u.location_id === row.locationId)?.used ?? 0;
      return {
        ...row,
        policy: policies.find((p) => p.locationId === row.locationId)?.policy ?? null,
        used: usage,
        suggestedPolicy: suggestPolicy(usage, USAGE_DAYS, row.leadTimeDays ?? 7, item.precision),
        balances: balances.filter(({ b }) => b.locationId === row.locationId).map(({ b, lot }) => ({ id: b.id, usable: b.usable, quarantined: b.quarantined, reserved: b.reserved, free: b.usable - b.reserved, unitCost: b.valuedQty ? b.unitCost : null, valuedQty: b.valuedQty, lot: lot ? { id: lot.id, code: lot.code, expiresAt: lot.expiresAt, status: lot.status } : null })),
      };
    }),
    jobs: needs.filter((n) => (n.blockId ? !actor.blockIds || actor.blockIds.has(n.blockId) : !actor.blockIds)).map((n) => ({ ...n, blockName: dir.blockById.get(n.blockId) ?? null, storeName: dir.placeById.get(n.locationId)?.name ?? null })),
    orders: await orders(actor, { itemId: id }),
    transfers: await transfers(actor, { itemId: id }),
    history: actor.actions.has("inventory.audit.view") ? await auditFor(actor, dir, "stock_item", [id]) : null,
    canManage: actor.actions.has("inventory.manage_catalogue"),
  };
}

export async function locationList(actor: StockActor) {
  need(actor, "inventory.view");
  const dir = await directory(actor);
  const positions = await loadPositions(db, actor.organizationId, { locationIds: dir.places.map((p) => p.id) });
  return dir.places.map(({ accessNotes, scanCode, ...p }) => {
    const own = positions.filter((x) => x.locationId === p.id);
    return { ...p, keeperName: dir.personName(p.responsibleUserId), lineCount: own.filter((x) => x.onHand > 0).length, lowCount: own.filter((x) => x.level === "low").length, outCount: own.filter((x) => x.level === "out").length };
  });
}

export async function locationDetail(actor: StockActor, id: string) {
  need(actor, "inventory.view");
  const dir = await directory(actor);
  const place = dir.placeById.get(id) ?? fail(404, "Store not found", "STORE_NOT_FOUND");
  const all = await counts(actor);
  return {
    location: { ...place, keeperName: dir.personName(place.responsibleUserId) },
    children: (await locationList(actor)).filter((p) => p.parentId === id),
    stock: await stockRows(actor, dir, filterInput.parse({ locationId: id })),
    exceptions: await exceptionList(actor, dir, { locationId: id }),
    movements: (await movements(actor, filterInput.parse({ locationId: id, pageSize: 20 }))).rows,
    counts: all.filter((c) => c.locationId === id).slice(0, 5),
  };
}

/** What a scanned or typed code refers to. A code for something outside the person's stores finds nothing. */
export async function lookup(actor: StockActor, code: string) {
  const wanted = code.trim();
  if (!wanted || wanted.length > 200) fail(404, "Nothing found for that code", "CODE_NOT_FOUND");
  need(actor, "inventory.view");
  const org = actor.organizationId;
  const [place] = await db.select().from(stockLocations).where(and(eq(stockLocations.organizationId, org), or(eq(stockLocations.scanCode, wanted), sql`upper(${stockLocations.code}) = upper(${wanted})`))).limit(1);
  if (place && seesLocation(actor, place.id)) return { kind: "location" as const, id: place.id, name: place.name };
  const [item] = await db.select().from(stockItems).where(and(eq(stockItems.organizationId, org), or(eq(stockItems.scanCode, wanted), eq(stockItems.barcode, wanted), sql`upper(${stockItems.sku}) = upper(${wanted})`))).limit(1);
  if (item) return { kind: "item" as const, id: item.id, name: item.name };
  fail(404, "Nothing found for that code", "CODE_NOT_FOUND");
}

/** A block's own stores and the central stores that serve it, kept apart. */
export async function blockSummary(actor: StockActor, blockId: string, days: number) {
  need(actor, "inventory.view");
  const dir = await directory(actor);
  if (!dir.blocks.some((b) => b.id === blockId)) fail(404, "Block not found", "BLOCK_NOT_FOUND");
  const found = await stockRows(actor, dir, filterInput.parse({ blockId }));
  const warnings = await exceptionList(actor, dir, { blockId });
  const since = new Date(Date.now() - days * 86_400_000);
  return {
    local: found.filter((r) => r.blockId === blockId),
    central: found.filter((r) => !r.blockId),
    low: found.filter((r) => r.blockId === blockId && r.level === "low").length,
    out: found.filter((r) => r.blockId === blockId && r.level === "out").length,
    shortJobs: warnings.filter((w) => w.kind === "job_shortage"),
    cost: actor.actions.has("inventory.cost.view") ? await usageCost(db, sql`m.organization_id = ${actor.organizationId} and m.block_id = ${blockId} and m.effective_at >= ${at(since)}`) : null,
    days,
    hasStores: (await storesForBlock(db, actor.organizationId, blockId)).length > 0,
  };
}

/** Materials fitted to an installed asset, and the stock items that suit it. */
export async function assetUsage(actor: StockActor, assetId: string) {
  need(actor, "inventory.view");
  const [asset] = await rows<any>(db, sql`select a.id, a.category, coalesce(a.block_id, p.block_id) "blockId" from asset_inventory a left join properties p on p.id = a.property_id where a.id = ${assetId} and a.organization_id = ${actor.organizationId}`);
  if (!asset || (actor.blockIds && !(asset.blockId && actor.blockIds.has(asset.blockId)))) fail(404, "Asset not found", "ASSET_NOT_FOUND");
  const dir = await directory(actor);
  const found = await db.select().from(stockMovements).where(and(eq(stockMovements.assetId, assetId), eq(stockMovements.organizationId, actor.organizationId), inArray(stockMovements.type, ["consume", "consume_reversal"]))).orderBy(desc(stockMovements.seq)).limit(200);
  const jobs = await jobTitles(found.map((m) => m.workOrderId));
  const lots = await lotNames(found.map((m) => m.lotId));
  return {
    uses: found.map((m) => ({ id: m.id, at: m.effectiveAt, used: -m.custody, workOrderId: m.workOrderId, jobTitle: jobs.get(m.workOrderId ?? "") ?? null, itemId: m.itemId, lotCode: lots.get(m.lotId ?? "") ?? null, note: m.note, actorName: dir.personName(m.actorUserId), ...itemLabel(dir, m.itemId) })),
    parts: dir.items.filter((i) => i.status === "active" && asset.category && i.compatibleCategories.some((c) => c.toLowerCase() === String(asset.category).toLowerCase())).map((i) => ({ id: i.id, sku: i.sku, name: i.name, partNumber: i.partNumber })),
    cost: actor.actions.has("inventory.cost.view") ? await usageCost(db, sql`m.organization_id = ${actor.organizationId} and m.asset_id = ${assetId}`) : null,
  };
}

/** Failed messages and offline work that need a person. */
export async function health(actor: StockActor) {
  need(actor, "inventory.audit.view");
  const failed = await rows<any>(db, sql`
    select id, event_type "eventType", outbox_status "status", outbox_attempts "attempts", outbox_last_error "error", received_at "at" from ivy_events
    where organization_id = ${actor.organizationId} and source = 'external_inventory' and (outbox_status = 'dead_letter' or (outbox_status = 'pending' and outbox_attempts > 0)) order by received_at desc limit 100`);
  const [last] = await rows<any>(db, sql`select max(created_at) "lastSweep" from stock_operations where organization_id = ${actor.organizationId} and command = 'sweep'`);
  return { failed, lastSweep: last.lastSweep, drafts: await offlineDrafts(actor) };
}

export async function retryEvent(actor: StockActor, id: string) {
  need(actor, "inventory.audit.view");
  if (actor.role !== "owner" && actor.role !== "maintenance_admin") fail(403, "You don't have permission to do that", "STOCK_FORBIDDEN");
  const done = await rows<any>(db, sql`update ivy_events set outbox_status = 'pending', outbox_attempts = 0, outbox_next_attempt_at = ${at(new Date())} where id = ${id} and organization_id = ${actor.organizationId} and source = 'external_inventory' and outbox_status in ('dead_letter', 'pending') returning id`);
  if (!done.length) fail(404, "Message not found", "EVENT_NOT_FOUND");
  return { id };
}

export async function offlineDrafts(actor: StockActor) {
  const found = await db.select().from(stockDrafts).where(and(eq(stockDrafts.organizationId, actor.organizationId), eq(stockDrafts.status, "review"))).orderBy(desc(stockDrafts.createdAt)).limit(200);
  const dir = await directory(actor);
  const wide = actor.role === "owner" || actor.role === "maintenance_admin";
  return found.filter((d) => wide || d.createdBy === actor.userId).map((d) => ({ ...d, payload: undefined, createdByName: dir.personName(d.createdBy) }));
}
