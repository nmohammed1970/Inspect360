import { Link } from "wouter";
import { cn } from "@/lib/utils";
import { resolveAttentionHref } from "@shared/ivyAttentionHref";

export type IvyEvidenceSource = {
  type?: string;
  id?: string;
  label: string;
  href?: string;
  updatedAt?: string;
};

type Props = {
  sources: IvyEvidenceSource[];
  className?: string;
  limit?: number;
  onOpenRecord?: () => void;
};

function splitLabel(label: string): { badge?: string; title: string } {
  const parts = String(label || "")
    .split(/\s*[·•|]\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    return { badge: parts[0], title: parts.slice(1).join(" · ") };
  }
  return { title: label };
}

function typeTone(type?: string): string {
  const t = String(type || "").toLowerCase();
  if (t.includes("maint") || t.includes("urgent") || t.includes("safety")) {
    return "bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300";
  }
  if (t.includes("compliance") || t.includes("inspect")) {
    return "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200";
  }
  if (t.includes("finance") || t.includes("rent")) {
    return "bg-sky-100 text-sky-800 dark:bg-sky-950/40 dark:text-sky-200";
  }
  return "bg-primary/10 text-primary";
}

/** Charlie-style entity cards under an Ask answer. */
export function IvyEntityCards({ sources, className, limit = 8, onOpenRecord }: Props) {
  const items = (sources || []).filter((s) => s?.label).slice(0, limit);
  if (!items.length) return null;

  return (
    <ul className={cn("mt-3 space-y-2", className)} data-testid="ivy-entity-cards">
      {items.map((s, i) => {
        const { badge, title } = splitLabel(s.label);
        const key = `${s.id || s.href || s.label}-${i}`;
        const card = (
          <div
            className={cn(
              "rounded-2xl border border-border/70 bg-background px-3.5 py-3 shadow-sm",
              "transition-colors hover:border-primary/35 hover:bg-primary/[0.03]",
              s.href && "cursor-pointer",
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  {badge ? (
                    <span
                      className={cn(
                        "inline-flex rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                        typeTone(badge),
                      )}
                    >
                      {badge}
                    </span>
                  ) : null}
                  {s.type ? (
                    <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                      {s.type}
                    </span>
                  ) : null}
                </div>
                <p className="text-sm font-semibold leading-snug text-foreground">{title}</p>
                {s.updatedAt ? (
                  <p className="text-[11px] text-muted-foreground">
                    Updated {new Date(s.updatedAt).toLocaleString("en-GB")}
                  </p>
                ) : null}
              </div>
              {s.href ? (
                <span className="shrink-0 text-xs font-semibold text-primary pt-0.5">Open →</span>
              ) : null}
            </div>
          </div>
        );

        if (s.href) {
          const href = resolveAttentionHref({
            href: s.href,
            recordType: s.type,
            recordId: s.id,
          });
          return (
            <li key={key}>
              <Link
                href={href}
                onClick={() => onOpenRecord?.()}
                className="block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                {card}
              </Link>
            </li>
          );
        }
        return <li key={key}>{card}</li>;
      })}
    </ul>
  );
}
