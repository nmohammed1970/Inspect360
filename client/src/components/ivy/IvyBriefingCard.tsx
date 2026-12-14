import type { ReactNode } from "react";
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Download,
  FileWarning,
  ListTodo,
  RefreshCw,
  Scale,
  ShieldAlert,
  Sparkles,
  Wrench,
} from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { IvyCharacter, type IvyCharacterState } from "./IvyCharacter";
import { IvyCueStrip } from "./IvyCueStrip";
import { ivyShellHeader, ivySoftPanel } from "./ivyChrome";

type Priority = {
  type?: string;
  id?: string;
  title?: string;
  property?: string | null;
  label?: string;
  href?: string;
  severity?: string;
};

type BriefingMetrics = {
  urgentMaintenance?: number;
  overdueInspections?: number;
  expiredCompliance?: number;
  pendingDecisions?: number;
  urgentExceptions?: number;
  ivyCompletedToday?: number;
  casesInProgress?: number;
  unassignedMaintenance?: number;
  completedInspections?: number;
  openWorkOrders?: number;
  changesSincePreviousBriefing?: {
    totalEvents?: number;
    since?: string | null;
  } | null;
  range?: string;
};

type BriefingPayload = {
  id?: string;
  generatedAt?: string;
  timezone?: string | null;
  summaryText?: string | null;
  deterministicOnly?: boolean | null;
  metricsJson?: BriefingMetrics | null;
  prioritiesJson?: Priority[] | null;
};

type IvyStatus = {
  enabled: boolean;
  policy?: {
    autonomyLevel?: string | null;
    pauseAutomation?: boolean | null;
  } | null;
};

const PREVIEW_LIMIT = 2;

