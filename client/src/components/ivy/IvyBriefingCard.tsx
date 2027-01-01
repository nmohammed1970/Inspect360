import type { ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  Activity,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Download,
  FileText,
  RefreshCw,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/StatusBadge";
import { ContextualLink } from "@/navigation";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import type { SemanticTone } from "@shared/statusPriorityStyles";
import { IvyCharacter, type IvyCharacterState } from "./IvyCharacter";

type Place = { propertyId: string | null; blockId?: string | null };
type InspectionRow = Place & { id: string; type: string; scheduledDate?: string | null; daysOverdue?: number };
type DocumentRow = Place & { id: string; documentType: string; expiryDate?: string | null; daysOverdue?: number };
type JobRow = Place & { id: string; title: string; priority: string; daysOverdue?: number; createdAt?: string };

/** The dashboard's own live figures, so this card can never disagree with the lists below it. */
type LiveStats = {
  alerts: {
    overdueInspections: number;
    overdueInspectionsList: InspectionRow[];
    overdueCompliance: number;
    overdueComplianceList: DocumentRow[];
    urgentMaintenance: number;
    urgentMaintenanceList: JobRow[];
  };
  upcoming?: { nextInspections?: InspectionRow[]; nextExpiries?: DocumentRow[] };
  kpis: { pendingIvyDecisions?: number | null };
};

type Decision = { id: string; title?: string | null };
type Briefing = { id?: string; generatedAt?: string; timezone?: string | null };
type IvyStatus = { enabled: boolean; policy?: { pauseAutomation?: boolean | null } | null };

type Item = {
  key: string;
  icon: LucideIcon;
  title: string;
  where: string;
  href: string;
  label: string;
  tone: SemanticTone;
};

const ROWS = 6;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const sentence = (text: string) => {
  const clean = text.replace(/_/g, " ");
  return clean.charAt(0).toUpperCase() + clean.slice(1);
};
const shortDate = (iso?: string | null) => {
  const date = iso ? new Date(iso) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })
    : "";
};

/** One from each list in turn, so a long list of expired documents can't hide an overdue inspection. */
function takeTurns(lists: Item[][], limit: number): Item[] {
  const picked = lists.map(() => 0);
  let total = 0;
  for (let round = 0; total < limit && lists.some((l) => l.length > round); round++) {
    lists.forEach((list, i) => {
      if (total < limit && list.length > round) {
        picked[i]++;
        total++;
      }
    });
  }
  return lists.flatMap((list, i) => list.slice(0, picked[i]));
}

function Row({ item }: { item: Item }) {
  const Icon = item.icon;
  return (
    <ContextualLink
      href={item.href}
      fromLabel="Dashboard"
      className="group flex items-center gap-3 rounded-xl border border-border bg-background/60 px-3 py-2.5 outline-none transition-colors hover:border-primary/40 hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-ring"
      data-testid={`ivy-briefing-item-${item.key}`}
    >
      <Icon className="h-[18px] w-[18px] shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-foreground">{item.title}</span>
        <span className="block truncate text-xs text-muted-foreground">{item.where}</span>
      </span>
      <StatusBadge tone={item.tone} className="shrink-0 font-medium normal-case">
        {item.label}
      </StatusBadge>
      <ChevronRight
        className="hidden h-4 w-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 sm:block"
        aria-hidden
      />
    </ContextualLink>
  );
}

function SideSection({ title, children, testId }: { title: string; children: ReactNode; testId: string }) {
  return (
    <section data-testid={testId} className="rounded-xl border border-border bg-background/60 p-4">
      <h3 className="mb-1.5 text-sm font-semibold text-foreground">{title}</h3>
      {children}
    </section>
  );
}

const sideRow =
  "mt-2 flex items-center justify-between gap-3 rounded-lg border border-border bg-background/60 px-3 py-2 text-sm transition-colors hover:border-primary/40 hover:bg-primary/5";

