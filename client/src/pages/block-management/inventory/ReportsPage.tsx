import { useState } from "react";
import { BarChart3, Building2, CalendarDays, ChevronDown, Download, FileText, Loader2, Tag as TagIcon, Truck, User, Warehouse } from "lucide-react";
import { REPORTS, type ReportKey } from "@shared/stock";
import { FilterSelect } from "@/components/portal/PortalPage";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { DataTable, Ready, StockPage, type Col } from "./StockParts";
import { cash, day, moment, num, price, saveFile, useFilters, useStock, type Stock } from "./stockUi";

type Report = {
  title: string; scope: string; asOf: string; truncated: boolean; notes: string[]; rows: Array<Record<string, any>>;
  columns: Array<{ key: string; label: string; kind?: "text" | "qty" | "money" | "cost" | "date" }>; totals: Array<{ currency: string; costMinor: number; unknownLines: number }>;
};
const DATED: ReportKey[] = ["usage", "movements", "orders", "counts", "blocks"];
const SHOWN = 300;

function View({ stock }: { stock: Stock }) {
  const filters = useFilters();
  const { toast } = useToast();
  const [busy, setBusy] = useState("");
  const key = (filters.get("report") in REPORTS ? filters.get("report") : "stock-levels") as ReportKey;
  const names = ["poolId", "locationId", "blockId", "category", ...(key === "orders" || key === "stock-levels" || key === "reorder" ? ["supplierId"] : []), "from", "to"];
  const query = filters.query(names);
  const report = useStock<Report>(`/reports/${key}?${query}`);
  const ctx = stock.ctx!;
  const download = async (format: "csv" | "pdf") => {
    setBusy(format);
    try {
      await saveFile(`/reports/${key}?${query}${query ? "&" : ""}format=${format}`, `${key}.${format}`);
    } catch (error) {
      toast({ variant: "destructive", title: "The download failed", description: (error as Error).message });
    }
    setBusy("");
  };
  const pick = (name: string, label: string, allLabel: string, icon: typeof User, options: Array<{ id: string; name: string }>) => (
    <FilterSelect label={label} icon={icon} value={filters.get(name) || "all"} allLabel={allLabel} onChange={(value) => filters.set({ [name]: value })} testId={`filter-${name}`}>{options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</FilterSelect>
  );
  const date = (name: string, label: string) => <label className={cn("pp-select st-dated", filters.get(name) && "is-set")}><CalendarDays aria-hidden /><span>{label}</span><input type="date" className="st-date" value={filters.get(name)} onChange={(e) => filters.set({ [name]: e.target.value })} data-testid={`filter-${name}`} /></label>;
  return (
    <>
      <div className="st-report-bar">
        <label className="pp-select st-report"><BarChart3 aria-hidden /><span className="sr-only">Report</span><select value={key} onChange={(e) => filters.set({ report: e.target.value, from: null, to: null, supplierId: null })} data-testid="select-report">{Object.entries(REPORTS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><ChevronDown className="pp-chevron" aria-hidden /></label>
        {stock.can("inventory.export") ? <div className="st-buttons" style={{ marginTop: 0 }}>{(["csv", "pdf"] as const).map((format) => <button key={format} type="button" className="pp-btn" disabled={!!busy || !report.data?.rows.length} onClick={() => void download(format)} data-testid={`button-report-${format}`}>{busy === format ? <Loader2 className="animate-spin" aria-hidden /> : format === "csv" ? <Download aria-hidden /> : <FileText aria-hidden />} {format.toUpperCase()}</button>)}</div> : null}
      </div>
      <div className="pp-filters is-open st-tabs">
        {pick("poolId", "Stock owner", "All owners", User, ctx.pools)}
        {pick("locationId", "Store", "All stores", Warehouse, ctx.locations.map((l) => ({ id: l.id, name: l.path })))}
        {pick("blockId", "Block", "All blocks", Building2, ctx.blocks)}
        {pick("category", "Category", "All categories", TagIcon, ctx.categories.map((c) => ({ id: c, name: c })))}
        {names.includes("supplierId") ? pick("supplierId", "Supplier", "All suppliers", Truck, ctx.suppliers) : null}
        {DATED.includes(key) ? <>{date("from", "From")}{date("to", "To")}</> : key === "stock-levels" ? date("to", "As it was on") : null}
        {query ? <button type="button" className="pp-clear" onClick={() => filters.set(Object.fromEntries(names.map((n) => [n, null])))}>Clear</button> : null}
      </div>
      <Ready query={report}>{(data) => {
        const cell = (row: Record<string, any>, c: Report["columns"][number]) => {
          const value = row[c.key];
          if (value === null || value === undefined || value === "") return "–";
          return c.kind === "date" ? day(value) : c.kind === "money" ? cash(value, row.currency) : c.kind === "cost" ? price(value, row.currency) : typeof value === "number" ? num(value) : String(value);
        };
        return (
          <>
            <p className="rent-foot" data-testid="report-scope">{data.scope}. As of {moment(data.asOf)}.</p>
            {data.totals.map((t) => <p key={t.currency} className="rent-strong" style={{ margin: "0 2px 10px" }}>Total {cash(t.costMinor, t.currency)}{t.unknownLines ? <span className="rent-small"> plus {t.unknownLines} {t.unknownLines === 1 ? "line" : "lines"} with an unknown cost</span> : null}</p>)}
            <DataTable<Record<string, any>> testId="table-report" rows={data.rows.slice(0, SHOWN)} rowKey={(row) => String(data.rows.indexOf(row))} empty={{ icon: BarChart3, title: "Nothing to report", text: "Try other dates or filters." }}
              cols={data.columns.map((c, i): Col<Record<string, any>> => ({ label: c.label, as: i === 0 ? "main" : undefined, num: !!c.kind && c.kind !== "text" && c.kind !== "date", cell: (row) => cell(row, c) }))} />
            {data.rows.length > SHOWN ? <p className="rent-foot">Showing the first {SHOWN} of {num(data.rows.length)} lines. Download the CSV for the rest.</p> : null}
            {data.notes.map((note) => <p key={note} className="rent-foot">{note}</p>)}
          </>
        );
      }}</Ready>
    </>
  );
}

export default function ReportsPage() {
  return <StockPage title="Stock reports" sub="Each report covers the stores you look after.">{(stock) => <div className="st-gap"><View stock={stock} /></div>}</StockPage>;
}
