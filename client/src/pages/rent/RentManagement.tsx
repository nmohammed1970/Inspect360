import { HeaderArt } from "@/components/HeaderArt";
import { Children, isValidElement, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { LIST_PAGE_SIZE, ListPagination } from "@/components/ListPagination";
import { useMutation, useQuery } from "@tanstack/react-query";
import * as Tabs from "@radix-ui/react-tabs";
import { useSearch } from "wouter";
import {
  AlertTriangle,
  ArrowLeftRight,
  Banknote,
  BarChart3,
  CalendarDays,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Database,
  Download,
  FileInput,
  FileText,
  Filter,
  Home,
  Info,
  ListChecks,
  ListTree,
  Percent,
  Play,
  Plus,
  PoundSterling,
  Receipt,
  Search,
  Settings,
  TrendingUp,
  Undo2,
  User,
  UserCheck,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import { fromMinorUnits } from "@shared/rentSchema";
import { EmptyState, FilterSelect, Tag, colours, plural } from "@/components/portal/PortalPage";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { CaseDrawer, MatchDrawer, ReceiptDrawer, getJson, useLedger } from "./RentDrawers";
import { TenancyAccountSheet } from "./TenancyAccountSheet";
import { CASE_STATUS, ROLL_STATUS, accountLabel, day, money, monthsAgo, rollStatus, statusLook, type RentAccount } from "./rentUi";

const TABS = {
  rent_roll: { label: "Rent roll", icon: ListTree },
  arrears: { label: "Arrears", icon: CircleAlert },
  payments: { label: "Payments", icon: Banknote },
  reconciliation: { label: "Reconciliation", icon: ArrowLeftRight },
  reviews: { label: "Rent reviews", icon: TrendingUp },
  statements: { label: "Statements", icon: FileText },
  settings: { label: "Settings", icon: Settings },
} satisfies Record<string, { label: string; icon: LucideIcon }>;
type TabKey = keyof typeof TABS;

type Dashboard = {
  period: { asOf: string; currency: string };
  kpis: { scheduledMinor: number; collectedMinor: number; collectionRate: number | null; totalArrearsMinor: number; tenancyCount: number };
  breakdown: { collectedMinor: number; overdueThisPeriodMinor: number; notYetDueMinor: number };
  workQueue: { overdueTenancies: number; overdueMinor: number; unmatchedBankCount: number; unmatchedBankMinor: number };
  accounts: RentAccount[];
};
type OpenDrawer = { kind: "account" | "case" | "match" | "receipt"; id: string };

const RED = { bg: "#FCDDDF", fg: "#B91C22", ac: "" };
const GREEN = { bg: "#E6F6EC", fg: "#1F6B3A", ac: "" };
const AMBER = { bg: "#FFEBC7", fg: "#8F5200", ac: "" };
const NAVY = { bg: "#DCE5F0", fg: "#013765", ac: "" };
const TEAL = { bg: "#CFF4F1", fg: "#027A74", ac: "" };
const GREY = { bg: "#E3E8EF", fg: "#3E5372", ac: "" };

/** Still waiting for someone to look at them. */
const toAssess = (review: any) => ["eligibility_check", "draft", "awaiting_approval"].includes(review.status);
const tenancies = (n: number) => plural(n, "tenancy", "tenancies");

export default function RentManagement() {
  const { toast } = useToast();
  const urlParams = new URLSearchParams(useSearch());
  const urlAccountId = urlParams.get("accountId");
  const urlChargeId = urlParams.get("chargeId");
  const urlReceiptId = urlParams.get("receiptId");
  const urlTxId = urlParams.get("txId");
  const urlCaseId = urlParams.get("caseId");
  const urlTab = urlParams.get("tab");

  const [tab, setTab] = useState<TabKey>("rent_roll");
  const [drawer, setDrawer] = useState<OpenDrawer | null>(null);
  const [propertyFilter, setPropertyFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [bankCsv, setBankCsv] = useState("");
  const [statementAccountId, setStatementAccountId] = useState("all");
  const tabsRef = useRef<HTMLDivElement>(null);

  // Links from notifications and IVY open the record they are about.
  useEffect(() => {
    if (urlTab && urlTab in TABS) setTab(urlTab as TabKey);
    if (urlCaseId) {
      setTab("arrears");
      setDrawer({ kind: "case", id: urlCaseId });
    } else if (urlTxId) {
      setTab("reconciliation");
      setDrawer({ kind: "match", id: urlTxId });
    } else if (urlReceiptId || urlAccountId) {
      setTab(urlReceiptId ? "payments" : "rent_roll");
      if (urlAccountId) setDrawer({ kind: "account", id: urlAccountId });
    }
  }, [urlAccountId, urlReceiptId, urlTxId, urlCaseId, urlTab]);

  const everything = useQuery<Dashboard>({ queryKey: ["/api/rent/dashboard"], queryFn: () => getJson("/api/rent/dashboard") });
  const oneProperty = useQuery<Dashboard>({
    queryKey: ["/api/rent/dashboard", propertyFilter],
    queryFn: () => getJson(`/api/rent/dashboard?propertyId=${encodeURIComponent(propertyFilter)}`),
    enabled: propertyFilter !== "all",
  });
  const figures = propertyFilter === "all" ? everything : oneProperty;
  const useRows = (path: string, enabled = true) =>
    useQuery<any[]>({ queryKey: [`/api/rent/${path}`], queryFn: () => getJson(`/api/rent/${path}`), enabled });
  const arrears = useRows("arrears");
  const reviews = useRows("reviews");
  const receipts = useRows("receipts", tab === "payments");
  const bankLines = useRows("bank-transactions", tab === "reconciliation");
  const statements = useRows("statements", tab === "statements");
  const ledger = useLedger(drawer?.kind === "account" ? drawer.id : null);

  const accounts = useMemo(() => everything.data?.accounts ?? [], [everything.data]);
  const accountById = useMemo(() => new Map(accounts.map((account) => [account.id, account])), [accounts]);
  const properties = useMemo(
    () =>
      [...new Map(accounts.map((a) => [a.propertyId, a.propertyName || "Unnamed property"]))].sort((a, b) =>
        a[1].localeCompare(b[1], undefined, { sensitivity: "base", numeric: true }),
      ),
    [accounts],
  );
  const inScope = (accountId: string | null) =>
    propertyFilter === "all" || (!!accountId && accountById.get(accountId)?.propertyId === propertyFilter);
  const scoped = (rows: any[] | undefined) => (rows ?? []).filter((row) => inScope(row.accountId));

  const scopedAccounts = accounts.filter((account) => inScope(account.id));
  const filteredAccounts = scopedAccounts.filter((a) => {
    const text = [a.tenantName, a.propertyName, a.unitLabel, a.payerReference, a.id].filter(Boolean).join(" ").toLowerCase();
    return text.includes(search.trim().toLowerCase()) && (statusFilter === "all" || rollStatus(a) === statusFilter);
  });
  // A case's own figure is only refreshed by the background job; the account's is always current.
  const arrearsRows = scoped(arrears.data).map((c) => {
    const account = accountById.get(c.accountId);
    return account ? { ...c, overdueMinor: account.arrearsMinor, oldestDueDate: account.oldestDueDate } : c;
  });
  const reviewRows = scoped(reviews.data);
  const receiptRows = scoped(receipts.data);
  const statementRows = scoped(statements.data);
  const waiting = reviewRows.filter(toAssess).length;

  // Every rent figure can change when any of them does.
  const invalidate = () => void queryClient.invalidateQueries({ predicate: ({ queryKey }) => String(queryKey[0]).startsWith("/api/rent/") });

  const provisionMutation = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/rent/accounts/provision", {})).json(),
    onSuccess: (r) => {
      toast({ title: `Provisioned ${r.created} account(s)` });
      invalidate();
    },
    onError: (e: Error) => toast({ variant: "destructive", title: e.message }),
  });

  const importMutation = useMutation({
    mutationFn: async () => {
      const rows = bankCsv
        .trim()
        .split(/\r?\n/)
        .slice(1)
        .map((line) => {
          const [date, amount, reference, counterparty, sourceId] = line
            .split(",")
            .map((s) => s.trim().replace(/^"|"$/g, ""));
          return { date, amount, reference, counterparty, sourceId };
        })
        .filter((r) => r.date && r.amount);
      return (await apiRequest("POST", "/api/rent/bank-imports", { rows })).json();
    },
    onSuccess: (r) => {
      toast({ title: `Imported ${r.inserted} · duplicates ${r.duplicates}` });
      setBankCsv("");
      invalidate();
    },
    onError: (e: Error) => toast({ variant: "destructive", title: e.message }),
  });

  const reviewMutation = useMutation({
    mutationFn: ({ id, undo }: { id: string; undo: boolean }) =>
      apiRequest("POST", `/api/rent/reviews/${id}/submit`, { action: undo ? "undo_manual_review" : "mark_manual_review" }),
    onSuccess: (_, { undo }) => {
      toast({ title: undo ? "Back at eligibility check" : "Marked for manual review. Rent unchanged." });
      invalidate();
    },
    onError: (e: Error) => toast({ variant: "destructive", title: e.message }),
  });

  const statementMutation = useMutation({
    mutationFn: async () => {
      const now = new Date();
      const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
      const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0));
      return (
        await apiRequest("POST", "/api/rent/statements", {
          accountId: statementAccountId,
          from: from.toISOString(),
          to: to.toISOString(),
        })
      ).json();
    },
    onSuccess: () => {
      toast({ title: "Statement generated" });
      invalidate();
    },
    onError: (e: Error) => toast({ variant: "destructive", title: e.message }),
  });

  const migrationMutation = useMutation({
    mutationFn: async (dryRun: boolean) =>
      (await apiRequest("POST", "/api/rent/migration/legacy", { dryRun })).json(),
    onSuccess: (r) => {
      toast({
        title: r.dryRun ? "Dry run complete" : "Migration committed",
        description: `${r.periodsSeen} periods · due ${money(r.totals?.amountDueMinor)} · paid ${money(r.totals?.amountPaidMinor)}`,
      });
      invalidate();
    },
    onError: (e: Error) => toast({ variant: "destructive", title: e.message }),
  });

  const exportCsv = () => {
    const rows = [
      ["Tenancy", "Property", "Tenant", "Monthly rent", "Collected", "Arrears", "Status"],
      ...filteredAccounts.map((a) => [
        a.id,
        a.propertyName,
        a.tenantName,
        fromMinorUnits(a.monthlyRentMinor),
        fromMinorUnits(a.collectedMinor),
        fromMinorUnits(a.arrearsMinor),
        rollStatus(a),
      ]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "inspect360-rent-roll.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const openTab = (next: TabKey) => {
    setTab(next);
    tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const openReceipt = (accountId = scopedAccounts.length === 1 ? scopedAccounts[0].id : "") => setDrawer({ kind: "receipt", id: accountId });
  const close = () => setDrawer(null);

  if (everything.isError && !everything.data) {
    return (
      <div className="pp">
        <div className="pp-content">
          <h1 className="pp-title">Rent Management</h1>
          <section className="pp-band">
            <EmptyState alert icon={AlertTriangle} title="We couldn't load rent management" text={everything.error.message}>
              <button type="button" className="pp-btn is-teal" onClick={() => void everything.refetch()}>Try again</button>
            </EmptyState>
          </section>
        </div>
      </div>
    );
  }

  const data = figures.data;
  const accountCell = (accountId: string | null) => {
    const account = accountId ? accountById.get(accountId) : undefined;
    return (
      <>
        <p className="rent-strong">{account?.tenantName ?? (accountId ? accountId.slice(0, 8) : "Not matched to an account")}</p>
        {account ? <p className="rent-small">{account.propertyName}</p> : null}
      </>
    );
  };
  const loadingRows = <div role="status" aria-label="Loading">{[0, 1, 2, 3].map((i) => <div key={i} className="pp-skeleton rent-row-skeleton" />)}</div>;
  /** Loading, then failed, then empty, then the rows. */
  const list = (query: { isLoading: boolean; isError: boolean; data?: unknown; refetch: () => unknown }, count: number, empty: ReactNode, rows: ReactNode) =>
    query.isLoading ? loadingRows
      : query.isError && !query.data ? (
        <EmptyState alert icon={AlertTriangle} title="We couldn't load this list" text="Check your connection and try again.">
          <button type="button" className="pp-btn is-teal" onClick={() => void query.refetch()}>Try again</button>
        </EmptyState>
      ) : count === 0 ? empty : rows;

  return (
    <div className="pp">
      <div className="pp-content">
        <header className="pp-head">
          <div className="cs-head">
            <span className="cs-head-icon"><PoundSterling aria-hidden /></span>
            <div className="min-w-0">
              <h1 className="pp-title">Rent Management</h1>
              <p className="pp-sub">Track rental income, resolve arrears and reconcile payments across your portfolio.</p>
            </div>
          </div>
          <HeaderArt />
          <div className="pp-actions rent-actions">
            <button type="button" className="pp-btn" onClick={exportCsv} disabled={!accounts.length}><Download aria-hidden /> Export CSV</button>
            <button type="button" className="pp-btn is-teal" onClick={() => openReceipt()} disabled={!accounts.length}><Plus aria-hidden /> Record receipt</button>
          </div>
        </header>

        <div className="rent-scope">
          <FilterSelect label="Property" icon={Home} value={propertyFilter} allLabel="All properties" onChange={setPropertyFilter} testId="select-rent-property">
            {properties.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </FilterSelect>
          {everything.data ? <p><CalendarDays aria-hidden /> As of {day(everything.data.period.asOf)} · {everything.data.period.currency || "GBP"}</p> : null}
        </div>

        <section className="pp-band" aria-labelledby="rent-period" aria-busy={figures.isFetching}>
          <div className="pp-band-head">
            <div className="pp-band-icon" style={{ background: GREEN.bg, color: GREEN.fg }}><PoundSterling aria-hidden /></div>
            <div>
              <h2 id="rent-period" className="pp-band-title">This period</h2>
              <p className="pp-band-sub rent-scope-name">{properties.find(([id]) => id === propertyFilter)?.[1] ?? "All properties"}</p>
            </div>
          </div>

          {data ? <Figures data={data} waiting={waiting} oneProperty={propertyFilter !== "all"} onOpen={openTab} /> : figures.isError ? (
            <EmptyState alert icon={AlertTriangle} title="We couldn't load these figures" text="Check your connection and try again.">
              <button type="button" className="pp-btn is-teal" onClick={() => void figures.refetch()}>Try again</button>
            </EmptyState>
          ) : (
            <div role="status" aria-label="Loading figures">
              <div className="rent-kpis">{[0, 1, 2, 3].map((i) => <div key={i} className="pp-skeleton" style={{ height: 132 }} />)}</div>
              <div className="rent-two">{[0, 1].map((i) => <div key={i} className="pp-skeleton" style={{ height: 240 }} />)}</div>
            </div>
          )}

          <Tabs.Root ref={tabsRef} className="rent-card rent-tabs-card" value={tab} onValueChange={(value) => setTab(value as TabKey)}>
            <Tabs.List className="rent-tabs" aria-label="Rent sections">
              {(Object.keys(TABS) as TabKey[]).map((key) => {
                const { label, icon: Icon } = TABS[key];
                const count = key === "arrears" && arrears.data ? arrearsRows.length : key === "reviews" && reviews.data ? waiting : undefined;
                return <Tabs.Trigger key={key} value={key} className="rent-tab"><Icon aria-hidden />{label}{count === undefined ? null : <b>{count}</b>}</Tabs.Trigger>;
              })}
            </Tabs.List>

            <Tabs.Content value="rent_roll" className="rent-panel">
              <PanelHead title="Rent roll" text="Select a tenancy to view its account">
                <div className="rent-roll-filters">
                  <label className={cn("pp-search", search.trim() && "is-set")}>
                    <Search aria-hidden />
                    <input type="search" placeholder="Search tenant or property" aria-label="Search tenant or property" autoComplete="off" value={search} onChange={(e) => setSearch(e.target.value)} />
                  </label>
                  <FilterSelect label="Status" icon={Filter} value={statusFilter} allLabel="All statuses" onChange={setStatusFilter} testId="select-rent-status">
                    {Object.entries(ROLL_STATUS).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
                  </FilterSelect>
                </div>
              </PanelHead>
              {list(everything, filteredAccounts.length, accounts.length === 0 ? (
                <EmptyState icon={UserPlus} title="No rent accounts yet" text="Create rent accounts from your active tenancies to get started.">
                  <button type="button" className="pp-btn is-teal" onClick={() => provisionMutation.mutate()} disabled={provisionMutation.isPending}><UserPlus aria-hidden /> Create accounts from tenancies</button>
                </EmptyState>
              ) : <EmptyState icon={Search} title="No tenancies match" text="Try another property, status or search." />, (
                <>
                  <Table key={`${propertyFilter}|${statusFilter}|${search.trim()}`} noun="tenancies" head={["Property / unit", "Tenant", "#Rent due", "#Received", "#Total arrears", "Status", ""]}>
                    {filteredAccounts.map((a) => {
                      const look = ROLL_STATUS[rollStatus(a)];
                      return (
                        <Row key={a.id} id={`rent-account-${a.id}`} highlighted={urlAccountId === a.id} onOpen={() => setDrawer({ kind: "account", id: a.id })} action="View account" name={accountLabel(a)}>
                          <td className="is-main"><p className="rent-strong">{a.propertyName}</p><p className="rent-small rent-clip" title={a.unitLabel ?? undefined}>{a.unitLabel}</p></td>
                          <td className="is-wide"><p className="rent-strong">{a.tenantName}</p><p className="rent-small">{a.payerReference}</p></td>
                          <td data-label="Rent due" className="is-number">{money(a.monthlyRentMinor)}</td>
                          <td data-label="Received" className="is-number">{money(a.collectedMinor)}</td>
                          <td data-label="Total arrears" className={cn("is-number", a.arrearsMinor > 0 && "rent-late")}>{money(a.arrearsMinor)}</td>
                          <td className="is-status"><Tag look={look}>{look.label}</Tag></td>
                        </Row>
                      );
                    })}
                  </Table>
                  <p className="rent-foot">All amounts in GBP (£)</p>
                </>
              ))}
            </Tabs.Content>

            <Tabs.Content value="arrears" className="rent-panel">
              <PanelHead title="Arrears" text="One open case per tenancy · no automated legal notices">
                {arrearsRows.length ? (
                  <p className="rent-sum"><b>{plural(arrearsRows.length, "open case")}</b> · <span className="rent-late">{money(arrearsRows.reduce((sum, c) => sum + c.overdueMinor, 0))}</span> overdue</p>
                ) : null}
              </PanelHead>
              {list(arrears, arrearsRows.length, scopedAccounts.some((a) => a.arrearsMinor > 0)
                ? <EmptyState icon={CircleAlert} title="No cases opened yet" text="Some tenancies are overdue. Their cases open automatically at the next rent check." />
                : <EmptyState icon={CircleCheck} title="No arrears" text="There are no open arrears cases in this view." />, (
                <Table key={propertyFilter} noun="cases" head={["Account", "#Overdue", "Oldest due", "Status", ""]}>
                  {arrearsRows.map((c) => {
                    const look = CASE_STATUS[c.status] ?? statusLook(c.status);
                    return (
                      <Row key={c.id} id={`rent-case-${c.id}`} highlighted={urlCaseId === c.id} onOpen={() => setDrawer({ kind: "case", id: c.id })} action="Manage case" name={accountById.get(c.accountId)?.tenantName ?? "account"}>
                        <td className="is-main">{accountCell(c.accountId)}</td>
                        <td data-label="Overdue" className="is-number rent-late">{money(c.overdueMinor)}</td>
                        <td data-label="Oldest due"><p className="rent-strong">{day(c.oldestDueDate)}</p><p className="rent-small">{monthsAgo(c.oldestDueDate)}</p></td>
                        <td className="is-status"><Tag look={look}>{look.label}</Tag></td>
                      </Row>
                    );
                  })}
                </Table>
              ))}
            </Tabs.Content>

            <Tabs.Content value="payments" className="rent-panel">
              <PanelHead title="Payments" text="Confirmed receipts · pending never count as collected">
                <button type="button" className="pp-btn is-teal" onClick={() => openReceipt()} disabled={!accounts.length}><Plus aria-hidden /> Record receipt</button>
              </PanelHead>
              {list(receipts, receiptRows.length, <EmptyState icon={Receipt} title="No receipts yet" text="Confirmed receipts appear here once they are recorded." />, (
                <Table key={propertyFilter} noun="payments" head={["Account", "Receipt", "Date", "#Amount", "Reference", "Status"]}>
                  {receiptRows.map((r) => {
                    const [status, allocation] = [statusLook(r.status), statusLook(r.allocationState)];
                    return (
                      <Row key={r.id} id={`rent-receipt-${r.id}`} highlighted={urlReceiptId === r.id}>
                        <td className="is-main">{accountCell(r.accountId)}</td>
                        <td data-label="Receipt" className="rent-mono">{r.id.slice(0, 8)}</td>
                        <td data-label="Date">{day(r.receivedAt)}</td>
                        <td data-label="Amount" className="is-number">{money(r.amountMinor)}</td>
                        <td data-label="Reference">{r.reference || "None"}</td>
                        <td className="is-wide"><div className="pp-tags"><Tag look={status}>{status.label}</Tag><Tag look={allocation}>{allocation.label}</Tag></div></td>
                      </Row>
                    );
                  })}
                </Table>
              ))}
            </Tabs.Content>

            <Tabs.Content value="reconciliation" className="rent-panel">
              <section className="rent-section">
                <h3 className="rent-heading">CSV bank import</h3>
                <p className="rent-help">Paste bank lines with the columns <b>date, amount, reference, counterparty, sourceId</b>. Lines already imported are skipped.</p>
                <textarea className="rent-textarea rent-csv" rows={4} aria-label="Bank lines as CSV" placeholder={"date,amount,reference,counterparty,sourceId\n2026-11-24,850,S KHAN RENT,,BK-601"} value={bankCsv} onChange={(e) => setBankCsv(e.target.value)} />
                <button type="button" className="pp-btn is-teal" onClick={() => importMutation.mutate()} disabled={!bankCsv.trim() || importMutation.isPending}><FileInput aria-hidden /> {importMutation.isPending ? "Importing…" : "Import CSV"}</button>
              </section>
              <section className="rent-section">
                <h3 className="rent-heading">Unmatched / suggested</h3>
                <p className="rent-help">Bank lines that couldn't be matched to a tenancy{propertyFilter === "all" ? "" : ", across all properties"}</p>
                {list(bankLines, bankLines.data?.length ?? 0, <EmptyState icon={ArrowLeftRight} title="No unmatched bank lines" text="Imported lines that need a match appear here." />, (
                  <Table noun="bank lines" head={["Reference", "Bank entry", "Date", "#Amount", "Status", ""]}>
                    {(bankLines.data ?? []).map((t) => {
                      const look = statusLook(t.matchState);
                      return (
                        <Row key={t.id} id={`rent-tx-${t.id}`} highlighted={urlTxId === t.id} onOpen={() => setDrawer({ kind: "match", id: t.id })} action="Review match" name={t.reference || "bank line"}>
                          <td className="is-main"><p className="rent-strong">{t.reference || "No reference"}</p></td>
                          <td data-label="Bank entry" className="rent-mono">{t.id.slice(0, 8)}</td>
                          <td data-label="Date">{day(t.valueDate)}</td>
                          <td data-label="Amount" className="is-number">{money(t.amountMinor)}</td>
                          <td className="is-status"><Tag look={look}>{look.label}</Tag></td>
                        </Row>
                      );
                    })}
                  </Table>
                ))}
              </section>
            </Tabs.Content>

            <Tabs.Content value="reviews" className="rent-panel">
              <PanelHead title="Rent reviews" text="England PRS eligibility checks · notices are never auto-served · live rent unchanged until lawful activation">
                {reviewRows.length ? <p className="rent-sum"><b>{plural(waiting, "review")}</b> awaiting assessment</p> : null}
              </PanelHead>
              {list(reviews, reviewRows.length, <EmptyState icon={TrendingUp} title="No rent reviews" text="Eligibility checks are added each day as tenancies near their anniversary." />, (
                <>
                  <p className="rent-split">
                    <span><ListChecks aria-hidden /><b>{waiting}</b> awaiting assessment</span>
                    <span><UserCheck aria-hidden /><b>{reviewRows.filter((r) => r.status === "manual_review").length}</b> marked for manual review</span>
                  </p>
                  <Table key={propertyFilter} noun="reviews" head={["Account", "#Current rent", "Target", "Status", ""]}>
                    {reviewRows.map((r) => {
                      const look = statusLook(r.status);
                      const manual = r.status === "manual_review";
                      return (
                        <Row key={r.id} highlighted={false} done={manual}>
                          <td className="is-main">
                            {accountCell(r.accountId)}
                            {manual ? <p className="rent-note is-ok"><CircleCheck aria-hidden />Marked for manual review — rent unchanged</p>
                              : r.eligibilityNotes ? <p className="rent-note" title={r.eligibilityNotes}><AlertTriangle aria-hidden />{r.eligibilityNotes}</p> : null}
                          </td>
                          <td data-label="Current rent" className="is-number">{money(r.currentAmountMinor)}</td>
                          <td data-label="Target">{day(r.proposedEffectiveDate)}</td>
                          <td className="is-status"><Tag look={look}>{look.label}</Tag></td>
                          <td className="is-go">
                            {manual || toAssess(r) ? (
                              <button type="button" className={cn("pp-btn", !manual && "is-soft")} disabled={reviewMutation.isPending} onClick={() => reviewMutation.mutate({ id: r.id, undo: manual })} aria-label={`${manual ? "Undo manual review" : "Assess rent review"}: ${accountById.get(r.accountId)?.tenantName ?? "account"}`}>
                                {manual ? <><Undo2 aria-hidden /> Undo</> : <><UserCheck aria-hidden /> Assess</>}
                              </button>
                            ) : null}
                          </td>
                        </Row>
                      );
                    })}
                  </Table>
                </>
              ))}
            </Tabs.Content>

            <Tabs.Content value="statements" className="rent-panel">
              <section className="rent-section">
                <h3 className="rent-heading">Generate statement</h3>
                <p className="rent-help">Pick a tenancy to create this month's statement</p>
                <div className="rent-buttons">
                  <FilterSelect label="Account" icon={User} value={statementAccountId} allLabel="Select tenancy" onChange={setStatementAccountId} testId="select-statement-account">
                    {accounts.filter((a) => inScope(a.id) || a.id === statementAccountId).map((a) => <option key={a.id} value={a.id}>{accountLabel(a)}</option>)}
                  </FilterSelect>
                  <button type="button" className="pp-btn is-teal" disabled={statementAccountId === "all" || statementMutation.isPending} onClick={() => statementMutation.mutate()}><FileText aria-hidden /> {statementMutation.isPending ? "Generating…" : "Generate current month"}</button>
                </div>
              </section>
              <section className="rent-section">
                <h3 className="rent-heading">Statement history</h3>
                {list(statements, statementRows.length, <EmptyState icon={FileText} title="No statements yet" text="Statements you generate are kept here." />, (
                  <Table key={propertyFilter} noun="statements" head={["Account", "Period", "#Closing balance", ""]}>
                    {statementRows.map((s) => (
                      <Row key={s.id} highlighted={false}>
                        <td className="is-main">{accountCell(s.accountId)}</td>
                        <td data-label="Period">{day(s.fromDate)} to {day(s.toDate)}</td>
                        <td data-label="Closing balance" className="is-number">{money(s.closingBalanceMinor)}</td>
                        <td className="is-go"><a className="pp-btn" href={`/api/rent/statements/${s.id}?format=csv`}><Download aria-hidden /> Download CSV</a></td>
                      </Row>
                    ))}
                  </Table>
                ))}
              </section>
            </Tabs.Content>

            <Tabs.Content value="settings" className="rent-panel">
              <section className="rent-section">
                <h3 className="rent-heading">Legacy migration</h3>
                <p className="rent-help">Move existing rent records into the new rent ledger. Do a dry run first. Payment dates are never made up.</p>
                <div className="rent-buttons">
                  <button type="button" className="pp-btn" onClick={() => migrationMutation.mutate(true)} disabled={migrationMutation.isPending}><Play aria-hidden /> Dry run</button>
                  <button type="button" className="pp-btn is-delete" onClick={() => migrationMutation.mutate(false)} disabled={migrationMutation.isPending}><Database aria-hidden /> Commit migration</button>
                </div>
              </section>
              <section className="rent-section">
                <h3 className="rent-heading">Provision accounts</h3>
                <p className="rent-help">Create rent accounts and their approved schedules from active tenancies.</p>
                <div className="rent-buttons">
                  <button type="button" className="pp-btn is-teal" onClick={() => provisionMutation.mutate()} disabled={provisionMutation.isPending}><UserPlus aria-hidden /> Provision now</button>
                </div>
              </section>
              <section className="rent-section">
                <p className="rent-warning"><Info aria-hidden /><span>Late fees and interest remain disabled. Legal escalations are always manual. Deposits stay on the separate deposit ledger and are never auto-allocated to rent.</span></p>
              </section>
            </Tabs.Content>
          </Tabs.Root>
        </section>
      </div>

      {drawer?.kind === "account" ? (
        <TenancyAccountSheet
          key={drawer.id}
          onClose={close}
          ledger={ledger.data}
          loading={ledger.isLoading}
          highlightChargeId={urlChargeId}
          onRecordReceipt={() => openReceipt(drawer.id)}
          onOpenStatement={() => {
            setStatementAccountId(drawer.id);
            close();
            openTab("statements");
          }}
          onOpenCase={(() => {
            const open = arrears.data?.find((c) => c.accountId === drawer.id);
            return open ? () => setDrawer({ kind: "case", id: open.id }) : undefined;
          })()}
        />
      ) : drawer?.kind === "case" ? (
        <CaseDrawer key={drawer.id} caseId={drawer.id} accounts={accounts} onClose={close} onSaved={invalidate} onOpenAccount={(id) => setDrawer({ kind: "account", id })} />
      ) : drawer?.kind === "receipt" ? (
        <ReceiptDrawer accounts={accounts} initialAccountId={drawer.id} onClose={close} onSaved={invalidate} />
      ) : drawer?.kind === "match" ? (
        <MatchDrawer transactionId={drawer.id} transaction={bankLines.data?.find((t) => t.id === drawer.id)} accounts={accounts} onClose={close} onSaved={invalidate} />
      ) : null}
    </div>
  );
}

function Figures({ data, waiting, oneProperty, onOpen }: { data: Dashboard; waiting: number; oneProperty: boolean; onOpen: (tab: TabKey) => void }) {
  const { kpis, breakdown, workQueue } = data;
  const late = kpis.totalArrearsMinor > 0;
  const cards = [
    { label: "Scheduled rent", value: money(kpis.scheduledMinor), note: tenancies(kpis.tenancyCount), look: NAVY, icon: CalendarDays },
    { label: "Rent collected", value: money(kpis.collectedMinor), note: "Applied to period charges", look: GREEN, icon: CircleCheck },
    { label: "Collection rate", value: kpis.collectionRate == null ? "N/A" : `${kpis.collectionRate}%`, note: "Of rent due to date", look: TEAL, icon: Percent, bar: kpis.collectionRate ?? 0 },
    { label: "Total arrears", value: money(kpis.totalArrearsMinor), note: "Includes prior periods", look: RED, icon: CircleAlert, late },
  ];
  const parts = [
    { label: "Collected", minor: breakdown.collectedMinor, colour: "#1F9D55" },
    { label: "Overdue this period", minor: breakdown.overdueThisPeriodMinor, colour: "#D9363E", late: true },
    { label: "Not yet due", minor: breakdown.notYetDueMinor, colour: "#A9B8C9" },
  ];
  const total = parts.reduce((sum, part) => sum + part.minor, 0);
  const queue = [
    { tab: "arrears" as const, count: workQueue.overdueTenancies, label: "Overdue tenancies", note: `${tenancies(workQueue.overdueTenancies)} · total overdue`, minor: workQueue.overdueMinor, look: RED, late: true },
    { tab: "reconciliation" as const, count: workQueue.unmatchedBankCount, label: "Unmatched bank receipts", note: `${plural(workQueue.unmatchedBankCount, "receipt")} ${oneProperty ? "across all properties" : "· awaiting match"}`, minor: workQueue.unmatchedBankMinor, look: GREY },
    { tab: "reviews" as const, count: waiting, label: "Rent reviews awaiting assessment", note: plural(waiting, "review"), look: AMBER },
  ];
  return (
    <>
      <div className="rent-kpis">
        {cards.map(({ label, value, note, look, icon: Icon, bar, late: isLate }) => (
          <div key={label} className={cn("rent-kpi", isLate && "is-late")} style={colours(look)}>
            <span className="pp-tile-icon" style={colours(look)}><Icon aria-hidden /></span>
            <p className="rent-kpi-label">{label}</p>
            <p className="rent-kpi-value">{value}</p>
            {bar === undefined ? null : <div className="rent-kpi-bar" aria-hidden><span style={{ width: `${Math.min(100, bar)}%` }} /></div>}
            <p className="rent-kpi-note">{note}</p>
          </div>
        ))}
      </div>
      <div className="rent-two">
        <section className="rent-card">
          <CardHead icon={BarChart3} look={AMBER} title="Current-period rent breakdown" text="Does not treat future charges as arrears" />
          <div className="rent-bar" aria-hidden>{parts.filter((part) => part.minor > 0).map((part) => <span key={part.label} style={{ flex: part.minor, background: part.colour }} />)}</div>
          <dl className="rent-legend">
            {parts.map((part) => (
              <div key={part.label}>
                <dt><span style={{ background: part.colour }} />{part.label}</dt>
                <dd className={cn(part.late && part.minor > 0 && "rent-late")}>{money(part.minor)}</dd>
                <dd>{total ? Math.round((part.minor / total) * 100) : 0}%</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="rent-card">
          <CardHead icon={ListChecks} look={RED} title="Action required" text="Work queue" />
          {queue.map((item) => (
            <button key={item.tab} type="button" className={cn("rent-action", item.count > 0 && item.look !== GREY && "is-hot")} onClick={() => onOpen(item.tab)}>
              <span className="rent-action-count" style={{ background: item.look.bg, color: item.look.fg }}>{item.count}</span>
              <span className="rent-action-text"><b>{item.label}</b><span>{item.note}</span></span>
              <span className="rent-action-end">
                {item.minor === undefined ? null : <b className={cn(item.late && item.minor > 0 && "rent-late")}>{money(item.minor)}</b>}
                <span className="rent-link">View<ChevronRight aria-hidden /></span>
              </span>
            </button>
          ))}
        </section>
      </div>
    </>
  );
}

function CardHead({ icon: Icon, look, title, text }: { icon: LucideIcon; look: { bg: string; fg: string }; title: string; text: string }) {
  return (
    <div className="rent-card-head">
      <span className="pp-group-icon" style={{ background: look.bg, color: look.fg }}><Icon aria-hidden /></span>
      <div><h3 className="rent-heading">{title}</h3><p className="rent-help">{text}</p></div>
    </div>
  );
}

function PanelHead({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="rent-panel-head">
      <div><h3 className="rent-heading">{title}</h3><p className="rent-help">{text}</p></div>
      {children}
    </div>
  );
}

/** A paged table that turns into cards when there isn't room. "#" marks a number column. */
function Table({ head, noun, children }: { head: string[]; noun: string; children: ReactNode }) {
  const rows = Children.toArray(children);
  // A link to one record opens the page it is on.
  const linked = rows.findIndex((row) => isValidElement<{ highlighted?: boolean }>(row) && row.props.highlighted);
  const [page, setPage] = useState(1);
  useEffect(() => {
    if (linked >= 0) setPage(Math.floor(linked / LIST_PAGE_SIZE) + 1);
  }, [linked]);
  const top = useRef<HTMLDivElement>(null);
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / LIST_PAGE_SIZE)));
  const turn = (next: number) => {
    setPage(next);
    top.current?.scrollIntoView({ block: "start" });
  };
  return (
    <div ref={top} className="rent-paged">
    <table className="rent-table">
      <thead>
        <tr>
          {head.map((title, i) => (
            <th key={i} scope="col" className={title.startsWith("#") ? "is-number" : undefined}>{title ? title.replace("#", "") : <span className="sr-only">Action</span>}</th>
          ))}
        </tr>
      </thead>
      <tbody>{rows.slice((current - 1) * LIST_PAGE_SIZE, current * LIST_PAGE_SIZE)}</tbody>
    </table>
    <div className="rent-pages"><ListPagination page={current} pageSize={LIST_PAGE_SIZE} total={rows.length} noun={noun} onPageChange={turn} /></div>
    </div>
  );
}

function Row({ id, highlighted, done, onOpen, action, name, children }: {
  id?: string;
  highlighted: boolean;
  done?: boolean;
  /** Makes the whole row open something, with a real button in the last cell. */
  onOpen?: () => void;
  action?: string;
  name?: string;
  children: ReactNode;
}) {
  return (
    <tr id={id} className={cn(onOpen && "is-link", highlighted && "is-highlighted", done && "is-done")} onClick={onOpen}>
      {children}
      {onOpen ? <td className="is-go"><button type="button" className="rent-link" aria-label={`${action}: ${name}`}>{action}<ChevronRight aria-hidden /></button></td> : null}
    </tr>
  );
}