export function IvyBriefingCard() {
  const { toast } = useToast();

  const {
    data: status,
    isLoading: statusLoading,
    isError: statusError,
  } = useQuery<IvyStatus>({
    queryKey: ["/api/ivy/status"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/status")).json(),
    retry: false,
  });
  const enabled = !!status?.enabled;

  const { data: briefing } = useQuery<Briefing | null>({
    queryKey: ["/api/ivy/briefing"],
    queryFn: async () => (await (await apiRequest("GET", "/api/ivy/briefing")).json()) || null,
    enabled,
    retry: false,
  });
  const { data: live, isLoading: liveLoading } = useQuery<LiveStats>({
    queryKey: ["/api/dashboard/stats", ""],
    queryFn: async () => (await apiRequest("GET", "/api/dashboard/stats")).json(),
    enabled,
    refetchInterval: 60_000,
  });
  const { data: decisions } = useQuery<Decision[]>({
    queryKey: ["/api/ivy/decisions", "open"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/decisions?status=open")).json(),
    enabled,
    retry: false,
  });
  const { data: properties = [] } = useQuery<Array<{ id: string; name: string }>>({
    queryKey: ["/api/properties"],
    enabled: !!live,
  });
  const { data: blocks = [] } = useQuery<Array<{ id: string; name: string }>>({
    queryKey: ["/api/blocks"],
    enabled: !!live,
  });

  const refresh = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/ivy/briefing", { range: "today" })).json(),
    onSuccess: () => {
      for (const key of ["/api/ivy/briefing", "/api/ivy/decisions", "/api/dashboard/stats"]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
      toast({ title: "Briefing refreshed" });
    },
    onError: (e: any) =>
      toast({
        variant: "destructive",
        title: "Refresh failed",
        description: e?.message || "Could not generate a new briefing",
      }),
  });

  if (!statusLoading && !statusError && !enabled) return null;

  const isLoading = statusLoading || (enabled && liveLoading);
  const failed = !isLoading && !live;

  const place = (row: Place) =>
    properties.find((p) => p.id === row.propertyId)?.name ??
    blocks.find((b) => b.id === row.blockId)?.name ??
    "";
  const where = (what: string, row: Place) => place(row) || what;

  const jobs: Item[] = (live?.alerts.urgentMaintenanceList ?? []).map((m) => {
    const late = m.daysOverdue ?? 0;
    const serious = m.priority === "urgent" || m.priority === "high";
    return {
      key: m.id,
      icon: Wrench,
      title: m.title,
      where: where("Repair", m),
      href: `/maintenance/${m.id}`,
      label: late > 0 ? `${plural(late, "day")} late` : sentence(m.priority),
      tone: serious || late > 0 ? "critical" : "warning",
    };
  });
  const documents: Item[] = (live?.alerts.overdueComplianceList ?? []).map((d) => ({
    key: d.id,
    icon: FileText,
    title: d.documentType,
    where: where("Document", d),
    href: `/compliance?documentId=${d.id}`,
    label: `Expired ${plural(d.daysOverdue ?? 0, "day")} ago`,
    tone: "critical",
  }));
  const inspections: Item[] = (live?.alerts.overdueInspectionsList ?? []).map((i) => ({
    key: i.id,
    icon: ClipboardCheck,
    title: `${sentence(i.type).replace(/ inspection$/i, "")} inspection`,
    where: where("Inspection", i),
    href: `/inspections/${i.id}/capture`,
    label: `${plural(i.daysOverdue ?? 0, "day")} late`,
    tone: "warning",
  }));
  const items = takeTurns([jobs, documents, inspections], ROWS);

  const counts = [
    { n: live?.alerts.urgentMaintenance ?? 0, one: "urgent or late job", many: "urgent or late jobs", href: "/maintenance?tab=requests&priority=urgent" },
    { n: live?.alerts.overdueCompliance ?? 0, one: "expired document", many: "expired documents", href: "/compliance?status=expired" },
    { n: live?.alerts.overdueInspections ?? 0, one: "overdue inspection", many: "overdue inspections", href: "/inspections?overdue=true" },
  ].filter((c) => c.n > 0);
  const total = counts.reduce((sum, c) => sum + c.n, 0);

  // IVY often asks the same question for many records: show it once, with how many.
  const waiting = new Map<string, { count: number; id: string }>();
  for (const d of decisions ?? []) {
    const title = (d.title || "Decision").replace(/^Approve:\s*/i, "");
    const seen = waiting.get(title);
    waiting.set(title, { count: (seen?.count ?? 0) + 1, id: d.id });
  }
  const decisionTotal = live?.kpis.pendingIvyDecisions ?? decisions?.length ?? 0;
  /** The list stops at a limit, so per-question counts are only a minimum when it doesn't hold them all. */
  const partial = decisionTotal > (decisions?.length ?? 0);

  const comingUp = [
    ...(live?.upcoming?.nextInspections ?? []).map((i) => ({
      key: i.id,
      title: `${sentence(i.type).replace(/ inspection$/i, "")} inspection`,
      place: place(i),
      date: i.scheduledDate,
      href: `/inspections/${i.id}/capture`,
    })),
    ...(live?.upcoming?.nextExpiries ?? []).map((d) => ({
      key: d.id,
      title: `${d.documentType} expires`,
      place: place(d),
      date: d.expiryDate,
      href: `/compliance?documentId=${d.id}`,
    })),
  ]
    .sort((a, b) => new Date(a.date ?? 0).getTime() - new Date(b.date ?? 0).getTime())
    .slice(0, 3);

  const written = briefing?.generatedAt
    ? new Date(briefing.generatedAt).toLocaleString("en-GB", {
        timeZone: briefing.timezone || "Europe/London",
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  const charState: IvyCharacterState = refresh.isPending
    ? "working"
    : total > 0
      ? "urgent"
      : decisionTotal > 0
        ? "needs_decision"
        : status?.policy?.pauseAutomation
          ? "paused"
          : "idle";

  return (
    <section
      aria-label="IVY morning briefing"
      data-testid="ivy-briefing-card"
      className="surface-glass-panel rounded-card shadow-card"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-6 sm:pt-5">
        <div className="flex min-w-0 flex-1 basis-60 items-center gap-3.5">
          <IvyCharacter state={charState} size="lg" className="shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-medium text-primary">IVY morning briefing</p>
            <h2
              className="text-balance text-xl font-semibold tracking-tight text-foreground md:text-2xl"
              data-testid="ivy-briefing-status-headline"
            >
              {isLoading
                ? "Getting today’s list…"
                : failed
                  ? "Your briefing didn’t load"
                  : total > 0
                    ? `${plural(total, "thing needs", "things need")} your attention`
                    : "Nothing urgent today"}
            </h2>
            {written ? <p className="mt-0.5 text-xs text-muted-foreground">Briefing written {written}</p> : null}
          </div>
        </div>
        <div className="flex items-center gap-1">
          {enabled ? (
            <Button size="sm" variant="ghost" className="h-9 text-muted-foreground" asChild>
              <Link href="/ivy/activity" data-testid="link-ivy-activity">
                <Activity className="mr-1.5 h-4 w-4" />
                What IVY did
              </Link>
            </Button>
          ) : null}
          {briefing?.id ? (
            <Button size="sm" variant="ghost" className="h-9 text-muted-foreground" asChild>
              <a href="/api/ivy/briefing/export?format=md" download="ivy-briefing.md">
                <Download className="mr-1.5 h-4 w-4" />
                Export
              </a>
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="ghost"
            className="h-9 text-muted-foreground"
            onClick={() => refresh.mutate()}
            disabled={refresh.isPending || !enabled}
            data-testid="button-ivy-briefing-refresh"
          >
            <RefreshCw className={cn("mr-1.5 h-4 w-4", refresh.isPending && "animate-spin")} />
            Refresh
          </Button>
        </div>
      </header>

      {failed ? (
        <p className="px-4 pb-5 pt-3 text-sm text-muted-foreground sm:px-6">
          Press Refresh to try again. Your lists below are not affected.
        </p>
      ) : (
        <>
        {/* The title sits above both columns, so the first row and the side box start level. */}
        <h3 id="ivy-briefing-items-title" className="px-4 pt-4 text-sm font-semibold text-foreground sm:px-6">
          Start with these
        </h3>
        <div className="grid gap-x-6 gap-y-5 px-4 pb-5 pt-2 sm:px-6 lg:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]">
          <section data-testid="ivy-briefing-items" aria-labelledby="ivy-briefing-items-title" className="min-w-0">
            {isLoading ? (
              <div className="space-y-2">
                {Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-12 rounded-lg" />
                ))}
              </div>
            ) : items.length === 0 ? (
              <p className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-green-600" />
                No urgent jobs, expired documents or overdue inspections.
              </p>
            ) : (
              <>
                <div className="space-y-2">
                  {items.map((item) => (
                    <Row key={item.key} item={item} />
                  ))}
                </div>
                {total > items.length ? (
                  <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                    <span className="text-muted-foreground">See all:</span>
                    {counts.map((c) => (
                      <Link key={c.one} href={c.href} className="font-medium text-primary hover:underline">
                        {plural(c.n, c.one, c.many)}
                      </Link>
                    ))}
                  </p>
                ) : null}
              </>
            )}
          </section>

          {isLoading ? (
            <Skeleton className="h-40 rounded-lg" />
          ) : (
            <div className="min-w-0 space-y-4">
              <SideSection title="Waiting for your OK" testId="ivy-briefing-decisions">
                {waiting.size === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    {decisionTotal > 0 ? null : "IVY has no questions for you."}
                  </p>
                ) : (
                  [...waiting].slice(0, 3).map(([title, { count, id }]) => (
                    <Link
                      key={title}
                      href={count === 1 ? `/ivy/decisions?decisionId=${id}` : "/ivy/decisions"}
                      className={sideRow}
                    >
                      <span className="min-w-0 truncate text-foreground">{title}</span>
                      {count > 1 ? (
                        <span className="shrink-0 text-xs font-semibold tabular-nums text-muted-foreground">
                          {count}
                          {partial ? "+" : ""}
                        </span>
                      ) : null}
                    </Link>
                  ))
                )}
                {decisionTotal > 0 && (waiting.size !== 1 || decisionTotal > 1) ? (
                  <Link
                    href="/ivy/decisions"
                    className="mt-1 inline-block text-xs font-medium text-primary hover:underline"
                  >
                    See all {decisionTotal} decisions
                  </Link>
                ) : null}
              </SideSection>

              {comingUp.length > 0 ? (
                <SideSection title="Coming up" testId="ivy-briefing-coming-up">
                  {comingUp.map((c) => (
                    <ContextualLink key={c.key} href={c.href} fromLabel="Dashboard" className={sideRow}>
                      <span className="min-w-0">
                        <span className="block truncate text-foreground">{c.title}</span>
                        <span className="block truncate text-xs text-muted-foreground">{c.place}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                        <CalendarClock className="h-3.5 w-3.5" aria-hidden />
                        {shortDate(c.date)}
                      </span>
                    </ContextualLink>
                  ))}
                </SideSection>
              ) : null}
            </div>
          )}
        </div>
        </>
      )}
    </section>
  );
}
