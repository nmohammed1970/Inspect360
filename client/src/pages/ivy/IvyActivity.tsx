import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link, useSearch } from "wouter";
import { formatDistanceToNowStrict } from "date-fns";
import {
  Activity,
  AlertTriangle,
  Bell,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  FileText,
  Loader2,
  Mail,
  Package,
  PauseCircle,
  PoundSterling,
  Scale,
  Settings,
  ShieldCheck,
  Siren,
  Sparkles,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { IvyCharacter } from "@/components/ivy/IvyCharacter";
import { IvyStuckActions } from "@/components/ivy/IvyStuckActions";
import { IvyEntityLiveFlow } from "@/components/ivy/IvyEntityLiveFlow";
import { ivyShellCard, ivyShellHeader } from "@/components/ivy/ivyChrome";
import { apiRequest } from "@/lib/queryClient";
import { pagePad } from "@/lib/responsive";
import { cn } from "@/lib/utils";

type Area =
  | "repairs"
  | "compliance"
  | "rent"
  | "inspections"
  | "stock"
  | "alerts"
  | "decisions"
  | "briefing"
  | "messages"
  | "emergency"
  | "settings"
  | "other";

type ActivityItem = {
  id: string;
  at: string;
  area: Area;
  actor: "ivy" | "person";
  actorName: string | null;
  text: string;
  detail: string | null;
  href: string | null;
  tone: "info" | "good" | "warn" | "bad";
};

type FeedScope = { type: string; id: string; label: string; href: string | null };
type FeedPage = { items: ActivityItem[]; nextBefore: string | null; scope?: FeedScope | null };

type Routine = {
  key: string;
  label: string;
  cadence: string;
  lastRunAt: string | null;
  nextRunAt: string | null;
  running: boolean;
  paused: boolean;
  problem: string | null;
};

type NowPayload = {
  state: "paused" | "working" | "idle";
  headline: string;
  note: string | null;
  workersAlive: boolean;
  running: Array<{ id: string; label: string; since: string | null }>;
  queued: Array<{ id: string; label: string; runAt: string | null }>;
  waiting: { decisions: number; stuckActions: number; emergencies: number };
  today: {
    scans: number;
    problemsSpotted: number;
    alertsCleared: number;
    casesOpened: number;
    askedForOk: number;
    actionsCompleted: number;
    messagesSent: number;
    rentDrafts: number;
    emergencies: number;
  };
  schedule: Routine[];
  generatedAt: string;
};

const AREAS: Array<{ id: Area; label: string; icon: LucideIcon }> = [
  { id: "alerts", label: "Alerts and scans", icon: Bell },
  { id: "repairs", label: "Repairs", icon: Wrench },
  { id: "compliance", label: "Compliance", icon: ShieldCheck },
  { id: "rent", label: "Rent", icon: PoundSterling },
  { id: "inspections", label: "Inspections", icon: ClipboardCheck },
  { id: "decisions", label: "Decisions", icon: Scale },
  { id: "messages", label: "Messages and emails", icon: Mail },
  { id: "emergency", label: "Emergencies", icon: Siren },
  { id: "stock", label: "Stock", icon: Package },
  { id: "briefing", label: "Briefings", icon: FileText },
  { id: "settings", label: "Settings", icon: Settings },
  { id: "other", label: "Other", icon: Sparkles },
];
const AREA_ICON = Object.fromEntries(AREAS.map((a) => [a.id, a.icon])) as Record<Area, LucideIcon>;

const TONE_ICON: Record<ActivityItem["tone"], string> = {
  info: "bg-primary/10 text-primary",
  good: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  warn: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  bad: "bg-destructive/10 text-destructive",
};

const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long" });
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

function dayLabel(d: Date): string {
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (dayKey(d) === dayKey(today)) return "Today";
  if (dayKey(d) === dayKey(yesterday)) return "Yesterday";
  return dayFmt.format(d);
}

function ago(iso: string | null): string | null {
  if (!iso) return null;
  const then = new Date(iso);
  if (Math.abs(Date.now() - then.getTime()) < 10_000) return "just now";
  return `${formatDistanceToNowStrict(then)} ago`;
}

function until(iso: string | null): string | null {
  if (!iso) return null;
  const then = new Date(iso);
  if (then.getTime() - Date.now() < 10_000) return "any moment";
  return `in ${formatDistanceToNowStrict(then)}`;
}

const panel = "surface-glass-panel rounded-2xl p-4 sm:p-5";
const eyebrow = "text-[11px] font-semibold uppercase tracking-wider text-muted-foreground";

function WaitingRow({ href, count, label, tone }: { href: string; count: number; label: string; tone?: "bad" }) {
  if (!count) return null;
  return (
    <Link
      href={href}
      className={cn(
        "group flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm transition-colors",
        tone === "bad"
          ? "border-destructive/30 bg-destructive/5 text-destructive hover:bg-destructive/10"
          : "border-primary/25 bg-primary/5 text-foreground hover:bg-primary/10",
      )}
    >
      <span className="min-w-0">
        <span className="font-semibold tabular-nums">{count.toLocaleString()}</span> {label}
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 opacity-50 transition-transform group-hover:translate-x-0.5" aria-hidden />
    </Link>
  );
}

function NowColumn({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl border border-border/70 bg-background/50 p-3.5">
      <h3 className={cn(eyebrow, "mb-2.5 flex items-center gap-1.5")}>
        <Icon className="h-3.5 w-3.5" aria-hidden />
        {title}
      </h3>
      {children}
    </div>
  );
}

function NowLine({ icon, label, meta }: { icon: ReactNode; label: string; meta?: string | null }) {
  return (
    <li className="flex items-start gap-2.5">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span className="min-w-0">
        <span className="block text-sm leading-snug text-foreground">{label}</span>
        {meta ? <span className="block text-xs text-muted-foreground">{meta}</span> : null}
      </span>
    </li>
  );
}

function StatePill({ state }: { state: NowPayload["state"] }) {
  const look = {
    paused: { text: "Paused", dot: "bg-amber-500", box: "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300" },
    working: { text: "Working", dot: "bg-primary animate-pulse", box: "border-primary/35 bg-primary/10 text-primary" },
    idle: { text: "On watch", dot: "bg-emerald-500", box: "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" },
  }[state];
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium", look.box)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", look.dot)} aria-hidden />
      {look.text}
    </span>
  );
}

