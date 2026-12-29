/** External Inventory reports. The same rows feed the screen, the CSV and the PDF. */
import { sql } from "drizzle-orm";
import { db } from "../db";
import { ADJUST_REASONS, COUNT_STATUSES, EXCEPTION_KINDS, MOVEMENT_TYPES, ORDER_STATUSES, REPORTS, type ReportKey } from "@shared/stock";
import { escapeHtml } from "../creditRequestEmailEscape";
import { fail, inventoryEnabled, need, systemActor, wire, type StockActor } from "./core";
import { adjustments, counts, directory, exceptionList, movements, orders, placesFor, stockRows, type Filter } from "./queries";
import { at, milli, rows } from "./state";

type Kind = "text" | "qty" | "money" | "date" | "cost";
/** A money column is dropped for anyone who may not see costs. `money` is in pennies, `cost` is a unit price. */
export type Column = { key: string; label: string; kind?: Kind };
export type Report = { key: ReportKey; title: string; scope: string; asOf: string; columns: Column[]; rows: Record<string, any>[]; totals: Array<{ currency: string; costMinor: number; unknownLines: number }>; notes: string[]; truncated: boolean };

const MAX_ROWS = 20_000;
const LEVELS = { out: "Out of stock", low: "Low stock", healthy: "Healthy", unmonitored: "Not monitored" };
const range = (filter: Filter) => {
  const from = filter.from ?? new Date(Date.now() - 90 * 86_400_000);
  const until = filter.to ? new Date(+filter.to + (+filter.to % 86_400_000 === 0 ? 86_399_999 : 0)) : new Date();
  return { from, until };
};

