import { HeaderArt } from "@/components/HeaderArt";
import { useEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link, useLocation, useSearch } from "wouter";
import {
  AlarmClock, AlertTriangle, BarChart3, CircleCheck, Clock, Hourglass, Inbox, MessageSquare, Plus, RefreshCw,
  Search, Settings, Sparkles, UserCheck, UserSearch, X, type LucideIcon,
} from "lucide-react";
import { useDebouncedValue } from "@/components/ListPagination";
import { colours, FlowStep, Tiles, type Look, type Tile } from "@/components/portal/PortalPage";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { AMBER, categoryIcon, isOpenStatus, priorityLook, RED, statusLook, VIOLET } from "./caseLooks";
import { CasePreview, whenLabel, type InboxCase, type PreviewForm } from "./CasePreview";

type Metrics = {
  openCount: number;
  unassigned: number;
  urgent: number;
  overdue: number;
  awaitingApproval: number;
  awaitingTenant: number;
  myCases: number;
  ivyHandling?: number;
};
type Page = { items: InboxCase[]; nextCursor?: string | null };
type Category = { id: string; key: string; label: string };

const TABS = [
  { id: "all", label: "All open", icon: Inbox, metric: "openCount" },
  { id: "my_cases", label: "My cases", icon: UserCheck, metric: "myCases" },
  { id: "needs_review", label: "Unassigned", icon: UserSearch, metric: "unassigned" },
  { id: "ivy_handling", label: "IVY handling", icon: Sparkles, metric: "ivyHandling" },
  { id: "closed", label: "Closed", icon: CircleCheck, metric: null },
] as const satisfies ReadonlyArray<{ id: string; label: string; icon: LucideIcon; metric: keyof Metrics | null }>;
type TabId = (typeof TABS)[number]["id"];

type FlagId = "overdue" | "urgent" | "approval" | "tenant";
const FLAGS: Record<FlagId, { label: string; note: string; metric: keyof Metrics; look: Look; query: Record<string, string>; test: (c: InboxCase) => boolean }> = {
  overdue: { label: "Overdue", note: "Past SLA", metric: "overdue", look: { ...RED, icon: AlarmClock }, query: { overdue: "1" }, test: (c) => !!c.isOverdue },
  urgent: { label: "Urgent", note: "Top priority", metric: "urgent", look: { ...RED, icon: AlertTriangle }, query: { priority: "urgent" }, test: (c) => c.priority === "urgent" },
  approval: { label: "Awaiting approval", note: "Waiting on sign-off", metric: "awaitingApproval", look: { ...VIOLET, icon: Hourglass }, query: { status: "awaiting_approval" }, test: (c) => c.status === "awaiting_approval" },
  tenant: { label: "Awaiting tenant", note: "Waiting on reply", metric: "awaitingTenant", look: { ...AMBER, icon: Clock }, query: { status: "awaiting_tenant" }, test: (c) => c.status === "awaiting_tenant" },
};

/** Below this width the list and the case take turns on screen. Matches the container query in comms-inbox.css. */
const ONE_COLUMN = 860;