function RightNow({ now }: { now: NowPayload }) {
  const nothingWaiting = !now.waiting.decisions && !now.waiting.stuckActions && !now.waiting.emergencies;

  // "Doing now" is the routine whose scheduled time has arrived; "Up next" is whichever comes soonest after.
  // The two 15-second routines never stop, so they are shown as one standing line instead.
  const justRan = (r: Routine) => !!r.lastRunAt && Date.now() - new Date(r.lastRunAt).getTime() < 60_000;
  const isDue = (r: Routine) =>
    r.running || justRan(r) || (!!r.nextRunAt && new Date(r.nextRunAt).getTime() - Date.now() <= 10_000);
  const timed = now.schedule.filter((r) => !["jobs", "emergency"].includes(r.key) && !r.paused);
  const doing = timed.filter(isDue);
  const upNext = timed
    .filter((r) => !isDue(r) && r.nextRunAt)
    .sort((a, b) => String(a.nextRunAt).localeCompare(String(b.nextRunAt)));
  const jobsRunning = now.running.filter((job) => !job.id.startsWith("routine:"));
  const spinner = <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden />;
  const clock = <CalendarClock className="h-4 w-4 text-muted-foreground" aria-hidden />;

  return (
    <section className={cn(panel, "space-y-3")} data-testid="ivy-activity-now">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-foreground">Right now</h2>
        <span className="text-xs text-muted-foreground">Updated {ago(now.generatedAt)}</span>
      </div>
      {now.state === "paused" && now.note ? (
        <p className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          <PauseCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {now.note}
        </p>
      ) : null}
      {!now.workersAlive ? (
        <p className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          IVY&apos;s background work has not checked in for the last two minutes. If the server has just started, this
          clears by itself.
        </p>
      ) : null}

      <div className="grid gap-3 md:grid-cols-3">
        <NowColumn icon={Activity} title="Doing now">
          <ul className="space-y-2.5">
            {jobsRunning.map((job) => (
              <NowLine key={job.id} icon={spinner} label={job.label} meta={job.since ? `Started ${ago(job.since)}` : null} />
            ))}
            {doing.map((r) => (
              <NowLine
                key={r.key}
                icon={
                  r.running || !justRan(r) ? spinner : <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden />
                }
                label={r.label}
                meta={r.running ? "Running now" : justRan(r) ? `Finished ${ago(r.lastRunAt)}` : "Starting any moment"}
              />
            ))}
            <NowLine
              icon={
                <span className="relative flex h-4 w-4 items-center justify-center" aria-hidden>
                  <span className="absolute h-2.5 w-2.5 animate-ping rounded-full bg-primary/40" />
                  <span className="h-2 w-2 rounded-full bg-primary" />
                </span>
              }
              label="Watching for emergencies and approved actions"
              meta="Checks every 15 seconds"
            />
          </ul>
        </NowColumn>

        <NowColumn icon={CalendarClock} title="Up next">
          {now.queued.length || upNext.length ? (
            <ul className="space-y-2.5">
              {now.queued.slice(0, 3).map((job) => (
                <NowLine key={job.id} icon={clock} label={job.label} meta={until(job.runAt) || "As soon as possible"} />
              ))}
              {now.queued.length > 3 ? (
                <li className="pl-[26px] text-xs text-muted-foreground">and {now.queued.length - 3} more queued</li>
              ) : null}
              {upNext.slice(0, 3).map((r) => (
                <NowLine key={r.key} icon={clock} label={r.label} meta={until(r.nextRunAt)} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nothing scheduled while IVY is paused.</p>
          )}
        </NowColumn>

        <NowColumn icon={Scale} title="Waiting on you">
          {nothingWaiting ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden />
              Nothing. IVY has no questions for you.
            </p>
          ) : (
            <div className="space-y-2">
              <WaitingRow
                href="/dashboard"
                count={now.waiting.emergencies}
                label={now.waiting.emergencies === 1 ? "emergency unanswered" : "emergencies unanswered"}
                tone="bad"
              />
              <WaitingRow
                href="/ivy/decisions"
                count={now.waiting.decisions}
                label={now.waiting.decisions === 1 ? "decision to make" : "decisions to make"}
              />
              <WaitingRow
                href="/ivy/decisions"
                count={now.waiting.stuckActions}
                label={now.waiting.stuckActions === 1 ? "action didn't go through" : "actions didn't go through"}
                tone="bad"
              />
            </div>
          )}
        </NowColumn>
      </div>
    </section>
  );
}

function Schedule({ routines }: { routines: Routine[] }) {
  return (
    <section className={panel} data-testid="ivy-activity-schedule">
      <h2 className="text-base font-semibold text-foreground">Schedule</h2>
      <p className="mb-3 text-xs text-muted-foreground">What IVY does on her own, and when.</p>
      <ul className="space-y-1">
        {routines.map((r) => {
          const dot = r.running
            ? "bg-primary animate-pulse"
            : r.paused
              ? "bg-amber-500"
              : r.problem
                ? "bg-destructive"
                : "bg-emerald-500";
          const right = r.running
            ? "Running"
            : r.paused
              ? "Paused"
              : r.problem
                ? "Last run failed"
                : r.nextRunAt
                  ? until(r.nextRunAt)
                  : null;
          return (
            <li key={r.key} className="flex items-start gap-2.5 rounded-lg px-2 py-2 transition-colors hover:bg-primary/[0.04]">
              <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", dot)} aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate text-sm font-medium text-foreground">{r.label}</span>
                  {right ? (
                    <span
                      className={cn(
                        "shrink-0 text-xs tabular-nums",
                        r.problem && !r.running && !r.paused ? "font-medium text-destructive" : "text-muted-foreground",
                      )}
                    >
                      {right}
                    </span>
                  ) : null}
                </div>
                <div className="text-xs text-muted-foreground">
                  {r.cadence}
                  {r.lastRunAt ? ` · last ran ${ago(r.lastRunAt)}` : ""}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function TimelineRow({ item, last }: { item: ActivityItem; last: boolean }) {
  const Icon = AREA_ICON[item.area] || Sparkles;
  const body = (
    <>
      <span className="block text-sm leading-snug text-foreground">{item.text}</span>
      {item.detail ? <span className="mt-0.5 block text-xs text-muted-foreground">{item.detail}</span> : null}
    </>
  );
  return (
    <li className="flex items-stretch gap-3">
      <span className="w-10 shrink-0 pt-1.5 text-right text-xs tabular-nums text-muted-foreground">
        {timeFmt.format(new Date(item.at))}
      </span>
      {/* Icon with a rail running down to the next step. */}
      <span className="flex shrink-0 flex-col items-center">
        <span className={cn("flex h-7 w-7 items-center justify-center rounded-full", TONE_ICON[item.tone])}>
          <Icon className="h-3.5 w-3.5" aria-hidden />
        </span>
        {last ? null : <span className="my-1 w-px flex-1 bg-border" aria-hidden />}
      </span>
      <span className="flex min-w-0 flex-1 items-start justify-between gap-3 pb-4">
        {item.href ? (
          <Link href={item.href} className="group -mx-2 -my-1 block min-w-0 flex-1 rounded-lg px-2 py-1 transition-colors hover:bg-primary/[0.05]">
            {body}
          </Link>
        ) : (
          <span className="block min-w-0 flex-1">{body}</span>
        )}
        {item.actor === "person" ? (
          <span className="mt-0.5 shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            {item.actorName || "Team"}
          </span>
        ) : null}
      </span>
    </li>
  );
}

export default function IvyActivity() {
  // ?area=compliance opens the page filtered to one area; ?record=maintenance:<id> shows one record's steps.
  // Both are set by the Activity button in the IVY panel.
  const search = useSearch();
  const params = new URLSearchParams(search);
  const urlArea = params.get("area") || "";
  const record = params.get("record") || "";
  const [who, setWho] = useState<"" | "ivy" | "person">("");
  const [area, setArea] = useState<"" | Area>(AREAS.some((a) => a.id === urlArea) ? (urlArea as Area) : "");
  useEffect(() => {
    setArea(AREAS.some((a) => a.id === urlArea) ? (urlArea as Area) : "");
  }, [urlArea, record]);

  const { data: status } = useQuery<{ enabled: boolean }>({
    queryKey: ["/api/ivy/status"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/status")).json(),
  });
  const enabled = !!status?.enabled;

  const { data: now } = useQuery<NowPayload>({
    queryKey: ["/api/ivy/activity/now"],
    queryFn: async () =>
      (await apiRequest("GET", `/api/ivy/activity/now?tz=${encodeURIComponent(timeZone)}`)).json(),
    enabled,
    refetchInterval: 5_000,
  });

  const feed = useInfiniteQuery<FeedPage>({
    queryKey: ["/api/ivy/activity", who, area, record],
    initialPageParam: "",
    queryFn: async ({ pageParam }) => {
      const qs = new URLSearchParams({ tz: timeZone });
      if (pageParam) qs.set("before", String(pageParam));
      if (who) qs.set("actor", who);
      if (area) qs.set("area", area);
      if (record) qs.set("record", record);
      return (await apiRequest("GET", `/api/ivy/activity?${qs}`)).json();
    },
    getNextPageParam: (last) => last.nextBefore || undefined,
    enabled,
    refetchInterval: 20_000,
  });

  const days = useMemo(() => {
    const seen = new Set<string>();
    const items: ActivityItem[] = [];
    for (const page of feed.data?.pages || []) {
      for (const item of page.items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        items.push(item);
      }
    }
    // One record reads as a story, first step first. The general timeline is newest first.
    if (record) items.sort((a, b) => a.at.localeCompare(b.at));
    const groups: Array<{ key: string; label: string; items: ActivityItem[] }> = [];
    for (const item of items) {
      const d = new Date(item.at);
      const key = dayKey(d);
      const group = groups[groups.length - 1];
      if (group && group.key === key) group.items.push(item);
      else groups.push({ key, label: dayLabel(d), items: [item] });
    }
    return groups;
  }, [feed.data, record]);

  const scope = feed.data?.pages[0]?.scope || null;
  const flowProps = !scope
    ? null
    : scope.type === "maintenance"
      ? { maintenanceId: scope.id }
      : scope.type === "work_order"
        ? { workOrderId: scope.id }
        : scope.type === "inspection"
          ? { inspectionId: scope.id }
          : scope.type === "compliance"
            ? { complianceId: scope.id }
            : scope.type === "communications"
              ? { communicationCaseId: scope.id }
              : null;
  const earlierButton = feed.hasNextPage ? (
    <div className="my-3 flex justify-center">
      <Button variant="outline" size="sm" disabled={feed.isFetchingNextPage} onClick={() => feed.fetchNextPage()}>
        {feed.isFetchingNextPage ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
        {record ? "Show earlier steps" : "Show earlier activity"}
      </Button>
    </div>
  ) : null;

  if (status && !status.enabled) {
    return (
      <div className={cn("container mx-auto", pagePad)}>
        <PageHeader icon={Activity} title="IVY Activity" description="IVY is not enabled" />
      </div>
    );
  }

  return (
    <div className={cn("container mx-auto space-y-5", pagePad)} data-testid="ivy-activity">
      <div className={cn(ivyShellCard)}>
        <div className={cn(ivyShellHeader, "flex flex-wrap items-start justify-between gap-3 px-4 py-3")}>
          <div className="flex min-w-0 items-start gap-3 lg:min-w-[380px] lg:flex-1">
            <IvyCharacter
              state={now?.state === "paused" ? "paused" : now?.state === "working" ? "working" : "idle"}
              size="lg"
            />
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-primary">Digital Employee</p>
              <PageHeader
                icon={Activity}
                title="IVY Activity"
                description="What IVY is doing now, and everything she has done"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {now ? <StatePill state={now.state} /> : null}
            <Button variant="outline" asChild>
              <Link href="/ivy/decisions">Decision Centre</Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/ivy?view=watch">Portfolio Watch</Link>
            </Button>
          </div>
        </div>
      </div>

      {now ? <RightNow now={now} /> : <Skeleton className="h-44 rounded-2xl" />}

      <IvyStuckActions enabled={enabled} />

      <div className="grid items-start gap-5 lg:grid-cols-3">
        <section className={cn(panel, "lg:col-span-2")} data-testid="ivy-activity-timeline">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-foreground">{record ? "Step by step" : "Timeline"}</h2>
              <p className="text-xs text-muted-foreground">
                Done by IVY unless a person&apos;s name is shown.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-border bg-background/60 p-0.5" role="group" aria-label="Who did it">
                {(
                  [
                    ["", "Everything"],
                    ["ivy", "IVY"],
                    ["person", "People"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setWho(id)}
                    aria-pressed={who === id}
                    className={cn(
                      "rounded-md px-3 py-1 text-xs font-medium transition-colors",
                      who === id
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <select
                className="h-8 rounded-lg border border-border bg-background/60 px-2 text-xs text-foreground"
                value={area}
                onChange={(e) => setArea(e.target.value as "" | Area)}
                aria-label="Filter by area"
              >
                <option value="">All areas</option>
                {AREAS.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {record ? (
            <div
              className="mb-4 rounded-xl border border-primary/25 bg-primary/5 px-3.5 py-3"
              data-testid="ivy-activity-record"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="min-w-0 text-sm text-foreground">
                  Every step for{" "}
                  {scope?.href ? (
                    <Link href={scope.href} className="font-semibold text-primary hover:underline">
                      {scope.label}
                    </Link>
                  ) : (
                    <span className="font-semibold">{scope?.label || "this record"}</span>
                  )}
                  , first to latest.
                </p>
                <Link href="/ivy/activity" className="text-xs font-medium text-primary hover:underline">
                  Show all activity
                </Link>
              </div>
              {flowProps ? <IvyEntityLiveFlow {...flowProps} className="mt-2" /> : null}
            </div>
          ) : null}
          {record ? earlierButton : null}

          {feed.isLoading ? (
            <div className="space-y-3">
              {[0, 1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-10 rounded-lg" />
              ))}
            </div>
          ) : feed.isError ? (
            <p className="py-10 text-center text-sm text-destructive">
              Could not load the timeline. It will try again shortly.
            </p>
          ) : days.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              {who || area
                ? "Nothing matches these filters."
                : record
                  ? "Nothing has been recorded for this record yet."
                  : "IVY has not done anything yet."}
            </p>
          ) : (
            days.map((day) => (
              <div key={day.key} className="mt-5 first:mt-0">
                <div className="mb-3 flex items-center gap-3">
                  <h3 className={eyebrow}>{day.label}</h3>
                  <span className="h-px flex-1 bg-border" aria-hidden />
                </div>
                <ul>
                  {day.items.map((item, index) => (
                    <TimelineRow key={item.id} item={item} last={index === day.items.length - 1} />
                  ))}
                </ul>
              </div>
            ))
          )}

          {record ? null : earlierButton}
        </section>

        {now ? <Schedule routines={now.schedule} /> : <Skeleton className="h-64 rounded-2xl" />}
      </div>
    </div>
  );
}
