import { useEffect, useState } from "react";
import { CircleAlert, ClipboardList, Plus, Save, Send } from "lucide-react";
import { toMilli } from "@shared/stock";
import { Drawer } from "@/components/portal/Drawer";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { offlineQueue, useOnlineStatus } from "@/lib/offlineQueue";
import { StockForm } from "./StockForm";
import { DataTable, Loading, Ready, StatusTag, StockPage, Two } from "./StockParts";
import { cash, countLook, day, moment, num, signed, useFilters, useStock, useStockCommand, type Stock } from "./stockUi";

export const StartCount = ({ stock, locationId, onClose, onDone }: { stock: Stock; locationId?: string; onClose: () => void; onDone?: (r: any) => void }) => (
  <StockForm kind="Stocktake" title="Start a stocktake" text="Today's figures are noted first. If stock moves while you count, you'll be asked to count again." path="/counts" submit="Start" done="Stocktake started" onClose={onClose} onDone={onDone}
    initial={{ locationId: locationId ?? "" }} fields={() => [{ name: "locationId", label: "Store", kind: "pick", options: stock.storeOptions }, { name: "scheduledFor", label: "Plan it for later", kind: "date", optional: true, hint: "Leave blank to start now" }, { name: "note", label: "Notes", kind: "area", optional: true }]} />
);

type Entry = { usable: string; quarantined: string; reason: string };

