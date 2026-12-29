/**
 * External Inventory: the deterministic picture of stock, and the warnings that follow from it.
 * Runs at the end of every command (for the items it touched) and in the hourly sweep (for all).
 */
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { stockExceptions, type StockException } from "@shared/stockSchema";
import { assessStock, type ExceptionKind, type ReorderPolicy, type StockLevel } from "@shared/stock";
import { loadSettings, onStockChange, type Command, type Db, type Tx } from "./core";

/** Rows from a raw query, with timestamps as ISO text. */
export async function rows<T>(conn: Db, query: SQL): Promise<T[]> {
  const found = (await conn.execute(query)).rows as Record<string, unknown>[];
  // Raw queries return timestamps as text without a zone; the app stores them in UTC.
  for (const row of found) {
    for (const key in row) {
      const value = row[key];
      if (typeof value === "string" && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d+)?$/.test(value)) row[key] = new Date(`${value.replace(" ", "T")}Z`).toISOString();
    }
  }
  return found as T[];
}
/** A date for a raw query, in the same UTC form the app stores. */
export const at = (date: Date) => sql`${date.toISOString()}::timestamp`;
/** A numeric(14,3) SQL expression as exact whole thousandths. */
export const milli = (expression: SQL) => sql`((${expression}) * 1000)::float8`;
const inList = (column: SQL, ids?: string[]) => (ids ? (ids.length ? sql`${column} in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})` : sql`false`) : sql`true`);

/** Open needs, with what is still missing. A finished or cancelled job needs nothing. */
export const requirementState = (organizationId: string) => sql`
  select r.*,
    coalesce(res.remaining, 0) as reserved_left,
    coalesce(iss.kept, 0) as issued_net,
    case when r.status = 'open' and mr.status not in ('completed', 'closed') and (wo.id is null or wo.status not in ('completed', 'rejected'))
      then greatest(r.qty - coalesce(res.remaining, 0) - coalesce(iss.kept, 0), 0) else 0 end as unmet,
    mr.title as job_title, mr.priority, mr.due_date, mr.assigned_to as request_owner,
    wo.status as work_order_status, wo.scheduled_at, wo.sla_due, wo.assigned_to_id
  from stock_requirements r
  join maintenance_requests mr on mr.id = r.maintenance_request_id
  left join work_orders wo on wo.id = r.work_order_id
  left join lateral (select sum(qty - issued - released) as remaining from stock_reservations where requirement_id = r.id) res on true
  left join lateral (select sum(qty - returned_damaged - written_off) as kept from stock_issues where requirement_id = r.id) iss on true
  where r.organization_id = ${organizationId}`;

export type Position = {
  itemId: string;
  locationId: string;
  poolId: string;
  blockId: string | null;
  usable: number;
  quarantined: number;
  reserved: number;
  ordered: number;
  inTransit: number;
  inbound: number;
  unmet: number;
  nextEta: string | null;
  policyId: string | null;
  policy: (ReorderPolicy & { critical: boolean; ownerUserId: string | null; supplierId: string | null; leadTimeDays: number | null; version: number }) | null;
  onHand: number;
  free: number;
  position: number;
  level: StockLevel;
  needsOrder: boolean;
  suggested: number;
};

