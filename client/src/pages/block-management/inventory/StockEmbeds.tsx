import { useEffect, useState } from "react";
import { Boxes, CircleAlert, Package, Plus, Save, Trash2, Warehouse } from "lucide-react";
import { toMilli } from "@shared/stock";
import { Drawer } from "@/components/portal/Drawer";
import { plural } from "@/components/portal/PortalPage";
import { useToast } from "@/hooks/use-toast";
import { ContextualLink } from "@/navigation";
import { ApiError } from "@/lib/queryClient";
import { Picker } from "./StockForm";
import { DataTable, Loading, Ready, StatusTag, Two } from "./StockParts";
import { HOME, cash, day, levelLook, num, unit, useStock, useStockCommand, useStockContext, type StockRow, type StockWarning } from "./stockUi";

/** Stock shown inside a block, an asset and a planned maintenance plan. */

const costLine = (cost: Array<{ currency: string; costMinor: number; unknownLines: number }> | null) => cost?.map((c) => `${cash(c.costMinor, c.currency)}${c.unknownLines ? " plus some with no known cost" : ""}`).join(" + ");

export function BlockStock({ blockId, blockName }: { blockId: string; blockName: string }) {
  const query = useStock<{ local: StockRow[]; central: StockRow[]; low: number; out: number; shortJobs: StockWarning[]; cost: Array<{ currency: string; costMinor: number; unknownLines: number }> | null; days: number; hasStores: boolean }>(`/blocks/${blockId}/summary`);
  const table = (rows: StockRow[], title: string, text: string, none: string) => (
    <section className="pp-band">
      <div className="pp-band-head"><div className="pp-band-icon"><Warehouse aria-hidden /></div><div><h2 className="pp-band-title">{title}</h2><p className="pp-band-sub">{text}</p></div></div>
      <DataTable<StockRow> rows={rows} rowKey={(r) => r.key} empty={{ icon: Boxes, title: none, text: "" }} cols={[
        { label: "Item", as: "main", cell: (r) => <ContextualLink href={`${HOME}/items/${r.itemId}`} fromLabel={blockName} className="st-name rent-strong">{r.name}</ContextualLink> }, { label: "Store", cell: (r) => r.storeName }, { label: "Free", num: true, cell: (r) => unit(r.free, r.baseUnit) }, { label: "Reserved", num: true, cell: (r) => num(r.reserved) }, { label: "On the way", num: true, cell: (r) => num(r.inbound) }, { label: "Status", as: "status", cell: (r) => <StatusTag look={levelLook(r)} /> },
      ]} />
    </section>
  );
  return (
    <div className="pp-embed" data-testid="section-block-stock">
      <div className="st-embed-head"><div><h2 className="pp-band-title">External Inventory</h2><p className="pp-band-sub">Consumables, spares and tools this block can use.</p></div><ContextualLink href={`${HOME}?blockId=${encodeURIComponent(blockId)}`} fromLabel={blockName} className="pp-btn is-teal">Open stock</ContextualLink></div>
      <Ready query={query}>{(data) => (
        <>
          <dl className="st-figures"><div><dt>Low</dt><dd>{num(data.low)}</dd></div><div><dt>Out of stock</dt><dd>{num(data.out)}</dd></div>{data.cost ? <div><dt>Materials used in {data.days} days</dt><dd>{costLine(data.cost) || cash(0)}</dd></div> : null}</dl>
          {data.shortJobs.length ? <div className="rent-warning st-gap" style={{ display: "block" }}><p><CircleAlert aria-hidden style={{ display: "inline" }} /> {plural(data.shortJobs.length, "job is", "jobs are")} waiting for stock:</p>{data.shortJobs.map((w) => <p key={w.id}><ContextualLink href={`/maintenance/work-orders/${w.workOrderId}`} fromLabel={blockName} className="st-name">{w.title}</ContextualLink></p>)}</div> : null}
          {data.hasStores ? <>{table(data.local, "Kept at this block", "Only for this block.", "Nothing is kept at this block")}{table(data.central, "In central stores", "Shared with the owner's other blocks.", "Nothing in central stores")}</> : <p className="rent-none">No store serves this block yet. Add the block to a stock owner under Stores.</p>}
        </>
      )}</Ready>
    </div>
  );
}

/** Parts used on an asset, and the ones that fit it. Hidden when the module is off. */
export function AssetStockUse({ assetId, assetName }: { assetId: string; assetName: string }) {
  const query = useStock<{ uses: any[]; parts: Array<{ id: string; sku: string; name: string; partNumber: string | null }>; cost: Array<{ currency: string; costMinor: number; unknownLines: number }> | null }>(`/assets/${assetId}/usage`);
  if (!query.data && query.error instanceof ApiError) return null;
  return (
    <div className="pp-embed" data-testid="section-asset-stock">
      <h3 className="pp-band-title" style={{ marginBottom: 10 }}>Parts from External Inventory</h3>
      <Ready query={query}>{(data) => (
        <>
          {data.parts.length ? <p className="rent-foot" style={{ marginBottom: 10 }}>Fits this type of asset: {data.parts.map((p, i) => <span key={p.id}>{i ? ", " : ""}<ContextualLink href={`${HOME}/items/${p.id}`} fromLabel={assetName} className="st-name">{p.name}</ContextualLink></span>)}</p> : null}
          <DataTable<any> rows={data.uses} rowKey={(u) => u.id} empty={{ icon: Package, title: "No parts used on this yet", text: "Parts recorded against this asset on a job appear here." }} cols={[{ label: "Part", as: "main", cell: (u) => <Two top={u.itemName} under={`${u.sku}${u.lotCode ? ` · batch ${u.lotCode}` : ""}`} /> }, { label: "Used", num: true, cell: (u) => num(u.used) }, { label: "Date", cell: (u) => day(u.at) }, { label: "Job", as: "wide", cell: (u) => (u.workOrderId ? <ContextualLink href={`/maintenance/work-orders/${u.workOrderId}`} fromLabel={assetName} className="st-name">{u.jobTitle ?? "Work order"}</ContextualLink> : null) }, { label: "By", cell: (u) => u.actorName }]} />
          {data.cost?.length ? <p className="rent-foot">Total {costLine(data.cost)}</p> : null}
        </>
      )}</Ready>
    </div>
  );
}

