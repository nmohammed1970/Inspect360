import { useState } from "react";
import { ADJUST_REASONS, LOCATION_TYPES, STOCK_TYPES, TRACEABILITY_MODES } from "@shared/stock";
import { useQuery } from "@tanstack/react-query";
import { StockForm, type Field, type Option } from "./StockForm";
import { cash, day, isoDay, num, unit, type Stock } from "./stockUi";

/** Every change to stock, as a form in a drawer. */

export const choices = (labels: Record<string, string>, keep: (key: string) => boolean = () => true): Option[] => Object.entries(labels).filter(([value]) => keep(value)).map(([value, label]) => ({ value, label }));
const named = (rows: Array<{ id: string; name: string }> | undefined): Option[] => (rows ?? []).map((r) => ({ value: r.id, label: r.name }));
const symbol = (currency: string) => (0).toLocaleString("en-GB", { style: "currency", currency, minimumFractionDigits: 0, maximumFractionDigits: 0 }).replace("0", "").trim();
const today = () => isoDay(new Date());
const EVIDENCE: Field = { name: "evidenceUrls", label: "Photos", kind: "files", optional: true };
const NOTE: Field = { name: "note", label: "Notes", kind: "area", optional: true };
type Common = { stock: Stock; onClose: () => void; onDone?: (result: any) => void };
/** A shelf or batch as the server describes it. */
export type Balance = { id: string; itemId: string; path: string; usable: number; quarantined: number; reserved: number; free: number; lotCode?: string | null; unitCost?: number | null };

export type ReceiveFrom = { itemId?: string; locationId?: string; orderLineId?: string; outstanding?: number; supplierId?: string | null; unitCost?: number | null; orderNumber?: number };
export function ReceiveForm({ stock, from = {}, ...common }: Common & { from?: ReceiveFrom }) {
  const { item, store, pool } = stock;
  return (
    <StockForm
      {...common} kind="Stock in" title={from.orderNumber ? `Receive order ${from.orderNumber}` : "Receive stock"} text={from.orderNumber ? `${num(from.outstanding)} still to come on this line.` : "Record what has physically arrived."}
      path="/receive" submit="Confirm receipt" done="Stock received"
      initial={{ itemId: from.itemId ?? "", locationId: from.locationId ?? "", qty: "", packs: "no", receivedAt: today(), outcome: "usable", supplierId: from.supplierId ?? "", unitCost: from.unitCost ?? "", orderLineId: from.orderLineId }}
      fields={(v) => {
        const chosen = item(v.itemId);
        const currency = pool(store(v.locationId)?.poolId)?.currency ?? "GBP";
        const fixed = !!from.orderLineId;
        return [
          ...(fixed ? [] : [{ name: "itemId", label: "Item", kind: "pick", options: stock.itemOptions, then: (id: string) => ({ supplierId: item(id)?.supplierId ?? "", packs: "no" }) } as Field, { name: "locationId", label: "Into store", kind: "pick", options: stock.storeOptions } as Field]),
          { name: "qty", label: v.packs === "yes" ? `Number of ${chosen?.purchaseUnit ?? "pack"}s` : `Quantity${chosen && chosen.baseUnit !== "each" ? ` (${chosen.baseUnit})` : ""}`, kind: "qty", half: true },
          ...(chosen?.purchaseQty ? [{ name: "packs", label: "Counted in", kind: "select", half: true, options: [{ value: "no", label: chosen.baseUnit === "each" ? "Single units" : chosen.baseUnit }, { value: "yes", label: `${chosen.purchaseUnit ?? "Pack"} of ${num(chosen.purchaseQty)}` }] } as Field] : []),
          { name: "outcome", label: "Condition", kind: "select", half: true, options: [{ value: "usable", label: "Fit for use" }, { value: "quarantine", label: "Put in quarantine" }] },
          { name: "receivedAt", label: "Delivery date", kind: "date", half: true },
          ...(chosen && chosen.traceability !== "none" ? [
            { name: "lotCode", label: chosen.traceability === "serial" ? "Serial number" : "Batch number", half: true } as Field,
            { name: "expiresAt", label: "Expiry date", kind: "date", half: true, optional: !chosen.expiryRequired } as Field,
          ] : []),
          { name: "reference", label: "Delivery note", half: true, optional: true, max: 160 },
          { name: "unitCost", label: v.packs === "yes" ? `Cost per ${chosen?.purchaseUnit ?? "pack"}` : "Cost per unit", kind: "money", half: true, optional: true, prefix: symbol(currency), hint: "Leave blank if you don't know it" },
          { name: "supplierId", label: "Supplier", kind: "select", optional: true, options: named(stock.ctx?.suppliers) },
          NOTE, EVIDENCE,
        ];
      }}
      body={(sent) => ({ ...sent, packs: sent.packs === "yes", ...(from.orderLineId ? { itemId: from.itemId, locationId: from.locationId, orderLineId: from.orderLineId } : {}) })}
      confirm={(v) => {
        const chosen = item(v.itemId);
        const total = v.packs === "yes" && chosen?.purchaseQty ? Number(v.qty) * chosen.purchaseQty : Number(v.qty);
        return [
          ["Item", chosen?.name ?? ""], ["Into", store(v.locationId)?.path ?? ""], ["Quantity", unit(Math.round(total * 1000) / 1000, chosen?.baseUnit ?? "")], ["Condition", v.outcome === "usable" ? "Fit for use" : "Quarantine"],
          ["Cost", v.unitCost === "" || v.unitCost === null ? "Unknown" : `${v.unitCost} per ${v.packs === "yes" ? chosen?.purchaseUnit ?? "pack" : "unit"}`],
          ...(from.orderLineId ? [["Left on order", num(Math.round(((from.outstanding ?? 0) - total) * 1000) / 1000)] as [string, string]] : []),
        ];
      }}
      offline={{ command: "receive", label: (v) => `Receive ${v.qty} ${item(v.itemId)?.name ?? ""}` }}
    />
  );
}

