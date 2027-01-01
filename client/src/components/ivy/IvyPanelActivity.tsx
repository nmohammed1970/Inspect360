import { useMemo } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  ArrowLeft,
  Bell,
  ClipboardCheck,
  ExternalLink,
  FileText,
  Loader2,
  Mail,
  Package,
  PoundSterling,
  Scale,
  Settings,
  ShieldCheck,
  Siren,
  Sparkles,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest } from "@/lib/queryClient";
import { cn } from "@/lib/utils";

/**
 * IVY's activity shown inside the chat panel, in place of the conversation.
 * Read-only: same feed as the full Activity page, scoped to the page the operator is on.
 */

type ActivityItem = {
  id: string;
  at: string;
  area: string;
  actor: "ivy" | "person";
  actorName: string | null;
  text: string;
  detail: string | null;
  href: string | null;
  tone: "info" | "good" | "warn" | "bad";
};
type FeedPage = {
  items: ActivityItem[];
  nextBefore: string | null;
  scope?: { label: string } | null;
};

const AREA_ICON: Record<string, LucideIcon> = {
  alerts: Bell,
  repairs: Wrench,
  compliance: ShieldCheck,
  rent: PoundSterling,
  inspections: ClipboardCheck,
  decisions: Scale,
  messages: Mail,
  emergency: Siren,
  stock: Package,
  briefing: FileText,
  settings: Settings,
};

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

type Props = {
  /** Link to the full Activity page for this page, e.g. /ivy/activity?record=maintenance:123 */
  href: string;
  pageLabel: string;
  onBack: () => void;
  /** Called when the operator follows a link out of the list. */
  onNavigate?: () => void;
};

export function IvyPanelActivity({ href, pageLabel, onBack, onNavigate }: Props) {
  const params = new URLSearchParams(href.split("?")[1] || "");
  const record = params.get("record") || "";
  const area = params.get("area") || "";

  const feed = useInfiniteQuery<FeedPage>({
    queryKey: ["/api/ivy/activity", "panel", area, record],
    initialPageParam: "",
    queryFn: async ({ pageParam }) => {
      const qs = new URLSearchParams({ tz: timeZone });
      if (pageParam) qs.set("before", String(pageParam));
      if (area) qs.set("area", area);
      if (record) qs.set("record", record);
      return (await apiRequest("GET", `/api/ivy/activity?${qs}`)).json();
    },
    getNextPageParam: (last) => last.nextBefore || undefined,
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
    // One record reads as a story, first step first. Otherwise newest first.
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

  const scopeLabel = feed.data?.pages[0]?.scope?.label;
  const scoped = Boolean(record || area);
  const subtitle = record
    ? `Every step for ${scopeLabel || pageLabel}, first to latest`
    : area
      ? `What IVY has done for ${pageLabel}, newest first`
      : "Everything IVY has done, newest first";

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-muted/30" data-testid="ivy-panel-activity">
      <div className="flex items-center gap-2 border-b border-border/60 bg-background px-3 py-2">
        <Button
          type="button"
          size="sm"
          className="h-8 shrink-0 gap-1.5 rounded-lg"
          onClick={onBack}
          data-testid="button-ivy-activity-back"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Back to chat
        </Button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">IVY activity</p>
          <p className="truncate text-[11px] text-muted-foreground">{subtitle}</p>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
        {feed.isLoading ? (
          <div className="space-y-3">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-10 w-full rounded-lg" />
            ))}
          </div>
        ) : feed.isError ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            IVY's activity could not be loaded.{" "}
            <button type="button" className="font-medium text-primary hover:underline" onClick={() => feed.refetch()}>
              Try again
            </button>
          </p>
        ) : days.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {scoped ? `IVY has not recorded anything for ${scopeLabel || pageLabel} yet.` : "IVY has not recorded anything yet."}
          </p>
        ) : (
          days.map((day) => (
            <section key={day.key} className="mb-3">
              <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                {day.label}
              </h4>
              <ol>
                {day.items.map((item, index) => {
                  const Icon = AREA_ICON[item.area] || Sparkles;
                  const last = index === day.items.length - 1;
                  const body = (
                    <>
                      <span className="block text-[13px] leading-snug text-foreground">{item.text}</span>
                      {item.detail ? (
                        <span className="mt-0.5 block text-xs text-muted-foreground">{item.detail}</span>
                      ) : null}
                      <span className="mt-0.5 block text-[11px] tabular-nums text-muted-foreground">
                        {timeFmt.format(new Date(item.at))}
                        {item.actor === "person" ? ` · ${item.actorName || "Team"}` : " · IVY"}
                      </span>
                    </>
                  );
                  return (
                    <li key={item.id} className="flex items-stretch gap-2.5">
                      <span className="flex shrink-0 flex-col items-center">
                        <span
                          className={cn(
                            "flex h-6 w-6 items-center justify-center rounded-full",
                            TONE_ICON[item.tone] || TONE_ICON.info,
                          )}
                        >
                          <Icon className="h-3 w-3" aria-hidden />
                        </span>
                        {last ? null : <span className="my-1 w-px flex-1 bg-border" aria-hidden />}
                      </span>
                      <span className="min-w-0 flex-1 pb-3">
                        {item.href ? (
                          <Link
                            href={item.href}
                            onClick={onNavigate}
                            className="-mx-1.5 -my-0.5 block rounded-md px-1.5 py-0.5 transition-colors hover:bg-primary/[0.06]"
                          >
                            {body}
                          </Link>
                        ) : (
                          body
                        )}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))
        )}

        {feed.hasNextPage ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mb-2 w-full rounded-lg"
            disabled={feed.isFetchingNextPage}
            onClick={() => feed.fetchNextPage()}
          >
            {feed.isFetchingNextPage ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
            {record ? "Show more steps" : "Show earlier activity"}
          </Button>
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-border/60 bg-background px-3 py-2">
        <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 rounded-lg" onClick={onBack}>
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
          Back to chat
        </Button>
        <Link
          href={href}
          onClick={onNavigate}
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
          data-testid="link-ivy-activity-full"
        >
          Open full activity page
          <ExternalLink className="h-3 w-3" aria-hidden />
        </Link>
      </div>
    </div>
  );
}