export async function runReport(actor: StockActor, key: string, filter: Filter): Promise<Report> {
  need(actor, "inventory.view");
  if (!(key in REPORTS)) fail(404, "Report not found", "REPORT_NOT_FOUND");
  const dir = await directory(actor);
  const places = placesFor(actor, dir, filter);
  const ids = places.length ? sql.join(places.map((p) => sql`${p.id}`), sql`, `) : sql`''`;
  const { from, until } = range(filter);
  const org = actor.organizationId;
  let columns: Column[] = [];
  let found: Record<string, any>[] = [];
  let totals: Report["totals"] = [];
  const notes: string[] = [];
  const period = () => notes.push(`From ${from.toLocaleDateString("en-GB")} to ${until.toLocaleDateString("en-GB")}.`);
  const item = [{ key: "sku", label: "SKU" }, { key: "itemName", label: "Item" }];

  if (key === "stock-levels") {
    const historic = !!filter.to;
    columns = [{ key: "poolName", label: "Stock owner" }, { key: "path", label: "Store" }, ...item, { key: "baseUnit", label: "Unit" }, { key: "onHand", label: "On hand", kind: "qty" }, { key: "reserved", label: "Reserved", kind: "qty" }, { key: "quarantined", label: "Quarantined", kind: "qty" }, { key: "free", label: "Free", kind: "qty" }];
    if (historic) {
      const past = await rows<any>(db, sql`select item_id, location_id, ${milli(sql`sum(usable)`)} usable, ${milli(sql`sum(quarantined)`)} quarantined, ${milli(sql`sum(reserved)`)} reserved from stock_movements
        where organization_id = ${org} and location_id in (${ids}) and recorded_at <= ${at(until)} group by 1, 2`);
      found = past.map((r) => {
        const i = dir.itemById.get(r.item_id)!;
        const p = dir.placeById.get(r.location_id)!;
        return { sku: i.sku, itemName: i.name, category: i.category, baseUnit: i.baseUnit, poolName: p.poolName, path: p.path, usable: r.usable, quarantined: r.quarantined, reserved: r.reserved, onHand: r.usable + r.quarantined, free: r.usable - r.reserved };
      }).filter((r) => r.onHand || r.reserved).filter((r) => !filter.category || r.category === filter.category);
      notes.push("Worked out from the movement history as recorded by that date.");
    } else {
      columns.push({ key: "reorderLevel", label: "Reorder at", kind: "qty" }, { key: "targetLevel", label: "Target", kind: "qty" }, { key: "status", label: "Status" }, { key: "currency", label: "Currency" }, { key: "valueMinor", label: "Estimated value", kind: "money" }, { key: "unvaluedQty", label: "Quantity with no known cost", kind: "qty" });
      found = (await stockRows(actor, dir, filter)).map((r) => ({ ...r, itemName: r.name, status: LEVELS[r.level] }));
      notes.push("Value is an operational estimate from known receipt costs, not an accounting figure.");
    }
  } else if (key === "reorder") {
    columns = [...item, { key: "path", label: "Store" }, { key: "status", label: "Status" }, { key: "free", label: "Free", kind: "qty" }, { key: "reorderLevel", label: "Reorder at", kind: "qty" }, { key: "targetLevel", label: "Target", kind: "qty" }, { key: "inbound", label: "On the way", kind: "qty" }, { key: "nextEta", label: "Expected", kind: "date" }, { key: "unmet", label: "Needed by jobs", kind: "qty" }, { key: "position", label: "Position", kind: "qty" }, { key: "suggested", label: "Suggested order", kind: "qty" }, { key: "openOrder", label: "Open order" }, { key: "supplierName", label: "Supplier" }];
    found = (await stockRows(actor, dir, { ...filter, level: filter.level ?? "attention" })).map((r) => ({ ...r, itemName: r.name, status: r.allReserved ? "All reserved" : LEVELS[r.level], openOrder: r.openOrder ? `${r.openOrder.number} (${ORDER_STATUSES[r.openOrder.status as keyof typeof ORDER_STATUSES]})` : "" }));
  } else if (key === "shortages") {
    columns = [{ key: "kindLabel", label: "Type" }, { key: "title", label: "Job or visit" }, ...item, { key: "blockName", label: "Block" }, { key: "unmet", label: "Short by", kind: "qty" }, { key: "free", label: "Free now", kind: "qty" }, { key: "dueAt", label: "Needed by", kind: "date" }, { key: "eta", label: "Next delivery", kind: "date" }, { key: "severity", label: "Priority" }, { key: "assigneeName", label: "Owner" }];
    found = (await exceptionList(actor, dir, filter)).filter((e) => e.kind === "job_shortage" || e.kind === "ppm_shortage")
      .map((e) => ({ ...e, kindLabel: EXCEPTION_KINDS[e.kind as keyof typeof EXCEPTION_KINDS], unmet: Number(e.facts.unmet ?? Math.max(0, Number(e.facts.requested) - Number(e.facts.free))), free: Number(e.facts.free), eta: e.facts.eta ?? null, facts: undefined }));
  } else if (key === "usage") {
    period();
    columns = [{ key: "usedAt", label: "Date", kind: "date" }, { key: "blockName", label: "Block" }, { key: "jobTitle", label: "Job" }, { key: "assetName", label: "Asset" }, ...item, { key: "used", label: "Used", kind: "qty" }, { key: "baseUnit", label: "Unit" }, { key: "currency", label: "Currency" }, { key: "costMinor", label: "Material cost", kind: "money" }, { key: "unvaluedQty", label: "Quantity with no known cost", kind: "qty" }];
    const uses = await rows<any>(db, sql`
      select m.effective_at "usedAt", m.block_id, m.item_id, m.pool_id, mr.title "jobTitle", a.name "assetName", ${milli(sql`-m.custody`)} used,
        (sign(-m.custody) * round(m.valued_qty * coalesce(m.unit_cost, 0) * 100))::float8 "costMinor", ${milli(sql`sign(-m.custody) * (abs(m.custody) - m.valued_qty)`)} "unvaluedQty"
      from stock_movements m left join maintenance_requests mr on mr.id = m.maintenance_request_id left join asset_inventory a on a.id = m.asset_id
      where m.organization_id = ${org} and m.type in ('consume', 'consume_reversal') and m.effective_at between ${at(from)} and ${at(until)}
        and ${filter.blockId ? sql`m.block_id = ${filter.blockId}` : actor.blockIds ? sql`(m.location_id in (${ids}) or m.block_id in (${actor.blockIds.size ? sql.join([...actor.blockIds].map((b) => sql`${b}`), sql`, `) : sql`''`}))` : sql`m.location_id in (${ids})`}
        and ${filter.itemId ? sql`m.item_id = ${filter.itemId}` : sql`true`} order by m.seq desc limit ${MAX_ROWS + 1}`);
    found = uses.map((r) => ({ ...r, blockName: dir.blockById.get(r.block_id) ?? "", sku: dir.itemById.get(r.item_id)?.sku, itemName: dir.itemById.get(r.item_id)?.name, category: dir.itemById.get(r.item_id)?.category, baseUnit: dir.itemById.get(r.item_id)?.baseUnit, currency: dir.poolById.get(r.pool_id)?.currency }))
      .filter((r) => !filter.category || r.category === filter.category);
    totals = totalBy(found, "costMinor", (r) => r.unvaluedQty !== 0);
    notes.push("Each use is counted once, at the cost fixed when the stock was issued. Corrections appear as negative lines.");
  } else if (key === "movements") {
    period();
    columns = [{ key: "effectiveAt", label: "Date", kind: "date" }, { key: "typeLabel", label: "Type" }, ...item, { key: "path", label: "Store" }, { key: "usable", label: "Usable", kind: "qty" }, { key: "quarantined", label: "Quarantined", kind: "qty" }, { key: "reserved", label: "Reserved", kind: "qty" }, { key: "custody", label: "With people", kind: "qty" }, { key: "transit", label: "In transit", kind: "qty" }, { key: "jobTitle", label: "Job" }, { key: "actorName", label: "By" }, { key: "reference", label: "Reference" }, { key: "note", label: "Note" }, { key: "unitCost", label: "Unit cost", kind: "cost" }, { key: "id", label: "Movement ID" }];
    const all = await movements(actor, { ...filter, from, to: until, page: 1 }, MAX_ROWS + 1);
    found = all.rows.map((m) => ({ ...m, typeLabel: MOVEMENT_TYPES[m.type as keyof typeof MOVEMENT_TYPES] ?? m.type }));
  } else if (key === "orders") {
    columns = [{ key: "number", label: "Order" }, { key: "statusLabel", label: "Status" }, { key: "poolName", label: "Stock owner" }, { key: "supplierName", label: "Supplier" }, { key: "externalRef", label: "Order reference" }, ...item, { key: "path", label: "Store" }, { key: "requested", label: "Requested", kind: "qty" }, { key: "ordered", label: "Ordered", kind: "qty" }, { key: "receivedUsable", label: "Received", kind: "qty" }, { key: "receivedQuarantined", label: "To quarantine", kind: "qty" }, { key: "outstanding", label: "Outstanding", kind: "qty" }, { key: "expectedAt", label: "Expected", kind: "date" }, { key: "late", label: "Late" }, { key: "currency", label: "Currency" }, { key: "estimateMinor", label: "Estimated cost", kind: "money" }, { key: "receivedMinor", label: "Received cost", kind: "money" }];
    const allowed = new Set(places.map((p) => p.id));
    const paid = new Map((await rows<any>(db, sql`select order_line_id id, sum(round(valued_qty * coalesce(unit_cost, 0) * 100))::float8 total from stock_movements where organization_id = ${org} and type = 'receipt' and order_line_id is not null group by 1`)).map((r) => [r.id, r.total]));
    found = (await orders(actor, { status: filter.status })).filter((o) => (!filter.from || o.createdAt >= from) && (!filter.to || o.createdAt <= until) && (!filter.supplierId || o.supplierId === filter.supplierId)).flatMap((o) =>
      o.lines.filter((l) => allowed.has(l.locationId)).map((l) => ({
        number: o.number, statusLabel: ORDER_STATUSES[o.status as keyof typeof ORDER_STATUSES], poolName: o.poolName, supplierName: o.supplierName, externalRef: o.externalRef, expectedAt: o.expectedAt, late: o.late ? "Late" : "", currency: o.currency,
        sku: l.sku, itemName: l.itemName, path: l.path, requested: l.requested, ordered: l.ordered, receivedUsable: l.receivedUsable, receivedQuarantined: l.receivedQuarantined, outstanding: l.outstanding,
        estimateMinor: l.estimatedUnitCost === null ? null : Math.round(((l.ordered ?? l.requested) * l.estimatedUnitCost) / 100_000), receivedMinor: paid.get(l.id) ?? 0,
      })));
    notes.push("Estimated cost is what was approved or ordered. Received cost is what deliveries were recorded at. Neither is an invoice.");
  } else if (key === "counts") {
    period();
    columns = [{ key: "at", label: "Date", kind: "date" }, { key: "source", label: "Source" }, { key: "statusLabel", label: "Status" }, { key: "path", label: "Store" }, ...item, { key: "variance", label: "Difference", kind: "qty" }, { key: "reason", label: "Reason" }, { key: "by", label: "By" }, { key: "approvedBy", label: "Approved by" }, { key: "currency", label: "Currency" }, { key: "varianceMinor", label: "Estimated value", kind: "money" }];
    const allowed = new Set(places.map((p) => p.id));
    const within = (date: Date | string | null) => !!date && new Date(date) >= from && new Date(date) <= until;
    const lines = await rows<any>(db, sql`
      select c.id count_id, b.item_id, b.location_id, l.reason, ${milli(sql`l.counted_usable + l.counted_quarantined - l.expected_usable - l.expected_quarantined`)} variance, round((l.counted_usable + l.counted_quarantined - l.expected_usable - l.expected_quarantined) * b.unit_cost * 100)::float8 minor
      from stock_count_lines l join stock_counts c on c.id = l.count_id join stock_balances b on b.id = l.balance_id
      where c.organization_id = ${org} and l.counted_usable is not null and (l.counted_usable <> l.expected_usable or l.counted_quarantined <> l.expected_quarantined)`);
    const sessions = new Map((await counts(actor)).map((c) => [c.id, c]));
    found = [
      ...lines.filter((l) => allowed.has(l.location_id) && sessions.has(l.count_id)).map((l) => {
        const c = sessions.get(l.count_id)!;
        return { at: c.postedAt ?? c.submittedAt ?? c.createdAt, source: "Stocktake", statusLabel: COUNT_STATUSES[c.status as keyof typeof COUNT_STATUSES], path: c.path, sku: dir.itemById.get(l.item_id)?.sku, itemName: dir.itemById.get(l.item_id)?.name, variance: l.variance, reason: l.reason, by: c.countedByName, approvedBy: c.reviewedByName, currency: c.currency, varianceMinor: l.minor };
      }),
      ...(await adjustments(actor)).filter((a) => allowed.has(a.locationId)).map((a) => ({
        at: a.decidedAt ?? a.createdAt, source: ADJUST_REASONS[a.reason as keyof typeof ADJUST_REASONS], statusLabel: a.status === "posted" ? "Posted" : a.status === "pending" ? "Awaiting approval" : "Rejected", path: a.path, sku: a.sku, itemName: a.itemName, variance: a.delta, reason: a.note, by: a.requestedByName, approvedBy: a.decidedByName, currency: null, varianceMinor: null,
      })),
    ].filter((r) => within(r.at)).sort((a, b) => +new Date(b.at) - +new Date(a.at));
  } else {
    period();
    columns = [{ key: "blockName", label: "Block" }, { key: "lines", label: "Stock lines" }, { key: "lowNow", label: "Low now" }, { key: "outNow", label: "Out now" }, { key: "stockouts", label: "Stockouts in period" }, { key: "repeats", label: "Items out more than once" }, { key: "jobsShort", label: "Jobs held up" }, { key: "ordersWaiting", label: "Orders awaiting approval" }, { key: "currency", label: "Currency" }, { key: "costMinor", label: "Material cost", kind: "money" }, { key: "unknownUses", label: "Uses with no known cost" }];
    found = await blockFigures(actor, from, until, filter.blockId);
    totals = totalBy(found, "costMinor", (r) => r.unknownUses > 0);
  }

  const costs = actor.actions.has("inventory.cost.view");
  const scope = [filter.blockId && dir.blockById.get(filter.blockId), filter.locationId && dir.placeById.get(filter.locationId)?.path, filter.poolId && dir.poolById.get(filter.poolId)?.name, filter.category].filter(Boolean).join(", ") || (actor.locationIds ? "Your stores" : "All stores");
  const truncated = found.length > MAX_ROWS;
  if (truncated) notes.push(`Only the first ${MAX_ROWS.toLocaleString("en-GB")} lines are included. Narrow the dates or filters for the rest.`);
  return {
    key: key as ReportKey, title: REPORTS[key as ReportKey], scope, asOf: (key === "stock-levels" && filter.to ? until : new Date()).toISOString(),
    columns: columns.filter((c) => costs || (c.kind !== "money" && c.kind !== "cost" && c.key !== "currency" && c.key !== "unvaluedQty" && c.key !== "unknownUses")),
    rows: wire(found.slice(0, MAX_ROWS).map((r) => Object.fromEntries(columns.map((c) => [c.key, r[c.key] ?? null]))), actor), totals: costs ? totals : [], notes, truncated,
  };
}

