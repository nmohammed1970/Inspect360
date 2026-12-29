import { DATE_TIME, SHORT_DATE } from "@/lib/dates";
import type { ComponentProps, ReactNode } from "react";
import { useEffect } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock3,
  PauseCircle,
  Repeat,
  Scale,
  Sparkles,
  UserPlus,
  UserX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { ivyShellCard, ivyShellHeader, ivySoftPanel } from "@/components/ivy/ivyChrome";
import { buildSnoozePresets } from "@/components/ivy/ivySnoozePresets";
import { cn } from "@/lib/utils";

type DurableAlert = {
  id: string;
  title: string;
  detail?: string | null;
  severity: string;
  status: string;
  href?: string | null;
  alertKind?: string;
  category?: string;
};

type WatchPayload = {
  generatedAt: string;
  expiries: Array<{
    id: string;
    documentType?: string;
    expiryDate?: string;
    status: string;
    href?: string;
  }>;
  unassigned: Array<{
    id: string;
    title?: string;
    priority?: string;
    href?: string;
    instructHint?: string;
  }>;
  repeatedDefects: Array<{
    title?: string;
    count: number;
    propertyId?: string | null;
    href?: string;
    instructHint?: string;
  }>;
  blockedDeps?: Array<{
    caseId: string;
    stageKey: string;
    stageLabel?: string;
    status: string;
    waitingOn?: string | null;
    overdue?: boolean;
  }>;
  workload: {
    byAssignee: Array<{ userId: string; label: string; openCount: number }>;
    uneven: Array<{ userId: string; label: string; openCount: number }>;
    unassignedCount: number;
  };
};

type SignalTone = "critical" | "warn" | "calm" | "ok";

function signalTone(count: number, severity: "critical" | "warn" | "neutral"): SignalTone {
  if (count <= 0) return "ok";
  if (severity === "critical") return "critical";
  if (severity === "warn") return "warn";
  return "calm";
}

function formatDate(iso?: string) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", SHORT_DATE);
}

function alertSeverityTone(severity?: string | null): "critical" | "warn" | "calm" {
  const s = (severity || "").toLowerCase();
  if (s === "safety" || s === "urgent" || s === "critical" || s === "high") return "critical";
  if (s === "warn" || s === "warning" || s === "medium") return "warn";
  return "calm";
}

function AlertActionBtn({
  tone,
  children,
  className,
  ...props
}: ComponentProps<typeof Button> & { tone: "open" | "ack" | "dismiss" }) {
  const styles =
    tone === "open"
      ? "border-primary/40 bg-primary/15 text-primary hover:bg-primary/25 hover:border-primary/55"
      : tone === "ack"
        ? "border-emerald-500/40 bg-emerald-500/12 text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-200"
        : "border-border/80 bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground";
  return (
    <Button
      size="sm"
      variant="outline"
      {...props}
      className={cn(
        "h-7 rounded-full px-2.5 text-[11px] font-medium shadow-sm transition-colors",
        styles,
        className,
      )}
    >
      {children}
    </Button>
  );
}

function SummaryChip({
  label,
  count,
  tone,
  icon,
}: {
  label: string;
  count: number;
  tone: SignalTone;
  icon: ReactNode;
}) {
  const shell =
    tone === "critical"
      ? "border-destructive/35 bg-destructive/[0.06]"
      : tone === "warn"
        ? "border-amber-500/35 bg-amber-500/[0.06]"
        : tone === "ok"
          ? "border-emerald-500/25 bg-emerald-500/[0.04]"
          : "border-border/70 bg-background";
  const value =
    tone === "critical"
      ? "text-destructive"
      : tone === "warn"
        ? "text-amber-700 dark:text-amber-300"
        : tone === "ok"
          ? "text-emerald-700 dark:text-emerald-300"
          : "text-foreground";

  return (
    <div
      className={cn(
        "flex min-w-[8.5rem] flex-1 items-center gap-3 rounded-2xl border px-3.5 py-3 shadow-sm backdrop-blur-[var(--surface-glass-blur)] surface-glass-hover",
        shell,
      )}
    >
      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border/50 bg-white/80 text-muted-foreground shadow-sm backdrop-blur-sm dark:bg-white/10">
        {icon}
      </span>
      <div className="min-w-0">
        <p className={cn("text-xl font-semibold tabular-nums tracking-tight", value)}>{count}</p>
        <p className="truncate text-[11px] font-medium text-muted-foreground">{label}</p>
      </div>
    </div>
  );
}