/** One row for each item and store that holds, expects, needs or monitors stock. */
export async function loadPositions(conn: Db, organizationId: string, filter: { itemIds?: string[]; locationIds?: string[] } = {}): Promise<Position[]> {
  const only = (item: SQL, location: SQL) => sql`${inList(item, filter.itemIds)} and ${inList(location, filter.locationIds)}`;
  const found = await rows<any>(conn, sql`
    with held as (
      select item_id, location_id, sum(usable) usable, sum(quarantined) quarantined, sum(reserved) reserved
      from stock_balances where organization_id = ${organizationId} and ${only(sql`item_id`, sql`location_id`)} group by 1, 2
    ), coming as (
      select l.item_id, l.location_id, sum(l.ordered - l.received_usable - l.received_quarantined - l.cancelled) qty,
        min(o.expected_at) filter (where l.ordered - l.received_usable - l.received_quarantined - l.cancelled > 0) eta
      from stock_order_lines l join stock_orders o on o.id = l.order_id
      where l.organization_id = ${organizationId} and o.status in ('ordered', 'part_received') and ${only(sql`l.item_id`, sql`l.location_id`)} group by 1, 2
    ), moving as (
      select item_id, to_location_id location_id, sum(qty - received - settled) qty from stock_transfers
      where organization_id = ${organizationId} and status in ('dispatched', 'part_received') and ${only(sql`item_id`, sql`to_location_id`)} group by 1, 2
    ), wanted as (
      select item_id, location_id, sum(unmet) qty from (${requirementState(organizationId)}) needs
      where unmet > 0 and location_id is not null and ${only(sql`item_id`, sql`location_id`)} group by 1, 2
    ), watched as (
      select * from stock_policies where organization_id = ${organizationId} and ${only(sql`item_id`, sql`location_id`)}
    ), keys as (
      select item_id, location_id from held union select item_id, location_id from coming
      union select item_id, location_id from moving union select item_id, location_id from wanted
      union select item_id, location_id from watched
    )
    select k.item_id, k.location_id, loc.pool_id, loc.block_id, coming.eta,
      ${milli(sql`coalesce(held.usable, 0)`)} usable, ${milli(sql`coalesce(held.quarantined, 0)`)} quarantined,
      ${milli(sql`coalesce(held.reserved, 0)`)} reserved, ${milli(sql`coalesce(coming.qty, 0)`)} ordered,
      ${milli(sql`coalesce(moving.qty, 0)`)} in_transit, ${milli(sql`coalesce(wanted.qty, 0)`)} unmet,
      p.id policy_id, p.enabled, ${milli(sql`p.reorder_level`)} reorder_level, ${milli(sql`p.target_level`)} target_level,
      ${milli(sql`p.pack_size`)} pack_size, ${milli(sql`p.min_order_qty`)} min_order_qty, p.critical, p.owner_user_id,
      p.supplier_id, p.lead_time_days, p.version
    from keys k join stock_locations loc on loc.id = k.location_id
    left join held using (item_id, location_id) left join coming using (item_id, location_id)
    left join moving using (item_id, location_id) left join wanted using (item_id, location_id)
    left join watched p using (item_id, location_id)`);
  return found.map((r) => {
    const policy = r.policy_id
      ? {
          enabled: r.enabled, reorderLevel: r.reorder_level, targetLevel: r.target_level, packSize: r.pack_size, minOrderQty: r.min_order_qty,
          critical: r.critical, ownerUserId: r.owner_user_id, supplierId: r.supplier_id, leadTimeDays: r.lead_time_days, version: r.version,
        }
      : null;
    const stock = { usable: r.usable, quarantined: r.quarantined, reserved: r.reserved, inbound: r.ordered + r.in_transit, unmet: r.unmet };
    return {
      itemId: r.item_id, locationId: r.location_id, poolId: r.pool_id, blockId: r.block_id, ...stock,
      ordered: r.ordered, inTransit: r.in_transit, nextEta: r.eta, policyId: r.policy_id, policy, ...assessStock(stock, policy),
    };
  });
}

type Finding = Pick<StockException, "kind" | "title"> &
  Partial<Pick<StockException, "severity" | "detail" | "facts" | "poolId" | "itemId" | "locationId" | "blockId" | "workOrderId" | "maintenanceRequestId" | "recordId" | "assigneeUserId" | "dueAt">> & { key: string };

const DAY = 86_400_000;
const show = (qty: number) => String(qty / 1000);

