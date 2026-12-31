/**
 * External Inventory import. A row is one item, or one item at one store with its opening count and
 * reorder levels. The preview runs the real import and rolls it back, so what it says is what happens.
 */
import { and, eq, sql } from "drizzle-orm";
import * as XLSX from "xlsx";
import { z } from "zod";
import { stockItems, stockLocations, stockMovements, stockBalances, stockPools, stockPolicies } from "@shared/stockSchema";
import { fromMilli, toCost, toMilli } from "@shared/stock";
import { contacts } from "@shared/schema";
import { fail, need, newOperationId, runCommand, seesLocation, zOperationId, type StockActor } from "./core";
import { writeItem, writePolicy } from "./catalogue";
import { requestAdjustment } from "./movements";
import { csvCell } from "./reports";

const COLUMNS = {
  sku: "Required. Your own code for the item.",
  name: "Required for a new item.",
  category: "Required for a new item.",
  type: "consumable, spare or tool. Blank means consumable.",
  base_uom: "How it is counted, for example each or litre. Blank means each.",
  precision: "Decimal places, 0 to 3. Blank means 0.",
  owner: "Name of the stock owner. Needed when a store is given.",
  location: "Store reference code.",
  opening_usable_qty: "Counted now, fit for use.",
  opening_quarantined_qty: "Counted now, not fit for use.",
  counted_on: "Date of the count, YYYY-MM-DD. Needed with an opening count.",
  unit_cost: "Cost of one unit. Leave blank if unknown.",
  currency: "Must match the stock owner's currency.",
  reorder_enabled: "yes or no. Blank means yes when levels are given.",
  reorder_level: "Order when free stock falls to this.",
  target: "Order up to this. Must be higher than reorder_level.",
  supplier: "Company name or email of a contact.",
  pack_size: "Units in one purchase pack.",
  lead_days: "Days from order to delivery.",
  row_ref: "Your own reference for the row. Optional.",
} as const;
type Column = keyof typeof COLUMNS;
const NAMES = Object.keys(COLUMNS) as Column[];
const ALIASES: Record<string, Column> = { stock_owner: "owner", client: "owner", stock_owner_client_reference: "owner", uom: "base_uom", unit: "base_uom", store: "location", location_reference: "location", target_level: "target", lead_time_days: "lead_days", preferred_supplier: "supplier", preferred_supplier_ref: "supplier" };

export const importTemplate = () => `\uFEFF${[
  NAMES.join(","),
  ["LED-001", "LED lamp", "Lighting", "consumable", "each", "0", "Riverside Court", "B1-A-S2", "18", "0", "2026-12-01", "2.50", "GBP", "yes", "10", "30", "", "10", "5", "1"].map((v) => csvCell(v)).join(","),
].join("\r\n")}\r\n`;

const importInput = z.object({ operationId: zOperationId, csv: z.string().min(1).max(5_000_000), commit: z.boolean() });