export function AdjustForm({ stock, balance, itemId, locationId, reason, ...common }: Common & { balance?: Balance; itemId?: string; locationId?: string; reason?: string }) {
  const opening = reason === "opening";
  return (
    <StockForm
      {...common} kind="Correction" title={opening ? "Opening balance" : "Adjust stock"} text={opening ? "What was counted when this store started being tracked." : "Adds a correction to the history. Someone else may need to approve it."}
      path="/adjustments" submit={opening ? "Post opening balance" : "Send adjustment"} done={opening ? "Opening balance recorded" : "Adjustment sent"}
      initial={{ itemId: balance?.itemId ?? itemId ?? "", locationId: locationId ?? "", direction: opening ? "add" : "remove", bucket: "usable", reason: reason ?? "", qty: "" }}
      fields={(v) => {
        const chosen = stock.item(v.itemId);
        return [
          ...(balance ? [] : [{ name: "itemId", label: "Item", kind: "pick", options: stock.itemOptions } as Field, { name: "locationId", label: "Store", kind: "pick", options: stock.storeOptions } as Field]),
          ...(opening ? [] : [{ name: "direction", label: "Change", kind: "select", half: true, options: [{ value: "remove", label: "Take away" }, { value: "add", label: "Add" }] } as Field]),
          { name: "qty", label: "Quantity", kind: "qty", half: true },
          { name: "bucket", label: "From", kind: "select", half: true, options: [{ value: "usable", label: "Fit for use" }, { value: "quarantined", label: "Quarantine" }] },
          ...(opening ? [] : [{ name: "reason", label: "Reason", kind: "select", half: true, options: choices(ADJUST_REASONS, (k) => k !== "opening") } as Field]),
          ...(!balance && chosen && chosen.traceability !== "none" ? [{ name: "lotCode", label: chosen.traceability === "serial" ? "Serial number" : "Batch number", half: true } as Field, { name: "expiresAt", label: "Expiry date", kind: "date", half: true, optional: !chosen.expiryRequired } as Field] : []),
          ...(v.direction === "add" || opening ? [{ name: "unitCost", label: "Cost per unit", kind: "money", half: true, optional: true, hint: "Leave blank if you don't know it" } as Field] : []),
          { ...NOTE, label: opening ? "Notes" : "What happened", optional: opening }, EVIDENCE,
        ];
      }}
      body={(sent) => ({ ...sent, ...(balance ? { balanceId: balance.id, itemId: undefined, locationId: undefined } : {}), ...(opening ? { direction: "add", reason: "opening" } : {}) })}
      confirm={(v) => [["Item", stock.item(v.itemId)?.name ?? ""], ["Store", balance?.path ?? stock.store(v.locationId)?.path ?? ""], ["Change", `${v.direction === "add" || opening ? "Add" : "Take away"} ${v.qty}`], ["From", v.bucket === "usable" ? "Fit for use" : "Quarantine"], ["Reason", opening ? "Opening balance" : ADJUST_REASONS[v.reason as keyof typeof ADJUST_REASONS]]]}
    />
  );
}

