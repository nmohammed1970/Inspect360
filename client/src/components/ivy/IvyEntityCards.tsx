import { DATE_TIME } from "@/lib/dates";
import { Link } from "wouter";
import { cn } from "@/lib/utils";
import { resolveAttentionHref } from "@shared/ivyAttentionHref";

export type IvyEvidenceSource = {
  type?: string;
  id?: string;
  label: string;
  href?: string;
  updatedAt?: string;
  propertyId?: string;
  blockId?: string;
  propertyName?: string;
  propertyHref?: string;
};

function internalPath(href?: string | null): string | null {
  const value = String(href || "");
  return /^\/(?!\/)/.test(value) ? value : null;
}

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
        const recordHref = s.href
          ? resolveAttentionHref({
              href: s.href,
              recordType: s.type,
              recordId: s.id,
              propertyId: s.propertyId,
            })
          : null;
        const propertyHref =
          internalPath(s.propertyHref) ||
          (s.propertyId ? `/properties/${encodeURIComponent(s.propertyId)}` : null) ||
          (s.blockId ? `/blocks/${encodeURIComponent(s.blockId)}` : null);
        const propertyName = s.propertyName || null;
        const titleNode =
          propertyHref && propertyName && title.includes(propertyName) ? (
            <>
              {title.slice(0, title.indexOf(propertyName))}
              <Link
                href={propertyHref}
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenRecord?.();
                }}
                className="text-primary underline underline-offset-2"
              >
                {propertyName}
              </Link>
              {title.slice(title.indexOf(propertyName) + propertyName.length)}
            </>
          ) : (
            title
          );
        const card = (
          <div
            className={cn(
              "rounded-2xl border border-border/70 bg-background px-3.5 py-3 shadow-sm",
              "transition-colors hover:border-primary/35 hover:bg-primary/[0.03]",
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
                    <span className="text-xs font-medium text-muted-foreground">
                      {s.type.replace(/_/g, " ")}
                    </span>
                  ) : null}
                </div>
                <p className="text-sm font-semibold leading-snug text-foreground">{titleNode}</p>
                {propertyHref && propertyName && !title.includes(propertyName) ? (
                  <Link
                    href={propertyHref}
                    onClick={() => onOpenRecord?.()}
                    className="inline-block text-xs font-medium text-primary underline underline-offset-2"
                  >
                    {propertyName}
                  </Link>
                ) : null}
                {s.updatedAt ? (
                  <p className="text-[11px] text-muted-foreground">
                    Updated {new Date(s.updatedAt).toLocaleString("en-GB", DATE_TIME)}
                  </p>
                ) : null}
              </div>
              {recordHref ? (
                <Link
                  href={recordHref}
                  onClick={() => onOpenRecord?.()}
                  className="shrink-0 text-xs font-semibold text-primary pt-0.5"
                >
                  Open →
                </Link>
              ) : null}
            </div>
          </div>
        );

        return <li key={key}>{card}</li>;
      })}
    </ul>
  );
}
