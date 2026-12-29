import { useState } from "react";
import { useParams } from "wouter";
import { AlertTriangle, Archive, Boxes, Building2, ClipboardList, History, KeyRound, PackageCheck, Pencil, Plus, QrCode, User, Warehouse } from "lucide-react";
import { LOCATION_TYPES } from "@shared/stock";
import { EmptyState, plural } from "@/components/portal/PortalPage";
import { cn } from "@/lib/utils";
import { AdjustForm, OwnerForm, PolicyForm, ReceiveForm, StoreForm } from "./StockActions";
import { StockForm } from "./StockForm";
import { LabelDrawer } from "./StockLabels";
import { MovementTable } from "./StockItemPage";
import { StartCount } from "./StocktakesPage";
import { WarningList } from "./StockOverviewPage";
import { Band, DataTable, Ready, SearchBox, StatusTag, StockPage, Two } from "./StockParts";
import { HOME, countLook, day, levelLook, num, unit, useStock, type Stock, type StockRow } from "./stockUi";

const typeName = (type: string) => LOCATION_TYPES[type as keyof typeof LOCATION_TYPES] ?? type;

export function StoresPage() {
  const list = useStock<any[]>("/locations", { keep: true });
  const [open, setOpen] = useState<{ form: "store" | "owner"; row?: any } | null>(null);
  const [q, setQ] = useState("");
  const close = () => setOpen(null);
  return (
    <StockPage title="Stores" sub="Who owns the stock, and where it is kept." actions={(stock) => stock.can("inventory.manage_locations") ? (
      <>
        <button type="button" className="pp-btn" onClick={() => setOpen({ form: "owner" })} data-testid="button-add-owner"><User aria-hidden /> Add owner</button>
        <button type="button" className="pp-btn is-teal" disabled={!stock.ctx?.pools.length} onClick={() => setOpen({ form: "store" })} data-testid="button-add-store"><Plus aria-hidden /> Add store</button>
      </>
    ) : null}>
      {(stock) => {
        const manage = stock.can("inventory.manage_locations");
        const pools = stock.ctx!.pools;
        return (
          <>
            {pools.length ? null : <section className="pp-band"><EmptyState icon={User} title="Start with who owns the stock" text="Usually one owner for each client. Their blocks can use their stock, and nobody else's can.">{manage ? <button type="button" className="pp-btn is-teal" onClick={() => setOpen({ form: "owner" })}>Add owner</button> : null}</EmptyState></section>}
            {pools.length ? <div className="pp-filters"><SearchBox label="Search stores" value={q} onChange={setQ} /></div> : null}
            <Ready query={list}>{(rows) => (
              <>
                {pools.map((pool) => {
                  const own = rows.filter((l) => l.poolId === pool.id && (!q || `${l.path} ${l.code}`.toLowerCase().includes(q.toLowerCase())));
                  const blocks = pool.blockIds.map((id) => stock.ctx!.blocks.find((b) => b.id === id)?.name).filter(Boolean);
                  return (
                    <Band key={pool.id} icon={Warehouse} title={pool.name} text={[pool.clientName, `Serves ${blocks.join(", ") || "no blocks yet"}`, pool.currency, pool.status === "archived" && "Archived"].filter(Boolean).join(" · ")} action={manage ? <button type="button" className="pp-btn" onClick={() => setOpen({ form: "owner", row: pool })}><Pencil aria-hidden /> Edit owner</button> : null}>
                      <DataTable<any> testId="table-stores" rows={own} rowKey={(l) => l.id} empty={{ icon: Warehouse, title: q ? "No stores match" : "No stores yet", text: q ? "Try another name or code." : "Add the places this owner's stock is kept." }} cols={[
                        { label: "Store", as: "main", cell: (l) => <Two top={l.path} href={`${HOME}/locations/${l.id}`} under={`${l.code} · ${typeName(l.type)}${l.status === "archived" ? " · Archived" : ""}`} /> },
                        { label: "Holds stock", cell: (l) => (l.stockable ? "Yes" : "No, holds other places") }, { label: "Looked after by", cell: (l) => l.keeperName ?? "Nobody yet" }, { label: "Items", num: true, cell: (l) => num(l.lineCount) },
                        { label: "Low", num: true, cell: (l) => num(l.lowCount) }, { label: "Out", num: true, cell: (l) => <span className={cn(l.outCount > 0 && "st-short")}>{num(l.outCount)}</span> },
                      ]} />
                    </Band>
                  );
                })}
              </>
            )}</Ready>
            {open?.form === "owner" ? <OwnerForm stock={stock} pool={open.row} onClose={close} /> : null}
            {open?.form === "store" ? <StoreForm stock={stock} onClose={close} /> : null}
          </>
        );
      }}
    </StockPage>
  );
}

