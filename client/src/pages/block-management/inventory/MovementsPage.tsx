import { useState } from "react";
import { ArrowLeftRight, CalendarDays, HandCoins, ListFilter, SlidersHorizontal, Tag as TagIcon, User, Warehouse } from "lucide-react";
import { ADJUST_REASONS, MOVEMENT_TYPES } from "@shared/stock";
import { FilterSelect } from "@/components/portal/PortalPage";
import { cn } from "@/lib/utils";
import { AdjustForm } from "./StockActions";
import { StockForm } from "./StockForm";
import { MovementTable } from "./StockItemPage";
import { DataTable, Ready, SearchBox, StatusTag, StockPage, TabBar, Two } from "./StockParts";
import { HOME, adjustmentLook, day, moment, num, price, signed, transferLook, unit, useFilters, useStock, type Stock } from "./stockUi";

const TABS = ["movements", "transfers", "adjustments", "custody"] as const;
type Tab = (typeof TABS)[number];

function Ledger({ stock }: { stock: Stock }) {
  const filters = useFilters();
  const [open, setOpen] = useState(false);
  const keys = ["q", "locationId", "type", "actorId", "from", "to"];
  const query = filters.query(keys);
  const date = (key: string, label: string) => <label className={cn("pp-select", filters.get(key) && "is-set")}><CalendarDays aria-hidden /><span className="sr-only">{label}</span><input type="date" className="st-date" aria-label={label} title={label} value={filters.get(key)} onChange={(e) => filters.set({ [key]: e.target.value })} /></label>;
  return (
    <>
      <div className={cn("pp-filters st-tabs", open && "is-open")}>
        <SearchBox label="Search item" value={filters.get("q")} onChange={(q) => filters.set({ q })} />
        <button type="button" className="pp-btn pp-filter-toggle" aria-expanded={open} onClick={() => setOpen(!open)}><ListFilter aria-hidden /> Filters</button>
        <FilterSelect label="Store" icon={Warehouse} value={filters.get("locationId") || "all"} allLabel="All stores" onChange={(locationId) => filters.set({ locationId })} testId="filter-move-store">{stock.ctx!.locations.map((l) => <option key={l.id} value={l.id}>{l.path}</option>)}</FilterSelect>
        <FilterSelect label="Type" icon={TagIcon} value={filters.get("type") || "all"} allLabel="All types" onChange={(type) => filters.set({ type })} testId="filter-move-type">{Object.entries(MOVEMENT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</FilterSelect>
        <FilterSelect label="Person" icon={User} value={filters.get("actorId") || "all"} allLabel="Everyone" onChange={(actorId) => filters.set({ actorId })} testId="filter-move-person">{stock.ctx!.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</FilterSelect>
        {date("from", "From date")}{date("to", "To date")}
        {query ? <button type="button" className="pp-clear" onClick={() => filters.set(Object.fromEntries(keys.map((k) => [k, null])))}>Clear</button> : null}
      </div>
      <MovementTable key={query} query={query} />
    </>
  );
}

type Act = { row: any; act: string } | null;

function Transfers({ stock }: { stock: Stock }) {
  const list = useStock<any[]>("/transfers");
  const [open, setOpen] = useState<Act>(null);
  const { can } = stock;
  const t = open?.row;
  const base = t && { kind: "Transfer", path: `/transfers/${t.id}/action`, onClose: () => setOpen(null), done: "Transfer updated", text: `${t.itemName}: ${t.fromPath} to ${t.toPath}` };
  const button = (row: any, act: string, label: string, tone = "") => <button key={act} type="button" className={cn("pp-btn", tone)} onClick={() => setOpen({ row, act })} data-testid={`button-transfer-${act}`}>{label}</button>;
  const left = (label: string) => ({ name: "usable", label, kind: "qty" as const, half: true, optional: true, hint: `${num(t?.outstanding)} on the way` });
  return (
    <>
      <Ready query={list}>{(rows) => (
        <DataTable<any> testId="table-transfers" rows={rows} rowKey={(r) => r.id} empty={{ icon: ArrowLeftRight, title: "No transfers yet", text: "Move stock between an owner's stores from the item's page." }} cols={[
          { label: "Item", as: "main", cell: (r) => <Two top={r.itemName} href={`${HOME}/items/${r.itemId}`} under={`${r.sku} · ${day(r.createdAt)}`} /> }, { label: "From and to", as: "wide", cell: (r) => <><p>{r.fromPath}</p><p className="rent-small">to {r.toPath}</p></> },
          { label: "Quantity", num: true, cell: (r) => unit(r.qty, r.baseUnit) }, { label: "Received", num: true, cell: (r) => num(r.received) }, { label: "On the way", num: true, cell: (r) => num(r.outstanding) }, { label: "Expected", cell: (r) => day(r.expectedAt) },
          { label: "Status", as: "status", cell: (r) => <><StatusTag look={transferLook(r.status)} />{r.discrepancyNote ? <p className="rent-small">{r.discrepancyNote}</p> : null}</> },
          { label: "", as: "go", cell: (r) => (
            <div className="st-row-actions">
              {r.status === "requested" && r.canSend && can("inventory.transfer.dispatch") ? [button(r, "dispatch", "Send", "is-teal"), button(r, "cancel", "Cancel")] : null}
              {r.outstanding > 0 && r.canReceive && can("inventory.transfer.receive") ? button(r, "receive", "Receive", "is-teal") : null}
              {r.outstanding > 0 && r.canSend && can("inventory.transfer.dispatch") ? button(r, "returned", "Came back") : null}
              {r.outstanding > 0 && can("inventory.adjust.approve") ? button(r, "lost", "Lost", "is-delete") : null}
            </div>
          ) },
        ]} />
      )}</Ready>
      {open?.act === "dispatch" ? <StockForm {...base!} title="Send this transfer" submit="Send" fields={() => []} body={() => ({ action: "dispatch" })} confirm={() => [["Item", t.itemName], ["Quantity", num(t.qty)], ["From", t.fromPath], ["To", t.toPath]]} /> : null}
      {open?.act === "cancel" ? <StockForm {...base!} title="Cancel this request" submit="Cancel request" danger fields={() => [{ name: "note", label: "Reason", optional: true }]} body={(v) => ({ ...v, action: "cancel" })} /> : null}
      {open?.act === "receive" ? <StockForm {...base!} title="Receive transfer" submit="Confirm receipt" initial={{ usable: t.outstanding }} fields={() => [left("Fit for use"), { name: "quarantined", label: "Damaged or unsure", kind: "qty", half: true, optional: true, hint: "Goes into quarantine" }, { name: "note", label: "Notes", kind: "area", optional: true }]} body={(v) => ({ ...v, action: "receive" })} confirm={(v) => [["Into", t.toPath], ["Fit for use", v.usable || "0"], ["Into quarantine", v.quarantined || "0"]]} /> : null}
      {open?.act === "returned" ? <StockForm {...base!} title="Came back to the sender" submit="Record return" fields={() => [left("Fit for use"), { name: "quarantined", label: "Damaged or unsure", kind: "qty", half: true, optional: true }, { name: "note", label: "What happened", kind: "area" }]} body={(v) => ({ ...v, action: "returned" })} confirm={(v) => [["Back into", t.fromPath], ["Fit for use", v.usable || "0"], ["Into quarantine", v.quarantined || "0"]]} /> : null}
      {open?.act === "lost" ? <StockForm {...base!} title="Lost on the way" submit="Write off" danger initial={{ qty: t.outstanding }} fields={() => [{ name: "qty", label: "Quantity lost", kind: "qty", hint: `${num(t.outstanding)} on the way` }, { name: "note", label: "What happened", kind: "area" }]} body={(v) => ({ ...v, action: "lost" })} confirm={(v) => [["Item", t.itemName], ["Written off", v.qty]]} /> : null}
    </>
  );
}

function Adjustments({ stock }: { stock: Stock }) {
  const list = useStock<any[]>("/adjustments");
  const [open, setOpen] = useState<Act>(null);
  const a = open?.row;
  const mayDecide = (row: any) => row.status === "pending" && stock.can("inventory.adjust.approve") && (stock.ctx!.settings.allowSelfApproval || row.requestedBy !== stock.ctx!.userId);
  return (
    <>
      <Ready query={list}>{(rows) => (
        <DataTable<any> testId="table-adjustments" rows={rows} rowKey={(r) => r.id} empty={{ icon: SlidersHorizontal, title: "No adjustments yet", text: "Corrections made to stock are listed here." }} cols={[
          { label: "Item", as: "main", cell: (r) => <Two top={r.itemName} href={`${HOME}/items/${r.itemId}`} under={`${r.sku} · ${r.path}`} /> }, { label: "Change", num: true, cell: (r) => <>{signed(r.delta)}<p className="rent-small">{r.bucket === "usable" ? "usable" : "quarantine"}</p></> }, { label: "Reason", as: "wide", cell: (r) => <><p>{ADJUST_REASONS[r.reason as keyof typeof ADJUST_REASONS] ?? r.reason}</p>{r.note ? <p className="rent-small">{r.note}</p> : null}</> },
          { label: "Unit cost", num: true, hide: !stock.can("inventory.cost.view"), cell: (r) => (r.unitCost === null ? "–" : price(r.unitCost)) }, { label: "Asked by", cell: (r) => <><p>{r.requestedByName}</p><p className="rent-small">{moment(r.createdAt)}</p></> }, { label: "Decided by", cell: (r) => r.decidedByName ?? "–" }, { label: "Status", as: "status", cell: (r) => <StatusTag look={adjustmentLook(r.status)} /> },
          { label: "", as: "go", cell: (r) => (mayDecide(r) ? <div className="st-row-actions"><button type="button" className="pp-btn is-teal" onClick={() => setOpen({ row: r, act: "approve" })} data-testid="button-adjust-approve">Approve</button><button type="button" className="pp-btn is-delete" onClick={() => setOpen({ row: r, act: "reject" })}>Reject</button></div> : r.status === "pending" && r.requestedBy === stock.ctx!.userId ? <p className="rent-small">Someone else approves this</p> : null) },
        ]} />
      )}</Ready>
      {a ? <StockForm kind="Adjustment" title={open!.act === "approve" ? "Approve this adjustment" : "Reject this adjustment"} text={`${a.itemName} at ${a.path}: ${signed(a.delta)}`} path={`/adjustments/${a.id}/decide`} submit={open!.act === "approve" ? "Approve and post" : "Reject"} danger={open!.act === "reject"} done={open!.act === "approve" ? "Adjustment posted" : "Adjustment rejected"} fields={() => [{ name: "note", label: "Note", kind: "area", optional: true }]} body={(v) => ({ ...v, approve: open!.act === "approve" })} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

function Custody({ stock }: { stock: Stock }) {
  const list = useStock<any[]>("/custody");
  const [open, setOpen] = useState<Act>(null);
  const c = open?.row;
  return (
    <>
      <Ready query={list}>{(rows) => (
        <DataTable<any> testId="table-custody" rows={rows} rowKey={(r) => r.id} empty={{ icon: HandCoins, title: "Nothing is out", text: "Materials collected for jobs and tools on loan are listed until they're used or returned." }} cols={[
          { label: "Item", as: "main", cell: (r) => <Two top={r.itemName} href={`${HOME}/items/${r.itemId}`} under={`${r.sku} · from ${r.path}`} /> }, { label: "With", cell: (r) => r.issuedToName }, { label: "Quantity", num: true, cell: (r) => unit(r.outstanding, r.baseUnit) }, { label: "Since", cell: (r) => day(r.issuedAt) },
          { label: "Due back", cell: (r) => (r.dueBackAt ? <span className={cn(new Date(r.dueBackAt) < new Date() && "rent-late")}>{day(r.dueBackAt)}</span> : "–") }, { label: "Job", as: "wide", cell: (r) => (r.workOrderId ? <Two top={r.jobTitle} href={`/maintenance/work-orders/${r.workOrderId}`} under={r.exceptionNote && `Job allowed to complete: ${r.exceptionNote}`} /> : "On loan") },
          { label: "", as: "go", cell: (r) => <div className="st-row-actions">{stock.can("inventory.return") ? <button type="button" className="pp-btn is-soft" onClick={() => setOpen({ row: r, act: "return" })} data-testid="button-custody-return">Return</button> : null}{stock.can("inventory.adjust.approve") ? <button type="button" className="pp-btn is-delete" onClick={() => setOpen({ row: r, act: "lost" })}>Lost</button> : null}</div> },
        ]} />
      )}</Ready>
      {open?.act === "return" ? <ReturnForm issue={c} onClose={() => setOpen(null)} /> : null}
      {open?.act === "lost" ? <WriteOffForm issue={c} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

type Issue = { id: string; outstanding: number; itemName: string };
export const ReturnForm = ({ issue, stores, onClose }: { issue: Issue; stores?: Array<{ id: string; name: string }>; onClose: () => void }) => (
  <StockForm kind="Return" title={`Return ${issue.itemName}`} text="Damaged stock goes into quarantine and isn't counted as available." path="/return" submit="Confirm return" done="Returned" onClose={onClose}
    initial={{ qty: issue.outstanding, condition: "usable" }}
    fields={() => [{ name: "qty", label: "Quantity", kind: "qty", half: true, hint: `${num(issue.outstanding)} still out` }, { name: "condition", label: "Condition", kind: "select", half: true, options: [{ value: "usable", label: "Unused, fit for use" }, { value: "damaged", label: "Damaged or unsure" }] }, ...(stores?.length ? [{ name: "locationId", label: "Returned to", kind: "select" as const, optional: true, options: stores.map((s) => ({ value: s.id, label: s.name })), hint: "None means the store it came from" }] : []), { name: "note", label: "Notes", kind: "area", optional: true }, { name: "evidenceUrls", label: "Photos", kind: "files", optional: true }]}
    body={(v) => ({ ...v, issueId: issue.id })} confirm={(v) => [["Item", issue.itemName], ["Quantity", v.qty], ["Condition", v.condition === "usable" ? "Fit for use" : "Into quarantine"]]} offline={{ command: "return", label: (v) => `Return ${v.qty} ${issue.itemName}` }} />
);
export const WriteOffForm = ({ issue, onClose }: { issue: Issue; onClose: () => void }) => (
  <StockForm kind="Write off" title={`${issue.itemName} can't be returned`} text="For stock that was lost or destroyed after it was collected." path="/write-off" submit="Write off" danger done="Written off" onClose={onClose} initial={{ qty: issue.outstanding }}
    fields={() => [{ name: "qty", label: "Quantity", kind: "qty", hint: `${num(issue.outstanding)} still out` }, { name: "note", label: "What happened", kind: "area" }]} body={(v) => ({ ...v, issueId: issue.id })} confirm={(v) => [["Item", issue.itemName], ["Written off", v.qty], ["Reason", v.note]]} />
);

export default function MovementsPage() {
  const filters = useFilters();
  const tab = (TABS.includes(filters.get("tab") as Tab) ? filters.get("tab") : "movements") as Tab;
  const [adjusting, setAdjusting] = useState(false);
  return (
    <StockPage title="Movements" sub="Everything that has changed stock, and what is still moving." actions={(stock) => (stock.can("inventory.adjust.request") ? <button type="button" className="pp-btn is-teal" onClick={() => setAdjusting(true)} data-testid="button-new-adjustment"><SlidersHorizontal aria-hidden /> Adjust stock</button> : null)}>
      {(stock) => (
        <div className="st-gap">
          <TabBar<Tab> label="Movements" value={tab} onChange={(value) => filters.set({ tab: value === "movements" ? null : value, q: null, locationId: null, type: null, actorId: null, from: null, to: null })} tabs={[{ value: "movements", label: "History" }, { value: "transfers", label: "Transfers" }, { value: "adjustments", label: "Adjustments" }, { value: "custody", label: "Out with people" }]} />
          {tab === "movements" ? <Ledger stock={stock} /> : tab === "transfers" ? <Transfers stock={stock} /> : tab === "adjustments" ? <Adjustments stock={stock} /> : <Custody stock={stock} />}
          {adjusting ? <AdjustForm stock={stock} onClose={() => setAdjusting(false)} /> : null}
        </div>
      )}
    </StockPage>
  );
}
