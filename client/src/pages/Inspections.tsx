import { HeaderArt } from "@/components/HeaderArt";
import { TenantPropertyArt } from "@/components/tenant/tenantUi";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Link, useLocation, useSearch } from "wouter";
import {
  AlertTriangle,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Building2,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  ChevronRight,
  CircleCheck,
  ClipboardCheck,
  Clock,
  Copy,
  DoorClosed,
  DoorOpen,
  FileText,
  FilterX,
  Home,
  Hourglass,
  List,
  LoaderCircle,
  MapPin,
  Play,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Square,
  SquareCheck,
  User,
  type LucideIcon,
} from "lucide-react";
import { formatInspectionStatus, formatInspectionType } from "@shared/inspectionLabels";
import { formatSignerDisplayName } from "@shared/signature";
import { LIST_PAGE_SIZE, ListPagination } from "@/components/ListPagination";
import { LocaleDateInput } from "@/components/LocaleDateInput";
import { EmptyState, FilterSelect, Tag, Tiles, plural, type Look, type Tile } from "@/components/portal/PortalPage";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Progress } from "@/components/ui/progress";
import { AiAnalysisProblem } from "@/components/TryAgain";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useLocale } from "@/contexts/LocaleContext";
import { useAuth } from "@/hooks/useAuth";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { navigateWithContext } from "@/navigation";

type Group = "all" | "scheduled" | "in_progress" | "awaiting" | "done";
type InspectionPage = {
  items: any[];
  total: number;
  page: number;
  pageSize: number;
  /** Missing when the server is older than this page. */
  counts?: Record<Group, number>;
};

const NAVY = { bg: "#DCE5F0", fg: "#013765", ac: "#5F82B3" };
const GREEN = { bg: "#E6F6EC", fg: "#1F6B3A", ac: "#3FA968" };
const AMBER = { bg: "#FFEBC7", fg: "#8F5200", ac: "#F5B13D" };
const RED = { bg: "#FCDDDF", fg: "#B91C22", ac: "#EC6A6F" };
const TEAL = { bg: "#CFF4F1", fg: "#027A74", ac: "#2FCBC3" };
const GREY = { bg: "#EEF2F6", fg: "#2E4566", ac: "#A9B8C9" };

const STATUS: Record<string, Look> = {
  scheduled: { ...GREY, icon: CalendarClock },
  in_progress: { ...NAVY, icon: LoaderCircle },
  completed: { ...GREEN, icon: CircleCheck },
  reviewed: { ...GREEN, icon: CircleCheck },
};
const TENANT: Record<string, Look & { label: string }> = {
  pending: { ...AMBER, icon: Clock, label: "Tenant review pending" },
  signed: { ...GREEN, icon: CircleCheck, label: "Tenant signed" },
  approved: { ...GREEN, icon: CircleCheck, label: "Tenant approved" },
  disputed: { ...RED, icon: AlertTriangle, label: "Tenant disputed" },
};
const TILES: Record<Group, { label: string; title: string; note: string; look: Look }> = {
  all: { label: "All", title: "All inspections", note: "", look: { ...TEAL, icon: List } },
  scheduled: { label: "Scheduled", title: "Scheduled", note: "Not started yet", look: { ...GREY, icon: CalendarClock } },
  in_progress: { label: "In progress", title: "In progress", note: "Not finished yet", look: STATUS.in_progress },
  awaiting: { label: "Awaiting tenant", title: "Awaiting tenant", note: "To review", look: TENANT.pending },
  done: { label: "Completed", title: "Completed", note: "Finished", look: STATUS.completed },
};
const TYPE_ICON: Record<string, LucideIcon> = { check_in: DoorOpen, check_out: DoorClosed, routine: CalendarRange };

const isBlock = (inspection: any) => !!inspection.blockId && !inspection.propertyId;
const placeName = (inspection: any): string => inspection.property?.name || inspection.block?.name || "Unknown property";
const placeAddress = (inspection: any): string => inspection.property?.address || inspection.block?.address || "No address";
const typeName = (inspection: any): string => inspection.templateName || formatInspectionType(inspection.type);
const typeIcon = (inspection: any) => TYPE_ICON[inspection.type] ?? (isBlock(inspection) ? Building2 : ClipboardCheck);
const isDone = (inspection: any) => inspection.status === "completed" || inspection.status === "reviewed";
const canCapture = (inspection: any) => !!inspection.templateSnapshotJson && !isDone(inspection);
const captureLabel = (inspection: any) => (inspection.status === "in_progress" ? "Continue" : "Start");