export function TransferForm({ stock, balances, to, qty, ...common }: Common & { balances: Balance[]; to?: string; qty?: number }) {
  const source = (id: string) => balances.find((b) => b.id === id);
  return (
    <StockForm
      {...common} kind="Transfer" title="Move stock" text="Only between stores of the same owner. Reserved and quarantined stock stays where it is." path="/transfers" submit="Move stock" done="Transfer recorded"
      initial={{ fromBalanceId: balances.length === 1 ? balances[0].id : "", toLocationId: to ?? "", qty: qty ?? "", mode: stock.can("inventory.transfer.receive") && stock.can("inventory.transfer.dispatch") ? "immediate" : "request", expectedAt: "" }}
      fields={(v) => {
        const from = source(v.fromBalanceId);
        const owner = stock.ctx?.locations.find((l) => l.path === from?.path)?.poolId;
        return [
          { name: "fromBalanceId", label: "From", kind: "select", options: balances.filter((b) => b.free > 0).map((b) => ({ value: b.id, label: `${b.path}${b.lotCode ? `, batch ${b.lotCode}` : ""} (${num(b.free)} free)` })) },
          { name: "toLocationId", label: "To", kind: "pick", options: stock.storeOptions.filter((o) => { const s = stock.store(o.value)!; return s.path !== from?.path && (!owner || s.poolId === owner); }) },
          { name: "qty", label: "Quantity", kind: "qty", half: true, hint: from ? `${num(from.free)} free` : undefined },
          { name: "mode", label: "How", kind: "select", half: true, options: [
            ...(stock.can("inventory.transfer.dispatch") && stock.can("inventory.transfer.receive") ? [{ value: "immediate", label: "Moved already" }] : []),
            ...(stock.can("inventory.transfer.dispatch") ? [{ value: "dispatch", label: "Send, receive later" }] : []),
            ...(stock.can("inventory.replenish.request") ? [{ value: "request", label: "Ask for it to be sent" }] : []),
          ] },
          ...(v.mode === "immediate" ? [] : [{ name: "expectedAt", label: "Expected", kind: "date", half: true, optional: true } as Field]),
          { name: "reason", label: "Reason", optional: true, kind: "area" },
        ];
      }}
      confirm={(v) => [["Item", stock.item(source(v.fromBalanceId)?.itemId)?.name ?? ""], ["From", source(v.fromBalanceId)?.path ?? ""], ["To", stock.store(v.toLocationId)?.path ?? ""], ["Quantity", v.qty], ["How", v.mode === "immediate" ? "Moved already" : v.mode === "dispatch" ? "Sent, to be received" : "Requested"]]}
    />
  );
}

export function QuarantineForm({ stock, balance, direction, ...common }: Common & { balance: Balance; direction: "in" | "out" }) {
  const into = direction === "in";
  return (
    <StockForm
      {...common} kind="Quarantine" title={into ? "Put in quarantine" : "Release from quarantine"} text={into ? "Stock in quarantine can't be reserved or issued." : "Only release stock that has been checked and is fit for use."} path="/quarantine" submit={into ? "Quarantine" : "Release"} done={into ? "Moved to quarantine" : "Released for use"}
      fields={(v) => [
        { name: "qty", label: "Quantity", kind: "qty", hint: `${num(into ? balance.usable : balance.quarantined)} ${into ? "fit for use" : "in quarantine"}${into && balance.reserved ? `, ${num(balance.reserved)} of it reserved` : ""}` },
        { name: "reason", label: into ? "Reason" : "How it was checked", kind: "area" },
        ...(into && balance.reserved > 0 && Number(v.qty) > balance.free ? [{ name: "releaseReservations", label: "Release the reservations this affects", kind: "check", hint: "The jobs will show as short of stock, and their owners are told." } as Field] : []),
        EVIDENCE,
      ]}
      body={(sent) => ({ ...sent, balanceId: balance.id, direction })}
      confirm={(v) => [["Item", stock.item(balance.itemId)?.name ?? ""], ["Store", balance.path], ["Quantity", v.qty], ["Reason", v.reason]]}
    />
  );
}

