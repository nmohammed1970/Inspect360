import { useState, type ReactNode } from "react";
import { useParams } from "wouter";
import { AlertTriangle, Archive, Boxes, ClipboardList, History, Info, PackageCheck, Pencil, QrCode, ShoppingCart, SlidersHorizontal, Truck, Wrench } from "lucide-react";
import { MOVEMENT_TYPES, ORDER_STATUSES, STOCK_TYPES, TRACEABILITY_MODES, type MovementType, type OrderStatus } from "@shared/stock";
import { plural } from "@/components/portal/PortalPage";
import { cn } from "@/lib/utils";
import { AdjustForm, CheckoutForm, ItemForm, PolicyForm, QuarantineForm, ReceiveForm, RevalueForm, TransferForm, type Balance } from "./StockActions";
import { StockForm } from "./StockForm";
import { LabelDrawer } from "./StockLabels";
import { OrderEditor } from "./OrderDrawers";
import { Band, DataTable, Pager, Ready, StatusTag, StockPage, TabBar, Two } from "./StockParts";
import { HOME, cash, day, levelLook, moment, num, orderLook, price, signed, transferLook, unit, useFilters, useStock, type Stock } from "./stockUi";

const TABS = ["overview", "stores", "movements", "jobs", "replenishment", "suppliers", "audit"] as const;
type Tab = (typeof TABS)[number];
const FORMS = ["receive", "opening", "adjust", "transfer", "in", "out", "cost", "lend", "policy", "edit", "status", "label", "order", "recall"] as const;
type Open = { form: (typeof FORMS)[number]; balance?: Balance; row?: any } | null;

export function MovementTable({ query, title }: { query: string; title?: string }) {
  const [page, setPage] = useState(1);
  const list = useStock<any>(`/movements?${query}${query ? "&" : ""}page=${page}&pageSize=25`);
  return (
    <Ready query={list}>{(data) => (
      <>
        <DataTable<any>
          testId="table-movements" rows={data.rows} rowKey={(m) => m.id} empty={{ icon: History, title: title ?? "No movements found", text: "Everything that changes stock is listed here and can't be edited." }}
          cols={[
            { label: "When", as: "main", cell: (m) => <Two top={moment(m.effectiveAt)} under={m.actorName} /> },
            { label: "Type", as: "status", cell: (m) => MOVEMENT_TYPES[m.type as MovementType] ?? m.type },
            { label: "Item", as: "wide", cell: (m) => <Two top={m.itemName} under={`${m.sku}${m.lotCode ? ` · Batch ${m.lotCode}` : ""}`} href={`${HOME}/items/${m.itemId}`} /> },
            { label: "Change", cell: (m) => [[m.usable, "usable"], [m.quarantined, "quarantine"], [m.reserved, "reserved"], [m.custody, "with people"], [m.transit, "in transit"]].filter(([n]) => n).map(([n, where]) => <p key={where}><b>{signed(n)}</b> {where}</p>) },
            { label: "Store", cell: (m) => m.path },
            { label: "Unit cost", num: true, hide: !data.rows.some((m: any) => m.unitCost !== undefined), cell: (m) => (m.unitCost === null || m.unitCost === undefined ? "–" : price(m.unitCost, m.currency)) },
            { label: "Why", cell: (m) => <><p>{m.jobTitle ? <Two top={m.jobTitle} href={`/maintenance/work-orders/${m.workOrderId}`} /> : null}{[m.reference, m.note].filter(Boolean).join(" · ") || (m.jobTitle ? "" : "–")}</p>{m.evidenceUrls?.length ? <p className="rent-small">{m.evidenceUrls.map((url: string, i: number) => <a key={url} href={url} target="_blank" rel="noreferrer" className="rent-link">Photo {i + 1}</a>)}</p> : null}</> },
          ]}
        />
        <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
      </>
    )}</Ready>
  );
}