function DueTag({ inspection }: { inspection: any }) {
  if (inspection.overdue) return <Tag look={{ ...RED, icon: AlertTriangle }}>Overdue</Tag>;
  if (inspection.dueSoon) return <Tag look={{ ...AMBER, icon: Hourglass }}>Due soon</Tag>;
  return null;
}

function useInspectionPage(params: Record<string, string | number | undefined>, enabled = true) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined) query.set(key, String(value));
  return useQuery<InspectionPage>({
    queryKey: ["/api/inspections/my", "page", query.toString()],
    enabled,
    staleTime: 0,
    placeholderData: (previous) => previous,
    queryFn: async () => {
      const res = await fetch(`/api/inspections/my?${query}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load inspections");
      return res.json();
    },
  });
}

/** Opens an inspection's pages, remembering where to go back to. */
function useOpenInspection() {
  const [location, navigate] = useLocation();
  return (inspection: any, screen: "" | "/capture" | "/report" = "") =>
    navigateWithContext(navigate, {
      href: `/inspections/${inspection.id}${screen || (isDone(inspection) ? "/report" : "/capture")}`,
      fromPath: location,
      fromLabel: "Inspections",
    });
}

// Component to display AI Analysis progress for an inspection
function InspectionAIAnalysisProgress({ inspectionId }: { inspectionId: string }) {
  const { data: aiAnalysisStatus } = useQuery<{
    status: "idle" | "processing" | "completed" | "failed";
    progress: number;
    totalFields: number;
    error: string | null;
  }>({
    queryKey: [`/api/ai/analyze-inspection/${inspectionId}/status`],
    enabled: !!inspectionId,
    refetchInterval: (query) => {
      // Poll every 3 seconds while processing
      const status = query.state.data?.status;
      return status === "processing" ? 3000 : false;
    },
  });

  if (!aiAnalysisStatus || aiAnalysisStatus.status === "idle" || aiAnalysisStatus.status === "completed") {
    return null;
  }

  if (aiAnalysisStatus.status === "failed") {
    return <AiAnalysisProblem inspectionId={inspectionId} compact />;
  }

  if (aiAnalysisStatus.status === "processing") {
    const progressPercent = aiAnalysisStatus.totalFields > 0
      ? (aiAnalysisStatus.progress / aiAnalysisStatus.totalFields) * 100
      : 0;

    return (
      <div className="rounded-md border border-primary/20 bg-primary/5 p-2 space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted-foreground flex items-center gap-1.5">
            <Sparkles className="w-3 h-3 text-primary" />
            <span>AI Analysing</span>
          </span>
          <span className="font-medium text-primary">
            {aiAnalysisStatus.progress} / {aiAnalysisStatus.totalFields}
          </span>
        </div>
        <Progress 
          value={progressPercent} 
          className="h-1.5"
        />
      </div>
    );
  }

  return null;
}

/** The page is phone-sized when its own area is, whatever the side menu takes. */
function useNarrow() {
  const ref = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width <= 620));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return { ref, narrow };
}

/** Owners and compliance see every inspection. Everyone else sees their own work, set out as a to-do list. */
export default function Inspections() {
  const { toast } = useToast();
  const { user } = useAuth();
  const { tenanciesEnabled } = useCompanyModules();
  const [, navigate] = useLocation();
  const urlParams = new URLSearchParams(useSearch());
  const urlPropertyId = urlParams.get("propertyId");
  const urlBlockId = urlParams.get("blockId");
  const urlOverdue = urlParams.get("overdue") === "true";
  const urlDueSoon = urlParams.get("dueSoon") === "true";
  const urlUnassigned = urlParams.get("unassigned") === "true";
  const urlType = urlParams.get("type");
  const shouldCreate = urlParams.get("create") === "true";
  const canCreate = user?.role === "owner";
  const isOperator = user?.role === "owner" || user?.role === "compliance";

  const [group, setGroup] = useState<Group>("all");
  const [blockId, setBlockId] = useState(urlBlockId || "all");
  const [propertyId, setPropertyId] = useState(urlPropertyId || "all");
  const [status, setStatus] = useState("all");
  const [tenantId, setTenantId] = useState("all");
  const [overdue, setOverdue] = useState(urlOverdue);
  const [dueSoon, setDueSoon] = useState(urlDueSoon);
  const [unassigned, setUnassigned] = useState(urlUnassigned);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [toCopy, setToCopy] = useState<any>(null);
  const listRef = useRef<HTMLElement>(null);
  const { ref: pageRef, narrow } = useNarrow();

  useEffect(() => setOverdue(urlOverdue), [urlOverdue]);
  useEffect(() => setDueSoon(urlDueSoon), [urlDueSoon]);
  useEffect(() => setUnassigned(urlUnassigned), [urlUnassigned]);
  useEffect(() => setPage(1), [group, blockId, propertyId, status, tenantId, overdue, dueSoon, unassigned]);

  const newParams = new URLSearchParams();
  if (urlPropertyId) newParams.set("propertyId", urlPropertyId);
  else if (urlBlockId) newParams.set("blockId", urlBlockId);
  const newUrl = `/inspections/new${newParams.size ? `?${newParams}` : ""}`;
  // Links such as "Schedule inspection" on a property go straight to the form.
  useEffect(() => {
    if (!canCreate || !shouldCreate || !(urlPropertyId || urlBlockId)) return;
    navigate(urlType ? `${newUrl}&type=${encodeURIComponent(urlType)}` : newUrl, { replace: true });
  }, [canCreate, shouldCreate, urlPropertyId, urlBlockId, urlType, newUrl, navigate]);

  const chosen = (value: string) => (value === "all" ? undefined : value);
  const { data: list, isLoading, isError, isFetching, refetch } = useInspectionPage({
    page,
    pageSize: LIST_PAGE_SIZE,
    group: chosen(group),
    blockId: chosen(blockId),
    propertyId: chosen(propertyId),
    status: chosen(status),
    tenantId: chosen(tenantId),
    overdue: overdue ? "true" : undefined,
    dueSoon: dueSoon ? "true" : undefined,
    unassigned: unassigned ? "true" : undefined,
  });

  const { data: properties = [] } = useQuery<any[]>({ queryKey: ["/api/properties"] });
  const { data: blocks = [] } = useQuery<any[]>({
    queryKey: ["/api/blocks", "summary"],
    queryFn: async () => {
      const res = await fetch("/api/blocks?summary=1", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load blocks");
      return res.json();
    },
  });
  const { data: tenants = [] } = useQuery<{ id: string; name: string }[]>({ queryKey: ["/api/tenants/active"] });
  const { data: credits } = useQuery<{ totalAvailable: number }>({
    queryKey: ["/api/billing/inspection-balance"],
    enabled: canCreate,
  });
  const noCredits = credits !== undefined && credits.totalAvailable < 1;
  const noCreditsText = "No credits available. Top up or subscribe from Pricing to continue.";

  const options = useMemo(() => {
    const sorted = (rows: any[]) =>
      rows
        .map((row) => ({ id: row.id as string, name: String(row.name || row.address || "Unnamed") }))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }))
        .map(({ id, name }) => <option key={id} value={id}>{name}</option>);
    return {
      blocks: sorted(blocks),
      properties: sorted(blockId === "all" ? properties : properties.filter((p) => p.blockId === blockId)),
      tenants: sorted(tenants),
    };
  }, [blocks, properties, tenants, blockId]);

  const chooseBlock = (id: string) => {
    setBlockId(id);
    if (id !== "all" && properties.find((p) => p.id === propertyId)?.blockId !== id) setPropertyId("all");
  };
  const showGroup = (next: Group) => {
    setGroup(next);
    listRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const clearFilters = () => {
    for (const set of [setBlockId, setPropertyId, setStatus, setTenantId]) set("all");
    for (const set of [setOverdue, setDueSoon, setUnassigned]) set(false);
  };

  const activeFilters =
    [blockId, propertyId, status, tenantId].filter((f) => f !== "all").length + [overdue, dueSoon, unassigned].filter(Boolean).length;
  const items = list?.items ?? [];
  const total = list?.total ?? 0;
  const tiles: Tile<Group>[] = (Object.keys(TILES) as Group[])
    .filter((value) => value !== "awaiting" || tenanciesEnabled)
    .map((value) => ({
      value,
      label: TILES[value].label,
      note: value === "all" ? `${(list?.counts?.in_progress ?? 0).toLocaleString("en-GB")} in progress` : TILES[value].note,
      count: list?.counts?.[value] ?? 0,
      look: TILES[value].look,
    }));
  const checks = [
    { label: "Overdue", on: overdue, set: setOverdue, testId: "filter-overdue" },
    { label: "Due soon", on: dueSoon, set: setDueSoon, testId: "filter-due-soon" },
    ...(isOperator ? [{ label: "Unassigned", on: unassigned, set: setUnassigned, testId: "filter-unassigned" }] : []),
  ];

  return (
    <div className="pp" ref={pageRef}>
      <div className="pp-content">
        <header className="pp-head">
          <div className="cs-head">
            <span className="cs-head-icon"><ClipboardCheck aria-hidden /></span>
            <div className="min-w-0">
              <h1 className="pp-title" data-testid="text-page-title">Inspections</h1>
              <p className="pp-sub">{isOperator ? "Manage and conduct property inspections" : "Work on inspections assigned to you"}</p>
            </div>
          </div>
          {isOperator ? <HeaderArt /> : user ? <TenantPropertyArt className="ins-art" /> : null}
          <div className="pp-actions">
            <button type="button" className="pp-btn pp-filter-toggle" aria-expanded={filtersOpen} aria-controls="inspection-filters" onClick={() => setFiltersOpen((open) => !open)}>
              <SlidersHorizontal aria-hidden /> Filters
              {activeFilters ? <span className="pp-filter-count">{activeFilters}</span> : null}
            </button>
            {canCreate ? (
              <Link
                href={newUrl}
                className="pp-btn is-primary"
                aria-disabled={noCredits}
                title={noCredits ? noCreditsText : undefined}
                onClick={(e: MouseEvent) => {
                  if (!noCredits) return;
                  e.preventDefault();
                  toast({ title: "No credits available", description: noCreditsText, variant: "destructive" });
                }}
                data-testid="button-create-inspection"
              >
                <Plus aria-hidden /> {narrow ? "New" : "New inspection"}
              </Link>
            ) : null}
          </div>
        </header>

        {user && !isOperator ? <TodayBanner name={formatSignerDisplayName(user)} tenancies={tenanciesEnabled} onShow={showGroup} /> : null}

        <div id="inspection-filters" className={cn("pp-filters", filtersOpen && "is-open")} role="group" aria-label="Filter inspections">
          <FilterSelect label="Block" icon={Building2} value={blockId} allLabel="All blocks" onChange={chooseBlock} testId="filter-block">{options.blocks}</FilterSelect>
          <FilterSelect label="Property" icon={Home} value={propertyId} allLabel="All properties" onChange={setPropertyId} testId="filter-property">{options.properties}</FilterSelect>
          <FilterSelect label="Status" icon={LoaderCircle} value={status} allLabel="All statuses" onChange={setStatus} testId="filter-status">
            {Object.keys(STATUS).map((value) => <option key={value} value={value}>{formatInspectionStatus(value)}</option>)}
          </FilterSelect>
          <FilterSelect label="Tenant" icon={User} value={tenantId} allLabel="All tenants" onChange={setTenantId} testId="filter-tenant">{options.tenants}</FilterSelect>
          {checks.map(({ label, on, set, testId }) => (
            <button key={testId} type="button" className="pp-check" aria-pressed={on} onClick={() => set(!on)} data-testid={testId}>
              {on ? <SquareCheck aria-hidden /> : <Square aria-hidden />} {label}
            </button>
          ))}
          {activeFilters ? <button type="button" className="pp-clear" onClick={clearFilters} data-testid="button-clear-filters">Clear filters</button> : null}
        </div>

        {user && !isOperator ? <ContinueBand onShowAll={() => showGroup("in_progress")} /> : null}

        <section ref={listRef} className="pp-band ins-list" aria-labelledby="inspections-band" aria-busy={isFetching}>
          <div className="pp-band-head">
            <div className="pp-band-icon ins-violet"><ClipboardCheck aria-hidden /></div>
            <div>
              <h2 id="inspections-band" className="pp-band-title">{isOperator ? "All inspections" : "Your inspections"}</h2>
              <p className="pp-band-sub">{isOperator ? "Every inspection across your properties and blocks" : "Every inspection assigned to you"}</p>
            </div>
          </div>
          <Tiles label="Show inspections" tiles={tiles} value={group} onChange={setGroup} testId="tile-inspections" />

          {isError && !list ? (
            <EmptyState alert icon={AlertTriangle} title="We couldn't load your inspections" text="Check your connection and try again.">
              <button type="button" className="pp-btn is-teal" onClick={() => void refetch()}>Try again</button>
            </EmptyState>
          ) : !isLoading && items.length === 0 ? (
            activeFilters ? (
              <EmptyState icon={FilterX} title="No inspections match these filters" text="Clear a filter to see more inspections.">
                <button type="button" className="pp-btn is-teal" onClick={clearFilters}><FilterX aria-hidden /> Clear filters</button>
              </EmptyState>
            ) : group !== "all" ? (
              <EmptyState icon={TILES[group].look.icon} title={`No ${TILES[group].title.toLowerCase()} inspections`} text="Pick another category above to see the rest." />
            ) : (
              <EmptyState
                icon={ClipboardCheck}
                title={isOperator ? "No inspections yet" : "No inspections assigned"}
                text={canCreate ? "Create your first inspection to get started." : isOperator ? "Inspections will appear here once they are created." : "Inspections assigned to you will appear here."}
              />
            )
          ) : (
            <div className="pp-group ins-card">
              <div className="pp-group-head">
                <div className="pp-group-icon ins-violet"><List aria-hidden /></div>
                <div>
                  <h3 className="pp-group-name">{TILES[group].title}</h3>
                  <p className="pp-group-address"><ArrowDownWideNarrow aria-hidden /> Newest first</p>
                </div>
                <span className="pp-pill ins-violet">{plural(total, "inspection")}</span>
              </div>
              {isLoading ? (
                <div role="status" aria-label="Loading inspections">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="pp-skeleton ins-skeleton" />)}</div>
              ) : (
                <InspectionTable
                  items={items}
                  grouped={narrow}
                  complete={total <= items.length}
                  tenancies={tenanciesEnabled}
                  onCopy={canCreate ? setToCopy : undefined}
                />
              )}
              <div className="pp-foot">
                <ListPagination page={page} pageSize={LIST_PAGE_SIZE} total={total} isFetching={isFetching} onPageChange={setPage} noun="inspections" />
              </div>
            </div>
          )}
        </section>
      </div>
      {toCopy ? <CopyInspectionDialog inspection={toCopy} onClose={() => setToCopy(null)} /> : null}
    </div>
  );
}

const useInProgress = () => useInspectionPage({ page: 1, pageSize: 5, group: "in_progress", sort: "next" });

function TodayBanner({ name, tenancies, onShow }: { name: string; tenancies: boolean; onShow: (group: Group) => void }) {
  const locale = useLocale();
  const open = useOpenInspection();
  const { data: started } = useInProgress();
  const { data: upcoming } = useInspectionPage({ page: 1, pageSize: 1, group: "scheduled", sort: "next" }, started?.total === 0);
  const next = started?.items[0] ?? (started?.total === 0 ? upcoming?.items[0] : undefined);
  const settled = !!started && (started.total > 0 || !!upcoming);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const chips: Array<[Group, string]> = [
    ["scheduled", "scheduled"],
    ["in_progress", "in progress"],
    ...(tenancies ? [["awaiting", "awaiting tenant"] as [Group, string]] : []),
    ["done", "completed"],
  ];
  return (
    <section className="ins-hero" aria-labelledby="inspections-greeting">
      <div className="ins-hero-text">
        <p id="inspections-greeting" className="ins-hero-title">{name ? `${greeting}, ${name}` : greeting}</p>
        <div className="ins-chips" role="group" aria-label="Your inspections at a glance">
          {chips.map(([group, label]) => (
            <button key={group} type="button" className="ins-chip" onClick={() => onShow(group)} data-testid={`chip-inspections-${group}`}>
              <span className="ins-dot" style={{ background: TILES[group].look.ac }} />
              <b>{started?.counts?.[group] ?? 0}</b> {label}
            </button>
          ))}
        </div>
      </div>
      <div className="ins-next">
        {next ? (
          <>
            <p className="ins-next-line">
              <span className={cn("ins-next-tag", next.overdue ? "is-overdue" : next.dueSoon && "is-soon")}>
                {next.overdue ? "Overdue" : next.dueSoon ? "Due soon" : "Next"}
              </span>
              <b>{placeName(next)}</b> · {typeName(next)}
              {next.scheduledDate ? <> · <span className="whitespace-nowrap">{locale.formatDate(new Date(next.scheduledDate), "d MMM yyyy")}</span></> : null}
            </p>
            <button type="button" className="pp-btn is-teal ins-go" onClick={() => open(next, canCapture(next) ? "/capture" : "")} data-testid="button-next-inspection">
              <Play aria-hidden /> <span>{canCapture(next) ? captureLabel(next) : "Open"} {placeName(next)}</span>
            </button>
          </>
        ) : settled ? (
          <p className="ins-next-line"><CircleCheck aria-hidden /> Nothing to do right now</p>
        ) : null}
      </div>
    </section>
  );
}

function ContinueBand({ onShowAll }: { onShowAll: () => void }) {
  const locale = useLocale();
  const open = useOpenInspection();
  const { data } = useInProgress();
  if (!data?.items.length) return null;
  return (
    <section className="pp-band" aria-labelledby="continue-band" data-testid="section-continue-inspections">
      <div className="pp-band-head">
        <div className="pp-band-icon ins-navy"><Play aria-hidden /></div>
        <div>
          <h2 id="continue-band" className="pp-band-title">Continue where you left off</h2>
          <p className="pp-band-sub">Inspections you've started but not finished</p>
        </div>
        <span className="ins-sort"><ArrowUpNarrowWide aria-hidden /> Overdue first</span>
      </div>
      {data.items.map((inspection, index) => {
        const Icon = typeIcon(inspection);
        const pending = inspection.type === "check_in" && inspection.tenantApprovalStatus === "pending";
        return (
          <div
            key={inspection.id}
            className="ins-item"
            style={{ borderLeftColor: (inspection.overdue ? RED : inspection.dueSoon || pending ? AMBER : NAVY).ac }}
            data-testid={`item-continue-${inspection.id}`}
          >
            <div className="ins-type ins-navy"><Icon aria-hidden /></div>
            <div className="ins-item-body">
              <p className="ins-name">
                <span className="ins-rank">{index + 1}</span>
                <button type="button" className="ins-open" onClick={() => open(inspection)}>{placeName(inspection)}<ChevronRight aria-hidden /></button>
                <DueTag inspection={inspection} />
              </p>
              <p className="ins-muted">
                {typeName(inspection)}
                {inspection.scheduledDate ? ` · ${locale.formatDate(new Date(inspection.scheduledDate), "d MMM yyyy")}` : ""}
              </p>
              <p className="ins-muted ins-where"><MapPin aria-hidden />{placeAddress(inspection)}</p>
            </div>
            <div className="ins-item-side">
              {pending ? <Tag look={TENANT.pending}>{TENANT.pending.label}</Tag> : <Tag look={STATUS.in_progress}>In progress</Tag>}
              <div className="ins-item-actions">
                {canCapture(inspection) ? (
                  <button type="button" className={cn("pp-btn", index === 0 ? "is-teal" : "is-soft")} aria-label={`Continue ${placeName(inspection)}, ${typeName(inspection)}`} onClick={() => open(inspection, "/capture")}>
                    <Play aria-hidden /> Continue
                  </button>
                ) : null}
                <button type="button" className="pp-btn" aria-label={`View report for ${placeName(inspection)}, ${typeName(inspection)}`} onClick={() => open(inspection, "/report")}>
                  <FileText aria-hidden /> View report
                </button>
              </div>
            </div>
          </div>
        );
      })}
      {data.total > data.items.length ? (
        <button type="button" className="pp-btn ins-more" onClick={onShowAll}>Show all {plural(data.total, "inspection")} in progress</button>
      ) : null}
    </section>
  );
}

function InspectionTable({ items, grouped, complete, tenancies, onCopy }: {
  items: any[];
  /** Phones show the property once, above its inspections. */
  grouped: boolean;
  /** Everything is on this page, so a property's own count is its real count. */
  complete: boolean;
  tenancies: boolean;
  onCopy?: (inspection: any) => void;
}) {
  const row = (inspection: any) => (
    <InspectionRow key={inspection.id} inspection={inspection} grouped={grouped} tenancies={tenancies} onCopy={onCopy} />
  );
  if (!grouped) {
    return (
      <div className="ins-table-area">
        <div className={cn("ins-table", onCopy && "has-copy")}>
          <div className="ins-row ins-row-head" aria-hidden>
            <span>Property</span><span className="ins-cell-type">Inspection</span><span className="ins-cell-who">Inspector</span><span>Status</span><span /><span />
          </div>
          {items.map(row)}
        </div>
      </div>
    );
  }
  const places = new Map<string, any[]>();
  for (const inspection of items) {
    const key = inspection.propertyId ?? inspection.blockId ?? "";
    places.set(key, [...(places.get(key) ?? []), inspection]);
  }
  return (
    <div className="ins-table-area">
      {[...places].map(([key, rows]) => (
        <section key={key} className="pp-group" aria-label={placeName(rows[0])}>
          <div className="pp-group-head">
            <div className="pp-group-icon">{isBlock(rows[0]) ? <Building2 aria-hidden /> : <Home aria-hidden />}</div>
            <div>
              <h3 className="pp-group-name">{placeName(rows[0])}</h3>
              <p className="pp-group-address" title={placeAddress(rows[0])}>{placeAddress(rows[0])}</p>
            </div>
            {complete ? <span className="pp-pill">{plural(rows.length, "inspection")}</span> : null}
          </div>
          {rows.map(row)}
        </section>
      ))}
    </div>
  );
}

function InspectionRow({ inspection, grouped, tenancies, onCopy }: {
  inspection: any;
  grouped: boolean;
  tenancies: boolean;
  onCopy?: (inspection: any) => void;
}) {
  const locale = useLocale();
  const open = useOpenInspection();
  const Icon = typeIcon(inspection);
  const name = placeName(inspection);
  const type = typeName(inspection);
  const date = inspection.scheduledDate ? locale.formatDate(new Date(inspection.scheduledDate), "d MMM yyyy") : "Not scheduled";
  const who = formatSignerDisplayName(inspection.clerk) || "Unassigned";
  const tenant = tenancies && inspection.type === "check_in" ? TENANT[inspection.tenantApprovalStatus] : undefined;
  const label = `${name}, ${type}, ${date}`;
  return (
    <div className="ins-entry" data-testid={`card-inspection-${inspection.id}`}>
      <div
        className="ins-row"
        onClick={(e) => {
          if (!(e.target as HTMLElement).closest("button")) open(inspection);
        }}
      >
        <div className="ins-cell-place">
          <div className="ins-type ins-violet"><Icon aria-hidden /></div>
          <div className="min-w-0">
            <button type="button" className="ins-name ins-link" aria-label={`View details: ${label}`} onClick={() => open(inspection)} data-testid={`button-view-details-${inspection.id}`}>
              {grouped ? type : name}
            </button>
            <p className="ins-muted ins-clip">{grouped ? <><CalendarDays aria-hidden />{date}</> : placeAddress(inspection)}</p>
          </div>
        </div>
        <div className="ins-cell-type">
          <p className="ins-name">{type}</p>
          <p className="ins-muted ins-clip"><CalendarDays aria-hidden />{date}</p>
        </div>
        <span className="ins-cell-who" title={who}>{who}</span>
        <div className="ins-cell-status">
          <Tag look={STATUS[inspection.status] ?? STATUS.scheduled}>{formatInspectionStatus(inspection.status)}</Tag>
          <DueTag inspection={inspection} />
          {tenant ? <span className="ins-tenant" style={{ color: tenant.fg }}><tenant.icon aria-hidden />{tenant.label}</span> : null}
        </div>
        <div className="ins-cell-actions">
          {canCapture(inspection) ? (
            <button type="button" className="pp-btn is-soft" aria-label={`${captureLabel(inspection)}: ${label}`} onClick={() => open(inspection, "/capture")} data-testid={`button-start-capture-${inspection.id}`}>
              <Play aria-hidden /> {captureLabel(inspection)}
            </button>
          ) : null}
          <button type="button" className="pp-btn" aria-label={`View report: ${label}`} onClick={() => open(inspection, "/report")} data-testid={`button-view-report-${inspection.id}`}>
            <FileText aria-hidden /> View report
          </button>
          {onCopy ? (
            <button type="button" className="pp-btn is-icon" title="Copy inspection" aria-label={`Copy inspection: ${label}`} onClick={() => onCopy(inspection)} data-testid={`button-copy-inspection-${inspection.id}`}>
              <Copy aria-hidden />
            </button>
          ) : null}
        </div>
        <ChevronRight className="ins-chevron" aria-hidden />
        <p className="ins-meta">{grouped ? who : `${type} · ${date} · ${who}`}</p>
      </div>
      <div className="ins-extra">
        {inspection.type === "check_in" && inspection.tenantComments ? (
          <p className="ins-comment"><b>Tenant comments:</b> {inspection.tenantComments}</p>
        ) : null}
        <InspectionAIAnalysisProgress inspectionId={inspection.id} />
      </div>
    </div>
  );
}

const copyInspectionSchema = z.object({
  type: z.enum(["check_in", "check_out"]),
  scheduledDate: z.string().min(1, "Scheduled date is required"),
  copyImages: z.boolean().default(true),
  copyText: z.boolean().default(true),
});

type CopyInspectionData = z.infer<typeof copyInspectionSchema>;

function CopyInspectionDialog({ inspection, onClose }: { inspection: any; onClose: () => void }) {
  const { toast } = useToast();
  const copyForm = useForm<CopyInspectionData>({
    resolver: zodResolver(copyInspectionSchema),
    defaultValues: {
      // The opposite of the one being copied.
      type: inspection.type === "check_in" ? "check_out" : "check_in",
      scheduledDate: new Date().toISOString().split("T")[0],
      copyImages: true,
      copyText: true,
    },
  });

  const copyInspection = useMutation({
    mutationFn: (data: CopyInspectionData) => apiRequest("POST", `/api/inspections/${inspection.id}/copy`, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/inspections/my"] });
      toast({ title: "Success", description: "Inspection copied successfully" });
      onClose();
    },
    onError: (error: Error) => toast({ title: "Error", description: error.message || "Failed to copy inspection", variant: "destructive" }),
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Copy Inspection</DialogTitle>
          <DialogDescription>
            Create a new inspection based on {inspection.property?.name || inspection.block?.name || "this inspection"}
          </DialogDescription>
        </DialogHeader>
        <Form {...copyForm}>
          <form onSubmit={copyForm.handleSubmit((data) => copyInspection.mutate(data))} className="space-y-4">
            <FormField
              control={copyForm.control}
              name="type"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>New Inspection Type</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl>
                      <SelectTrigger data-testid="select-copy-type">
                        <SelectValue placeholder="Select type" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="check_in">Check-In</SelectItem>
                      <SelectItem value="check_out">Check-Out</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={copyForm.control}
              name="scheduledDate"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Scheduled Date</FormLabel>
                  <FormControl>
                    <LocaleDateInput
                      value={field.value}
                      onChange={(ymd) => field.onChange(ymd ?? "")}
                      onBlur={field.onBlur}
                      name={field.name}
                      ref={field.ref}
                      data-testid="input-copy-scheduled-date"
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="space-y-3">
              <FormLabel>Copy Options</FormLabel>
              <FormField
                control={copyForm.control}
                name="copyImages"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-3 space-y-0">
                    <FormControl>
                      <Checkbox
                        checked={field.value}
                        onCheckedChange={field.onChange}
                        data-testid="checkbox-copy-images"
                      />
                    </FormControl>
                    <FormLabel className="font-normal cursor-pointer">
                      Copy images from original inspection
                    </FormLabel>
                  </FormItem>
                )}
              />
              <FormField
                control={copyForm.control}
                name="copyText"
                render={({ field }) => (
                  <FormItem className="flex items-center gap-3 space-y-0">
                    <FormControl>
                      <Checkbox
                        checked={field.value}
                        onCheckedChange={field.onChange}
                        data-testid="checkbox-copy-text"
                      />
                    </FormControl>
                    <FormLabel className="font-normal cursor-pointer">
                      Copy notes and conditions from original inspection
                    </FormLabel>
                  </FormItem>
                )}
              />
            </div>

            <div className="flex gap-2 justify-end pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                data-testid="button-copy-cancel"
              >
                Cancel
              </Button>
              <Button 
                type="submit" 
                disabled={copyInspection.isPending}
                data-testid="button-copy-submit"
              >
                {copyInspection.isPending ? "Copying..." : "Copy Inspection"}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