function SignalCard({
  tone,
  icon,
  title,
  subtitle,
  count,
  action,
  children,
}: {
  tone: SignalTone;
  icon: ReactNode;
  title: string;
  subtitle: string;
  count: number;
  action?: ReactNode;
  children: ReactNode;
}) {
  const shell =
    tone === "critical"
      ? "border-destructive/35 bg-gradient-to-b from-destructive/[0.06] to-background"
      : tone === "warn"
        ? "border-amber-500/35 bg-gradient-to-b from-amber-500/[0.06] to-background"
        : tone === "ok"
          ? "border-emerald-500/25 bg-gradient-to-b from-emerald-500/[0.04] to-background"
          : "border-primary/25 bg-gradient-to-b from-primary/[0.05] to-background";

  const badge =
    tone === "critical"
      ? "bg-destructive/10 text-destructive border-destructive/20"
      : tone === "warn"
        ? "bg-amber-500/10 text-amber-800 dark:text-amber-200 border-amber-500/20"
        : tone === "ok"
          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20"
          : "bg-primary/10 text-primary border-primary/20";

  return (
    <section className={cn(ivyShellCard, "flex h-full flex-col border", shell)}>
      <div className="flex items-start justify-between gap-3 border-b border-border/50 px-4 py-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-white/70 shadow-sm backdrop-blur-sm dark:bg-white/10">
            {icon}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-foreground">{title}</h2>
              <Badge variant="outline" className={cn("tabular-nums text-[10px] font-semibold", badge)}>
                {count}
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
          </div>
        </div>
        {action}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-3">{children}</div>
    </section>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className={cn(ivySoftPanel, "flex flex-1 flex-col items-center justify-center gap-2 px-4 py-8 text-center")}>
      <CheckCircle2 className="h-5 w-5 text-emerald-600" />
      <p className="text-sm font-medium text-foreground">{message}</p>
    </div>
  );
}

function RowShell({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-border/60 bg-background/80 px-3 py-2.5 shadow-sm transition-colors hover:border-primary/35 hover:bg-primary/[0.03]">
      {children}
    </div>
  );
}

function CueButton({ hint }: { hint: string }) {
  return (
    <Button
      size="sm"
      variant="outline"
      className="h-7 shrink-0 rounded-full border-primary/35 bg-primary/12 px-2.5 text-[11px] font-medium text-primary shadow-sm hover:bg-primary/20 hover:border-primary/50"
      asChild
    >
      <Link href={`/ivy?view=workspace&instruct=${encodeURIComponent(hint)}`}>
        <Sparkles className="mr-1 h-3 w-3" />
        Cue
      </Link>
    </Button>
  );
}