function totalBy(found: Record<string, any>[], field: string, unknown: (r: Record<string, any>) => boolean) {
  const byCurrency = new Map<string, { currency: string; costMinor: number; unknownLines: number }>();
  for (const row of found) {
    if (!row.currency) continue;
    const total = byCurrency.get(row.currency) ?? { currency: row.currency, costMinor: 0, unknownLines: 0 };
    total.costMinor += row[field] ?? 0;
    if (unknown(row)) total.unknownLines++;
    byCurrency.set(row.currency, total);
  }
  return [...byCurrency.values()];
}

/** One line per block and currency. Also frozen into client packs. */
export async function blockFigures(actor: StockActor, from: Date, until: Date, blockId?: string | null) {
  const dir = await directory(actor);
  const wanted = dir.blocks.filter((b) => (!blockId || b.id === blockId) && dir.links.some((l) => l.blockId === b.id));
  if (!wanted.length) return [];
  const stock = (await stockRows(actor, dir, { page: 1, pageSize: 200 })).filter((r) => r.blockId);
  const episodes = await rows<any>(db, sql`
    select block_id, count(*) filter (where kind = 'out_of_stock')::int stockouts, count(distinct maintenance_request_id) filter (where kind = 'job_shortage' and (facts->>'enoughHere') is distinct from 'true')::int jobs
    from stock_exceptions where organization_id = ${actor.organizationId} and opened_at <= ${at(until)} and coalesce(resolved_at, ${at(until)}) >= ${at(from)} group by 1`);
  const repeats = await rows<any>(db, sql`
    select block_id, count(*)::int n from (select block_id, item_id, location_id from stock_exceptions where organization_id = ${actor.organizationId} and kind = 'out_of_stock' and opened_at between ${at(from)} and ${at(until)} group by 1, 2, 3 having count(*) > 1) x group by 1`);
  const waiting = await rows<any>(db, sql`
    select loc.block_id, count(distinct o.id)::int n from stock_orders o join stock_order_lines l on l.order_id = o.id join stock_locations loc on loc.id = l.location_id where o.organization_id = ${actor.organizationId} and o.status = 'submitted' group by 1`);
  const costs = await rows<any>(db, sql`
    select m.block_id, p.currency, sum(sign(-m.custody) * round(m.valued_qty * coalesce(m.unit_cost, 0) * 100))::float8 total, count(*) filter (where abs(m.custody) > m.valued_qty)::int unknown
    from stock_movements m join stock_pools p on p.id = m.pool_id where m.organization_id = ${actor.organizationId} and m.type in ('consume', 'consume_reversal') and m.effective_at between ${at(from)} and ${at(until)} group by 1, 2`);
  return wanted.flatMap((block): Array<{ blockId: string; blockName: string; lines: number; lowNow: number; outNow: number; stockouts: number; repeats: number; jobsShort: number; ordersWaiting: number; currency: string | null; costMinor: number; unknownUses: number }> => {
    const own = stock.filter((r) => r.blockId === block.id);
    const of = (list: any[]) => list.find((r) => r.block_id === block.id);
    const spend = costs.filter((c) => c.block_id === block.id);
    const base = { blockId: block.id, blockName: block.name, lines: own.length, lowNow: own.filter((r) => r.level === "low").length, outNow: own.filter((r) => r.level === "out").length, stockouts: of(episodes)?.stockouts ?? 0, repeats: of(repeats)?.n ?? 0, jobsShort: of(episodes)?.jobs ?? 0, ordersWaiting: of(waiting)?.n ?? 0 };
    return spend.length ? spend.map((c) => ({ ...base, currency: c.currency as string, costMinor: c.total as number, unknownUses: c.unknown as number })) : [{ ...base, currency: null, costMinor: 0, unknownUses: 0 }];
  });
}