/** What is wrong right now for these items (or for everything). */
async function findProblems(tx: Tx, organizationId: string, itemIds: string[] | undefined, now: Date): Promise<Finding[]> {
  const settings = await loadSettings(organizationId, tx);
  const problems: Finding[] = [];
  const add = (kind: ExceptionKind, finding: Omit<Finding, "kind">) => problems.push({ kind, ...finding });
  const aged = new Date(now.getTime() - settings.agedAfterDays * DAY);
  const forItems = (column: SQL) => inList(column, itemIds);

  const positions = await loadPositions(tx, organizationId, { itemIds });
  const byKey = new Map(positions.map((p) => [`${p.itemId}:${p.locationId}`, p]));
  const names = new Map(
    (await rows<any>(tx, sql`select id, sku, name, critical, status from stock_items where organization_id = ${organizationId} and ${forItems(sql`id`)}`)).map((r) => [r.id, r]),
  );
  const stores = new Map(
    (await rows<any>(tx, sql`select id, name, code, block_id, pool_id, responsible_user_id, status, last_counted_at, stockable, created_at from stock_locations where organization_id = ${organizationId}`)).map((r) => [r.id, r]),
  );

  for (const p of positions) {
    const item = names.get(p.itemId);
    const store = stores.get(p.locationId);
    if (!item || item.status !== "active" || store?.status !== "active" || (p.level !== "out" && p.level !== "low")) continue;
    const allReserved = p.level === "out" && p.usable > 0;
    const critical = p.policy!.critical || item.critical;
    add(p.level === "out" ? "out_of_stock" : "low_stock", {
      key: `level:${p.itemId}:${p.locationId}`,
      severity: critical || p.level === "out" ? "high" : "medium",
      title: `${item.sku} ${item.name}: ${p.level === "out" ? (allReserved ? "all stock is reserved" : "out of stock") : `${show(p.free)} left`} at ${store.name}`,
      detail: p.needsOrder ? `Suggest ordering ${show(p.suggested)} to reach ${show(p.policy!.targetLevel)}.` : "Enough is already on its way.",
      facts: {
        onHand: p.onHand, usable: p.usable, quarantined: p.quarantined, reserved: p.reserved, free: p.free, inbound: p.inbound, unmet: p.unmet, position: p.position,
        reorderLevel: p.policy!.reorderLevel, targetLevel: p.policy!.targetLevel, suggested: p.suggested, allReserved, policyVersion: p.policy!.version,
      },
      poolId: p.poolId, itemId: p.itemId, locationId: p.locationId, blockId: p.blockId,
      assigneeUserId: p.policy!.ownerUserId ?? store.responsible_user_id,
    });
  }

  const needs = await rows<any>(tx, sql`select *, ${milli(sql`unmet`)} unmet_milli, ${milli(sql`qty`)} qty_milli from (${requirementState(organizationId)}) needs where unmet > 0 and ${forItems(sql`item_id`)}`);
  for (const r of needs) {
    const item = names.get(r.item_id);
    const due = r.need_by ?? r.scheduled_at ?? r.due_date ?? r.sla_due;
    const here = r.location_id ? byKey.get(`${r.item_id}:${r.location_id}`) : undefined;
    const enoughHere = !!here && here.free >= r.unmet_milli;
    const urgent = r.priority === "urgent" && !enoughHere;
    const lateDelivery = !!here?.nextEta && !!due && new Date(here.nextEta) > new Date(due) && !enoughHere;
    add("job_shortage", {
      key: `need:${r.id}`,
      severity: urgent ? "urgent" : !enoughHere && (r.priority === "high" || item.critical) ? "high" : "medium",
      title: `${r.job_title}: needs ${show(r.unmet_milli)} × ${item.sku} ${item.name}`.slice(0, 300),
      detail: enoughHere
        ? `In stock at ${stores.get(r.location_id).name}. Reserve it for the job.`
        : lateDelivery
          ? "The next delivery is due after the job needs it."
          : "Not enough free stock.",
      facts: { unmet: r.unmet_milli, requested: r.qty_milli, free: here?.free ?? 0, inbound: here?.inbound ?? 0, enoughHere, lateDelivery, eta: here?.nextEta ?? null },
      poolId: r.pool_id, itemId: r.item_id, locationId: r.location_id, blockId: r.block_id, workOrderId: r.work_order_id,
      maintenanceRequestId: r.maintenance_request_id, recordId: r.id, assigneeUserId: r.assigned_to_id ?? r.request_owner, dueAt: due ? new Date(due) : null,
    });
  }

  /** Planned visits that have not become jobs yet but will soon. */
  const planned = await rows<any>(tx, sql`
    select o.id, o.scheduled_window_start starts, p.title, p.block_id, p.owner_user_id, m.item_id, m.location_id, ${milli(sql`m.qty`)} qty
    from ppm_occurrences o join ppm_plans p on p.id = o.plan_id and p.is_active join ppm_plan_materials m on m.plan_id = p.id
    left join stock_items i on i.id = m.item_id
    where o.organization_id = ${organizationId} and o.status = 'pending'
      and o.scheduled_window_start <= ${at(now)} + make_interval(days => greatest(p.lead_time_days, coalesce(i.lead_time_days, 0), 7)) and ${forItems(sql`m.item_id`)}`);
  const claimed = new Map<string, number>();
  for (const r of planned.sort((a, b) => +new Date(a.starts) - +new Date(b.starts))) {
    const item = names.get(r.item_id);
    if (!item) continue;
    const poolStock = r.location_id
      ? (byKey.get(`${r.item_id}:${r.location_id}`)?.free ?? 0)
      : positions.filter((p) => p.itemId === r.item_id && (p.blockId === r.block_id || p.blockId === null)).reduce((sum, p) => sum + p.free, 0);
    const key = `${r.item_id}:${r.location_id ?? r.block_id}`;
    const wanted = (claimed.get(key) ?? 0) + r.qty;
    claimed.set(key, wanted);
    if (poolStock >= wanted) continue;
    add("ppm_shortage", {
      key: `ppm:${r.id}:${r.item_id}`,
      severity: item.critical ? "high" : "medium",
      title: `${r.title}: may be short of ${item.sku} ${item.name}`.slice(0, 300),
      detail: `This visit needs ${show(r.qty)} and ${show(Math.max(0, poolStock - (wanted - r.qty)))} is free for it.`,
      facts: { requested: r.qty, free: poolStock },
      itemId: r.item_id, locationId: r.location_id, blockId: r.block_id, recordId: r.id, assigneeUserId: r.owner_user_id, dueAt: new Date(r.starts),
    });
  }

  for (const r of await rows<any>(tx, sql`
    select l.id, l.item_id, l.location_id, o.id order_id, o.number, o.pool_id, o.expected_at, o.created_by, ${milli(sql`l.ordered - l.received_usable - l.received_quarantined - l.cancelled`)} outstanding
    from stock_order_lines l join stock_orders o on o.id = l.order_id
    where l.organization_id = ${organizationId} and o.status in ('ordered', 'part_received') and o.expected_at < ${at(now)}
      and l.ordered - l.received_usable - l.received_quarantined - l.cancelled > 0 and ${forItems(sql`l.item_id`)}`)) {
    const item = names.get(r.item_id);
    add("inbound_overdue", {
      key: `overdue:${r.id}`,
      severity: item.critical ? "high" : "medium",
      title: `Order ${r.number}: ${show(r.outstanding)} × ${item.sku} ${item.name} is late`,
      detail: "Ask the supplier for a new date, or cancel what won't arrive.",
      facts: { outstanding: r.outstanding },
      poolId: r.pool_id, itemId: r.item_id, locationId: r.location_id, blockId: stores.get(r.location_id)?.block_id, recordId: r.order_id, assigneeUserId: r.created_by, dueAt: new Date(r.expected_at),
    });
  }

  for (const r of await rows<any>(tx, sql`
    select id, item_id, to_location_id, pool_id, expected_at, dispatched_by, ${milli(sql`qty - received - settled`)} outstanding from stock_transfers
    where organization_id = ${organizationId} and status in ('dispatched', 'part_received') and qty > received + settled
      and coalesce(expected_at, dispatched_at + interval '3 days') < ${at(now)} and ${forItems(sql`item_id`)}`)) {
    const item = names.get(r.item_id);
    add("transfer_overdue", {
      key: `transfer:${r.id}`,
      title: `Transfer of ${show(r.outstanding)} × ${item.sku} ${item.name} to ${stores.get(r.to_location_id)?.name} hasn't arrived`,
      detail: "Record what arrived, or settle the difference.",
      facts: { outstanding: r.outstanding },
      poolId: r.pool_id, itemId: r.item_id, locationId: r.to_location_id, blockId: stores.get(r.to_location_id)?.block_id, recordId: r.id, assigneeUserId: r.dispatched_by,
    });
  }

  for (const r of await rows<any>(tx, sql`
    select s.id, b.item_id, b.location_id, b.pool_id, s.work_order_id, s.created_by, ${milli(sql`s.qty - s.issued - s.released`)} remaining
    from stock_reservations s join stock_balances b on b.id = s.balance_id
    where s.organization_id = ${organizationId} and s.qty > s.issued + s.released and coalesce(s.review_at, s.created_at + make_interval(days => ${settings.agedAfterDays})) < ${at(now)} and ${forItems(sql`b.item_id`)}`)) {
    const item = names.get(r.item_id);
    add("aged_reservation", {
      key: `reserved:${r.id}`,
      title: `${show(r.remaining)} × ${item.sku} ${item.name} reserved but not collected`,
      detail: "Release it if the job no longer needs it.",
      facts: { remaining: r.remaining },
      poolId: r.pool_id, itemId: r.item_id, locationId: r.location_id, blockId: stores.get(r.location_id)?.block_id, workOrderId: r.work_order_id, recordId: r.id, assigneeUserId: r.created_by,
    });
  }

  for (const r of await rows<any>(tx, sql`
    select s.id, s.item_id, s.pool_id, s.block_id, b.location_id, s.work_order_id, s.maintenance_request_id, s.issued_to, wo.status job_status, s.due_back_at,
      ${milli(sql`s.qty - s.consumed - s.returned - s.written_off`)} outstanding
    from stock_issues s join stock_balances b on b.id = s.balance_id left join work_orders wo on wo.id = s.work_order_id
    where s.organization_id = ${organizationId} and s.qty > s.consumed + s.returned + s.written_off and ${forItems(sql`s.item_id`)}
      and (wo.status in ('completed', 'rejected') or s.due_back_at < ${at(now)} or (s.due_back_at is null and s.issued_at < ${at(aged)}))`)) {
    const item = names.get(r.item_id);
    const finished = r.job_status === "completed" || r.job_status === "rejected";
    add("custody_open", {
      key: `custody:${r.id}`,
      severity: finished ? "high" : "medium",
      title: `${show(r.outstanding)} × ${item.sku} ${item.name} still out${finished ? " after the job ended" : ""}`,
      detail: "Record what was used, returned or lost.",
      facts: { outstanding: r.outstanding },
      poolId: r.pool_id, itemId: r.item_id, locationId: r.location_id, blockId: r.block_id, workOrderId: r.work_order_id, maintenanceRequestId: r.maintenance_request_id, recordId: r.id, assigneeUserId: r.issued_to, dueAt: r.due_back_at ? new Date(r.due_back_at) : null,
    });
  }

  for (const r of await rows<any>(tx, sql`
    select b.id, b.item_id, b.location_id, b.pool_id, l.code, l.status lot_status, l.expires_at, ${milli(sql`b.reserved`)} reserved, ${milli(sql`b.quarantined`)} quarantined,
      (l.id is not null and (l.status = 'recalled' or l.expires_at <= ${at(now)})) blocked
    from stock_balances b left join stock_lots l on l.id = b.lot_id
    where b.organization_id = ${organizationId} and (b.quarantined > 0 or (b.reserved > 0 and l.id is not null)) and ${forItems(sql`b.item_id`)}`)) {
    const item = names.get(r.item_id);
    const store = stores.get(r.location_id);
    const where = { poolId: r.pool_id, itemId: r.item_id, locationId: r.location_id, blockId: store?.block_id, recordId: r.id, assigneeUserId: store?.responsible_user_id };
    if (r.blocked && r.reserved > 0) {
      add("expired_reserved", {
        ...where, key: `expired:${r.id}`, severity: "high",
        title: `${item.sku} ${item.name} batch ${r.code} is ${r.lot_status === "recalled" ? "recalled" : "expired"} but reserved for a job`,
        detail: "Release the reservation and choose other stock.", facts: { reserved: r.reserved },
      });
    }
    if (r.quarantined > 0) {
      add("quarantine_open", {
        ...where, key: `quarantine:${r.id}`,
        title: `${show(r.quarantined)} × ${item.sku} ${item.name} in quarantine at ${store?.name}`,
        detail: "Check it, then release it or write it off.", facts: { quarantined: r.quarantined },
      });
    }
  }

  if (itemIds) return problems;

  // Whole-store checks, only made by the sweep.
  const holding = new Set(positions.filter((p) => p.onHand > 0 || p.policy?.enabled).map((p) => p.locationId));
  if (settings.countEveryDays > 0) {
    for (const store of stores.values()) {
      if (store.status !== "active" || !store.stockable || !holding.has(store.id)) continue;
      const due = new Date(+new Date(store.last_counted_at ?? store.created_at) + settings.countEveryDays * DAY);
      if (due > now) continue;
      add("count_due", {
        key: `count:${store.id}`, title: `Count ${store.name}`, detail: `Last counted ${store.last_counted_at ? new Date(store.last_counted_at).toLocaleDateString("en-GB") : "never"}.`,
        poolId: store.pool_id, locationId: store.id, blockId: store.block_id, recordId: store.id, assigneeUserId: store.responsible_user_id, dueAt: due,
      });
    }
  }
  for (const r of await rows<any>(tx, sql`
    select id, pool_id, location_id, status, counted_by, scheduled_for from stock_counts where organization_id = ${organizationId}
      and (status = 'stale' or (status in ('counting', 'review') and updated_at < ${at(now)} - interval '2 days') or (status = 'scheduled' and scheduled_for < ${at(now)}))
      and not exists (select 1 from stock_counts later where later.location_id = stock_counts.location_id and later.created_at > stock_counts.created_at)`)) {
    const store = stores.get(r.location_id);
    add("count_stale", {
      key: `stale:${r.id}`, title: `Stocktake at ${store?.name}: ${r.status === "stale" ? "count again" : r.status === "scheduled" ? "due to start" : "not finished"}`,
      detail: r.status === "stale" ? "Stock moved while it was being counted." : "Finish or cancel it.",
      poolId: r.pool_id, locationId: r.location_id, blockId: store?.block_id, recordId: r.id, assigneeUserId: r.counted_by ?? store?.responsible_user_id,
    });
  }
  for (const gap of await reconcile(tx, organizationId)) {
    const item = names.get(gap.itemId);
    add("reconciliation", {
      key: `ledger:${gap.what}:${gap.recordId}`, severity: "high", title: `${item?.sku ?? "Stock"}: the ${gap.what} figure doesn't match its history`,
      detail: "Check the movement history, then correct it with an approved adjustment.", facts: { expected: show(gap.ledger), recorded: show(gap.recorded) }, itemId: gap.itemId, locationId: gap.locationId, recordId: gap.recordId,
      blockId: gap.locationId ? stores.get(gap.locationId)?.block_id : null, poolId: gap.locationId ? stores.get(gap.locationId)?.pool_id : null,
    });
  }
  return problems;
}