function CountDrawer({ stock, id, onClose }: { stock: Stock; id: string; onClose: () => void }) {
  const query = useStock<any>(`/counts/${id}`, { keep: true });
  const { toast } = useToast();
  const { user } = useAuth();
  const online = useOnlineStatus();
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [form, setForm] = useState<"post" | "reject" | "cancel" | "add" | null>(null);
  const count = query.data;
  const version = count ? `${count.id}:${count.status}:${count.lines.length}` : "";
  useEffect(() => {
    if (!count) return;
    const text = (n: number | null) => (n === null ? "" : String(n));
    setEntries((now) => Object.fromEntries(count.lines.map((l: any) => [l.id, now[l.id] ?? { usable: text(l.countedUsable), quarantined: text(l.countedQuarantined), reason: l.reason ?? "" }])));
    // Only when the stocktake itself changes, so typing isn't overwritten by a refresh.
  }, [version]);
  const save = useStockCommand((r) => toast({ title: r.status === "stale" ? "Stock moved while you were counting. Count it again." : r.status === "review" ? "Sent for approval" : r.status === "posted" ? "Stocktake posted" : "Count saved" }));
  if (!count) return <Drawer onClose={onClose} kind="Stocktake" title="Stocktake" text="">{query.error ? <p className="rent-warning is-bad" role="alert"><CircleAlert aria-hidden /> {query.error.message}</p> : <Loading />}</Drawer>;
  const { can } = stock;
  const counting = count.status === "counting" && can("inventory.stocktake.count");
  const base = { kind: "Stocktake", path: `/counts/${id}/action`, onClose: () => setForm(null) };
  const changed = (l: any) => (l.countedUsable === null ? null : Math.round((l.countedUsable + l.countedQuarantined - l.expectedUsable - l.expectedQuarantined) * 1000) / 1000);
  if (form === "post") return <StockForm {...base} title="Approve and post" text="Differences are added to the movement history once. This can't be undone, only corrected." submit="Post stocktake" done="Stocktake posted" fields={() => [{ name: "note", label: "Note", kind: "area", optional: true }, ...(can("inventory.cost.view") ? count.lines.filter((l: any) => (changed(l) ?? 0) > 0).map((l: any) => ({ name: `cost-${l.id}`, label: `Unit cost of the extra ${l.itemName}`, kind: "money" as const, optional: true, hint: "Leave blank if you don't know it" })) : [])]}
    body={(v) => ({ action: "post", note: v.note, unitCosts: Object.fromEntries(count.lines.filter((l: any) => v[`cost-${l.id}`]).map((l: any) => [l.id, v[`cost-${l.id}`]])) })} confirm={() => [["Store", count.path], ["Items counted", String(count.countedLines)], ["Different", String(count.differentLines)]]} />;
  if (form === "reject") return <StockForm {...base} title="Send back to be counted again" submit="Send back" danger done="Sent back" text="" fields={() => [{ name: "note", label: "Reason", kind: "area" }]} body={(v) => ({ ...v, action: "reject" })} />;
  if (form === "cancel") return <StockForm {...base} title="Cancel this stocktake" submit="Cancel stocktake" danger done="Stocktake cancelled" text="Nothing in stock changes." fields={() => [{ name: "note", label: "Reason", optional: true }]} body={(v) => ({ ...v, action: "cancel" })} />;
  if (form === "add") return <StockForm {...base} title="Found something not listed" submit="Add to count" done="Added to the count" text={count.path} fields={(v) => { const item = stock.item(v.itemId); return [{ name: "itemId", label: "Item", kind: "pick", options: stock.itemOptions }, ...(item && item.traceability !== "none" ? [{ name: "lotCode", label: item.traceability === "serial" ? "Serial number" : "Batch number" }, { name: "expiresAt", label: "Expiry date", kind: "date" as const, optional: !item.expiryRequired }] : [])]; }} body={(v) => ({ ...v, action: "add" })} />;

  const invalid = (text: string) => text.trim() !== "" && !((toMilli(text) ?? -1) >= 0);
  const lines = () => count.lines.map((l: any) => { const e = entries[l.id]; const empty = !e || (!e.usable.trim() && !e.quarantined.trim()); return { id: l.id, usable: empty ? null : e.usable.trim() || "0", quarantined: empty ? null : e.quarantined.trim() || "0", reason: e?.reason ?? "" }; });
  const bad = Object.values(entries).some((e) => invalid(e.usable) || invalid(e.quarantined));
  const send = (submit: boolean) => {
    if (bad) return;
    if (!online) {
      offlineQueue.enqueueStock({ userId: user!.id, command: "count", payload: { countId: id, action: "save", submit: false, lines: lines() }, label: `Count of ${count.path}` });
      toast({ title: "Saved on this device, not posted yet", description: "Submit the count when you're back online." });
      return onClose();
    }
    save.mutate({ path: `/counts/${id}/action`, body: { action: "save", submit, lines: lines() } });
  };
  const act = (action: string) => save.mutate({ path: `/counts/${id}/action`, body: { action } });
  const set = (lineId: string, part: Partial<Entry>) => setEntries({ ...entries, [lineId]: { ...entries[lineId], ...part } });
  const review = count.status === "review" && can("inventory.stocktake.approve");
  return (
    <Drawer onClose={onClose} kind="Stocktake" title={count.path} text={`${count.poolName} · started ${day(count.createdAt)}${count.countedByName ? ` · counted by ${count.countedByName}` : ""}`}
      footer={counting ? <><button type="button" className="pp-btn is-teal" disabled={save.isPending || bad || !online} onClick={() => send(true)} data-testid="button-count-submit"><Send aria-hidden /> Submit count</button><button type="button" className="pp-btn" disabled={save.isPending || bad} onClick={() => send(false)} data-testid="button-count-save"><Save aria-hidden /> Save for later</button></>
        : review ? <><button type="button" className="pp-btn is-teal" disabled={count.selfApproval} onClick={() => setForm("post")} data-testid="button-count-post">Approve and post</button><button type="button" className="pp-btn is-delete" onClick={() => setForm("reject")}>Count again</button></>
        : (count.status === "scheduled" || count.status === "stale") && can("inventory.stocktake.count") ? <><button type="button" className="pp-btn is-teal" disabled={save.isPending} onClick={() => act("begin")} data-testid="button-count-begin">{count.status === "stale" ? "Count again" : "Start counting"}</button><button type="button" className="pp-btn" onClick={onClose}>Close</button></>
        : <button type="button" className="pp-btn st-wide" onClick={onClose}>Close</button>}>
      <div className="st-buttons" style={{ marginTop: 0, alignItems: "center" }}><StatusTag look={countLook(count.status)} />{count.varianceMinor !== undefined && count.differentLines ? <span className="rent-small">Worth about {cash(count.varianceMinor, count.currency)}</span> : null}{!["posted", "cancelled"].includes(count.status) && can("inventory.stocktake.count") ? <button type="button" className="pp-btn is-delete" onClick={() => setForm("cancel")}>Cancel</button> : null}</div>
      {count.status === "stale" ? <p className="rent-warning"><CircleAlert aria-hidden /> Stock moved after counting began, so these figures can't be used. Start again to take fresh figures.</p> : null}
      {count.selfApproval && count.status === "review" ? <p className="rent-warning"><CircleAlert aria-hidden /> Someone else needs to approve a count you did.</p> : null}
      {count.reviewNote ? <p className="rent-none">{count.reviewNote}</p> : null}
      {save.error ? <p className="rent-warning is-bad" role="alert" data-testid="stock-error"><CircleAlert aria-hidden /> {save.error.message}</p> : null}
      {!count.lines.length ? <p className="rent-none">Nothing is recorded here yet. Add whatever you find.</p> : null}
      {count.lines.map((l: any) => {
        const e = entries[l.id];
        const diff = changed(l);
        return (
          <section key={l.id} className="st-line" data-testid={`count-line-${l.sku}`}>
            <div className="st-line-head"><div><p className="rent-strong">{l.itemName}</p><p className="rent-small">{l.sku}{l.lotCode ? ` · Batch ${l.lotCode}` : ""} · recorded {num(l.expectedUsable)} usable, {num(l.expectedQuarantined)} in quarantine{l.reserved ? `, ${num(l.reserved)} reserved` : ""}</p></div>{!counting && diff !== null ? <b className={diff ? "st-short" : "rent-good"}>{diff ? signed(diff) : "Matches"}</b> : null}</div>
            {counting && e ? (
              <>
                {(["usable", "quarantined"] as const).map((key) => <div key={key}><label htmlFor={`${key}-${l.id}`}>{key === "usable" ? "Counted, fit for use" : "In quarantine"}</label><div className={`rent-input${invalid(e[key]) ? " is-bad" : ""}`}><input id={`${key}-${l.id}`} data-testid={`count-${key}-${l.sku}`} inputMode="decimal" autoComplete="off" value={e[key]} onChange={(x) => set(l.id, { [key]: x.target.value })} /></div></div>)}
                <div className="st-full"><label htmlFor={`reason-${l.id}`}>Reason for any difference</label><div className="rent-input"><input id={`reason-${l.id}`} data-testid={`count-reason-${l.sku}`} maxLength={500} value={e.reason} onChange={(x) => set(l.id, { reason: x.target.value })} /></div></div>
              </>
            ) : l.countedUsable !== null ? <p className="rent-small st-full">Counted {num(l.countedUsable)} usable, {num(l.countedQuarantined)} in quarantine.{l.reason ? ` ${l.reason}` : ""}{l.moved ? " Stock has moved since." : ""}</p> : <p className="rent-small st-full">Not counted{count.status === "posted" ? ", so it wasn't changed" : ""}.</p>}
          </section>
        );
      })}
      {counting ? <button type="button" className="pp-btn" onClick={() => setForm("add")} disabled={!online}><Plus aria-hidden /> Found something not listed</button> : null}
    </Drawer>
  );
}

export default function StocktakesPage() {
  const filters = useFilters();
  const list = useStock<any[]>("/counts", { keep: true });
  const [starting, setStarting] = useState(false);
  const open = filters.get("count");
  return (
    <StockPage title="Stocktakes" sub="Count what's there, explain differences, then have them approved." actions={(stock) => (stock.can("inventory.stocktake.count") ? <button type="button" className="pp-btn is-teal" onClick={() => setStarting(true)} data-testid="button-start-count"><Plus aria-hidden /> Start a stocktake</button> : null)}>
      {(stock) => (
        <div className="st-gap">
          <Ready query={list}>{(rows) => (
            <DataTable<any> testId="table-counts" rows={rows} rowKey={(c) => c.id} empty={{ icon: ClipboardList, title: "No stocktakes yet", text: "Start one for any store that holds stock." }} cols={[
              { label: "Store", as: "main", cell: (c) => <><p className="rent-strong"><button type="button" className="st-name" onClick={() => filters.set({ count: c.id })}>{c.path}</button></p><p className="rent-small">{c.poolName}</p></> }, { label: "Status", as: "status", cell: (c) => <StatusTag look={countLook(c.status)} /> }, { label: "Started", cell: (c) => <>{c.status === "scheduled" ? <Two top={`Planned for ${day(c.scheduledFor)}`} /> : moment(c.createdAt)}</> },
              { label: "Counted by", cell: (c) => c.countedByName ?? "–" }, { label: "Counted", num: true, cell: (c) => `${num(c.countedLines)} of ${num(c.lineCount)}` }, { label: "Different", num: true, cell: (c) => num(c.differentLines) }, { label: "Difference in value", num: true, hide: !stock.can("inventory.cost.view"), cell: (c) => cash(c.varianceMinor, c.currency) }, { label: "Approved by", cell: (c) => c.reviewedByName ?? "–" },
            ]} />
          )}</Ready>
          {starting ? <StartCount stock={stock} onClose={() => setStarting(false)} onDone={(r) => filters.set({ count: r.id })} /> : null}
          {open && !starting ? <CountDrawer key={open} stock={stock} id={open} onClose={() => filters.set({ count: null })} /> : null}
        </div>
      )}
    </StockPage>
  );
}