export const RevalueForm = ({ stock, balance, currency, ...common }: Common & { balance: Balance; currency: string }) => (
  <StockForm
    {...common} kind="Cost" title="Correct the unit cost" text={`For the stock held now. Past use keeps the cost it had. Currently ${balance.unitCost === null || balance.unitCost === undefined ? "unknown" : `${balance.unitCost} per unit`}.`} path="/revalue" submit="Save cost" done="Cost corrected"
    fields={() => [{ name: "unitCost", label: "Cost per unit", kind: "money", prefix: symbol(currency) }, { ...NOTE, label: "Reason", optional: false }]}
    body={(sent) => ({ ...sent, balanceId: balance.id })}
  />
);

export const CheckoutForm = ({ stock, balance, ...common }: Common & { balance: Balance }) => (
  <StockForm
    {...common} kind="Tools" title="Lend out" text={`${stock.item(balance.itemId)?.name} from ${balance.path}`} path="/checkout" submit="Hand over" done="Lent out"
    initial={{ qty: "1", dueBackAt: isoDay(new Date(Date.now() + 7 * 86_400_000)) }}
    fields={() => [
      { name: "issuedTo", label: "Taken by", kind: "pick", options: named(stock.ctx?.people) }, { name: "qty", label: "Quantity", kind: "qty", half: true, hint: `${num(balance.free)} free` }, { name: "dueBackAt", label: "Due back", kind: "date", half: true },
      ...(stock.item(balance.itemId)?.safetyCheck ? [{ name: "compatibilityConfirmed", label: "I've checked it is safe and right for the work", kind: "check" } as Field] : []), NOTE,
    ]}
    body={(sent) => ({ ...sent, balanceId: balance.id })}
    confirm={(v) => [["Item", stock.item(balance.itemId)?.name ?? ""], ["Taken by", stock.ctx?.people.find((p) => p.id === v.issuedTo)?.name ?? ""], ["Quantity", v.qty], ["Due back", day(v.dueBackAt)]]}
  />
);

export type PolicyValues = { version?: number; enabled?: boolean; reorderLevel?: number; targetLevel?: number; packSize?: number | null; minOrderQty?: number | null; leadTimeDays?: number | null; supplierId?: string | null; critical?: boolean; ownerUserId?: string | null };
export const PolicyForm = ({ stock, itemId, locationId, policy, suggestion, ...common }: Common & { itemId: string; locationId?: string; policy?: PolicyValues | null; suggestion?: { reorderLevel: number; targetLevel: number } | null }) => (
  <StockForm
    {...common} kind="Reorder levels" title={stock.item(itemId)?.name ?? "Reorder levels"} text={locationId ? stock.store(locationId)?.path : "Set when to reorder at a store, even before it holds any."} path="/policies" method="PUT" submit="Save levels" done="Reorder levels saved"
    initial={{ enabled: true, ...policy, locationId: locationId ?? "", ...(policy ? {} : suggestion) }}
    fields={(v) => [
      ...(locationId ? [] : [{ name: "locationId", label: "Store", kind: "pick", options: stock.storeOptions } as Field]),
      { name: "enabled", label: "Watch this stock and warn when it's low", kind: "check" },
      ...(v.enabled ? [
        { name: "reorderLevel", label: "Reorder at", kind: "qty", zero: true, half: true, hint: "Warn when free stock falls to this" } as Field,
        { name: "targetLevel", label: "Order up to", kind: "qty", half: true, hint: suggestion ? `Recent use suggests ${num(suggestion.reorderLevel)} and ${num(suggestion.targetLevel)}` : "Must be higher than the reorder level" } as Field,
        { name: "packSize", label: "Pack size", kind: "qty", half: true, optional: true, hint: "Orders are rounded up to full packs" } as Field,
        { name: "minOrderQty", label: "Smallest order", kind: "qty", half: true, optional: true } as Field,
        { name: "leadTimeDays", label: "Lead time in days", kind: "whole", half: true, optional: true } as Field,
        { name: "supplierId", label: "Supplier", kind: "select", half: true, optional: true, options: named(stock.ctx?.suppliers) } as Field,
        { name: "ownerUserId", label: "Who deals with it", kind: "select", optional: true, options: named(stock.ctx?.people), hint: "They are told first when it runs low" } as Field,
        { name: "critical", label: "Critical stock: treat a shortage as high priority", kind: "check" } as Field,
      ] : []),
    ]}
    body={(sent, v) => ({ ...sent, itemId, locationId: locationId ?? v.locationId, version: policy?.version, ...(v.enabled ? {} : { reorderLevel: policy?.reorderLevel ?? 0, targetLevel: policy?.targetLevel ?? 0 }) })}
  />
);

