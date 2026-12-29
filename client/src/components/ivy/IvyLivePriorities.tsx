import { SHORT_DATE } from "@/lib/dates";
import { useState } from "react";
import { Link } from "wouter";
import { useMutation } from "@tanstack/react-query";
import { AlarmClock, MessageSquare, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { buildSnoozePresets } from "@/components/ivy/ivySnoozePresets";
import type { DockAttentionItem } from "@/components/ivy/ivyDockQueue";
import { resolveAttentionHref } from "@shared/ivyAttentionHref";
import { cn } from "@/lib/utils";

const SESSION_HIDE_KEY = "ivy-panel-priorities-hidden";
const PAGE_SIZE = 10;

function readHidden(): Set<string> {
  try {
    const raw = sessionStorage.getItem(SESSION_HIDE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch {
    return new Set();
  }
}

function writeHidden(ids: Set<string>) {
  try {
    sessionStorage.setItem(SESSION_HIDE_KEY, JSON.stringify([...ids]));
  } catch {
    /* ignore */
  }
}

function severityTone(severity: string): string {
  const s = String(severity || "").toLowerCase();
  if (s === "safety" || s === "urgent" || s === "high") {
    return "bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300";
  }
  if (s === "medium") {
    return "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200";
  }
  return "bg-muted text-muted-foreground";
}

function priorityLabel(item: DockAttentionItem): string {
  if (item.priority) return String(item.priority);
  const s = String(item.severity || "").toLowerCase();
  if (s === "safety" || s === "urgent") return "Critical";
  if (s === "high") return "High";
  if (s === "medium") return "Medium";
  return "Low";
}

function formatDue(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-GB", SHORT_DATE);
}

type Props = {
  items: DockAttentionItem[];
  /** How many there are in all, when the list is only the most pressing ones. */
  total?: number;
  onAsk?: (prompt: string, item: DockAttentionItem) => void;
  /** Close the IVY panel so the opened record is visible. */
  onOpenRecord?: () => void;
  className?: string;
  /** First page size. More loads the next batch of this size. */
  pageSize?: number;
  /** Change this when the user moves to another page so the list starts at 10 again. */
  resetKey?: string;
};

/** Prompt that passes Ask guardrails and grounds the finding in org ops. */
export function buildAskAboutFindingPrompt(item: DockAttentionItem): string {
  const domain =
    item.scope === "compliance"
      ? "compliance"
      : item.scope === "finance"
        ? "rent and finance"
        : item.scope === "maintenance"
          ? "maintenance"
          : "portfolio operations";
  const kind = item.source === "alert" ? "monitor alert" : "priority";
  return (
    `For this organisation's ${domain}: explain the ${item.severity} ${kind} ` +
    `"${item.title}" and what I should do next. ` +
    `Include current status and recommended actions.`
  );
}

/**
 * Charlie-style priority cards shown when the Digital Employee panel opens.
 * Ask IVY = send a chat prompt about that finding (explain / next steps).
 */
export function IvyLivePriorities({
  items,
  total,
  onAsk,
  onOpenRecord,
  className,
  pageSize = PAGE_SIZE,
  resetKey = "",
}: Props) {
  const { toast } = useToast();
  const snoozePresets = buildSnoozePresets();
  const [hidden, setHidden] = useState<Set<string>>(() => readHidden());
  const batchSize = Math.max(1, pageSize);
  const [visibleCount, setVisibleCount] = useState(batchSize);
  const [seenResetKey, setSeenResetKey] = useState(resetKey);

  if (seenResetKey !== resetKey) {
    setSeenResetKey(resetKey);
    setVisibleCount(batchSize);
  }

  const reviewItems = items.filter((i) => !hidden.has(i.id));
  const shownCount = seenResetKey !== resetKey ? batchSize : visibleCount;
  const visibleItems = reviewItems.slice(0, shownCount);
  const remaining = Math.max(0, reviewItems.length - visibleItems.length);
  const notListed = Math.max(0, (total ?? 0) - items.length);

  const hideLocally = (id: string) => {
    const next = new Set(hidden);
    next.add(id);
    setHidden(next);
    writeHidden(next);
  };

  const alertMut = useMutation({
    mutationFn: async (input: {
      id: string;
      action: "snooze" | "dismiss";
      until?: string;
      reason?: string;
    }) => {
      if (input.action === "snooze") {
        return (
          await apiRequest("POST", `/api/ivy/monitor/alerts/${input.id}/snooze`, {
            until: input.until || snoozePresets[0]?.until.toISOString(),
          })
        ).json();
      }
      return (
        await apiRequest("POST", `/api/ivy/monitor/alerts/${input.id}/dismiss`, {
          reason: input.reason || "Dismissed from IVY panel",
        })
      ).json();
    },
    onSuccess: (_data, vars) => {
      hideLocally(vars.id);
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/attention"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/monitor/alerts"] });
    },
    onError: (e: Error) =>
      toast({ variant: "destructive", title: "Could not update alert", description: e.message }),
  });

  const dismissItem = (item: DockAttentionItem) => {
    if (item.source === "alert") {
      alertMut.mutate({
        id: item.id,
        action: "dismiss",
        reason: "Dismissed from IVY panel priorities",
      });
      return;
    }
    hideLocally(item.id);
  };

  if (reviewItems.length === 0) return null;

  return (
    <div className={cn("w-full text-left space-y-2.5", className)} data-testid="ivy-live-priorities">
      <ul className="space-y-2.5">
        {visibleItems.map((item) => {
          const isAlert = item.source === "alert";
          return (
            <li
              key={item.id}
              className="relative rounded-2xl border border-border/70 bg-background px-3.5 py-3 pr-16 shadow-sm space-y-2.5"
              data-testid={`ivy-live-priority-${item.id}`}
            >
              <div className="absolute top-2 right-2 flex items-center gap-0.5">
                {isAlert ? (
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-amber-700 hover:bg-amber-500/10"
                        disabled={alertMut.isPending}
                        aria-label={`Snooze ${item.title}`}
                        data-testid={`ivy-live-snooze-${item.id}`}
                      >
                        <AlarmClock className="h-3.5 w-3.5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      sideOffset={6}
                      className="z-[80] min-w-[10rem]"
                    >
                      {snoozePresets.map((p) => (
                        <DropdownMenuItem
                          key={p.id}
                          onSelect={() =>
                            alertMut.mutate({
                              id: item.id,
                              action: "snooze",
                              until: p.until.toISOString(),
                            })
                          }
                        >
                          {p.label}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground hover:text-foreground"
                  disabled={alertMut.isPending}
                  onClick={() => dismissItem(item)}
                  aria-label={`Dismiss ${item.title}`}
                  data-testid={`ivy-live-dismiss-${item.id}`}
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>

              <div className="min-w-0 space-y-1">
                <span
                  className={cn(
                    "inline-flex rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                    severityTone(item.severity),
                  )}
                >
                  {priorityLabel(item)}
                </span>
                <p className="text-sm font-semibold leading-snug text-foreground">{item.title}</p>
                <p className="text-[11px] text-muted-foreground">
                  {[(item.module || item.scope)?.replace(/_/g, " "), item.relatedLabel, item.status?.replace(/_/g, " "), formatDue(item.dueAt)]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {item.reason ? (
                  <p className="text-xs text-muted-foreground leading-snug">{item.reason}</p>
                ) : null}
                {item.recommendedAction ? (
                  <p className="text-xs text-foreground/80 leading-snug">{item.recommendedAction}</p>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={resolveAttentionHref(item)}
                  onClick={() => onOpenRecord?.()}
                  className="inline-flex h-8 items-center rounded-lg bg-[color:var(--brand-teal-deep,#007e86)] px-3 text-xs font-medium text-white hover:bg-[color:var(--brand-teal,#00bdb8)]"
                >
                  Open →
                </Link>
                {onAsk ? (
                  <button
                    type="button"
                    className="inline-flex h-8 items-center gap-1 px-1.5 text-xs font-medium text-primary hover:underline"
                    title="Ask IVY to explain this finding and suggest next steps"
                    onClick={() => onAsk(buildAskAboutFindingPrompt(item), item)}
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Ask IVY
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      {remaining > 0 ? (
        <Button
          type="button"
          variant="outline"
          className="h-8 w-full rounded-lg text-xs"
          onClick={() => setVisibleCount((count) => count + batchSize)}
          data-testid="ivy-live-priorities-more"
        >
          More ({remaining + notListed} remaining)
        </Button>
      ) : notListed > 0 ? (
        <p className="text-center text-xs text-muted-foreground">
          {notListed} less pressing {notListed === 1 ? "item is" : "items are"} not shown here.
        </p>
      ) : null}
    </div>
  );
}
