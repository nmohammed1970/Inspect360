import { HeaderArt } from "@/components/HeaderArt";
import { useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import {
  AlertTriangle, ArrowDown, ArrowLeftRight, ArrowUp, BarChart3, Boxes, ChevronLeft, ChevronRight, ClipboardList, CloudOff, Lock, ScanLine, Search, Settings, ShoppingCart, Warehouse, type LucideIcon,
} from "lucide-react";
import { ContextualLink } from "@/navigation";
import { EmptyState, Tag, plural } from "@/components/portal/PortalPage";
import { ApiError } from "@/lib/queryClient";
import { offlineQueue, useOnlineStatus } from "@/lib/offlineQueue";
import { cn } from "@/lib/utils";
import { HOME, moment, num, useStockContext, type LabelledLook, type Stock } from "./stockUi";

export const StatusTag = ({ look }: { look: LabelledLook }) => <Tag look={look}>{look.label}</Tag>;

const SECTIONS: Array<{ href: string; label: string; icon: LucideIcon }> = [
  { href: HOME, label: "Stock", icon: Boxes },
  { href: `${HOME}/locations`, label: "Stores", icon: Warehouse },
  { href: `${HOME}/movements`, label: "Movements", icon: ArrowLeftRight },
  { href: `${HOME}/replenishment`, label: "Replenishment", icon: ShoppingCart },
  { href: `${HOME}/stocktakes`, label: "Stocktakes", icon: ClipboardList },
  { href: `${HOME}/reports`, label: "Reports", icon: BarChart3 },
  { href: `${HOME}/settings`, label: "Setup", icon: Settings },
];

/** The frame of every External Inventory screen, including what it shows when it can't be used. */
export function StockPage({ title, sub, actions, back, children }: { title: string; sub: ReactNode; actions?: (stock: Stock) => ReactNode; back?: { href: string; label: string }; children: (stock: Stock) => ReactNode }) {
  const stock = useStockContext();
  const [path] = useLocation();
  const online = useOnlineStatus();
  const { isLoading, error, savedAt, refetch } = stock.query;
  const pending = offlineQueue.getPendingCountByType("stock");
  const seeing = stock.can("inventory.view");
  return (
    <div className="pp" data-testid="page-external-inventory">
      <div className="pp-content">
        {back ? <Link href={back.href} className="pp-btn pp-back"><ChevronLeft aria-hidden /> {back.label}</Link> : null}
        <header className="pp-head">
          <div className="cs-head">
            <span className="cs-head-icon"><Warehouse aria-hidden /></span>
            <div className="min-w-0">
              <h1 className="pp-title">{title}</h1>
              <p className="pp-sub">{sub}</p>
            </div>
          </div>
          <HeaderArt />
          {seeing ? <div className="pp-actions st-actions">{actions?.(stock)}<Link href={`${HOME}/scan`} className="pp-btn" data-testid="link-stock-scan"><ScanLine aria-hidden /> Scan</Link></div> : null}
        </header>
        {seeing ? (
          <nav className="rent-tabs st-nav" aria-label="External Inventory">
            {SECTIONS.map((s) => {
              const on = s.href === HOME ? path === HOME || path.startsWith(`${HOME}/items`) : path.startsWith(s.href);
              return <Link key={s.href} href={s.href} className="rent-tab" data-state={on ? "active" : "inactive"} aria-current={on ? "page" : undefined}><s.icon aria-hidden /> {s.label}</Link>;
            })}
          </nav>
        ) : null}
        {!online || savedAt ? <p className="rent-warning st-gap" role="status"><CloudOff aria-hidden /> You're offline. {savedAt ? `These figures were last synced ${moment(savedAt)} and may be out of date.` : "Figures may be out of date."}</p> : null}
        {pending ? <p className="rent-warning st-gap" role="status"><CloudOff aria-hidden /> {plural(pending, "record")} on this device {pending === 1 ? "isn't" : "aren't"} posted yet.</p> : null}
        {isLoading ? <Loading /> : error ? <Problem error={error} retry={() => void refetch()} /> : !seeing ? (
          <section className="pp-band"><EmptyState icon={Lock} title="You work from your jobs" text="Materials for your work orders are shown on each job.">
            <Link href="/maintenance?tab=work-orders" className="pp-btn is-teal">Open my work orders</Link>
          </EmptyState></section>
        ) : children(stock)}
      </div>
    </div>
  );
}

export const Loading = () => <div className="st-gap" role="status" aria-label="Loading">{[0, 1, 2, 3].map((i) => <div key={i} className="pp-skeleton rent-row-skeleton" />)}</div>;

export function Problem({ error, retry }: { error: Error; retry: () => void }) {
  const code = error instanceof ApiError ? error.code : undefined;
  const off = code === "BM_SUBFLAG_OFF";
  const denied = !off && error instanceof ApiError && error.status === 403;
  return (
    <section className="pp-band">
      <EmptyState alert icon={off || denied ? Lock : AlertTriangle} title={off ? "External Inventory is turned off" : denied ? "You don't have access to this" : "We couldn't load this"} text={off ? "An owner can turn it on in Settings, under Internal Modules." : error.message}>
        {off ? <Link href="/settings" className="pp-btn is-teal">Open settings</Link> : denied ? null : <button type="button" className="pp-btn is-teal" onClick={retry}>Try again</button>}
      </EmptyState>
    </section>
  );
}

/** Loading, then failed, then the content. */
export function Ready<T>({ query, children }: { query: { data: T | undefined; isLoading: boolean; error: Error | null; refetch: () => unknown }; children: (data: T) => ReactNode }) {
  if (query.isLoading) return <Loading />;
  if (query.error || query.data === undefined) return <Problem error={query.error ?? new Error("Nothing came back.")} retry={() => void query.refetch()} />;
  return <>{children(query.data)}</>;
}

export function Band({ icon: Icon, title, text, children, action }: { icon: LucideIcon; title: string; text?: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="pp-band">
      <div className="pp-band-head"><div className="pp-band-icon"><Icon aria-hidden /></div><div><h2 className="pp-band-title">{title}</h2>{text ? <p className="pp-band-sub">{text}</p> : null}</div>{action}</div>
      {children}
    </section>
  );
}

export type Col<R> = { label: string; cell: (row: R) => ReactNode; as?: "main" | "status" | "wide" | "go"; num?: boolean; sort?: string; hide?: boolean };

/** A table that becomes cards when there isn't room. */
export function DataTable<R>({ rows, cols, rowKey, empty, sort, onSort, highlight, testId }: {
  rows: R[]; cols: Col<R>[]; rowKey: (row: R) => string; empty: { icon: LucideIcon; title: string; text: string; action?: ReactNode }; sort?: string; onSort?: (sort: string) => void; highlight?: (row: R) => boolean; testId?: string;
}) {
  if (!rows.length) return <EmptyState icon={empty.icon} title={empty.title} text={empty.text}>{empty.action}</EmptyState>;
  const shown = cols.filter((c) => !c.hide);
  const [field, direction] = (sort ?? "").split(":");
  return (
    <div className="rent-card st-table">
      <table className="rent-table" data-testid={testId}>
        <thead><tr>{shown.map((c, i) => {
          const on = !!c.sort && c.sort === field;
          return (
            <th key={i} scope="col" className={c.num ? "is-number" : undefined} aria-sort={on ? (direction === "desc" ? "descending" : "ascending") : undefined}>
              {c.sort && onSort ? <button type="button" onClick={() => onSort(`${c.sort}${on && direction !== "desc" ? ":desc" : ""}`)}>{c.label}{on ? direction === "desc" ? <ArrowDown aria-hidden /> : <ArrowUp aria-hidden /> : null}</button> : c.label || <span className="sr-only">Actions</span>}
            </th>
          );
        })}</tr></thead>
        <tbody>{rows.map((row) => (
          <tr key={rowKey(row)} className={cn(highlight?.(row) && "is-highlighted")}>{shown.map((c, i) => <td key={i} className={cn(c.as && `is-${c.as}`, c.num && "is-number")} data-label={c.as ? undefined : c.label}>{c.cell(row)}</td>)}</tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export const Two = ({ top, under, href }: { top: ReactNode; under?: ReactNode; href?: string }) => (
  <>
    <p className="rent-strong">{href ? <ContextualLink href={href} fromLabel="External Inventory" className="st-name">{top}</ContextualLink> : top}</p>
    {under ? <p className="rent-small">{under}</p> : null}
  </>
);

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (page: number) => void }) {
  if (total <= pageSize) return <p className="rent-foot">{plural(total, "line")}</p>;
  const pages = Math.ceil(total / pageSize);
  return (
    <div className="st-pager">
      <p className="rent-foot">{num((page - 1) * pageSize + 1)} to {num(Math.min(total, page * pageSize))} of {num(total)}</p>
      <button type="button" className="pp-btn" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft aria-hidden /> Previous</button>
      <button type="button" className="pp-btn" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next <ChevronRight aria-hidden /></button>
    </div>
  );
}

/** Searches when typing stops. */
export function SearchBox({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  const [text, setText] = useState(value);
  const [timer, setTimer] = useState<number>();
  return (
    <label className={cn("pp-search", value && "is-set")}>
      <Search aria-hidden />
      <input
        type="search" aria-label={label} placeholder={label} value={text} data-testid="input-stock-search"
        onChange={(e) => {
          const next = e.target.value;
          setText(next);
          window.clearTimeout(timer);
          setTimer(window.setTimeout(() => onChange(next.trim()), 350));
        }}
      />
    </label>
  );
}

export function TabBar<T extends string>({ tabs, value, onChange, label }: { tabs: Array<{ value: T; label: string; count?: number; hide?: boolean }>; value: T; onChange: (value: T) => void; label: string }) {
  return (
    <div className="rent-tabs st-tabs" role="tablist" aria-label={label}>
      {tabs.filter((t) => !t.hide).map((t) => (
        <button key={t.value} type="button" role="tab" aria-selected={t.value === value} className="rent-tab" data-state={t.value === value ? "active" : "inactive"} onClick={() => onChange(t.value)} data-testid={`tab-${t.value}`}>
          {t.label}{t.count !== undefined ? <b>{t.count}</b> : null}
        </button>
      ))}
    </div>
  );
}