function formatRefreshedAt(iso?: string, timezone?: string | null) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString("en-GB", {
    timeZone: timezone || "Europe/London",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function remainingLabel(total: number, previewed: number) {
  const left = Math.max(0, total - previewed);
  if (left <= 0) return null;
  return `+ ${left} more`;
}

type GlanceTone = "critical" | "warn" | "calm" | "ok";

function glanceTone(count: number, severity: "critical" | "warn" | "neutral"): GlanceTone {
  if (count <= 0) return "ok";
  if (severity === "critical") return "critical";
  if (severity === "warn") return "warn";
  return "calm";
}

function GlanceStat({
  label,
  count,
  href,
  icon,
  severity,
}: {
  label: string;
  count: number;
  href: string;
  icon: ReactNode;
  severity: "critical" | "warn" | "neutral";
}) {
  const tone = glanceTone(count, severity);
  const shell =
    tone === "critical"
      ? "border-destructive/35 bg-destructive/[0.06] hover:border-destructive/55"
      : tone === "warn"
        ? "border-amber-500/35 bg-amber-500/[0.06] hover:border-amber-500/50"
        : tone === "ok"
          ? "border-emerald-500/25 bg-emerald-500/[0.04] hover:border-emerald-500/40"
          : "border-border/70 bg-background/80 hover:border-primary/35";
  const value =
    tone === "critical"
      ? "text-destructive"
      : tone === "warn"
        ? "text-amber-700 dark:text-amber-300"
        : tone === "ok"
          ? "text-emerald-700 dark:text-emerald-300"
          : "text-foreground";

  return (
    <Link
      href={href}
      className={cn(
        "group flex min-w-[7.5rem] flex-1 flex-col gap-2 rounded-xl border px-3 py-3 transition-all duration-200 surface-glass-hover",
        "backdrop-blur-[var(--surface-glass-blur)]",
        shell,
      )}
      data-testid={`ivy-briefing-glance-${label.toLowerCase().replace(/\s+/g, "-")}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-border/50 bg-background/90 text-muted-foreground shadow-sm group-hover:text-foreground">
          {icon}
        </span>
        {tone === "ok" ? (
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden />
        ) : (
          <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            {severity === "critical" ? "Act" : severity === "warn" ? "Review" : "Watch"}
          </span>
        )}
      </div>
      <div>
        <p className={cn("text-2xl font-semibold tabular-nums tracking-tight", value)}>{count}</p>
        <p className="mt-0.5 text-[11px] font-medium leading-snug text-muted-foreground">{label}</p>
      </div>
    </Link>
  );
}

function BriefingMetricCard({
  tone,
  icon,
  badge,
  count,
  title,
  subtitle,
  children,
  actionHref,
  actionLabel,
  moreLabel,
}: {
  tone: "urgent" | "decision" | "completed" | "cases";
  icon: ReactNode;
  badge: string;
  count: number;
  title: string;
  subtitle: string;
  children: ReactNode;
  actionHref: string;
  actionLabel: string;
  moreLabel?: string | null;
}) {
  const toneClass =
    tone === "urgent"
      ? "border-destructive/40 bg-gradient-to-b from-destructive/[0.07] to-background hover:border-destructive/55"
      : tone === "cases"
        ? "border-amber-500/35 bg-gradient-to-b from-amber-500/[0.07] to-background hover:border-amber-500/50"
        : tone === "decision"
          ? "border-sky-500/35 bg-gradient-to-b from-sky-500/[0.07] to-background hover:border-sky-500/50"
          : "border-primary/30 bg-gradient-to-b from-primary/[0.07] to-background hover:border-primary/45";

  const badgeClass =
    tone === "urgent"
      ? "bg-destructive/10 text-destructive border-destructive/20"
      : tone === "cases"
        ? "bg-amber-500/10 text-amber-800 dark:text-amber-200 border-amber-500/20"
        : tone === "decision"
          ? "bg-sky-500/10 text-sky-800 dark:text-sky-200 border-sky-500/20"
          : "bg-primary/10 text-primary border-primary/20";

  const countClass = tone === "urgent" && count > 0 ? "text-destructive" : "text-foreground";
  const actionClass =
    tone === "urgent" && count > 0
      ? "text-destructive hover:text-destructive/90"
      : "text-foreground/80 hover:text-primary";

  return (
    <div
      className={cn(
        "flex h-full min-h-0 flex-col rounded-2xl border p-4 shadow-card transition-all duration-200 surface-glass-hover backdrop-blur-[var(--surface-glass-blur)]",
        toneClass,
      )}
    >
      <div className="mb-3 flex items-start justify-between gap-2">
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-border/60 bg-white/70 dark:bg-white/10 shadow-sm backdrop-blur-sm">
          {icon}
        </span>
        <Badge variant="outline" className={cn("text-[10px] font-medium", badgeClass)}>
          {badge}
        </Badge>
      </div>

      <p className={cn("text-3xl font-semibold tracking-tight tabular-nums", countClass)}>{count}</p>
      <p className="mt-1 text-sm font-semibold text-foreground">{title}</p>
      <p className="text-xs text-muted-foreground">{subtitle}</p>

      <div className="mt-3 min-h-[3.5rem] flex-1 space-y-2">{children}</div>

      {moreLabel ? <p className="mt-1 text-[11px] text-muted-foreground">{moreLabel}</p> : null}

      <Link href={actionHref} className={cn("mt-3 text-xs font-semibold transition-colors", actionClass)}>
        {actionLabel}
      </Link>
    </div>
  );
}

function PreviewRow({
  title,
  property,
  href,
}: {
  title: string;
  property?: string | null;
  href?: string;
}) {
  const body = (
    <>
      <p className="truncate text-xs font-medium text-foreground">{title}</p>
      {property ? <p className="truncate text-[11px] text-muted-foreground">{property}</p> : null}
    </>
  );

  if (href) {
    return (
      <Link
        href={href}
        className="block surface-glass-row px-2.5 py-1.5 hover:border-primary/30"
      >
        {body}
      </Link>
    );
  }

  return <div className="surface-glass-row px-2.5 py-1.5">{body}</div>;
}

export function IvyBriefingCard() {
  const { toast } = useToast();
  const [range, setRange] = useState<"today" | "7" | "14" | "30">("today");

  const {
    data: status,
    isLoading: statusLoading,
    isError: statusError,
  } = useQuery<IvyStatus>({
    queryKey: ["/api/ivy/status"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/status")).json(),
    retry: false,
  });

  const {
    data: briefing,
    isLoading: briefingLoading,
    isError: briefingError,
    error: briefingErr,
  } = useQuery<BriefingPayload | null>({
    queryKey: ["/api/ivy/briefing"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/ivy/briefing");
      const json = await res.json();
      return json || null;
    },
    enabled: !!status?.enabled,
    retry: false,
  });

  const refresh = useMutation({
    mutationFn: async () =>
      (await apiRequest("POST", "/api/ivy/briefing", { range })).json(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/briefing"] });
      toast({ title: "Briefing refreshed" });
    },
    onError: (e: any) => {
      toast({
        variant: "destructive",
        title: "Refresh failed",
        description: e?.message || "Could not generate a new briefing",
      });
    },
  });

  if (!statusLoading && !statusError && !status?.enabled) return null;

  const metrics = briefing?.metricsJson || {};
  const priorities = briefing?.prioritiesJson || [];
  const decisionItems = priorities.filter((p) => p.type === "decision");
  const urgentItems = priorities.filter(
    (p) => p.type === "urgent_exception" || p.type === "urgent_safety" || p.severity === "safety",
  );
  const completedItems = priorities.filter((p) => p.type === "ivy_completed");
  const caseItems = priorities.filter((p) => p.type === "case_in_progress");

  const decisionCount = metrics.pendingDecisions ?? decisionItems.length;
  const urgentCount = metrics.urgentExceptions ?? metrics.urgentMaintenance ?? urgentItems.length;
  const completedCount = metrics.ivyCompletedToday ?? completedItems.length;
  const casesCount = metrics.casesInProgress ?? caseItems.length;

  const urgentMaintenance = metrics.urgentMaintenance ?? 0;
  const expiredCompliance = metrics.expiredCompliance ?? 0;
  const overdueInspections = metrics.overdueInspections ?? 0;
  const unassignedMaintenance = metrics.unassignedMaintenance ?? 0;
  const openWorkOrders = metrics.openWorkOrders ?? 0;

  const attentionTotal =
    urgentMaintenance +
    expiredCompliance +
    overdueInspections +
    decisionCount +
    (metrics.urgentExceptions ? Math.max(0, metrics.urgentExceptions - urgentMaintenance) : 0);

  const autonomy = status?.policy?.autonomyLevel || "employee";
  const paused = !!status?.policy?.pauseAutomation;

  const charState: IvyCharacterState = refresh.isPending
    ? "working"
    : urgentCount > 0
      ? "urgent"
      : decisionCount > 0
        ? "needs_decision"
        : paused
          ? "paused"
          : "idle";

  const refreshedLabel = formatRefreshedAt(briefing?.generatedAt, briefing?.timezone);
  const isLoading = statusLoading || (status?.enabled && briefingLoading);

  const statusHeadline =
    urgentCount > 0
      ? `${urgentCount} urgent item${urgentCount === 1 ? "" : "s"} need attention`
      : attentionTotal > 0
        ? `${attentionTotal} item${attentionTotal === 1 ? "" : "s"} to review today`
        : "Portfolio looks clear this morning";

  return (
    <Card
      data-testid="ivy-briefing-card"
      className="overflow-hidden border-primary/20 bg-gradient-to-br from-primary/[0.05] via-background to-[color:var(--brand-mist)]/40 shadow-sm"
    >
      <div className={cn(ivyShellHeader, "px-5 py-4 md:px-6")}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <IvyCharacter state={charState} size="lg" />
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold tracking-tight text-foreground md:text-xl">
                  IVY Morning Briefing
                </h2>
                <Badge
                  variant="outline"
                  className={cn(
                    "text-[10px] capitalize",
                    paused
                      ? "border-muted-foreground/30 text-muted-foreground"
                      : "border-primary/25 bg-primary/5 text-primary",
                  )}
                >
                  {paused ? "Paused" : autonomy}
                </Badge>
              </div>
              <p
                className={cn(
                  "text-sm font-medium",
                  urgentCount > 0 ? "text-destructive" : "text-foreground",
                )}
                data-testid="ivy-briefing-status-headline"
              >
                {isLoading ? "Loading today’s snapshot…" : statusHeadline}
              </p>
              <p className="text-xs text-muted-foreground">
                {refreshedLabel ? `Last refreshed · ${refreshedLabel}` : "Awaiting first snapshot"}
                {metrics.changesSincePreviousBriefing?.totalEvents
                  ? ` · ${metrics.changesSincePreviousBriefing.totalEvents} changes since last briefing`
                  : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-full border border-primary/20 bg-background/90 p-0.5 text-[11px]">
              {(["today", "7", "14", "30"] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  className={cn(
                    "rounded-full px-2.5 py-1 capitalize",
                    range === r ? "bg-primary/10 text-primary font-medium" : "text-muted-foreground",
                  )}
                  onClick={() => setRange(r)}
                  data-testid={`ivy-briefing-range-${r}`}
                >
                  {r === "today" ? "Today" : `${r}d`}
                </button>
              ))}
            </div>
            <Button
              size="sm"
              variant="outline"
              className="shrink-0 border-primary/20 bg-background/90"
              asChild
              disabled={!status?.enabled || !briefing?.id}
            >
              <a href="/api/ivy/briefing/export?format=md" download>
                <Download className="mr-1.5 h-4 w-4" />
                Export
              </a>
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="shrink-0 border-primary/20 bg-background/90"
              onClick={() => refresh.mutate()}
              disabled={refresh.isPending || !status?.enabled}
              data-testid="button-ivy-briefing-refresh"
            >
              <RefreshCw className={cn("mr-1.5 h-4 w-4", refresh.isPending && "animate-spin")} />
              Refresh
            </Button>
          </div>
        </div>
      </div>

      <CardContent className="space-y-5 p-5 md:p-6">
        {(statusError || briefingError) && (
          <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {(briefingErr as Error)?.message ||
              "Could not load the IVY briefing. Try refreshing."}
          </div>
        )}

        {/* At a glance — replaces the hard-to-read summary dump */}
        <section aria-labelledby="ivy-briefing-glance-heading">
          <div className="mb-2.5 flex items-end justify-between gap-2">
            <div>
              <h3
                id="ivy-briefing-glance-heading"
                className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
              >
                At a glance
              </h3>
              <p className="text-sm text-muted-foreground">Portfolio signals for today</p>
            </div>
            {!isLoading && attentionTotal === 0 ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                All clear
              </span>
            ) : null}
          </div>

          {isLoading ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-[5.5rem] rounded-xl" />
              ))}
            </div>
          ) : (
            <div
              className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6"
              data-testid="ivy-briefing-summary"
            >
              <GlanceStat
                label="Urgent maintenance"
                count={urgentMaintenance}
                href="/maintenance"
                icon={<AlertTriangle className="h-3.5 w-3.5" />}
                severity="critical"
              />
              <GlanceStat
                label="Expired compliance"
                count={expiredCompliance}
                href="/compliance"
                icon={<ShieldAlert className="h-3.5 w-3.5" />}
                severity="critical"
              />
              <GlanceStat
                label="Overdue inspections"
                count={overdueInspections}
                href="/inspections"
                icon={<ClipboardList className="h-3.5 w-3.5" />}
                severity="warn"
              />
              <GlanceStat
                label="Decisions awaiting"
                count={decisionCount}
                href="/ivy/decisions"
                icon={<Scale className="h-3.5 w-3.5" />}
                severity="warn"
              />
              <GlanceStat
                label="Unassigned jobs"
                count={unassignedMaintenance}
                href="/maintenance"
                icon={<Wrench className="h-3.5 w-3.5" />}
                severity="neutral"
              />
              <GlanceStat
                label="Open work orders"
                count={openWorkOrders}
                href="/maintenance"
                icon={<FileWarning className="h-3.5 w-3.5" />}
                severity="neutral"
              />
            </div>
          )}
        </section>

        {/* Focus cards */}
        <section aria-labelledby="ivy-briefing-focus-heading" className="space-y-2.5">
          <div>
            <h3
              id="ivy-briefing-focus-heading"
              className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
            >
              Focus today
            </h3>
            <p className="text-sm text-muted-foreground">What to open first</p>
          </div>

          {isLoading ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-52 rounded-2xl" />
              ))}
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <BriefingMetricCard
                tone="urgent"
                icon={<AlertTriangle className="h-4 w-4 text-destructive" />}
                badge="Urgent"
                count={urgentCount}
                title="Urgent exceptions"
                subtitle={
                  urgentCount === 0 ? "No safety priorities" : "Safety and priority incidents"
                }
                actionHref="/maintenance"
                actionLabel="View urgent items →"
                moreLabel={
                  urgentItems.length > 0
                    ? remainingLabel(urgentCount, Math.min(urgentItems.length, PREVIEW_LIMIT))
                    : null
                }
              >
                {urgentCount === 0 ? (
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    Nothing urgent right now
                  </p>
                ) : urgentItems.length > 0 ? (
                  urgentItems.slice(0, PREVIEW_LIMIT).map((item, i) => (
                    <PreviewRow
                      key={item.id || `${item.title}-${i}`}
                      title={item.title || item.label || "Urgent item"}
                      property={item.property}
                      href={item.href}
                    />
                  ))
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {urgentCount} urgent item{urgentCount === 1 ? "" : "s"} — open maintenance to review
                  </p>
                )}
              </BriefingMetricCard>

              <BriefingMetricCard
                tone="decision"
                icon={<Scale className="h-4 w-4 text-sky-600" />}
                badge="Decisions"
                count={decisionCount}
                title="Decisions required"
                subtitle={decisionCount === 0 ? "No pending approvals" : "Needs operator review"}
                actionHref="/ivy/decisions"
                actionLabel="Open Decision Centre →"
                moreLabel={
                  decisionItems.length > 0
                    ? remainingLabel(decisionCount, Math.min(decisionItems.length, PREVIEW_LIMIT))
                    : null
                }
              >
                {decisionCount === 0 ? (
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    All decisions up to date
                  </p>
                ) : decisionItems.length > 0 ? (
                  decisionItems.slice(0, PREVIEW_LIMIT).map((item, i) => (
                    <PreviewRow
                      key={item.id || `${item.title}-${i}`}
                      title={item.title || item.label || "Decision"}
                      property={item.property}
                      href={item.href || "/ivy/decisions"}
                    />
                  ))
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {decisionCount} decision{decisionCount === 1 ? "" : "s"} awaiting review
                  </p>
                )}
              </BriefingMetricCard>

              <BriefingMetricCard
                tone="completed"
                icon={<Sparkles className="h-4 w-4 text-primary" />}
                badge="Today"
                count={completedCount}
                title="IVY completed"
                subtitle="Jobs finished today"
                actionHref="/ivy"
                actionLabel="Open workspace →"
                moreLabel={
                  completedItems.length > 0
                    ? remainingLabel(completedCount, Math.min(completedItems.length, PREVIEW_LIMIT))
                    : null
                }
              >
                {completedCount === 0 ? (
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    No completions yet today
                  </p>
                ) : completedItems.length > 0 ? (
                  completedItems.slice(0, PREVIEW_LIMIT).map((item, i) => (
                    <PreviewRow
                      key={item.id || `${item.title}-${i}`}
                      title={item.title || item.label || "Completed job"}
                      property={item.property}
                      href={item.href || "/ivy"}
                    />
                  ))
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {completedCount} job{completedCount === 1 ? "" : "s"} finished since midnight
                  </p>
                )}
              </BriefingMetricCard>

              <BriefingMetricCard
                tone="cases"
                icon={<ListTodo className="h-4 w-4 text-amber-600" />}
                badge="LiveFlow"
                count={casesCount}
                title="Cases in progress"
                subtitle="Open operational cases"
                actionHref="/ivy"
                actionLabel="View LiveFlow →"
                moreLabel={
                  caseItems.length > 0
                    ? remainingLabel(casesCount, Math.min(caseItems.length, PREVIEW_LIMIT))
                    : null
                }
              >
                {casesCount === 0 ? (
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    No open operational cases
                  </p>
                ) : caseItems.length > 0 ? (
                  caseItems.slice(0, PREVIEW_LIMIT).map((item, i) => (
                    <PreviewRow
                      key={item.id || `${item.title}-${i}`}
                      title={item.title || item.label || "Case"}
                      property={item.property}
                      href={item.href || "/ivy"}
                    />
                  ))
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {casesCount} case{casesCount === 1 ? "" : "s"} in progress
                  </p>
                )}
              </BriefingMetricCard>
            </div>
          )}
        </section>

        <section className={cn(ivySoftPanel, "p-3 md:p-4")} aria-label="Ask IVY">
          <IvyCueStrip contextType="dashboard" compact />
        </section>
      </CardContent>
    </Card>
  );
}