const display = (value: any, column: Column) => {
  if (value === null || value === undefined || value === "") return "";
  if (column.kind === "date") return new Date(value).toISOString().slice(0, 10);
  if (column.kind === "money") return (value / 100).toFixed(2);
  return String(value);
};

/** Quotes a cell, and stops a spreadsheet treating typed text as a formula. */
export const csvCell = (value: string, isText = true) => {
  const safe = isText && /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function toCsv(report: Report) {
  const lines = [report.columns.map((c) => csvCell(c.label)).join(",")];
  for (const row of report.rows) lines.push(report.columns.map((c) => csvCell(display(row[c.key], c), !c.kind || c.kind === "text")).join(","));
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export async function toPdf(report: Report, organizationName: string): Promise<Uint8Array> {
  const MAX_PDF_ROWS = 2000;
  const cell = (row: Record<string, any>, c: Column) => `<td class="${c.kind && c.kind !== "text" && c.kind !== "date" ? "n" : ""}">${escapeHtml(display(row[c.key], c))}</td>`;
  const extra = report.rows.length > MAX_PDF_ROWS ? [`The first ${MAX_PDF_ROWS} lines are shown. Use the CSV for all ${report.rows.length}.`] : [];
  const columns = report.columns.filter((c) => c.key !== "id");
  const html = `<!doctype html><meta charset="utf-8"><style>
    body{font:10px/1.4 Arial,sans-serif;color:#1d2433}h1{font-size:18px;margin:0 0 2px}p{margin:0 0 4px;color:#556}table{width:100%;border-collapse:collapse;margin-top:10px}
    th,td{padding:4px 5px;border-bottom:1px solid #dde2ea;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#f3f5f9}.n{text-align:right;white-space:nowrap}thead{display:table-header-group}tr{break-inside:avoid}</style>
    <h1>${escapeHtml(report.title)}</h1><p>${escapeHtml(organizationName)} · ${escapeHtml(report.scope)} · As of ${escapeHtml(new Date(report.asOf).toLocaleString("en-GB", { timeZone: "Europe/London" }))}</p>
    ${[...report.notes, ...extra].map((n) => `<p>${escapeHtml(n)}</p>`).join("")}
    ${report.totals.map((t) => `<p><b>Total ${escapeHtml(t.currency)} ${(t.costMinor / 100).toFixed(2)}</b>${t.unknownLines ? `, not counting ${t.unknownLines} with no known cost` : ""}</p>`).join("")}
    <table><thead><tr>${columns.map((c) => `<th>${escapeHtml(c.label)}</th>`).join("")}</tr></thead><tbody>${report.rows.slice(0, MAX_PDF_ROWS).map((r) => `<tr>${columns.map((c) => cell(r, c)).join("")}</tr>`).join("") || `<tr><td colspan="${columns.length}">Nothing to show.</td></tr>`}</tbody></table>`;
  const { withPdfPage } = await import("../pdfBrowserPool");
  return withPdfPage(async (page) => {
    await page.setContent(html, { waitUntil: "load" });
    return page.pdf({ format: "A4", landscape: true, printBackground: true, margin: { top: "12mm", bottom: "12mm", left: "10mm", right: "10mm" } });
  });
}

/** A frozen summary for a client pack. Costs only go to audiences who already see finances. */
export async function packInventory(organizationId: string, blockId?: string | null, audience?: string | null) {
  if (!(await inventoryEnabled(organizationId))) return null;
  const until = new Date();
  const from = new Date(+until - 90 * 86_400_000);
  const figures = await blockFigures(await systemActor(organizationId), from, until, blockId);
  if (!figures.length) return null;
  const costs = audience === "directors" || audience === "investor";
  return {
    asOf: until.toISOString(),
    periodStart: from.toISOString(),
    href: "/block-management/inventory/reports",
    blocks: figures.map(({ costMinor, unknownUses, currency, ...rest }) => ({
      ...rest,
      id: rest.blockId,
      href: `/block-management/inventory?blockId=${rest.blockId}`,
      title: [
        `${rest.blockName}: ${rest.lowNow} low, ${rest.outNow} out of stock, ${rest.jobsShort} jobs held up, ${rest.ordersWaiting} orders awaiting approval`,
        costs && currency ? `materials ${currency} ${(costMinor / 100).toFixed(2)}${unknownUses ? ` plus ${unknownUses} uses with no known cost` : ""}` : "",
      ].filter(Boolean).join(", "),
      ...(costs ? { currency, costMinor, unknownUses } : {}),
    })),
    label: costs ? "Material cost is an operational estimate, not an accounting figure" : null,
  };
}