/** Portfolio Watch body — embed in IVY workspace or use via /ivy?view=watch. */
export function IvyWatchPanel() {
  const { toast } = useToast();
  const { data: status } = useQuery<{ enabled: boolean }>({
    queryKey: ["/api/ivy/status"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/status")).json(),
  });

  const { data, isLoading } = useQuery<WatchPayload>({
    queryKey: ["/api/ivy/watch"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/watch")).json(),
    enabled: !!status?.enabled,
  });

  const { data: alertsPayload, isLoading: alertsLoading } = useQuery<{
    durableAlerts?: DurableAlert[];
    alerts?: DurableAlert[];
  }>({
    queryKey: ["/api/ivy/monitor/alerts", "watch"],
    queryFn: async () =>
      (await apiRequest("GET", "/api/ivy/monitor/alerts?listOnly=1&status=open,acknowledged,snoozed")).json(),
    enabled: !!status?.enabled,
  });

  const durableAlerts = alertsPayload?.durableAlerts || alertsPayload?.alerts || [];

  const snoozePresets = buildSnoozePresets();

  const alertMut = useMutation({
    mutationFn: async (input: {
      id: string;
      action: "acknowledge" | "snooze" | "dismiss";
      reason?: string;
      until?: string;
    }) => {
      if (input.action === "acknowledge") {
        return (await apiRequest("POST", `/api/ivy/monitor/alerts/${input.id}/acknowledge`, {})).json();
      }
      if (input.action === "snooze") {
        return (
          await apiRequest("POST", `/api/ivy/monitor/alerts/${input.id}/snooze`, {
            until: input.until || snoozePresets[0]?.until.toISOString(),
          })
        ).json();
      }
      return (
        await apiRequest("POST", `/api/ivy/monitor/alerts/${input.id}/dismiss`, {
          reason: input.reason || "Dismissed from Portfolio Watch",
        })
      ).json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/monitor/alerts"] });
      toast({ title: "Alert updated" });
    },
    onError: (e: any) =>
      toast({ variant: "destructive", title: "Alert action failed", description: e.message }),
  });

  if (status && !status.enabled) {
    return (
      <div className={cn(ivySoftPanel, "px-4 py-10 text-center space-y-2")} data-testid="ivy-watch">
        <p className="text-sm font-medium">Enable IVY to view watch signals</p>
        <Button variant="outline" asChild>
          <Link href="/settings?tab=ivy">Manage IVY</Link>
        </Button>
      </div>
    );
  }

  const expiries = data?.expiries || [];
  const unassigned = data?.unassigned || [];
  const repeated = data?.repeatedDefects || [];
  const blocked = data?.blockedDeps || [];
  const uneven = data?.workload?.uneven || [];
  const byAssignee = data?.workload?.byAssignee || [];
  const unassignedCount = data?.workload?.unassignedCount ?? unassigned.length;

  const expiredCount = expiries.filter((e) => e.status === "expired").length;
  const dueSoonCount = Math.max(0, expiries.length - expiredCount);

  return (
    <div className="space-y-5" data-testid="ivy-watch">
      {(isLoading || alertsLoading) && !data ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-16 rounded-xl" />
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-64 rounded-2xl" />
            ))}
          </div>
        </div>
      ) : (
        <>
          {durableAlerts.length > 0 ? (
            <section
              className={cn(ivyShellCard, "border border-border/70")}
              data-testid="ivy-watch-durable-alerts"
            >
              <div className={cn(ivyShellHeader, "flex flex-wrap items-center justify-between gap-2 px-4 py-3")}>
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 text-primary">
                    <Bell className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-semibold">Monitor alerts</h2>
                      <Badge
                        variant="outline"
                        className="rounded-full border-primary/25 bg-primary/10 text-[10px] font-semibold text-primary tabular-nums"
                      >
                        {durableAlerts.length}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Live safety and ops signals — Ack marks seen, not done
                    </p>
                  </div>
                </div>
                <Badge
                  variant="outline"
                  className="rounded-full border-amber-500/30 bg-amber-500/10 text-[10px] text-amber-800 dark:text-amber-200"
                >
                  Ack ≠ complete
                </Badge>
              </div>
              <ul className="divide-y divide-border/50">
                {durableAlerts.slice(0, 12).map((a) => {
                  const tone = alertSeverityTone(a.severity);
                  const rowShell =
                    tone === "critical"
                      ? "bg-gradient-to-r from-destructive/[0.04] to-transparent"
                      : tone === "warn"
                        ? "bg-gradient-to-r from-amber-500/[0.04] to-transparent"
                        : "bg-background/40";
                  const sevBadge =
                    tone === "critical"
                      ? "border-destructive/30 bg-destructive/10 text-destructive"
                      : tone === "warn"
                        ? "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-200"
                        : "border-primary/25 bg-primary/10 text-primary";
                  return (
                    <li
                      key={a.id}
                      className={cn(
                        "flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between",
                        rowShell,
                      )}
                    >
                      <div className="min-w-0 space-y-1.5">
                        <p className="text-sm font-semibold leading-snug text-foreground">{a.title}</p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {a.severity ? (
                            <Badge
                              variant="outline"
                              className={cn("rounded-full capitalize text-[10px] font-semibold", sevBadge)}
                            >
                              {a.severity}
                            </Badge>
                          ) : null}
                          {a.status ? (
                            <Badge
                              variant="outline"
                              className="rounded-full border-border/70 bg-muted/40 text-[10px] capitalize text-muted-foreground"
                            >
                              {a.status}
                            </Badge>
                          ) : null}
                          {a.category || a.alertKind ? (
                            <span className="text-[11px] text-muted-foreground">
                              {a.category || a.alertKind}
                            </span>
                          ) : null}
                        </div>
                        {a.detail ? (
                          <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                            {a.detail}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        {a.href ? (
                          <AlertActionBtn tone="open" asChild>
                            <Link href={a.href}>Open</Link>
                          </AlertActionBtn>
                        ) : null}
                        <AlertActionBtn
                          tone="ack"
                          disabled={alertMut.isPending}
                          onClick={() => alertMut.mutate({ id: a.id, action: "acknowledge" })}
                        >
                          Ack
                        </AlertActionBtn>
                        <select
                          className="h-7 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 text-[11px] font-medium text-amber-900 shadow-sm outline-none transition-colors hover:bg-amber-500/20 focus-visible:ring-2 focus-visible:ring-amber-500/30 dark:text-amber-100"
                          disabled={alertMut.isPending}
                          defaultValue=""
                          aria-label="Snooze alert"
                          data-testid={`ivy-snooze-select-${a.id}`}
                          onChange={(e) => {
                            const until = e.target.value;
                            if (!until) return;
                            alertMut.mutate({ id: a.id, action: "snooze", until });
                            e.target.value = "";
                          }}
                        >
                          <option value="" disabled>
                            Snooze…
                          </option>
                          {snoozePresets.map((p) => (
                            <option key={p.id} value={p.until.toISOString()}>
                              {p.label}
                            </option>
                          ))}
                        </select>
                        <AlertActionBtn
                          tone="dismiss"
                          disabled={alertMut.isPending}
                          onClick={() =>
                            alertMut.mutate({
                              id: a.id,
                              action: "dismiss",
                              reason: "Dismissed from Portfolio Watch",
                            })
                          }
                        >
                          Dismiss
                        </AlertActionBtn>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          <div className="flex flex-wrap gap-2.5" data-testid="ivy-watch-summary">
            <SummaryChip
              label="Expiries"
              count={expiries.length}
              tone={signalTone(expiredCount || expiries.length, expiredCount > 0 ? "critical" : "warn")}
              icon={<Clock3 className="h-3.5 w-3.5" />}
            />
            <SummaryChip
              label="Unassigned"
              count={unassignedCount}
              tone={signalTone(unassignedCount, "warn")}
              icon={<UserX className="h-3.5 w-3.5" />}
            />
            <SummaryChip
              label="Repeated defects"
              count={repeated.length}
              tone={signalTone(repeated.length, "warn")}
              icon={<Repeat className="h-3.5 w-3.5" />}
            />
            <SummaryChip
              label="Blocked"
              count={blocked.length}
              tone={signalTone(blocked.length, "critical")}
              icon={<PauseCircle className="h-3.5 w-3.5" />}
            />
            <SummaryChip
              label="Uneven load"
              count={uneven.length}
              tone={signalTone(uneven.length, "neutral")}
              icon={<Scale className="h-3.5 w-3.5" />}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <SignalCard
              tone={signalTone(expiredCount || expiries.length, expiredCount > 0 ? "critical" : "warn")}
              icon={<AlertTriangle className={cn("h-4 w-4", expiredCount > 0 ? "text-destructive" : "text-amber-600")} />}
              title="Expiries"
              subtitle={
                expiries.length === 0
                  ? "Nothing expiring in the next 30 days"
                  : `${expiredCount} expired · ${dueSoonCount} due soon`
              }
              count={expiries.length}
              action={
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 rounded-full border-primary/35 bg-primary/12 text-xs font-medium text-primary shadow-sm hover:bg-primary/20 hover:border-primary/50"
                  asChild
                >
                  <Link href="/ivy?view=workspace&instruct=list%20expiring%20compliance">
                    <Sparkles className="mr-1 h-3 w-3" />
                    List expiries
                  </Link>
                </Button>
              }
            >
              {expiries.length === 0 ? (
                <EmptyState message="No expiry signals" />
              ) : (
                expiries.slice(0, 12).map((e) => (
                  <RowShell key={e.id}>
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">
                          {e.documentType || e.id}
                        </p>
                        <p className="text-[11px] text-muted-foreground">{formatDate(e.expiryDate)}</p>
                      </div>
                      <Badge
                        variant={e.status === "expired" ? "destructive" : "outline"}
                        className="shrink-0 capitalize"
                      >
                        {e.status}
                      </Badge>
                    </div>
                  </RowShell>
                ))
              )}
            </SignalCard>

            <SignalCard
              tone={signalTone(unassignedCount, "warn")}
              icon={<UserPlus className="h-4 w-4 text-amber-600" />}
              title="Unassigned"
              subtitle={
                unassignedCount === 0
                  ? "Every open item has an owner"
                  : `${unassignedCount} open without owner`
              }
              count={unassignedCount}
            >
              {unassigned.length === 0 ? (
                <EmptyState message="All open work assigned" />
              ) : (
                unassigned.slice(0, 10).map((u) => (
                  <RowShell key={u.id}>
                    <div className="flex items-center justify-between gap-3">
                      <Link
                        href={u.href || "/maintenance"}
                        className="min-w-0 truncate text-sm font-medium text-foreground hover:text-primary hover:underline"
                      >
                        {u.title || u.id}
                      </Link>
                      {u.instructHint ? <CueButton hint={u.instructHint} /> : null}
                    </div>
                  </RowShell>
                ))
              )}
            </SignalCard>

            <SignalCard
              tone={signalTone(repeated.length, "warn")}
              icon={<Repeat className="h-4 w-4 text-amber-600" />}
              title="Repeated defects"
              subtitle="Same property + similar title (≥2 open)"
              count={repeated.length}
            >
              {repeated.length === 0 ? (
                <EmptyState message="No repeated open defects" />
              ) : (
                repeated.map((r, i) => (
                  <RowShell key={`${r.propertyId}-${i}`}>
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{r.title}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {r.count} open · property {r.propertyId || "—"}
                        </p>
                      </div>
                      {r.instructHint ? <CueButton hint={r.instructHint} /> : null}
                    </div>
                  </RowShell>
                ))
              )}
            </SignalCard>

            <SignalCard
              tone={signalTone(blocked.length, "critical")}
              icon={<PauseCircle className="h-4 w-4 text-destructive" />}
              title="Blocked / waiting"
              subtitle="Cases that are blocked or waiting"
              count={blocked.length}
            >
              {blocked.length === 0 ? (
                <EmptyState message="No blocked stage deps" />
              ) : (
                blocked.slice(0, 10).map((b, i) => (
                  <RowShell key={`${b.caseId}-${b.stageKey}-${i}`}>
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <p className="truncate text-sm font-medium text-foreground">
                          {b.stageLabel || b.stageKey}
                        </p>
                        {b.overdue ? (
                          <Badge variant="destructive" className="shrink-0 text-[10px]">
                            SLA overdue
                          </Badge>
                        ) : null}
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {b.status}
                        {b.waitingOn ? ` · ${b.waitingOn}` : ""}
                      </p>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 rounded-full border-primary/35 bg-primary/12 px-2.5 text-[11px] font-medium text-primary shadow-sm hover:bg-primary/20"
                        asChild
                      >
                        <Link href={`/ivy?case=${b.caseId}`}>Open case</Link>
                      </Button>
                    </div>
                  </RowShell>
                ))
              )}
            </SignalCard>

            <SignalCard
              tone={signalTone(uneven.length, "neutral")}
              icon={<Scale className="h-4 w-4 text-primary" />}
              title="Workload"
              subtitle="Uneven assignee load (heuristic)"
              count={uneven.length}
            >
              {uneven.length === 0 ? (
                <EmptyState message="No uneven load flagged" />
              ) : (
                <>
                  {uneven.map((w) => (
                    <RowShell key={w.userId}>
                      <div className="flex items-center justify-between gap-3">
                        <span className="truncate text-sm font-medium">{w.label}</span>
                        <Badge variant="outline" className="tabular-nums">
                          {w.openCount} open
                        </Badge>
                      </div>
                    </RowShell>
                  ))}
                  {byAssignee.length > 0 ? (
                    <div className={cn(ivySoftPanel, "mt-1 space-y-1.5 px-3 py-2.5")}>
                      <p className="text-xs font-semibold text-muted-foreground">
                        By assignee
                      </p>
                      <ul className="space-y-1 text-xs text-muted-foreground">
                        {byAssignee.slice(0, 8).map((w) => (
                          <li key={w.userId} className="flex justify-between gap-2">
                            <span className="truncate">{w.label}</span>
                            <span className="tabular-nums font-medium text-foreground">{w.openCount}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </>
              )}
            </SignalCard>
          </div>
        </>
      )}

      {data?.generatedAt ? (
        <p className="rounded-full border border-border/60 bg-muted/30 px-3 py-1.5 text-center text-[11px] text-muted-foreground">
          Snapshot {new Date(data.generatedAt).toLocaleString("en-GB", DATE_TIME)}
        </p>
      ) : null}
    </div>
  );
}

/** Legacy /ivy/watch bookmarks → unified IVY page. */
export default function IvyWatch() {
  const [, setLocation] = useLocation();
  useEffect(() => {
    setLocation("/ivy?view=watch");
  }, [setLocation]);
  return null;
}
