import { useState } from "react";
import { Link } from "wouter";
import { AlertTriangle, ArrowLeftRight, BellOff, Boxes, Building2, CalendarClock, Download, Layers, ListFilter, PackageCheck, PackageX, Plus, ShieldAlert, Tag as TagIcon, TrendingDown, Truck, User, Warehouse, Wrench } from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { EXCEPTION_KINDS, type ExceptionKind } from "@shared/stock";
import { ContextualLink } from "@/navigation";
import { EmptyState, FilterSelect, Tag, Tiles, plural, type Tile } from "@/components/portal/PortalPage";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { ItemForm, ReceiveForm, totalValue } from "./StockActions";
import { Band, DataTable, Loading, Pager, Problem, Ready, SearchBox, StatusTag, StockPage, Two } from "./StockParts";
import { API, AMBER, HOME, NAVY, RED, SEVERITY_LOOK, TEAL, age, cash, day, levelLook, num, refreshStock, unit, useFilters, useStock, warningHref, type Stock, type StockRow, type StockWarning } from "./stockUi";

type Overview = { counts: { skus: number; low: number; out: number; jobsShort: number; ordersLate: number }; value: Array<{ currency: string; valueMinor: number; unvaluedLines: number }> | null; exceptions: StockWarning[]; hasStores: boolean; asOf: string };
const FILTERS = ["q", "poolId", "blockId", "locationId", "category", "supplierId", "critical", "level", "sort", "page"];

export function WarningList({ warnings, showAll }: { warnings: StockWarning[]; showAll?: boolean }) {
  const [all, setAll] = useState(!!showAll);
  const { toast } = useToast();
  const snooze = useMutation({
    mutationFn: ({ id, days }: { id: string; days: number }) => apiRequest("POST", `${API}/exceptions/${id}/snooze`, { days }),
    onSuccess: refreshStock,
    onError: (e: Error) => toast({ variant: "destructive", title: e.message }),
  });
  const shown = all ? warnings : warnings.filter((w) => !w.snoozed).slice(0, 6);
  return (
    <>
      <div className="st-warnings">
        {shown.map((w) => (
          <div key={w.id} className={cn("st-warning", `is-${w.severity}`, w.snoozed && "is-snoozed")} data-testid={`warning-${w.kind}`}>
            <Tag look={SEVERITY_LOOK[w.severity] ?? SEVERITY_LOOK.medium}>{SEVERITY_LOOK[w.severity]?.label ?? w.severity}</Tag>
            <div>
              <p className="rent-strong">{w.title}</p>
              <p className="rent-small">{[EXCEPTION_KINDS[w.kind as ExceptionKind], w.path ?? w.blockName, w.detail, w.dueAt && `needed ${day(w.dueAt)}`, `open ${age(w.openedAt)}`, w.assigneeName && `with ${w.assigneeName}`].filter(Boolean).join(" · ")}</p>
            </div>
            <div className="st-row-actions">
              {w.openOrder ? <Link href={`${HOME}/replenishment?order=${w.openOrder.id}`} className="pp-btn">Order {w.openOrder.number}</Link> : null}
              {w.severity !== "urgent" ? <button type="button" className="pp-btn is-icon" title={w.snoozed ? "Show again" : "Hide for a week"} aria-label={`${w.snoozed ? "Show again" : "Hide for a week"}: ${w.title}`} disabled={snooze.isPending} onClick={() => snooze.mutate({ id: w.id, days: w.snoozed ? 0 : 7 })}><BellOff aria-hidden /></button> : null}
              <ContextualLink href={warningHref(w)} fromLabel="External Inventory" className="pp-btn is-soft">Open</ContextualLink>
            </div>
          </div>
        ))}
      </div>
      {!showAll && warnings.length > shown.length ? <button type="button" className="rent-link st-gap" onClick={() => setAll(true)}>Show all {warnings.length}</button> : null}
    </>
  );
}

function Welcome({ stock }: { stock: Stock }) {
  const manage = stock.can("inventory.manage_locations");
  return (
    <section className="pp-band">
      <EmptyState icon={Warehouse} title="No stores yet" text={manage ? "Add who owns the stock, then the stores that hold it. After that you can add items or import a list." : "Ask an owner to set up the stores you look after."}>
        {manage ? <Link href={`${HOME}/locations`} className="pp-btn is-teal" data-testid="link-setup-stores">Set up stores</Link> : null}
      </EmptyState>
    </section>
  );
}