export default function CommunicationsInbox() {
  const [, setLocation] = useLocation();
  const params = new URLSearchParams(useSearch());
  const { user } = useAuth();
  const [q, setQ] = useState("");
  const search = useDebouncedValue(q.trim());
  const [narrow, setNarrow] = useState(false);
  const [forms, setForms] = useState<Record<string, PreviewForm>>({});
  const page = useRef<HTMLDivElement>(null);

  // ?view=urgent and ?view=overdue were queues of their own; they are now filters on top of a tab.
  const view = params.get("view") ?? "all";
  const tab: TabId = TABS.find((t) => t.id === view)?.id ?? (view === "unassigned" ? "needs_review" : "all");
  const flagParam = params.get("flag") ?? view;
  const flag = tab !== "closed" && flagParam in FLAGS ? (flagParam as FlagId) : null;
  const caseId = params.get("case");

  const go = (next: { tab?: TabId; flag?: FlagId | null; caseId?: string | null }, replace = false) => {
    const to = { tab, flag, caseId: null, ...next };
    const query = new URLSearchParams();
    if (to.tab !== "all") query.set("view", to.tab);
    if (to.flag) query.set("flag", to.flag);
    if (to.caseId) query.set("case", to.caseId);
    const text = query.toString();
    setLocation(text ? `/communications?${text}` : "/communications", { replace });
  };

  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width <= ONE_COLUMN));
    watcher.observe(page.current!);
    return () => watcher.disconnect();
  }, []);

  const metricsQuery = useQuery<Metrics>({
    queryKey: ["/api/communications/metrics"],
    queryFn: async () => (await apiRequest("GET", "/api/communications/metrics")).json(),
  });
  const categoriesQuery = useQuery<Category[]>({
    queryKey: ["/api/communications/categories", "all"],
    queryFn: async () => (await apiRequest("GET", "/api/communications/categories?all=1")).json(),
  });
  const casesQuery = useInfiniteQuery<Page>({
    queryKey: ["/api/communications/cases", "list", tab, flag, search],
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor ?? null,
    queryFn: async ({ pageParam }) => {
      const query = new URLSearchParams({ view: tab, ...(flag ? FLAGS[flag].query : {}) });
      if (tab === "closed") query.set("includeClosed", "1");
      if (search) query.set("q", search);
      if (pageParam) query.set("cursor", String(pageParam));
      return (await apiRequest("GET", `/api/communications/cases?${query}`)).json();
    },
  });

  const me = { id: user?.id ?? "me", name: [user?.firstName, user?.lastName].filter(Boolean).join(" ") || "You" };
  const categories = useMemo(() => new Map(categoriesQuery.data?.map((c) => [c.id, c])), [categoriesQuery.data]);

  const items = useMemo(() => {
    const passes = (c: InboxCase) => !flag || FLAGS[flag].test(c);
    return (casesQuery.data?.pages ?? [])
      .flatMap((p) => p.items)
      // An older server doesn't narrow by these two itself.
      .filter((c) => passes(c) && (tab !== "my_cases" || isOpenStatus(c.status)))
      .map((c) => ({ ...c, category: categories.get(c.categoryId ?? "") }));
  }, [casesQuery.data, categories, tab, flag]);

  const metrics: Partial<Metrics> | undefined = metricsQuery.data;
  const listed = items.find((c) => c.id === caseId);
  // On a phone a linked case opens even if the current list doesn't include it.
  const reading = narrow && !!caseId;
  const selected = listed ?? (narrow ? null : items[0]) ?? null;

  const lastRead = useRef<string | null>(null);
  useEffect(() => {
    if (reading) {
      lastRead.current = caseId;
      document.querySelector<HTMLElement>(".ib-title")?.focus({ preventScroll: true });
      page.current?.scrollIntoView({ block: "start" });
    } else if (lastRead.current && narrow) {
      const row = document.querySelector<HTMLElement>(`[data-case="${CSS.escape(lastRead.current)}"]`);
      row?.scrollIntoView({ block: "center" });
      row?.focus({ preventScroll: true });
      lastRead.current = null;
    }
  }, [reading, caseId]);

  const preview = (id: string, row: InboxCase | null) => (
    <CasePreview
      key={id}
      id={id}
      row={row}
      form={forms[id]}
      onForm={(form) => setForms((all) => ({ ...all, [id]: form }))}
      onBack={reading ? () => go({}, true) : undefined}
    />
  );

  if (reading) {
    return (
      <div className="pp" ref={page}>
        <div className="pp-content ib-reading" data-testid="communications-inbox">{preview(caseId!, listed ?? null)}</div>
      </div>
    );
  }

  const tiles = (Object.keys(FLAGS) as FlagId[]).map((id): Tile<FlagId> => ({
    value: id, label: FLAGS[id].label, note: FLAGS[id].note, count: metrics?.[FLAGS[id].metric] ?? 0, look: FLAGS[id].look,
  }));
  const tabLabel = TABS.find((t) => t.id === tab)!.label;
  const loading = casesQuery.isLoading;
  const nothingAtAll = !items.length && !flag && !q.trim() && tab === "all";

  return (
    <div className="pp" ref={page}>
      <div className="pp-content">
        <header className="pp-head">
          <div className="cs-head">
            <span className="cs-head-icon"><Inbox aria-hidden /></span>
            <div className="min-w-0">
              <h1 className="pp-title" data-testid="text-page-title">Communications inbox</h1>
              <p className="pp-sub">Operational cases across maintenance, rent, tenancy, and more</p>
            </div>
          </div>
          <HeaderArt />
          <div className="pp-actions ca-actions ib-actions">
            <Link href="/communications/analytics" className="pp-btn"><BarChart3 aria-hidden />Analytics</Link>
            <Link href="/communications/settings" className="pp-btn"><Settings aria-hidden />Workflow settings</Link>
            <Link href="/communications/cases/new" className="pp-btn is-teal" data-testid="link-new-case"><Plus aria-hidden />New case</Link>
          </div>
        </header>

        <section className="pp-band" aria-label="Cases">
          <div className="ib-tiles">
            <span className="ib-label">Needs action</span>
            {metrics
              ? <Tiles label="Needs action" tiles={tiles} value={(flag ?? "") as FlagId} onChange={(id) => go({ flag: id === flag ? null : id, tab: tab === "closed" ? "all" : tab })} testId="flag" />
              : metricsQuery.isError ? <Failed text="Couldn't load the counts." onRetry={() => metricsQuery.refetch()} />
              : <div className="pp-tiles">{[0, 1, 2, 3].map((i) => <div key={i} className="pp-skeleton" style={{ height: 58 }} />)}</div>}
          </div>

          <div className="rent-card ib" data-testid="communications-inbox">
            <div className="rent-tabs ib-tabs" role="tablist" aria-label="Whose cases" data-testid="communications-queues">
              {TABS.map(({ id, label, icon: Icon, metric }) => {
                const count = metric ? metrics?.[metric] : undefined;
                return (
                  <button key={id} type="button" role="tab" className="rent-tab" aria-selected={tab === id} data-state={tab === id ? "active" : "inactive"} onClick={() => go({ tab: id, flag: id === "closed" ? null : flag })} data-testid={`queue-${id}`}>
                    <Icon aria-hidden /><span>{label}</span>{count === undefined ? null : <b>{count.toLocaleString("en-GB")}</b>}
                  </button>
                );
              })}
            </div>

            <section className="ib-list" aria-label="Case list">
              <div className="ib-search">
                <label className={cn("pp-search", q.trim() && "is-set")}>
                  <Search aria-hidden />
                  <input type="search" placeholder="Search reference, subject…" aria-label="Search cases" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} data-testid="input-communications-search" />
                </label>
                <div className="ib-count" aria-live="polite">
                  {loading ? "Loading…" : <span data-testid="text-case-count">{items.length}{casesQuery.hasNextPage ? "+" : ""} {items.length === 1 && !casesQuery.hasNextPage ? "case" : "cases"}</span>}
                  {flag ? (
                    <button type="button" className="ib-chip" style={colours(FLAGS[flag].look)} onClick={() => go({ flag: null })} aria-label={`Clear the ${FLAGS[flag].label} filter`} data-testid="button-clear-flag">
                      {FLAGS[flag].label}<X aria-hidden />
                    </button>
                  ) : null}
                </div>
              </div>

              {loading ? (
                <div className="ib-loading" aria-busy="true">{[0, 1, 2, 3].map((i) => <div key={i} className="pp-skeleton" style={{ height: 68 }} />)}</div>
              ) : casesQuery.isError && !casesQuery.data ? (
                <div className="ib-loading"><Failed text="Couldn't load cases." onRetry={() => casesQuery.refetch()} /></div>
              ) : items.length ? (
                <div className="ib-rows">
                  {items.map((c) => (
                    <CaseRow
                      key={c.id}
                      c={c}
                      userId={me.id}
                      on={selected?.id === c.id}
                      onPick={() => go({ caseId: c.id }, !narrow)}
                      onOpen={() => { if (!narrow) setLocation(`/communications/cases/${c.id}`); }}
                    />
                  ))}
                  {casesQuery.hasNextPage ? (
                    <button type="button" className="pp-btn ib-more" onClick={() => casesQuery.fetchNextPage()} disabled={casesQuery.isFetchingNextPage} data-testid="button-load-more">
                      {casesQuery.isFetchingNextPage ? "Loading…" : "Show more cases"}
                    </button>
                  ) : null}
                </div>
              ) : (
                <div className="ib-empty">
                  <div className="pp-empty-icon"><CircleCheck aria-hidden /></div>
                  <p className="pp-empty-title" data-testid="text-empty-state">
                    {nothingAtAll ? "No cases in this queue" : q.trim() ? "No cases match your search" : flag ? `No ${FLAGS[flag].label.toLowerCase()} cases in ${tabLabel}` : `No cases in ${tabLabel}`}
                  </p>
                  <p className="pp-empty-text">
                    {nothingAtAll ? "Try another filter or create a new case." : q.trim() ? "Check the reference or try other words." : flag ? `Clear the ${FLAGS[flag].label} filter to see the rest.` : "Pick another tab above to see the rest."}
                  </p>
                  {nothingAtAll ? (
                    <ol className="fk-flow" aria-label="How cases arrive">
                      <FlowStep step={1} icon={MessageSquare} title="Something is raised" text="Repair, rent or tenancy" />
                      <FlowStep step={2} icon={Inbox} title="A case opens here" text="With a reference and SLA" />
                      <FlowStep step={3} icon={CircleCheck} title="Work it to closed" text="Assign, reply, close" />
                    </ol>
                  ) : null}
                </div>
              )}
            </section>

            {narrow ? null : (
              <section className="ib-preview" aria-label="Case preview">
                {selected ? preview(selected.id, selected) : (
                  <div className="ca-nothing">
                    <div className="pp-empty-icon"><MessageSquare aria-hidden /></div>
                    <p className="rent-heading">Select a case to preview</p>
                    <p className="rent-help">Choose a case on the left to see it here.</p>
                  </div>
                )}
              </section>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function CaseRow({ c, userId, on, onPick, onOpen }: { c: InboxCase; userId: string; on: boolean; onPick: () => void; onOpen: () => void }) {
  const Icon = categoryIcon(c.category?.key);
  // Only what makes this case stand out: the full set of labels is in the case panel.
  const open = isOpenStatus(c.status);
  const marks = [
    open && c.isOverdue ? { label: "Overdue", icon: AlarmClock, fg: RED.fg } : null,
    open && (c.priority === "urgent" || c.priority === "high") ? priorityLook(c.priority) : null,
    c.status !== "new" ? statusLook(c.status) : null,
  ].filter((m): m is NonNullable<typeof m> => !!m);
  return (
    <button type="button" className="ib-row" title={c.reference} aria-current={on || undefined} data-case={c.id} onClick={onPick} onDoubleClick={onOpen} data-testid={`case-row-${c.id}`}>
      <span className="ib-row-top">
        {c.unreadForStaff ? <span className="ib-unread" title="Unread"><span className="sr-only">Unread. </span></span> : null}
        <span className={cn("ib-row-title", c.unreadForStaff && "is-unread")}>{c.subject}</span>
        <span className="ib-when">{whenLabel(c.updatedAt)}</span>
      </span>
      <span className="ib-row-facts">
        <Icon aria-hidden />
        {c.propertyName || "No property"} · <span className={cn(!c.ownerUserId && "is-unassigned")}>{c.ownerUserId === userId ? "You" : c.ownerDisplayName || (c.ownerUserId ? "Assigned" : "Unassigned")}</span>
      </span>
      {marks.length ? <span className="ib-row-marks">{marks.map((m) => <span key={m.label} style={{ color: m.fg }}><m.icon aria-hidden />{m.label}</span>)}</span> : null}
    </button>
  );
}

function Failed({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <div className="cs-failed" role="alert">
      <AlertTriangle aria-hidden /><span>{text}</span>
      <button type="button" className="pp-btn" onClick={onRetry}><RefreshCw aria-hidden />Try again</button>
    </div>
  );
}