function parse(csv: string) {
  const book = XLSX.read(csv, { type: "string", raw: true });
  const table = XLSX.utils.sheet_to_json<string[]>(book.Sheets[book.SheetNames[0]], { header: 1, raw: false, defval: "", blankrows: false });
  if (table.length < 2) fail(400, "The file has no rows", "IMPORT_EMPTY");
  if (table.length > 5001) fail(400, "Import up to 5,000 rows at a time", "IMPORT_TOO_BIG");
  const heads = table[0].map((h) => String(h).replace(/^\uFEFF/, "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""));
  const fields = heads.map((h) => (NAMES.includes(h as Column) ? (h as Column) : ALIASES[h]));
  if (!fields.includes("sku")) fail(400, "The file needs a column called sku. Download the template to see the layout.", "IMPORT_COLUMNS");
  const ignored = heads.filter((h, i) => h && !fields[i]);
  return {
    ignored,
    rows: table.slice(1).map((cells, i) => ({ number: i + 2, values: Object.fromEntries(fields.flatMap((f, c) => (f ? [[f, String(cells[c] ?? "").trim()]] : []))) as Partial<Record<Column, string>> })),
  };
}

type RowResult = { row: number; ref: string | null; sku: string; ok: boolean; messages: string[]; actions: string[] };
class Preview extends Error {
  constructor(public result: any) {
    super("preview");
  }
}

export async function importStock(actor: StockActor, body: unknown) {
  need(actor, "inventory.manage_catalogue");
  need(actor, "inventory.manage_locations");
  need(actor, "inventory.policy.manage");
  const { operationId, csv, commit } = importInput.parse(body);
  const parsed = parse(csv);
  const work = async () =>
    runCommand(actor, "import", commit ? operationId : newOperationId("preview"), { csv }, async (command) => {
      const { tx, organizationId, now } = command;
      const results: RowResult[] = [];
      const totals = new Map<string, { sku: string; unit: string; usable: number; quarantined: number }>();
      const seen = new Set<string>();
      const suppliers = await tx.select().from(contacts).where(eq(contacts.organizationId, organizationId));
      const made = { items: 0, levels: 0, openings: 0 };

      for (const { number, values: v } of parsed.rows) {
        const result: RowResult = { row: number, ref: v.row_ref || null, sku: v.sku ?? "", ok: true, messages: [], actions: [] };
        results.push(result);
        const qty = (name: Column, value = v[name]) => {
          if (!value) return null;
          const parsedQty = toMilli(value);
          if (parsedQty === null || parsedQty < 0) throw Object.assign(new Error(`${name} must be a number of zero or more`), { status: 400 });
          return parsedQty;
        };
        const whole = (name: Column) => {
          if (!v[name]) return null;
          if (!/^\d{1,4}$/.test(v[name]!)) throw Object.assign(new Error(`${name} must be a whole number`), { status: 400 });
          return Number(v[name]);
        };
        // Each row gets a savepoint, so one bad row can be reported alongside the rest.
        try {
          await tx.transaction(async (step) => {
            const inner = { ...command, tx: step as typeof tx };
            if (!v.sku) fail(400, "sku is missing");
            const key = `${v.sku.toUpperCase()}|${(v.location ?? "").toUpperCase()}`;
            if (seen.has(key)) fail(400, "This item and store appear more than once in the file");
            seen.add(key);
            let supplierId: string | null = null;
            if (v.supplier) {
              const wanted = v.supplier.toLowerCase();
              const hits = suppliers.filter((c) => c.type !== "tenant" && [c.companyName, c.email, `${c.firstName} ${c.lastName}`].some((name) => name?.trim().toLowerCase() === wanted));
              if (hits.length !== 1) fail(400, hits.length ? `More than one contact is called ${v.supplier}` : `No contact found for ${v.supplier}`);
              supplierId = hits[0].id;
            }
            const cost = v.unit_cost ? toCost(v.unit_cost) : null;
            if (v.unit_cost && (cost === null || cost < 0)) fail(400, "unit_cost must be a number of zero or more");
            const precision = whole("precision");

            let [item] = await step.select().from(stockItems).where(and(eq(stockItems.organizationId, organizationId), sql`upper(${stockItems.sku}) = upper(${v.sku})`));
            if (item) {
              if (v.base_uom && v.base_uom.toLowerCase() !== item.baseUnit.toLowerCase()) fail(400, `${item.sku} is already counted in ${item.baseUnit}`);
              if (precision !== null && precision !== item.precision) fail(400, `${item.sku} is already counted to ${item.precision} decimal places`);
              if (v.name && v.name.toLowerCase() !== item.name.toLowerCase()) result.messages.push(`Already set up as ${item.name}. The name isn't changed.`);
            } else {
              if (!v.name || !v.category) fail(400, "A new item needs a name and category");
              const type = (v.type || "consumable").toLowerCase();
              if (!["consumable", "spare", "tool"].includes(type)) fail(400, "type must be consumable, spare or tool");
              if (precision !== null && precision > 3) fail(400, "precision must be 0 to 3");
              const pack = qty("pack_size") || null;
              item = await writeItem(inner, null, {
                sku: v.sku, name: v.name, category: v.category, stockType: type, baseUnit: v.base_uom || "each", precision: precision ?? 0, purchaseUnit: pack ? "pack" : null, purchaseQty: pack, supplierId, alternateSupplierIds: [], leadTimeDays: whole("lead_days"), estimatedUnitCost: cost, compatibleCategories: [], critical: false, safetyCheck: false, traceability: "none", expiryRequired: false,
              } as any);
              made.items++;
              result.actions.push("Add item");
            }

            const hasStore = !!v.location;
            const usable = qty("opening_usable_qty");
            const quarantined = qty("opening_quarantined_qty");
            const hasLevels = !!v.reorder_level || !!v.target || !!v.reorder_enabled;
            if (!hasStore) {
              if (usable || quarantined || hasLevels) fail(400, "Give the store for the count or levels");
              if (!result.actions.length) result.messages.push("Nothing to change");
              return;
            }
            const [store] = await step.select().from(stockLocations).where(and(eq(stockLocations.organizationId, organizationId), sql`upper(${stockLocations.code}) = upper(${v.location})`));
            if (!store || !seesLocation(actor, store.id)) fail(400, `No store has the reference ${v.location}`);
            const [pool] = await step.select().from(stockPools).where(eq(stockPools.id, store.poolId));
            if (!v.owner) fail(400, "Give the stock owner");
            if (pool.name.toLowerCase() !== v.owner.toLowerCase()) fail(400, `${v.location} doesn't belong to ${v.owner}`);
            if (v.currency && v.currency.toUpperCase() !== pool.currency) fail(400, `${pool.name} records costs in ${pool.currency}`);

            if (hasLevels) {
              const enabled = v.reorder_enabled ? /^(y|yes|true|1)$/i.test(v.reorder_enabled) : true;
              const [existing] = await step.select().from(stockPolicies).where(and(eq(stockPolicies.itemId, item.id), eq(stockPolicies.locationId, store.id)));
              await writePolicy(inner, { itemId: item.id, locationId: store.id, enabled, reorderLevel: qty("reorder_level") ?? 0, targetLevel: qty("target") ?? 0, packSize: qty("pack_size") || null, minOrderQty: existing?.minOrderQty ?? null, leadTimeDays: whole("lead_days"), supplierId, critical: existing?.critical ?? false, ownerUserId: existing?.ownerUserId ?? null });
              made.levels++;
              result.actions.push(existing ? "Change reorder levels" : "Set reorder levels");
            }

            if (usable || quarantined) {
              const counted = v.counted_on ? new Date(`${v.counted_on}T00:00:00Z`) : null;
              if (!counted || Number.isNaN(+counted) || counted > now) fail(400, "counted_on must be the date of the count, as YYYY-MM-DD");
              const [earlier] = await step.select({ id: stockMovements.id }).from(stockMovements).innerJoin(stockBalances, eq(stockBalances.id, stockMovements.balanceId)).where(and(eq(stockBalances.itemId, item.id), eq(stockBalances.locationId, store.id))).limit(1);
              if (earlier) fail(409, "This item already has stock history here. Use a stocktake to correct it.");
              for (const [bucket, amount] of [["usable", usable], ["quarantined", quarantined]] as const) {
                if (amount) await requestAdjustment(inner, { itemId: item.id, locationId: store.id, bucket, direction: "add", qty: amount, reason: "opening", note: `Counted on ${v.counted_on}. Imported${v.row_ref ? `, row ${v.row_ref}` : ""}.`, unitCost: cost });
              }
              made.openings++;
              result.actions.push(`Opening count ${fromMilli((usable ?? 0) + (quarantined ?? 0))} ${item.baseUnit}`);
              const total = totals.get(item.id) ?? { sku: item.sku, unit: item.baseUnit, usable: 0, quarantined: 0 };
              total.usable += usable ?? 0;
              total.quarantined += quarantined ?? 0;
              totals.set(item.id, total);
              if (cost === null) result.messages.push("No cost given, so its value is recorded as unknown");
            }
            if (!result.actions.length) result.messages.push("Nothing to change");
          });
        } catch (error: any) {
          if (!error?.status && error?.name !== "ZodError") throw error;
          result.ok = false;
          result.actions = [];
          result.messages = [error.message];
        }
      }
      const bad = results.filter((r) => !r.ok).length;
      const summary = { made: bad && commit ? {} : made, totals: [...totals.values()], results, badRows: bad, goodRows: results.length - bad, ignoredColumns: parsed.ignored, committed: commit };
      if (!commit) throw new Preview(summary);
      if (bad) fail(400, `${bad} row${bad === 1 ? " needs" : "s need"} fixing. Nothing was imported.`, "IMPORT_ERRORS", { results: results.filter((r) => !r.ok) });
      await command.audit("import", operationId, "import", `Imported ${results.length} stock rows`, { metadata: made });
      return summary;
    });
  try {
    return await work();
  } catch (error) {
    if (error instanceof Preview) return error.result;
    throw error;
  }
}
