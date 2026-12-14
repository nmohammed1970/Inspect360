import { Link } from "wouter";
import { cn } from "@/lib/utils";

export type IvyEvidenceSource = {
  type?: string;
  id?: string;
  label: string;
  href?: string;
};

type Props = {
  sources: IvyEvidenceSource[];
  className?: string;
  limit?: number;
};

/** Charlie-style entity cards under an Ask answer — Inspect360 brand chrome. */
export function IvyEntityCards({ sources, className, limit = 8 }: Props) {
  const items = (sources || []).filter((s) => s?.label).slice(0, limit);
  if (!items.length) return null;

  return (
    <ul className={cn("mt-2 space-y-1.5", className)} data-testid="ivy-entity-cards">
      {items.map((s, i) => {
        const body = (
          <div className="surface-glass-row px-3 py-2 text-left shadow-sm hover:border-primary/30">
            <p className="text-sm font-medium text-foreground leading-snug">{s.label}</p>
            {s.type ? (
              <p className="text-[11px] text-muted-foreground mt-0.5 capitalize">{s.type}</p>
            ) : null}
          </div>
        );
        const key = `${s.id || s.href || s.label}-${i}`;
        if (s.href) {
          return (
            <li key={key}>
              <Link href={s.href} className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded-xl">
                {body}
              </Link>
            </li>
          );
        }
        return <li key={key}>{body}</li>;
      })}
    </ul>
  );
}