export type Gap = { what: string; recordId: string; itemId: string; locationId: string | null; ledger: number; recorded: number };

/** Compares every stored figure with the ledger. Reports differences; never corrects them. */
export async function reconcile(conn: Db, organizationId: string): Promise<Gap[]> {
  const compare = (what: string, query: SQL) =>
    rows<any>(conn, sql`select id, item_id, location_id, ${milli(sql`ledger`)} ledger, ${milli(sql`recorded`)} recorded from (${query}) x where ledger <> recorded`).then((found) =>
      found.map((r): Gap => ({ what, recordId: r.id, itemId: r.item_id, locationId: r.location_id, ledger: r.ledger, recorded: r.recorded })),
    );
  const bucket = (column: SQL) => sql`
    select b.id, b.item_id, b.location_id, coalesce((select sum(m.${column}) from stock_movements m where m.balance_id = b.id), 0) ledger, b.${column} recorded
    from stock_balances b where b.organization_id = ${organizationId}`;
  const checks = [
    await compare("usable", bucket(sql`usable`)),
    await compare("quarantined", bucket(sql`quarantined`)),
    await compare("reserved", bucket(sql`reserved`)),
    await compare("job reservations", sql`
      select b.id, b.item_id, b.location_id, b.reserved ledger, coalesce((select sum(qty - issued - released) from stock_reservations r where r.balance_id = b.id), 0) recorded
      from stock_balances b where b.organization_id = ${organizationId}`),
    await compare("job custody", sql`
      select i.id, i.item_id, null::varchar location_id, coalesce((select sum(custody) from stock_movements m where m.issue_id = i.id), 0) ledger, i.qty - i.consumed - i.returned - i.written_off recorded
      from stock_issues i where i.organization_id = ${organizationId}`),
    await compare("in transit", sql`
      select t.id, t.item_id, t.to_location_id location_id, coalesce((select sum(transit) from stock_movements m where m.transfer_id = t.id), 0) ledger,
        case when t.status in ('requested', 'cancelled') then 0 else t.qty - t.received - t.settled end recorded
      from stock_transfers t where t.organization_id = ${organizationId}`),
    await compare("order receipts", sql`
      select l.id, l.item_id, l.location_id, coalesce((select sum(usable + quarantined) from stock_movements m where m.order_line_id = l.id and m.type = 'receipt'), 0) ledger, l.received_usable + l.received_quarantined recorded
      from stock_order_lines l where l.organization_id = ${organizationId}`),
  ];
  return checks.flat();
}