function StoreDetail({ stock, data }: { stock: Stock; data: any }) {
  const { location, children, stock: rows, exceptions, counts } = data as { location: any; children: any[]; stock: StockRow[]; exceptions: any[]; counts: any[] };
  const [open, setOpen] = useState<{ form: "receive" | "edit" | "child" | "status" | "label" | "opening" | "policy" | "count"; row?: StockRow } | null>(null);
  const close = () => setOpen(null);
  const { can } = stock;
  const live = location.status === "active";
  const manage = can("inventory.manage_locations");
  return (
    <>
      <section className="pp-band">
        <div className="pp-band-head"><div className="pp-band-icon"><Warehouse aria-hidden /></div><div><h2 className="pp-band-title">{location.name}</h2><p className="pp-band-sub">{location.path}</p></div></div>
        <dl className="st-figures" style={{ marginTop: 0 }}>{([["Reference", location.code], ["Type", typeName(location.type)], ["Stock owner", location.poolName], ["Block", location.blockName ?? "Central store"], ["Looked after by", location.keeperName ?? "Nobody yet"], ["Last stocktake", counts.find((c) => c.status === "posted") ? day(counts.find((c) => c.status === "posted").postedAt) : "Never"], ["Status", live ? "Active" : "Archived"]] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        {location.accessNotes ? <div className="st-bring"><p><KeyRound aria-hidden style={{ display: "inline", width: 15, height: 15 }} /> <b>How to get in:</b> {location.accessNotes}</p></div> : null}
        <div className="st-buttons">
          {live && location.stockable && can("inventory.receive") ? <button type="button" className="pp-btn is-teal" onClick={() => setOpen({ form: "receive" })}><PackageCheck aria-hidden /> Receive here</button> : null}
          {live && location.stockable && can("inventory.stocktake.count") ? <button type="button" className="pp-btn" onClick={() => setOpen({ form: "count" })}><ClipboardList aria-hidden /> Start stocktake</button> : null}
          {live && location.stockable && manage ? <button type="button" className="pp-btn" onClick={() => setOpen({ form: "opening" })}>Opening balance</button> : null}
          <button type="button" className="pp-btn" onClick={() => setOpen({ form: "label" })}><QrCode aria-hidden /> Label</button>
          {manage ? <><button type="button" className="pp-btn" onClick={() => setOpen({ form: "edit" })}><Pencil aria-hidden /> Edit</button>{live ? <button type="button" className="pp-btn" onClick={() => setOpen({ form: "child" })}><Plus aria-hidden /> Add a place inside</button> : null}<button type="button" className={cn("pp-btn", live && "is-delete")} onClick={() => setOpen({ form: "status" })}><Archive aria-hidden /> {live ? "Archive" : "Bring back"}</button></> : null}
        </div>
      </section>
      {exceptions.length ? <Band icon={AlertTriangle} title="Needs attention"><WarningList warnings={exceptions} /></Band> : null}
      {children.length ? <Band icon={Building2} title="Inside this place"><DataTable<any> rows={children} rowKey={(l) => l.id} empty={{ icon: Warehouse, title: "", text: "" }} cols={[{ label: "Place", as: "main", cell: (l) => <Two top={l.name} href={`${HOME}/locations/${l.id}`} under={`${l.code} · ${typeName(l.type)}`} /> }, { label: "Items", num: true, cell: (l) => num(l.lineCount) }, { label: "Low", num: true, cell: (l) => num(l.lowCount) }, { label: "Out", num: true, cell: (l) => num(l.outCount) }]} /></Band> : null}
      <Band icon={Boxes} title="Stock here" text={plural(rows.length, "item")}>
        <DataTable<StockRow> rows={rows} rowKey={(r) => r.key} empty={{ icon: Boxes, title: "Nothing here yet", text: location.stockable ? "Receive stock or enter an opening balance." : "Stock is kept in the places inside this one." }} cols={[
          { label: "Item", as: "main", cell: (r) => <Two top={r.name} href={`${HOME}/items/${r.itemId}`} under={r.locationId === location.id ? r.sku : `${r.sku} · ${r.storeName}`} /> }, { label: "On hand", num: true, cell: (r) => unit(r.onHand, r.baseUnit) }, { label: "Reserved", num: true, cell: (r) => num(r.reserved) }, { label: "Quarantine", num: true, cell: (r) => num(r.quarantined) }, { label: "Free", num: true, cell: (r) => num(r.free) },
          { label: "Reorder / target", num: true, cell: (r) => (r.reorderLevel === null ? "–" : `${num(r.reorderLevel)} / ${num(r.targetLevel)}`) }, { label: "Status", as: "status", cell: (r) => <StatusTag look={levelLook(r)} /> },
        ]} />
      </Band>
      {counts.length ? <Band icon={ClipboardList} title="Stocktakes"><DataTable<any> rows={counts} rowKey={(c) => c.id} empty={{ icon: ClipboardList, title: "", text: "" }} cols={[{ label: "Started", as: "main", cell: (c) => <Two top={day(c.createdAt)} href={`${HOME}/stocktakes?count=${c.id}`} under={c.countedByName ?? ""} /> }, { label: "Status", as: "status", cell: (c) => <StatusTag look={countLook(c.status)} /> }, { label: "Different", num: true, cell: (c) => num(c.differentLines) }]} /></Band> : null}
      <Band icon={History} title="Recent movements"><MovementTable query={`locationId=${location.id}`} title="Nothing has moved here yet" /></Band>
      {open?.form === "receive" ? <ReceiveForm stock={stock} from={{ locationId: location.id }} onClose={close} /> : null}
      {open?.form === "opening" ? <AdjustForm stock={stock} locationId={location.id} reason="opening" onClose={close} /> : null}
      {open?.form === "edit" ? <StoreForm stock={stock} location={location} onClose={close} /> : null}
      {open?.form === "child" ? <StoreForm stock={stock} parentId={location.id} onClose={close} /> : null}
      {open?.form === "count" ? <StartCount stock={stock} locationId={location.id} onClose={close} /> : null}
      {open?.form === "policy" ? <PolicyForm stock={stock} itemId={open.row!.itemId} locationId={location.id} onClose={close} /> : null}
      {open?.form === "label" ? <LabelDrawer title={location.name} code={location.code} scanCode={location.scanCode} onClose={close} /> : null}
      {open?.form === "status" ? <StockForm kind="Stores" title={live ? `Archive ${location.name}` : `Bring back ${location.name}`} text={live ? "Its history is kept. It must be empty, with nothing reserved, on order or on its way." : "Stock can be kept here again."} path={`/locations/${location.id}/status`} submit={live ? "Archive" : "Bring back"} danger={live} done={live ? "Store archived" : "Store is active again"} fields={() => []} body={() => ({ status: live ? "archived" : "active" })} onClose={close} /> : null}
    </>
  );
}

export function StorePage() {
  const { locationId } = useParams<{ locationId: string }>();
  const query = useStock<any>(`/locations/${locationId}`, { keep: true });
  return <StockPage title="Store" sub="What is kept here and what has moved." back={{ href: `${HOME}/locations`, label: "Stores" }}>{(stock) => <Ready query={query}>{(data) => <StoreDetail stock={stock} data={data} />}</Ready>}</StockPage>;
}