type Row = { itemId: string; qty: string; locationId: string; note: string };

/** What each visit of a plan needs. New visits get it automatically. */
export function PlanMaterials({ planId, title, onClose }: { planId: string; title: string; onClose: () => void }) {
  const stock = useStockContext();
  const query = useStock<{ materials: any[]; stores: Array<{ id: string; name: string }> }>(`/ppm-plans/${planId}/materials`);
  const { toast } = useToast();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [tried, setTried] = useState(false);
  const save = useStockCommand(() => { toast({ title: "Materials saved for future visits" }); onClose(); });
  useEffect(() => {
    if (query.data && !rows) setRows(query.data.materials.map((m) => ({ itemId: m.itemId, qty: String(m.qty), locationId: m.locationId ?? "", note: m.note ?? "" })));
  }, [query.data, rows]);
  const set = (i: number, change: Partial<Row>) => setRows(rows!.map((r, n) => (n === i ? { ...r, ...change } : r)));
  const badQty = (r: Row) => !((toMilli(r.qty) ?? 0) > 0);
  const mayEdit = stock.can("inventory.reserve");
  const send = () => {
    setTried(true);
    if (rows!.some((r) => !r.itemId || badQty(r))) return;
    save.mutate({ path: `/ppm-plans/${planId}/materials`, method: "PUT", body: { materials: rows!.map((r) => ({ itemId: r.itemId, qty: r.qty.trim(), locationId: r.locationId || null, note: r.note.trim() || null })) } });
  };
  const error = query.error ?? save.error;
  return (
    <Drawer onClose={onClose} kind="Planned maintenance" title="Materials for each visit" text={title} footer={mayEdit ? <><button type="button" className="pp-btn is-teal" disabled={!rows || save.isPending} onClick={send} data-testid="button-save-plan-materials"><Save aria-hidden /> Save</button><button type="button" className="pp-btn" onClick={onClose}>Cancel</button></> : <button type="button" className="pp-btn st-wide" onClick={onClose}>Close</button>}>
      {error ? <p className="rent-warning is-bad" role="alert"><CircleAlert aria-hidden /> {error.message}</p> : !rows ? <Loading /> : null}
      {rows && !rows.length ? <p className="rent-none">No materials are planned. You'll be warned before a visit if something listed here is short.</p> : null}
      <fieldset disabled={!mayEdit} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        {rows?.map((r, i) => (
          <section key={i} className="st-line" style={{ marginBottom: 10 }}>
            <div className="st-full"><div className="st-line-head"><label htmlFor={`plan-item-${i}`}>Item</label><button type="button" className="pp-btn is-icon" aria-label={`Remove item ${i + 1}`} onClick={() => setRows(rows.filter((_, n) => n !== i))}><Trash2 aria-hidden /></button></div><Picker id={`plan-item-${i}`} value={r.itemId} options={stock.itemOptions} onChange={(itemId) => set(i, { itemId })} invalid={tried && !r.itemId} testId={`plan-item-${i}`} /></div>
            <div><label htmlFor={`plan-qty-${i}`}>Quantity each visit</label><div className={`rent-input${tried && badQty(r) ? " is-bad" : ""}`}><input id={`plan-qty-${i}`} inputMode="decimal" value={r.qty} onChange={(e) => set(i, { qty: e.target.value })} data-testid={`plan-qty-${i}`} /></div></div>
            <div><label htmlFor={`plan-store-${i}`}>From</label><div className="pp-select rent-field"><select id={`plan-store-${i}`} value={r.locationId} onChange={(e) => set(i, { locationId: e.target.value })}><option value="">Any store</option>{query.data!.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div></div>
            <div className="st-full"><label htmlFor={`plan-note-${i}`}>Notes</label><div className="rent-input"><input id={`plan-note-${i}`} maxLength={300} value={r.note} onChange={(e) => set(i, { note: e.target.value })} /></div></div>
          </section>
        ))}
        {rows && mayEdit ? <button type="button" className="pp-btn" onClick={() => setRows([...rows, { itemId: "", qty: "1", locationId: "", note: "" }])} data-testid="button-add-plan-material"><Plus aria-hidden /> Add material</button> : null}
      </fieldset>
      {tried && rows?.some((r) => !r.itemId || badQty(r)) ? <p className="rent-error" role="alert"><CircleAlert aria-hidden /> Give every line an item and a quantity above zero.</p> : null}
    </Drawer>
  );
}