/** Opens, refreshes and closes warnings so each problem has one open row. */
export async function refreshExceptions(command: Pick<Command, "tx" | "organizationId" | "now" | "emit">, itemIds?: string[]) {
  const { tx, organizationId, now } = command;
  const problems = await findProblems(tx, organizationId, itemIds, now);
  const scope = and(eq(stockExceptions.organizationId, organizationId), eq(stockExceptions.status, "open"), itemIds ? inArray(stockExceptions.itemId, itemIds) : undefined);
  // The ledger check only runs in the sweep, so a normal change must not close its findings.
  const open = (await tx.select().from(stockExceptions).where(scope)).filter((row) => !itemIds || row.kind !== "reconciliation");
  const byKey = new Map(open.map((row) => [row.dedupeKey, row]));
  const result = { opened: 0, resolved: 0 };

  for (const { key, ...problem } of problems) {
    const facts = JSON.parse(JSON.stringify(problem.facts ?? {}));
    const current = byKey.get(key);
    byKey.delete(key);
    if (!current) {
      const [row] = await tx.insert(stockExceptions).values({ ...problem, facts, organizationId, dedupeKey: key, openedAt: now, refreshedAt: now }).returning();
      result.opened++;
      await command.emit("exception.opened", row.id, { kind: row.kind, severity: row.severity });
      continue;
    }
    const worse = current.severity !== "urgent" && problem.severity === "urgent";
    const changed = current.title !== problem.title || current.detail !== (problem.detail ?? null) || current.kind !== problem.kind || current.severity !== (problem.severity ?? "medium") || JSON.stringify(sortKeys(current.facts)) !== JSON.stringify(sortKeys(facts)) || current.assigneeUserId !== (problem.assigneeUserId ?? null) || current.workOrderId !== (problem.workOrderId ?? null);
    if (changed) await tx.update(stockExceptions).set({ ...problem, severity: problem.severity ?? "medium", facts, refreshedAt: now }).where(eq(stockExceptions.id, current.id));
    if (worse || (current.kind === "low_stock" && problem.kind === "out_of_stock")) await command.emit("exception.updated", current.id, { kind: problem.kind, severity: problem.severity });
  }
  for (const row of byKey.values()) {
    await tx.update(stockExceptions).set({ status: "resolved", resolvedAt: now, refreshedAt: now }).where(eq(stockExceptions.id, row.id));
    result.resolved++;
    await command.emit("exception.resolved", row.id, { kind: row.kind });
  }
  return result;
}
const sortKeys = (value: Record<string, unknown>) => Object.fromEntries(Object.entries(value ?? {}).sort(([a], [b]) => a.localeCompare(b)));

onStockChange(async (command) => {
  if (command.touched.size) await refreshExceptions(command, [...command.touched]);
});