function Register({ stock }: { stock: Stock }) {
  const filters = useFilters();
  const [open, setOpen] = useState(false);
  const base = filters.query(["poolId", "blockId", "locationId", "category", "supplierId", "critical"]);
  const overview = useStock<Overview>(`/overview?${base}`, { keep: true });
  const list = useStock<{ rows: StockRow[]; total: number; page: number; pageSize: number; asOf: string }>(`/stock?${filters.query(FILTERS)}`, { keep: true });
  const ctx = stock.ctx!;
  if (overview.data && !overview.data.hasStores) return <Welcome stock={stock} />;
  const counts = overview.data?.counts;
  const view = filters.get("level") || "all";
  const tiles: Tile[] = counts ? [
    { value: "all", label: "Items", note: "Active item codes", count: counts.skus, look: { ...NAVY, icon: Layers } },
    { value: "low", label: "Low stock", note: "At or under the level", count: counts.low, look: { ...AMBER, icon: TrendingDown } },
    { value: "out", label: "Out of stock", note: "None free to use", count: counts.out, look: { ...RED, icon: PackageX } },
    { value: "shortage", label: "Jobs waiting", note: "Short of materials", count: counts.jobsShort, look: { ...TEAL, icon: Wrench } },
  ] : [];
  const set = (key: string) => (value: string) => filters.set({ [key]: value });
  const active = ["poolId", "blockId", "locationId", "category", "supplierId", "critical", "q", "level"].filter((k) => filters.get(k)).length;
  const costs = stock.can("inventory.cost.view");
  const select = (key: string, label: string, all: string, icon: typeof Boxes, options: Array<{ id: string; name: string }>) => (
    <FilterSelect key={key} label={label} icon={icon} value={filters.get(key) || "all"} allLabel={all} onChange={set(key)} testId={`filter-${key}`}>{options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</FilterSelect>
  );
  return (
    <>
      <div className={cn("pp-filters", open && "is-open")}>
        <SearchBox label="Search name, code or store" value={filters.get("q")} onChange={set("q")} />
        <button type="button" className="pp-btn pp-filter-toggle" aria-expanded={open} onClick={() => setOpen(!open)}><ListFilter aria-hidden /> Filters{active ? <span className="pp-filter-count">{active}</span> : null}</button>
        {ctx.pools.length > 1 ? select("poolId", "Stock owner", "All owners", User, ctx.pools) : null}
        {select("blockId", "Block", "All blocks", Building2, ctx.blocks)}
        {select("locationId", "Store", "All stores", Warehouse, ctx.locations.map((l) => ({ id: l.id, name: l.path })))}
        {select("category", "Category", "All categories", TagIcon, ctx.categories.map((c) => ({ id: c, name: c })))}
        {select("supplierId", "Supplier", "All suppliers", Truck, ctx.suppliers)}
        <button type="button" className="pp-check" aria-pressed={filters.get("critical") === "true"} onClick={() => filters.set({ critical: filters.get("critical") ? null : "true" })}><ShieldAlert aria-hidden /> Critical only</button>
        {active ? <button type="button" className="pp-clear" onClick={() => filters.set(Object.fromEntries(FILTERS.map((k) => [k, null])))}>Clear</button> : null}
      </div>
      {overview.error ? <Problem error={overview.error} retry={() => void overview.refetch()} /> : null}
      {overview.data?.exceptions.length ? (
        <Band icon={AlertTriangle} title="Needs attention" text={plural(overview.data.exceptions.filter((w) => !w.snoozed).length, "open warning")}><WarningList warnings={overview.data.exceptions} /></Band>
      ) : null}
      <Band icon={Boxes} title="Stock register" text={list.data ? `As of ${new Date(list.data.asOf).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}${overview.data?.value ? ` · Estimated value ${totalValue(overview.data.value)}${overview.data.value.some((v) => v.unvaluedLines) ? `, not counting ${plural(overview.data.value.reduce((n, v) => n + v.unvaluedLines, 0), "line")} with no known cost` : ""}` : ""}` : undefined}>
        {counts ? <Tiles label="Stock status" tiles={tiles} value={view} onChange={(value) => filters.set({ level: value })} testId="tile-stock" /> : <Loading />}
        {counts?.ordersLate ? <p className="rent-split"><Link href={`${HOME}/replenishment?tab=ordered`} className="rent-link"><CalendarClock aria-hidden /> {plural(counts.ordersLate, "delivery", "deliveries")} overdue</Link></p> : null}
        <Ready query={list}>{(data) => (
          <>
            <DataTable<StockRow>
              testId="table-stock" rows={data.rows} rowKey={(r) => r.key} sort={filters.get("sort") || "name"} onSort={(sort) => filters.set({ sort })}
              empty={active ? { icon: Boxes, title: "Nothing matches these filters", text: "Try clearing one of them." } : { icon: Boxes, title: "No stock yet", text: "Add an item, then receive it or enter an opening balance." }}
              cols={[
                { label: "Item", sort: "name", as: "main", cell: (r) => <Two top={r.name} href={`${HOME}/items/${r.itemId}`} under={`${r.sku} · ${r.category}${r.critical ? " · Critical" : ""}`} /> },
                { label: "Store", sort: "path", as: "wide", cell: (r) => <><p>{r.path}</p><p className="rent-small">{r.poolName}</p></> },
                { label: "On hand", sort: "onHand", num: true, cell: (r) => unit(r.onHand, r.baseUnit) },
                { label: "Reserved", sort: "reserved", num: true, cell: (r) => num(r.reserved) },
                { label: "Quarantine", num: true, cell: (r) => num(r.quarantined) },
                { label: "Free", sort: "free", num: true, cell: (r) => <span className={cn((r.level === "low" || r.level === "out") && "st-short")}>{num(r.free)}</span> },
                { label: "On the way", sort: "ordered", num: true, cell: (r) => <>{num(r.inbound)}{r.nextEta ? <p className="rent-small">{day(r.nextEta)}</p> : null}</> },
                { label: "Reorder / target", num: true, cell: (r) => (r.reorderLevel === null ? "–" : `${num(r.reorderLevel)} / ${num(r.targetLevel)}`) },
                { label: "Supplier", cell: (r) => r.supplierName ?? "–" },
                { label: "Value", num: true, hide: !costs, cell: (r) => (r.unvaluedQty && !r.valueMinor ? "Unknown" : `${cash(r.valueMinor ?? 0, r.currency)}${r.unvaluedQty ? " +" : ""}`) },
                { label: "Status", sort: "level", as: "status", cell: (r) => <><StatusTag look={levelLook(r)} />{r.unmet ? <p className="rent-small st-short">Jobs need {num(r.unmet)}</p> : null}</> },
              ]}
            />
            <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={(page) => filters.set({ page: String(page) })} />
          </>
        )}</Ready>
      </Band>
    </>
  );
}

export default function StockOverviewPage() {
  const [form, setForm] = useState<"item" | "receive" | null>(null);
  const filters = useFilters();
  return (
    <StockPage
      title="External Inventory" sub="Consumables, spare parts and tools held in your stores."
      actions={(stock) => (
        <>
          {stock.can("inventory.export") ? <a className="pp-btn" href={`${API}/reports/stock-levels?format=csv&${filters.query(["poolId", "blockId", "locationId", "category", "supplierId", "critical", "level", "q"])}`} download data-testid="link-stock-export"><Download aria-hidden /> Export</a> : null}
          <Link href={`${HOME}/movements?tab=transfers`} className="pp-btn"><ArrowLeftRight aria-hidden /> Transfers</Link>
          {stock.can("inventory.manage_catalogue") ? <button type="button" className="pp-btn" onClick={() => setForm("item")} data-testid="button-add-item"><Plus aria-hidden /> Add item</button> : null}
          {stock.can("inventory.receive") ? <button type="button" className="pp-btn is-teal" onClick={() => setForm("receive")} data-testid="button-receive"><PackageCheck aria-hidden /> Receive stock</button> : null}
        </>
      )}
    >
      {(stock) => (
        <>
          <Register stock={stock} />
          {form === "item" ? <ItemForm stock={stock} onClose={() => setForm(null)} /> : null}
          {form === "receive" ? <ReceiveForm stock={stock} from={{ locationId: filters.get("locationId") }} onClose={() => setForm(null)} /> : null}
        </>
      )}
    </StockPage>
  );
}
