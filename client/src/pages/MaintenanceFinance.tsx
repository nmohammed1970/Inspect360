import { HeaderArt } from "@/components/HeaderArt";
import { useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import {
  AlertTriangle, ArrowLeftRight, Ban, BookOpen, CircleCheck, CircleHelp, Clock, ClockAlert, Coins, Eye, FileText,
  History, Layers, MessageSquareMore, Pencil, Receipt, RefreshCw, Send, User, Wallet, X,
} from "lucide-react";
import { useLocation, useSearch } from "wouter";
import { LIST_PAGE_SIZE, ListPagination } from "@/components/ListPagination";
import { formatMoneyMinor } from "@/components/maintenance-quotes/quoteMoney";
import { colours, EmptyState, FlowStep, PLAIN_LOOK, Tag, type Look } from "@/components/portal/PortalPage";
import SettingsMaintenancePriceBookPanel from "@/components/SettingsMaintenancePriceBookPanel";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { ContextualLink, recordNavigationToDetail } from "@/navigation";

type Row = {
  id: string;
  workOrderId: string;
  status: string;
  currency: string;
  totalMinor: number;
  recipientName?: string | null;
  updatedAt?: string | null;
  /** Not sent by older servers. */
  jobTitle?: string | null;
  propertyName?: string | null;
};
type QuoteRow = Row & { quoteReference: string; sentAt?: string | null; customerDecidedAt?: string | null };
type InvoiceRow = Row & { invoiceReference: string; paidMinor: number; paymentStatus: string; dueAt?: string | null; createdAt?: string | null };
type FinanceTracking = {
  quotes: { awaitingCustomer: QuoteRow[]; customerAccepted: QuoteRow[]; history: QuoteRow[] };
  invoices: { outstanding: InvoiceRow[]; drafts: InvoiceRow[]; history: InvoiceRow[] };
};

const NAVY = { bg: "#DCE5F0", fg: "#013765", ac: "#5F82B3" };
const GREEN = { bg: "#E6F6EC", fg: "#1F6B3A", ac: "#3FA968" };
const AMBER = { bg: "#FFEBC7", fg: "#8F5200", ac: "#F5B13D" };
const GREY = { bg: "#E3E8EF", fg: "#3E5372", ac: "#8496AC" };
const RED = { bg: "#FCDDDF", fg: "#B91C22", ac: "#EC6A6F" };
const TEAL = { bg: "#CFF4F1", fg: "#027A74", ac: "#2FCBC3" };

type Status = Look & { label: string };
const QUOTE_STATUS: Record<string, Status> = {
  sent: { ...NAVY, icon: Send, label: "Sent" },
  customer_changes_requested: { ...AMBER, icon: MessageSquareMore, label: "Changes requested" },
  accepted: { ...GREEN, icon: CircleCheck, label: "Accepted" },
  converted: { ...TEAL, icon: ArrowLeftRight, label: "Converted" },
  declined: { ...RED, icon: X, label: "Declined" },
  expired: { ...GREY, icon: ClockAlert, label: "Expired" },
  cancelled: { ...GREY, icon: Ban, label: "Cancelled" },
  superseded: { ...GREY, icon: Layers, label: "Superseded" },
};
const INVOICE_STATUS: Record<string, Status> = {
  draft: { ...AMBER, icon: Pencil, label: "Draft" },
  sent: { ...NAVY, icon: Send, label: "Sent" },
  void: { ...GREY, icon: Ban, label: "Void" },
};
const PAYMENT_STATUS: Record<string, Status> = {
  unpaid: { ...RED, icon: Clock, label: "Unpaid" },
  partially_paid: { ...AMBER, icon: Coins, label: "Partially paid" },
  paid: { ...GREEN, icon: CircleCheck, label: "Paid" },
};
const statusIn = (looks: Record<string, Status>, status: string): Status =>
  looks[status] ?? { ...PLAIN_LOOK, icon: CircleHelp, label: status.replace(/_/g, " ") };

const TABS = [
  { id: "quotations", label: "Quotations", icon: FileText },
  { id: "invoices", label: "Invoices", icon: Receipt },
  { id: "price-book", label: "Price book", icon: BookOpen },
] as const;
type TabId = (typeof TABS)[number]["id"];

const day = (iso?: string | null) => (iso ? format(new Date(iso), "d MMM yyyy") : "—");
export default function MaintenanceFinance() {
  const [, setLocation] = useLocation();
  const params = new URLSearchParams(useSearch());
  const tab: TabId = TABS.find((t) => t.id === params.get("tab"))?.id ?? "quotations";
  const [flash, setFlash] = useState<string | null>(null);

  const query = useQuery<FinanceTracking>({
    queryKey: ["/api/maintenance-finance/tracking"],
    queryFn: async () => (await apiRequest("GET", "/api/maintenance-finance/tracking")).json(),
  });
  const data = query.data;
  const quotes = data?.quotes;
  const invoices = data?.invoices;

  // Kept in the address so coming back from an invoice returns to the invoices.
  const openTab = (id: TabId) => {
    params.delete("tab");
    if (id !== "quotations") params.set("tab", id);
    setLocation(`/maintenance/finance${params.size ? `?${params}` : ""}`, { replace: true });
  };
  const jump = (id: TabId, section: string) => {
    openTab(id);
    setFlash(section);
    setTimeout(() => document.getElementById(`finance-${section}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    setTimeout(() => setFlash((now) => (now === section ? null : now)), 1600);
  };
  const moveTab = (from: number, by: number) => {
    const next = TABS[(from + by + TABS.length) % TABS.length].id;
    openTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  };

  const quoteHistory = quotes?.history.length ?? 0;
  const invoiceHistory = invoices?.history.length ?? 0;
  const quoteCount = quotes ? quotes.awaitingCustomer.length + quotes.customerAccepted.length + quoteHistory : 0;
  const invoiceCount = invoices ? new Set([...invoices.outstanding, ...invoices.drafts, ...invoices.history].map((row) => row.id)).size : 0;
  const figures: Array<{ id: string; label: string; count: number; note: string; look: Look; onClick: () => void }> = [
    { id: "awaiting", label: "Awaiting", count: quotes?.awaitingCustomer.length ?? 0, note: "Recipient response", look: { ...NAVY, icon: Clock }, onClick: () => jump("quotations", "awaiting") },
    { id: "accepted", label: "Accepted", count: quotes?.customerAccepted.length ?? 0, note: "Ready to convert", look: { ...GREEN, icon: CircleCheck }, onClick: () => jump("quotations", "accepted") },
    { id: "outstanding", label: "Outstanding", count: invoices?.outstanding.length ?? 0, note: "Unpaid invoices", look: { ...GREY, icon: Wallet }, onClick: () => jump("invoices", "outstanding") },
    { id: "drafts", label: "Drafts", count: invoices?.drafts.length ?? 0, note: "Unsent invoices", look: { ...AMBER, icon: Receipt }, onClick: () => jump("invoices", "drafts") },
    {
      id: "history", label: "History", count: quoteHistory + invoiceHistory, note: "Closed documents", look: { ...GREY, icon: FileText },
      onClick: () => (!quoteHistory && invoiceHistory ? jump("invoices", "invoice-history") : jump("quotations", "quote-history")),
    },
  ];
  const failed = !data && query.isError;

  const documents = (list: ReactNode) =>
    data ? list
      : failed ? (
        <EmptyState icon={AlertTriangle} title="Couldn't load quotes and invoices" text={query.error.message} alert>
          <button type="button" className="pp-btn" onClick={() => query.refetch()} data-testid="button-retry"><RefreshCw aria-hidden />Try again</button>
        </EmptyState>
      ) : <div className="pp-skeleton" aria-busy="true" aria-label="Loading documents" />;

  return (
    <div className="pp" data-testid="page-maintenance-finance">
      <div className="pp-content">
        <header className="pp-head">
          <div className="cs-head">
            <span className="cs-head-icon"><FileText aria-hidden /></span>
            <div className="min-w-0">
              <h1 className="pp-title" data-testid="text-page-title">Quotes &amp; invoicing</h1>
              <p className="pp-sub">Quotations, invoices, and price book — tracked in one place</p>
            </div>
          </div>
          <HeaderArt />
        </header>

        <div className="rent-kpis ca-kpis qi-kpis" role="group" aria-label="At a glance">
          {figures.map(({ id, label, count, note, look, onClick }) => (
            <button key={id} type="button" className="rent-kpi" style={colours(look)} onClick={onClick} data-testid={`figure-${id}`}>
              <span className="pp-tile-icon"><look.icon aria-hidden /></span>
              <span className="rent-kpi-label">{label}</span>
              <span className="rent-kpi-value">{data ? count.toLocaleString("en-GB") : "–"}</span>
              <span className="rent-kpi-note">{note}</span>
            </button>
          ))}
        </div>

        <div className="rent-card rent-tabs-card qi-card">
          <div className="rent-tabs" role="tablist" aria-label="Documents">
            {TABS.map(({ id, label, icon: Icon }, i) => {
              const count = id === "quotations" ? quoteCount : id === "invoices" ? invoiceCount : null;
              return (
                <button
                  key={id} type="button" role="tab" id={`tab-${id}`} aria-controls="finance-panel" className="rent-tab"
                  aria-selected={tab === id} tabIndex={tab === id ? 0 : -1} data-state={tab === id ? "active" : "inactive"}
                  onClick={() => openTab(id)}
                  onKeyDown={(e) => {
                    const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
                    if (by) { e.preventDefault(); moveTab(i, by); }
                  }}
                  data-testid={`tab-${id}`}
                >
                  <Icon aria-hidden />{label}{data && count != null ? <b>{count}</b> : null}
                </button>
              );
            })}
          </div>

          <div className="qi-panel" role="tabpanel" id="finance-panel" aria-labelledby={`tab-${tab}`} key={tab}>
            {tab === "quotations" ? documents(quotes ? (
              <>
                {quoteCount ? null : (
                  <EmptyState icon={FileText} title="No quotations yet" text="Quotations are raised from a work order. They show up here as they move along.">
                    <ol className="fk-flow" aria-label="How a quotation moves">
                      <FlowStep step={1} icon={Send} title="Quotation sent" text="From a work order" />
                      <FlowStep step={2} icon={CircleCheck} title="Recipient accepts" text="Or asks for changes" />
                      <FlowStep step={3} icon={Receipt} title="Convert to invoice" text="Then it moves to history" />
                    </ol>
                  </EmptyState>
                )}
                <Section id="awaiting" flash={flash} look={{ ...NAVY, icon: Clock }} title="Awaiting recipient response" text="Sent to the recipient, or changes requested" rows={quotes.awaitingCustomer} head={QUOTE_HEAD}
                  row={(q) => <QuoteLine key={q.id} quote={q} date={q.sentAt || q.updatedAt} />} />
                <Section id="accepted" flash={flash} look={{ ...GREEN, icon: CircleCheck }} title="Recipient accepted" text="Ready to convert to an invoice" rows={quotes.customerAccepted} head={QUOTE_HEAD}
                  row={(q) => <QuoteLine key={q.id} quote={q} date={q.customerDecidedAt || q.updatedAt} />} />
                <Section id="quote-history" flash={flash} look={{ ...GREY, icon: History }} title="Quotation history" text="Declined, converted, rejected, cancelled, superseded, or expired" rows={quotes.history} head={QUOTE_HEAD}
                  row={(q) => <QuoteLine key={q.id} quote={q} date={q.updatedAt} />} />
              </>
            ) : null) : tab === "invoices" ? documents(invoices ? (
              <>
                {invoiceCount ? null : <EmptyState icon={Receipt} title="No invoices yet" text="Invoices are raised from a work order, or by converting an accepted quotation." />}
                <Section id="outstanding" flash={flash} look={{ ...RED, icon: Wallet }} title="Outstanding" text="Unpaid or partially paid invoices" rows={invoices.outstanding} head={DUE_HEAD}
                  row={(inv) => <InvoiceLine key={inv.id} invoice={inv} due />} />
                <Section id="drafts" flash={flash} look={{ ...AMBER, icon: Receipt }} title="Drafts" text="Invoices not yet sent to the recipient" rows={invoices.drafts} head={INVOICE_HEAD}
                  row={(inv) => <InvoiceLine key={inv.id} invoice={inv} />} />
                <Section id="invoice-history" flash={flash} look={{ ...GREY, icon: History }} title="Invoice history" text="Paid or void invoices" rows={invoices.history} head={INVOICE_HEAD}
                  row={(inv) => <InvoiceLine key={inv.id} invoice={inv} />} />
              </>
            ) : null) : <div className="qi-book"><SettingsMaintenancePriceBookPanel embedded /></div>}
          </div>
        </div>
      </div>
    </div>
  );
}

const QUOTE_HEAD = ["Reference", "Recipient", "Status", "Amount", "Updated", "Actions"];
const INVOICE_HEAD = ["Reference", "Recipient", "Status", "Paid / total", "Updated", "Actions"];
const DUE_HEAD = INVOICE_HEAD.map((name) => (name === "Updated" ? "Due" : name));

function Section<T>({ id, flash, look, title, text, rows, head, row }: {
  id: string;
  flash: string | null;
  look: Look;
  title: string;
  text: string;
  rows: T[];
  head: string[];
  row: (item: T) => ReactNode;
}) {
  const [page, setPage] = useState(1);
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / LIST_PAGE_SIZE)));
  const turn = (next: number) => { setPage(next); document.getElementById(`finance-${id}`)?.scrollIntoView({ block: "start" }); };
  return (
    <section className={cn("qi-section", flash === id && "is-flash")} id={`finance-${id}`} aria-label={title} data-testid={`section-${id}`}>
      <div className="qi-section-head">
        <span className="pp-tile-icon" style={colours(look)}><look.icon aria-hidden /></span>
        <div className="min-w-0">
          <h2 className="qi-section-title">{title} <b>{rows.length}</b></h2>
          <p className="rent-help">{text}</p>
        </div>
      </div>
      {rows.length ? (
        <>
          <table className="qi-table">
            <thead><tr>{head.map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead>
            <tbody>{rows.slice((current - 1) * LIST_PAGE_SIZE, current * LIST_PAGE_SIZE).map(row)}</tbody>
          </table>
          {rows.length > LIST_PAGE_SIZE ? <div className="rent-pages"><ListPagination page={current} pageSize={LIST_PAGE_SIZE} total={rows.length} noun="documents" onPageChange={turn} /></div> : null}
        </>
      ) : <p className="qi-none"><CircleCheck aria-hidden />None right now</p>}
    </section>
  );
}

function Line({ row, reference, tags, amount, date, dateLabel = "Updated", late, testId, children }: {
  row: Row;
  reference: string;
  tags: ReactNode;
  amount: ReactNode;
  date?: string | null;
  dateLabel?: string;
  late?: boolean;
  testId: string;
  children: ReactNode;
}) {
  return (
    <tr data-testid={testId}>
      <td className="qi-main">
        <p className="qi-ref">{reference}</p>
        {row.jobTitle ? <p className="qi-job">{row.jobTitle}</p> : null}
      </td>
      <td className="qi-to">
        <User aria-hidden />
        <div><p>{row.recipientName || "—"}</p>{row.propertyName ? <p className="qi-place">{row.propertyName}</p> : null}</div>
      </td>
      <td className="qi-status"><span className="pp-tags">{tags}</span></td>
      <td className="qi-amount">{amount}</td>
      <td className={cn("qi-date", late && "rent-late")}><span>{dateLabel} </span>{day(date)}{late ? " · overdue" : ""}</td>
      <td className="qi-actions"><div>{children}</div></td>
    </tr>
  );
}

function ViewButton({ href, reference, testId }: { href: string; reference: string; testId: string }) {
  return <span data-testid={testId}><ContextualLink href={href} fromLabel="Quotes & Invoicing" className="pp-btn"><Eye aria-hidden />View<span className="sr-only"> {reference}</span></ContextualLink></span>;
}

function QuoteLine({ quote, date }: { quote: QuoteRow; date?: string | null }) {
  const [location, setLocation] = useLocation();
  const { toast } = useToast();
  const base = `/work-orders/${quote.workOrderId}`;
  // Both create a draft and open it, as the buttons on the quotation itself do.
  const next = quote.status === "accepted"
    ? { path: "convert-to-invoice", opens: "invoices", label: "Convert to invoice", busy: "Converting…", done: "Invoice draft created", icon: Receipt }
    : quote.status === "customer_changes_requested"
      ? { path: "revise", opens: "quotes", label: "Revise", busy: "Revising…", done: "Revision draft created", icon: Pencil }
      : null;
  const run = useMutation({
    mutationFn: async (): Promise<{ id: string }> => (await apiRequest("POST", `/api${base}/quotes/${quote.id}/${next!.path}`)).json(),
    onSuccess: ({ id }) => {
      toast({ title: next!.done });
      const targetHref = `${base}/${next!.opens}/${id}`;
      recordNavigationToDetail({ targetHref, fromPath: location, fromLabel: "Quotes & Invoicing" });
      setLocation(targetHref);
    },
    onError: (error: Error) => toast({ title: `Couldn't ${next!.label.toLowerCase()}`, description: error.message, variant: "destructive" }),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/maintenance-finance/tracking"] });
      queryClient.invalidateQueries({ queryKey: ["/api/maintenance-finance/pending-count"] });
      queryClient.invalidateQueries({ queryKey: ["/api/work-orders", quote.workOrderId] });
    },
  });
  const status = statusIn(QUOTE_STATUS, quote.status);
  return (
    <Line row={quote} reference={quote.quoteReference} tags={<Tag look={status}>{status.label}</Tag>} amount={formatMoneyMinor(quote.totalMinor, quote.currency)} date={date} testId={`row-quote-${quote.id}`}>
      {next ? (
        <button type="button" className="pp-btn is-teal" onClick={() => run.mutate()} disabled={run.isPending || run.isSuccess} data-testid={`button-${next.path}-${quote.id}`}>
          <next.icon aria-hidden />{run.isPending ? next.busy : next.label}
        </button>
      ) : null}
      <ViewButton href={`${base}/quotes/${quote.id}`} reference={quote.quoteReference} testId={`button-open-quote-${quote.id}`} />
    </Line>
  );
}

function InvoiceLine({ invoice, due }: { invoice: InvoiceRow; due?: boolean }) {
  const status = statusIn(INVOICE_STATUS, invoice.status);
  const payment = statusIn(PAYMENT_STATUS, invoice.paymentStatus);
  const late = !!due && invoice.status === "sent" && !!invoice.dueAt && new Date(invoice.dueAt).getTime() < Date.now();
  return (
    <Line
      row={invoice} reference={invoice.invoiceReference}
      tags={<><Tag look={status}>{status.label}</Tag><Tag look={payment}>{payment.label}</Tag></>}
      amount={<><span className="qi-paid">{formatMoneyMinor(invoice.paidMinor, invoice.currency)} / </span>{formatMoneyMinor(invoice.totalMinor, invoice.currency)}</>}
      date={due ? invoice.dueAt : invoice.updatedAt || invoice.createdAt} dateLabel={due ? "Due" : undefined} late={late} testId={`row-invoice-${invoice.id}`}
    >
      <ViewButton href={`/work-orders/${invoice.workOrderId}/invoices/${invoice.id}`} reference={invoice.invoiceReference} testId={`button-open-invoice-${invoice.id}`} />
    </Line>
  );
}