const Facts = ({ title, icon: Icon, rows }: { title: string; icon: typeof Info; rows: Array<[string, ReactNode]> }) => (
  <section className="rent-card"><div className="rent-card-head"><div className="pp-group-icon"><Icon aria-hidden /></div><h2 className="rent-heading">{title}</h2></div><dl className="rent-kvs">{rows.filter(([, v]) => v !== null && v !== undefined && v !== "").map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section>
);

function Detail({ stock, data }: { stock: Stock; data: any }) {
  const { item, stock: rows, jobs, orders, transfers, history } = data;
  const filters = useFilters();
  const tab = (TABS.includes(filters.get("tab") as Tab) ? filters.get("tab") : "overview") as Tab;
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const { can } = stock;
  const costs = can("inventory.cost.view");
  const sum = (key: string) => Math.round(rows.reduce((n: number, r: any) => n + r[key], 0) * 1000) / 1000;
  const flat: Balance[] = rows.flatMap((r: any) => r.balances.map((b: any) => ({ ...b, itemId: item.id, path: r.path, lotCode: b.lot?.code, locationId: r.locationId, currency: r.currency, lot: b.lot })));
  const button = (label: string, form: NonNullable<Open>["form"], extra: Partial<NonNullable<Open>> = {}, tone = "") => <button key={label} type="button" className={cn("pp-btn", tone)} onClick={() => setOpen({ form, ...extra })} data-testid={`button-${form}`}>{label}</button>;
  const active = item.status === "active";
  return (
    <>
      <section className="pp-band">
        <div className="pp-band-head">
          {item.photoUrl ? <img src={item.photoUrl} alt="" className="st-photo" /> : <div className="pp-band-icon"><Boxes aria-hidden /></div>}
          <div><h2 className="pp-band-title">{item.name}</h2><p className="pp-band-sub">{[item.sku, item.category, STOCK_TYPES[item.stockType as keyof typeof STOCK_TYPES], !active && "Archived"].filter(Boolean).join(" · ")}</p></div>
        </div>
        <div className="rent-kpis">
          {([["On hand", sum("onHand"), "In every store you can see"], ["Reserved", sum("reserved"), "Set aside for jobs"], ["Free", sum("free"), "Ready to use"], ["On the way", sum("inbound"), "Ordered or in transit"]] as const).map(([label, value, note]) => <div key={label} className="rent-kpi"><p className="rent-kpi-label">{label}</p><p className="rent-kpi-value">{num(value)}</p><p className="rent-kpi-note">{note}</p></div>)}
        </div>
        <div className="st-buttons">
          {active && can("inventory.receive") ? button("Receive", "receive", {}, "is-teal") : null}
          {active && can("inventory.manage_locations") ? button("Opening balance", "opening") : null}
          {active && can("inventory.policy.manage") ? button("Set reorder levels", "policy") : null}
          {active && can("inventory.replenish.request") ? button("Raise an order", "order") : null}
          <button type="button" className="pp-btn" onClick={() => setOpen({ form: "label" })} data-testid="button-label"><QrCode aria-hidden /> Label</button>
          {data.canManage ? <><button type="button" className="pp-btn" onClick={() => setOpen({ form: "edit" })} data-testid="button-edit"><Pencil aria-hidden /> Edit</button><button type="button" className={cn("pp-btn", active && "is-delete")} onClick={() => setOpen({ form: "status" })}><Archive aria-hidden /> {active ? "Archive" : "Bring back"}</button></> : null}
        </div>
      </section>
      <div className="st-gap">
        <TabBar<Tab> label="Item details" value={tab} onChange={(value) => filters.set({ tab: value === "overview" ? null : value })} tabs={[
          { value: "overview", label: "Overview" }, { value: "stores", label: "Stock by location", count: rows.length }, { value: "movements", label: "Movements" }, { value: "jobs", label: "Jobs", count: jobs.filter((j: any) => j.status === "open").length },
          { value: "replenishment", label: "Replenishment", count: orders.length }, { value: "suppliers", label: "Suppliers" }, { value: "audit", label: "Audit", hide: !history },
        ]} />
      </div>

      {tab === "overview" ? (
        <div className="st-facts">
          <Facts title="About it" icon={Info} rows={[["Counted in", `${item.baseUnit}${item.precision ? `, to ${item.precision} decimal places` : ""}`], ["Bought by the", item.purchaseUnit && `${item.purchaseUnit}${item.purchaseQty ? ` of ${num(item.purchaseQty)}` : ""}`], ["Manufacturer", item.manufacturer], ["Model", item.model], ["Part number", item.partNumber], ["Barcode", item.barcode], ["Tracked by", item.traceability === "none" ? null : TRACEABILITY_MODES[item.traceability as keyof typeof TRACEABILITY_MODES]], ["Fits", item.compatibleCategories?.join(", ")], ["Usual cost", costs ? (item.estimatedUnitCost === null ? "Unknown" : price(item.estimatedUnitCost)) : null], ["Description", item.description]]} />
          <Facts title="Care" icon={AlertTriangle} rows={[["Critical", item.critical ? "Yes. Shortages are high priority" : "No"], ["Safety check when issued", item.safetyCheck ? "Yes" : "No"], ["Handling", item.handlingNotes || "Nothing recorded"]]} />
        </div>
      ) : null}
      {tab === "stores" ? (
        <div className="st-stack">
          {rows.map((r: any) => (
            <section key={r.key} className="rent-card">
              <div className="rent-card-head" style={{ marginBottom: 6 }}><div style={{ flex: 1, minWidth: 0 }}><Two top={r.path} href={`${HOME}/locations/${r.locationId}`} under={r.poolName} /></div><StatusTag look={levelLook(r)} /></div>
              <dl className="st-figures">{([["On hand", r.onHand], ["Reserved", r.reserved], ["Quarantine", r.quarantined], ["Free", r.free], ["On the way", r.inbound], ["Jobs need", r.unmet], ["Reorder at", r.reorderLevel], ["Target", r.targetLevel], ["Used in 90 days", r.used]] as Array<[string, number | null]>).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{num(v)}</dd></div>)}{costs ? <div><dt>Value</dt><dd>{cash(r.valueMinor, r.currency)}{r.unvaluedQty ? ` + ${num(r.unvaluedQty)} of unknown cost` : ""}</dd></div> : null}</dl>
              {flat.filter((b: any) => b.locationId === r.locationId && (b.usable || b.quarantined || b.lot)).map((b: any) => {
                const barred = b.lot && (b.lot.status === "recalled" || (b.lot.expiresAt && new Date(b.lot.expiresAt) <= new Date()));
                return (
                  <div key={b.id} className="st-bring">
                    <p><b>{b.lot ? `Batch ${b.lot.code}${b.lot.expiresAt ? `, expires ${day(b.lot.expiresAt)}` : ""}${b.lot.status === "recalled" ? ", recalled" : ""}` : "Stock here"}</b>: {num(b.usable)} usable, {num(b.quarantined)} in quarantine, {num(b.reserved)} reserved{costs ? `, unit cost ${b.unitCost === null ? "unknown" : price(b.unitCost, r.currency)}` : ""}</p>
                    <div className="st-buttons">
                      {active && b.free > 0 && (can("inventory.transfer.dispatch") || can("inventory.replenish.request")) ? button("Transfer", "transfer", { balance: b }) : null}
                      {active && item.stockType === "tool" && b.free > 0 && can("inventory.issue") ? button("Lend out", "lend", { balance: b }) : null}
                      {can("inventory.adjust.request") ? button("Adjust", "adjust", { balance: b }) : null}
                      {b.usable > 0 && can("inventory.adjust.request") ? button("Quarantine", "in", { balance: b }) : null}
                      {b.quarantined > 0 && !barred && can("inventory.adjust.approve") ? button("Release from quarantine", "out", { balance: b }) : null}
                      {b.usable + b.quarantined > 0 && costs && can("inventory.adjust.approve") ? button("Correct cost", "cost", { balance: b, row: r }) : null}
                      {b.lot?.status === "active" && can("inventory.adjust.approve") ? button("Recall batch", "recall", { balance: b }, "is-delete") : null}
                    </div>
                  </div>
                );
              })}
              {can("inventory.policy.manage") ? <div className="st-buttons"><button type="button" className="pp-btn" onClick={() => setOpen({ form: "policy", row: r })}><SlidersHorizontal aria-hidden /> Reorder levels</button></div> : null}
            </section>
          ))}
          {!rows.length ? <DataTable rows={[]} cols={[]} rowKey={() => ""} empty={{ icon: Boxes, title: "Not kept anywhere yet", text: "Receive some, or set reorder levels for a store." }} /> : null}
        </div>
      ) : null}
      {tab === "movements" ? <MovementTable query={`itemId=${item.id}`} /> : null}
      {tab === "jobs" ? (
        <DataTable<any> rows={jobs} rowKey={(j) => j.id} empty={{ icon: Wrench, title: "No jobs need this", text: "Materials are added from the work order." }} cols={[
          { label: "Job", as: "main", cell: (j) => <Two top={j.jobTitle ?? "Job"} href={j.workOrderId ? `/maintenance/work-orders/${j.workOrderId}` : `/maintenance/${j.maintenanceRequestId}`} under={[j.blockName, j.source === "ppm" && "Planned maintenance"].filter(Boolean).join(" · ")} /> },
          { label: "Store", cell: (j) => j.storeName ?? "Not chosen" }, { label: "Needs", num: true, cell: (j) => unit(j.requested, item.baseUnit) }, { label: "Reserved", num: true, cell: (j) => num(j.reserved) }, { label: "Issued", num: true, cell: (j) => num(j.issued) }, { label: "Short by", num: true, cell: (j) => <span className={cn(j.unmet > 0 && "st-short")}>{num(j.unmet)}</span> }, { label: "Needed by", cell: (j) => day(j.needBy ?? j.dueDate) },
        ]} />
      ) : null}
      {tab === "replenishment" ? (
        <div className="st-stack">
          <DataTable<any> rows={orders} rowKey={(o) => o.id} empty={{ icon: ShoppingCart, title: "No orders", text: "Orders raised for this item appear here." }} cols={[
            { label: "Order", as: "main", cell: (o) => <Two top={`Order ${o.number}`} href={`${HOME}/replenishment?order=${o.id}`} under={`${o.createdByName}, ${day(o.createdAt)}`} /> }, { label: "Status", as: "status", cell: (o) => <StatusTag look={orderLook(o.status)} /> },
            { label: "Quantity", num: true, cell: (o) => num(o.lines.filter((l: any) => l.itemId === item.id).reduce((n: number, l: any) => n + (l.ordered ?? l.requested), 0)) }, { label: "Still to come", num: true, cell: (o) => num(o.lines.filter((l: any) => l.itemId === item.id).reduce((n: number, l: any) => n + l.outstanding, 0)) }, { label: "Expected", cell: (o) => day(o.expectedAt) }, { label: "Supplier", cell: (o) => o.supplierName ?? "Not chosen" },
          ]} />
          {transfers.length ? <DataTable<any> rows={transfers} rowKey={(t) => t.id} empty={{ icon: Truck, title: "", text: "" }} cols={[{ label: "Transfer", as: "main", cell: (t) => <Two top={`${t.fromPath} to ${t.toPath}`} href={`${HOME}/movements?tab=transfers`} under={day(t.createdAt)} /> }, { label: "Status", as: "status", cell: (t) => <StatusTag look={transferLook(t.status)} /> }, { label: "Quantity", num: true, cell: (t) => num(t.qty) }, { label: "On its way", num: true, cell: (t) => num(t.outstanding) }]} /> : null}
        </div>
      ) : null}
      {tab === "suppliers" ? <div className="st-facts"><Facts title="Suppliers" icon={Truck} rows={[["Main supplier", item.supplierName ?? "Not chosen"], ["Supplier's code", item.supplierSku], ["Lead time", item.leadTimeDays === null ? "Unknown" : plural(item.leadTimeDays, "day")], ["Also approved", item.alternateSuppliers.map((s: any) => s.name).join(", ") || "None"]]} /><Facts title="By store" icon={ClipboardList} rows={rows.map((r: any) => [r.path, `${r.supplierName ?? "No supplier"}${r.leadTimeDays === null ? "" : `, ${plural(r.leadTimeDays, "day")}`}`])} /></div> : null}
      {tab === "audit" && history ? <Band icon={History} title="Changes to this item">{history.length ? <ol className="rent-history">{history.map((h: any) => <li key={h.id}><b>{h.summary}</b><br />{h.actorName}, {moment(h.at)}</li>)}</ol> : <p className="rent-none">Nothing has been changed yet.</p>}</Band> : null}

      {open?.form === "receive" ? <ReceiveForm stock={stock} from={{ itemId: item.id, supplierId: item.supplierId }} onClose={close} /> : null}
      {open?.form === "opening" ? <AdjustForm stock={stock} itemId={item.id} reason="opening" onClose={close} /> : null}
      {open?.form === "adjust" ? <AdjustForm stock={stock} balance={open.balance} onClose={close} /> : null}
      {open?.form === "transfer" ? <TransferForm stock={stock} balances={[open.balance!]} onClose={close} /> : null}
      {open?.form === "in" || open?.form === "out" ? <QuarantineForm stock={stock} balance={open.balance!} direction={open.form} onClose={close} /> : null}
      {open?.form === "cost" ? <RevalueForm stock={stock} balance={open.balance!} currency={open.row.currency} onClose={close} /> : null}
      {open?.form === "lend" ? <CheckoutForm stock={stock} balance={open.balance!} onClose={close} /> : null}
      {open?.form === "policy" ? <PolicyForm stock={stock} itemId={item.id} locationId={open.row?.locationId} policy={open.row?.policy} suggestion={open.row?.suggestedPolicy} onClose={close} /> : null}
      {open?.form === "edit" ? <ItemForm stock={stock} item={item} onClose={close} /> : null}
      {open?.form === "order" ? <OrderEditor stock={stock} lines={[{ itemId: item.id, locationId: rows.find((r: any) => r.needsOrder)?.locationId ?? rows[0]?.locationId ?? "", qty: rows.find((r: any) => r.needsOrder)?.suggested || "", estimatedUnitCost: item.estimatedUnitCost }]} supplierId={item.supplierId} onClose={close} /> : null}
      {open?.form === "label" ? <LabelDrawer title={item.name} code={item.sku} scanCode={item.scanCode} onClose={close} /> : null}
      {open?.form === "recall" ? <StockForm kind="Batch" title={`Recall batch ${open.balance!.lotCode}`} text="All of it, in every store of this owner, goes into quarantine and reservations are released." path={`/lots/${(open.balance as any).lot.id}/recall`} submit="Recall" danger done="Batch recalled" fields={() => [{ name: "reason", label: "Reason", kind: "area" }]} confirm={(v) => [["Batch", open.balance!.lotCode!], ["Reason", v.reason]]} onClose={close} /> : null}
      {open?.form === "status" ? <StockForm kind="Catalogue" title={active ? `Archive ${item.name}` : `Bring back ${item.name}`} text={active ? "Its history is kept. It can't be archived while there is stock, a reservation or an open order." : "It can be stocked and ordered again."} path={`/items/${item.id}/status`} submit={active ? "Archive" : "Bring back"} danger={active} done={active ? "Item archived" : "Item is active again"} fields={() => []} body={() => ({ status: active ? "archived" : "active" })} onClose={close} /> : null}
    </>
  );
}

export default function StockItemPage() {
  const { itemId } = useParams<{ itemId: string }>();
  const query = useStock<any>(`/items/${itemId}`, { keep: true });
  return <StockPage title="Item" sub="Where it is, what it's for and how it moved." back={{ href: HOME, label: "Stock register" }}>{(stock) => <Ready query={query}>{(data) => <Detail stock={stock} data={data} />}</Ready>}</StockPage>;
}