export function ItemForm({ stock, item, ...common }: Common & { item?: any }) {
  const [more, setMore] = useState(!!item);
  const list = (values: string[]) => values.map((value) => ({ value, label: value }));
  return (
    <StockForm
      {...common} kind="Catalogue" title={item ? `Edit ${item.name}` : "Add an item"} text={item ? "The unit it's counted in can't change once stock has moved." : "One entry for each thing you keep in a store. Installed equipment stays in Internal Inventory."}
      path={item ? `/items/${item.id}` : "/items"} method={item ? "PUT" : "POST"} submit={item ? "Save item" : "Add item"} done={item ? "Item saved" : "Item added"}
      initial={{ stockType: "consumable", baseUnit: "each", precision: "0", traceability: "none", ...item, ...(item ? { precision: String(item.precision), compatibleCategories: (item.compatibleCategories ?? []).join(", "), photo: item.photoUrl ? [item.photoUrl] : [] } : {}), alternateSupplierIds: item?.alternateSupplierIds ?? [] }}
      fields={(v) => [
        { name: "name", label: "Name" },
        { name: "sku", label: "Item code (SKU)", half: true, max: 64 }, { name: "category", label: "Category", half: true, max: 80, hint: stock.ctx?.categories.length ? `Used so far: ${stock.ctx.categories.slice(0, 5).join(", ")}` : undefined },
        { name: "stockType", label: "Type", kind: "select", half: true, options: choices(STOCK_TYPES) }, { name: "baseUnit", label: "Counted in", half: true, max: 24, hint: "each, litre, metre" },
        { name: "supplierId", label: "Main supplier", kind: "select", half: true, optional: true, options: named(stock.ctx?.suppliers) }, { name: "estimatedUnitCost", label: "Usual cost per unit", kind: "money", half: true, optional: true },
        ...(more ? [
          { name: "precision", label: "Decimal places", kind: "select", half: true, options: list(["0", "1", "2", "3"]), hint: "0 for whole units only" } as Field, { name: "leadTimeDays", label: "Lead time in days", kind: "whole", half: true, optional: true } as Field,
          { name: "purchaseUnit", label: "Bought by the", half: true, optional: true, max: 24, hint: "box, roll, drum" } as Field, { name: "purchaseQty", label: "Units in one", kind: "qty", half: true, optional: true } as Field,
          { name: "manufacturer", label: "Manufacturer", half: true, optional: true } as Field, { name: "model", label: "Model", half: true, optional: true } as Field,
          { name: "partNumber", label: "Part number", half: true, optional: true } as Field, { name: "supplierSku", label: "Supplier's code", half: true, optional: true } as Field,
          { name: "barcode", label: "Barcode", half: true, optional: true, max: 80 } as Field,
          { name: "traceability", label: "Tracked by", kind: "select", half: true, options: choices(TRACEABILITY_MODES) } as Field,
          ...(v.traceability === "none" ? [] : [{ name: "expiryRequired", label: "Has an expiry date. Expired stock is quarantined automatically.", kind: "check" } as Field]),
          { name: "compatibleCategories", label: "Fits these asset categories", kind: "words", optional: true, hint: "Separate with commas. It is then suggested on jobs for those assets." } as Field,
          { name: "critical", label: "Critical: treat a shortage as high priority", kind: "check" } as Field, { name: "safetyCheck", label: "Safety-sensitive: confirm it's the right part each time it's issued", kind: "check" } as Field,
          { name: "alternateSupplierIds", label: "Other approved suppliers", kind: "many", optional: true, options: named(stock.ctx?.suppliers).filter((o) => o.value !== v.supplierId) } as Field,
          { name: "description", label: "Description", kind: "area", optional: true, max: 4000 } as Field, { name: "handlingNotes", label: "Handling notes", kind: "area", optional: true, max: 4000 } as Field,
          { name: "photo", label: "Photo", kind: "files", optional: true, max: 1 } as Field,
        ] : []),
      ]}
      preview={() => (more ? null : <button type="button" className="rent-link" onClick={() => setMore(true)} data-testid="button-item-more">More details: pack size, tracking, safety and photo</button>)}
      body={(sent) => { const { photo, ...rest } = sent; return { ...rest, precision: Number(sent.precision ?? 0), photoUrl: photo?.[0] ?? null, version: item?.version }; }}
    />
  );
}

