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
import { cn } from "@/lib/utils";

const SESSION_HIDE_KEY = "ivy-panel-priorities-hidden";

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

type Props = {
  items: DockAttentionItem[];
  onAsk?: (prompt: string) => void;
  className?: string;
  /** Cap visible cards (default 8). */
  maxItems?: number;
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
  const hrefBit = item.href ? ` Record: ${item.href}.` : "";
  return (
    `For this organisation's ${domain}: explain the ${item.severity} ${kind} ` +
    `"${item.title}" and what I should do next. ` +
    `Include current status and recommended actions.${hrefBit}`
  );
}

/**
 * Charlie-style priority cards shown when the Digital Employee panel opens.
 * Ask IVY = send a chat prompt about that finding (explain / next steps).
 */
export function IvyLivePriorities({ items, onAsk, className, maxItems = 8 }: Props) {
  const { toast } = useToast();
  const snoozePresets = buildSnoozePresets();
  const [hidden, setHidden] = useState<Set<string>>(() => readHidden());

  const reviewItems = items.filter((i) => {
    if (hidden.has(i.id)) return false;
    const s = String(i.severity || "").toLowerCase();
    return s !== "info" && s !== "low";
  });
  const visibleCap = Math.max(1, maxItems);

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
        {reviewItems.slice(0, visibleCap).map((item) => {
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
                  {String(item.severity || "medium")}
                </span>
                <p className="text-sm font-semibold leading-snug text-foreground">{item.title}</p>
                <p className="text-[11px] text-muted-foreground capitalize">
                  {item.scope} · {item.source}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={item.href || "/ivy"}
                  className="inline-flex h-8 items-center rounded-lg bg-[color:var(--brand-teal-deep,#007e86)] px-3 text-xs font-medium text-white hover:bg-[color:var(--brand-teal,#00bdb8)]"
                >
                  Open →
                </Link>
                {onAsk ? (
                  <button
                    type="button"
                    className="inline-flex h-8 items-center gap-1 px-1.5 text-xs font-medium text-primary hover:underline"
                    title="Ask IVY to explain this finding and suggest next steps"
                    onClick={() => onAsk(buildAskAboutFindingPrompt(item))}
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

      {reviewItems.length > 8 ? (
        <p className="text-[11px] text-muted-foreground text-center">
          +{reviewItems.length - 8} more — open workspace for the full list
        </p>
      ) : null}
    </div>
  );
}
