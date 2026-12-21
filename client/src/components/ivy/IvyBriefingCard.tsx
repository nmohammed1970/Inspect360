import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ArrowRight, Download, RefreshCw } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { IvyCharacter, type IvyCharacterState } from "./IvyCharacter";
import { IvyCueStrip } from "./IvyCueStrip";
import { resolveAttentionHref } from "@shared/ivyAttentionHref";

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
  unassignedInspections?: number;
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

const URGENT_PREVIEW = 2;
const DECISION_PREVIEW = 2;

function formatRefreshedAt(iso?: string, timezone?: string | null) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString("en-GB", {
    timeZone: timezone || "Europe/London",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function severityPill(severity?: string) {
  const s = String(severity || "").toLowerCase();
  if (s === "urgent" || s === "emergency" || s === "safety" || s === "critical") {
    return {
      label: "Urgent",
      className: "border-transparent bg-destructive text-destructive-foreground",
    };
  }
  if (s === "high") {
    return {
      label: "High",
      className: "border-transparent bg-amber-500 text-white",
    };
  }
  return {
    label: "Review",
    className: "border-transparent bg-muted text-muted-foreground",
  };
}

function HeroBand({
  tone,
  label,
  total,
  href,
  lines,
  testId,
}: {
  tone: "critical" | "warn" | "calm";
  label: string;
  total: number;
  href: string;
  lines: Array<{ label: string; count: number; href: string }>;
  testId: string;
}) {
  const shell =
    tone === "critical"
      ? total > 0
        ? "border-destructive/40 bg-destructive/[0.08]"
        : "border-border/60 bg-muted/30"
      : tone === "warn"
        ? total > 0
          ? "border-amber-500/40 bg-amber-500/[0.08]"
          : "border-border/60 bg-muted/30"
        : total > 0
          ? "border-sky-500/35 bg-sky-500/[0.07]"
          : "border-border/60 bg-muted/30";

  const totalClass =
    tone === "critical" && total > 0
      ? "text-destructive"
      : tone === "warn" && total > 0
        ? "text-amber-700 dark:text-amber-300"
        : tone === "calm" && total > 0
          ? "text-sky-700 dark:text-sky-300"
          : "text-muted-foreground";

  const labelClass =
    tone === "critical" && total > 0
      ? "text-destructive"
      : tone === "warn" && total > 0
        ? "text-amber-700 dark:text-amber-300"
        : tone === "calm" && total > 0
          ? "text-sky-700 dark:text-sky-300"
          : "text-muted-foreground";

  return (
    <div
      data-testid={testId}
      className={cn("flex flex-col rounded-2xl border px-4 py-4", shell)}
    >
      <Link href={href} className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <p className={cn("text-[11px] font-bold uppercase tracking-[0.12em]", labelClass)}>
          {label}
        </p>
        <p className={cn("mt-2 text-5xl font-semibold tabular-nums tracking-tight leading-none", totalClass)}>
          {total}
        </p>
      </Link>
      <div className="mt-3 space-y-0.5 border-t border-border/50 pt-2">
        {lines.map((line) => (
          <Link
            key={line.label}
            href={line.href}
            className="flex items-center justify-between gap-2 rounded-md px-1 py-1 text-xs transition-colors hover:bg-background/70 hover:text-primary"
          >
            <span className="text-muted-foreground group-hover:text-inherit">{line.label}</span>
            <span className="font-semibold tabular-nums text-foreground">{line.count}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

function ActionRow({
  item,
  fallbackHref,
  actionLabel,
}: {
  item: Priority;
  fallbackHref: string;
  actionLabel: string;
}) {
  const pill = severityPill(item.severity || "urgent");
  return (
    <div className="flex items-center gap-3 border-b border-border/50 py-3 last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-sm font-semibold text-foreground">
            {item.title || item.label || "Item"}
          </p>
          <Badge className={cn("h-5 rounded-md px-1.5 text-[10px] font-semibold", pill.className)}>
            {pill.label}
          </Badge>
        </div>
        {item.property ? (
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{item.property}</p>
        ) : null}
      </div>
      <Button size="sm" variant="ghost" className="h-8 shrink-0 px-2 text-xs font-semibold text-primary" asChild>
        <Link
          href={resolveAttentionHref({
            href: item.href || fallbackHref,
            recordType: item.type,
            recordId: item.id,
            title: item.title || item.label,
          })}
        >
          {actionLabel}
          <ArrowRight className="ml-1 h-3.5 w-3.5" />
        </Link>
      </Button>
    </div>
  );
}

function SideStat({
  value,
  label,
  href,
  linkLabel,
}: {
  value: number;
  label: string;
  href: string;
  linkLabel: string;
}) {
  return (
    <div>
      <p className="text-3xl font-semibold tabular-nums tracking-tight text-foreground">{value}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{label}</p>
      <Link href={href} className="mt-1.5 inline-flex items-center text-xs font-semibold text-primary hover:underline">
        {linkLabel}
        <ArrowRight className="ml-1 h-3 w-3" />
      </Link>
    </div>
  );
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
    mutationFn: async (nextRange?: typeof range) =>
      (await apiRequest("POST", "/api/ivy/briefing", { range: nextRange ?? range })).json(),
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

  const rangeReady = useRef(false);
  useEffect(() => {
    if (!status?.enabled) return;
    if (!rangeReady.current) {
      rangeReady.current = true;
      return;
    }
    refresh.mutate(range);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, status?.enabled]);

  if (!statusLoading && !statusError && !status?.enabled) return null;

  const metrics = briefing?.metricsJson || {};
  const priorities = briefing?.prioritiesJson || [];
  const decisionItems = priorities.filter((p) => p.type === "decision");
  const urgentItems = priorities.filter(
    (p) => p.type === "urgent_exception" || p.type === "urgent_safety" || p.severity === "safety",
  );

  const decisionCount = metrics.pendingDecisions ?? decisionItems.length;
  const urgentCount = metrics.urgentExceptions ?? metrics.urgentMaintenance ?? urgentItems.length;
  const completedCount = metrics.ivyCompletedToday ?? 0;
  const casesCount = metrics.casesInProgress ?? 0;

  const urgentMaintenance = metrics.urgentMaintenance ?? 0;
  const expiredCompliance = metrics.expiredCompliance ?? 0;
  const overdueInspections = metrics.overdueInspections ?? 0;
  const unassignedMaintenance = metrics.unassignedMaintenance ?? 0;
  const unassignedInspections = metrics.unassignedInspections ?? 0;
  const unassignedJobs = unassignedMaintenance + unassignedInspections;
  const openWorkOrders = metrics.openWorkOrders ?? 0;
  const urgentMaintenanceHref = "/maintenance?tab=requests&priority=urgent";
  const expiredComplianceHref = "/compliance?status=expired";
  const overdueInspectionsHref = "/inspections?overdue=true";
  const decisionsHref = "/ivy/decisions";
  const unassignedJobsHref =
    unassignedMaintenance === 0 && unassignedInspections > 0
      ? "/inspections?unassigned=true"
      : "/maintenance?tab=requests&assigned=unassigned";
  const openWorkOrdersHref = "/maintenance?tab=work-orders&woStatus=open";

  const actNowTotal = urgentMaintenance + expiredCompliance;
  const reviewTotal = overdueInspections + decisionCount;
  const watchTotal = unassignedJobs + openWorkOrders;
  const attentionTotal = actNowTotal + reviewTotal;

  const refreshedLabel = formatRefreshedAt(briefing?.generatedAt, briefing?.timezone);
  const isLoading = statusLoading || (status?.enabled && briefingLoading);
  const changes = metrics.changesSincePreviousBriefing?.totalEvents;
  const paused = !!status?.policy?.pauseAutomation;

  const charState: IvyCharacterState = refresh.isPending
    ? "working"
    : actNowTotal > 0
      ? "urgent"
      : decisionCount > 0
        ? "needs_decision"
        : paused
          ? "paused"
          : "idle";

  const statusHeadline = isLoading
    ? "Loading today’s snapshot…"
    : actNowTotal > 0
      ? `${actNowTotal} need action now`
      : reviewTotal > 0
        ? `${reviewTotal} to review today`
        : "Portfolio looks clear";

  const primaryCta =
    actNowTotal > 0
      ? {
          href: urgentMaintenance > 0 ? urgentMaintenanceHref : expiredComplianceHref,
          label: "Open urgent work",
        }
      : decisionCount > 0
        ? { href: decisionsHref, label: "Open Decision Centre" }
        : overdueInspections > 0
          ? { href: overdueInspectionsHref, label: "Open overdue inspections" }
          : { href: "/ivy", label: "Open IVY workspace" };

  const urgentMore = Math.max(0, urgentCount - Math.min(urgentItems.length, URGENT_PREVIEW));
  const decisionMore = Math.max(
    0,
    decisionCount - Math.min(decisionItems.length, DECISION_PREVIEW),
  );

  return (
    <Card
      data-testid="ivy-briefing-card"
      className={cn(
        "overflow-hidden border-2 shadow-md",
        actNowTotal > 0
          ? "border-destructive/35 bg-gradient-to-br from-destructive/[0.06] via-background to-background"
          : reviewTotal > 0
            ? "border-amber-500/35 bg-gradient-to-br from-amber-500/[0.06] via-background to-background"
            : "border-primary/30 bg-gradient-to-br from-primary/[0.07] via-background to-background",
      )}
    >
      {/* Hero attention strip */}
      <div className="px-5 py-5 md:px-6 md:py-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3.5">
            <IvyCharacter state={charState} size="lg" className="shrink-0" />
            <div className="min-w-0 space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-primary">
                IVY Morning Briefing
              </p>
              <h2
                className={cn(
                  "text-balance text-2xl font-semibold tracking-tight md:text-3xl",
                  actNowTotal > 0
                    ? "text-destructive"
                    : reviewTotal > 0
                      ? "text-amber-800 dark:text-amber-200"
                      : "text-foreground",
                )}
                data-testid="ivy-briefing-status-headline"
              >
                {statusHeadline}
              </h2>
              <p className="text-pretty text-sm text-muted-foreground">
                {isLoading
                  ? "Pulling live portfolio signals…"
                  : [
                      refreshedLabel ? `Updated ${refreshedLabel}` : null,
                      changes != null && changes > 0
                        ? `${changes} change${changes === 1 ? "" : "s"} since last`
                        : null,
                      attentionTotal > 0
                        ? `${attentionTotal} total in focus`
                        : "No open attention items",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Briefing date range"
              className="flex rounded-lg border border-border/70 bg-background/80 p-0.5 text-[11px]"
            >
              {(["today", "7", "14", "30"] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={range === r}
                  className={cn(
                    "rounded-md px-2.5 py-1.5 capitalize transition-colors",
                    range === r
                      ? "bg-foreground font-semibold text-background"
                      : "text-muted-foreground hover:text-foreground",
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
              className="h-9 shrink-0 bg-background"
              disabled={!status?.enabled || !briefing?.id}
              onClick={() => {
                if (!briefing?.id) return;
                const a = document.createElement("a");
                a.href = "/api/ivy/briefing/export?format=md";
                a.download = "ivy-briefing.md";
                a.click();
              }}
            >
              <Download className="mr-1.5 h-4 w-4" />
              Export
            </Button>
            <Button
              size="sm"
              className="h-9 shrink-0"
              onClick={() => refresh.mutate(range)}
              disabled={refresh.isPending || !status?.enabled}
              data-testid="button-ivy-briefing-refresh"
            >
              <RefreshCw className={cn("mr-1.5 h-4 w-4", refresh.isPending && "animate-spin")} />
              Refresh
            </Button>
            {!isLoading ? (
              <Button size="sm" className="h-9 shrink-0 font-semibold" asChild>
                <Link href={primaryCta.href}>
                  {primaryCta.label}
                  <ArrowRight className="ml-1.5 h-4 w-4" />
                </Link>
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      <CardContent className="space-y-4 border-t border-border/50 bg-background/60 px-5 py-5 md:px-6">
        {(statusError || briefingError) && (
          <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {(briefingErr as Error)?.message ||
              "Could not load the IVY briefing. Try refreshing."}
          </div>
        )}

        {/* Three big totals — first visual scan */}
        <section aria-label="Priority overview" data-testid="ivy-briefing-summary">
          {isLoading ? (
            <div className="grid gap-3 sm:grid-cols-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-36 rounded-2xl" />
              ))}
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-3">
              <HeroBand
                tone="critical"
                label="Act now"
                total={actNowTotal}
                href={urgentMaintenance > 0 ? urgentMaintenanceHref : expiredComplianceHref}
                testId="ivy-briefing-glance-act-now"
                lines={[
                  { label: "Urgent maintenance", count: urgentMaintenance, href: urgentMaintenanceHref },
                  { label: "Expired compliance", count: expiredCompliance, href: expiredComplianceHref },
                ]}
              />
              <HeroBand
                tone="warn"
                label="Review today"
                total={reviewTotal}
                href={overdueInspections > 0 ? overdueInspectionsHref : decisionsHref}
                testId="ivy-briefing-glance-review-today"
                lines={[
                  { label: "Overdue inspections", count: overdueInspections, href: overdueInspectionsHref },
                  { label: "Decisions awaiting", count: decisionCount, href: decisionsHref },
                ]}
              />
              <HeroBand
                tone="calm"
                label="Keep an eye on"
                total={watchTotal}
                href={unassignedJobs > 0 ? unassignedJobsHref : openWorkOrdersHref}
                testId="ivy-briefing-glance-watch"
                lines={[
                  { label: "Unassigned jobs", count: unassignedJobs, href: unassignedJobsHref },
                  { label: "Open work orders", count: openWorkOrders, href: openWorkOrdersHref },
                ]}
              />
            </div>
          )}
          {/* Keep legacy glance test ids for smoke/e2e that target metric labels */}
          <div className="sr-only" aria-hidden>
            <span data-testid="ivy-briefing-glance-urgent-maintenance">{urgentMaintenance}</span>
            <span data-testid="ivy-briefing-glance-expired-compliance">{expiredCompliance}</span>
            <span data-testid="ivy-briefing-glance-overdue-inspections">{overdueInspections}</span>
            <span data-testid="ivy-briefing-glance-decisions-awaiting">{decisionCount}</span>
            <span data-testid="ivy-briefing-glance-unassigned-jobs">{unassignedJobs}</span>
            <span data-testid="ivy-briefing-glance-open-work-orders">{openWorkOrders}</span>
          </div>
        </section>

        {/* Next actions + quiet secondary */}
        <section
          aria-label="Focus today"
          className="grid gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]"
        >
          <div className="rounded-2xl border border-border/70 bg-card px-4 py-3 shadow-sm">
            {isLoading ? (
              <Skeleton className="h-40 w-full rounded-xl" />
            ) : (
              <>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-foreground">Do next</h3>
                  {urgentCount > 0 ? (
                    <Link
                      href={urgentMaintenanceHref}
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      View all {urgentCount}
                    </Link>
                  ) : decisionCount > 0 ? (
                    <Link
                      href="/ivy/decisions"
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      All decisions
                    </Link>
                  ) : null}
                </div>

                {urgentItems.length > 0 ? (
                  <>
                    {urgentItems.slice(0, URGENT_PREVIEW).map((item, i) => (
                      <ActionRow
                        key={item.id || `u-${i}`}
                        item={item}
                        fallbackHref={urgentMaintenanceHref}
                        actionLabel="Open"
                      />
                    ))}
                    {urgentMore > 0 ? (
                      <Link
                        href={urgentMaintenanceHref}
                        className="mt-2 inline-block text-xs font-semibold text-primary hover:underline"
                      >
                        + {urgentMore} more urgent
                      </Link>
                    ) : null}
                  </>
                ) : decisionItems.length > 0 ? (
                  <>
                    {decisionItems.slice(0, DECISION_PREVIEW).map((item, i) => (
                      <ActionRow
                        key={item.id || `d-${i}`}
                        item={{ ...item, severity: "review" }}
                        fallbackHref="/ivy/decisions"
                        actionLabel="Review"
                      />
                    ))}
                    {decisionMore > 0 ? (
                      <Link
                        href="/ivy/decisions"
                        className="mt-2 inline-block text-xs font-semibold text-primary hover:underline"
                      >
                        + {decisionMore} more decisions
                      </Link>
                    ) : null}
                  </>
                ) : (
                  <p className="py-6 text-sm text-muted-foreground">
                    Nothing queued — IVY will surface the next priority here.
                  </p>
                )}
              </>
            )}
          </div>

          <div className="space-y-3">
            {isLoading ? (
              <Skeleton className="h-36 rounded-2xl" />
            ) : (
              <div className="grid grid-cols-2 gap-3 rounded-2xl border border-border/70 bg-card p-4 shadow-sm">
                <SideStat
                  value={completedCount}
                  label="Done by IVY today"
                  href="/ivy"
                  linkLabel="Workspace"
                />
                <SideStat
                  value={casesCount}
                  label={casesCount === 0 ? "No open cases" : "Cases in progress"}
                  href="/ivy"
                  linkLabel="LiveFlow"
                />
              </div>
            )}
            <div className="rounded-2xl border border-border/70 bg-card p-3 shadow-sm">
              <IvyCueStrip contextType="dashboard" compact />
            </div>
          </div>
        </section>
      </CardContent>
    </Card>
  );
}