export function StoreForm({ stock, location, parentId, ...common }: Common & { location?: any; parentId?: string }) {
  const parent = stock.store(parentId);
  const [blockId, setBlockId] = useState<string>(location?.blockId ?? parent?.blockId ?? "");
  const rooms = useQuery<any>({ queryKey: [`/api/block-management/blocks/${blockId}/locations`], enabled: !!blockId });
  const places: any[] = Array.isArray(rooms.data) ? rooms.data : rooms.data?.locations ?? [];
  return (
    <StockForm
      {...common} kind="Stores" title={location ? `Edit ${location.name}` : "Add a store"} text="A store, cabinet, shelf or bin. Stock is held only where nothing else is inside it."
      path={location ? `/locations/${location.id}` : "/locations"} method={location ? "PUT" : "POST"} submit={location ? "Save store" : "Add store"} done={location ? "Store saved" : "Store added"}
      initial={{ type: "store", stockable: true, poolId: parent?.poolId ?? (stock.ctx?.pools.length === 1 ? stock.ctx.pools[0].id : ""), blockId: parent?.blockId ?? "", parentId: parentId ?? "", ...location }}
      fields={(v) => {
        const owner = stock.pool(v.poolId);
        return [
          { name: "poolId", label: "Stock owner", kind: "select", options: named(stock.ctx?.pools.filter((p) => p.status === "active")), then: () => ({ blockId: "", parentId: "" }) },
          { name: "blockId", label: "Block", kind: "select", optional: true, half: true, options: named(stock.ctx?.blocks.filter((b) => owner?.blockIds.includes(b.id))), hint: "None makes it a central store for all the owner's blocks", then: (id) => { setBlockId(id); return { parentId: "", blockLocationId: "" }; } },
          { name: "parentId", label: "Inside", kind: "select", optional: true, half: true, options: (stock.ctx?.locations ?? []).filter((l) => l.poolId === v.poolId && (l.blockId ?? "") === (v.blockId ?? "") && l.id !== location?.id && l.status === "active").map((l) => ({ value: l.id, label: l.path })) },
          { name: "name", label: "Name", half: true, max: 160 }, { name: "code", label: "Reference code", half: true, max: 64, hint: "Unique, for example B1-A-S2" },
          { name: "type", label: "Type", kind: "select", half: true, options: choices(LOCATION_TYPES) },
          { name: "responsibleUserId", label: "Looked after by", kind: "select", half: true, optional: true, options: named(stock.ctx?.people) },
          ...(v.blockId && places.length ? [{ name: "blockLocationId", label: "Place in the block", kind: "select", optional: true, options: places.map((p) => ({ value: p.id, label: p.path ?? p.name })) } as Field] : []),
          { name: "stockable", label: "Stock is counted here", kind: "check", hint: "Turn off for a place that only holds other places, like a cabinet of shelves." },
          { name: "accessNotes", label: "How to get in", kind: "area", optional: true, max: 2000, hint: "Only seen by staff with access to this store" },
        ];
      }}
      body={(sent) => ({ ...sent, blockLocationId: sent.blockLocationId ?? null })}
    />
  );
}

export const OwnerForm = ({ stock, pool, ...common }: Common & { pool?: any }) => (
  <StockForm
    {...common} kind="Stock owners" title={pool ? `Edit ${pool.name}` : "Add a stock owner"} text="Whose stock it is, and which blocks may use it. Stock never moves between owners." path={pool ? `/pools/${pool.id}` : "/pools"} method={pool ? "PUT" : "POST"} submit={pool ? "Save owner" : "Add owner"} done={pool ? "Owner saved" : "Owner added"}
    initial={{ currency: "GBP", blockIds: [], status: "active", ...pool }}
    fields={() => [
      { name: "name", label: "Name", max: 160 }, { name: "clientContactId", label: "Client contact", kind: "select", optional: true, half: true, options: named(stock.ctx?.clients) }, { name: "currency", label: "Currency", half: true, max: 3, hint: "Three letters, like GBP" },
      { name: "blockIds", label: "Blocks it serves", kind: "many", options: named(stock.ctx?.blocks) },
      ...(pool ? [{ name: "status", label: "Status", kind: "select", options: [{ value: "active", label: "Active" }, { value: "archived", label: "Archived" }] } as Field] : []),
    ]}
  />
);

export const totalValue = (value: Array<{ currency: string; valueMinor: number }> | null) => (value?.length ? value.map((v) => cash(v.valueMinor, v.currency)).join(" + ") : "None recorded");
