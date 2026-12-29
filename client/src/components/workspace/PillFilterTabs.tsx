import { cn } from "@/lib/utils";

export type PillFilterTab = {
  id: string;
  label: string;
  count?: number;
};

type PillFilterTabsProps = {
  tabs: PillFilterTab[];
  value: string;
  onChange: (id: string) => void;
  className?: string;
  /** Optional test id prefix: `${prefix}-${tab.id}` */
  testIdPrefix?: string;
};

/** Solid-teal active pill filter row (template). */
export function PillFilterTabs({
  tabs,
  value,
  onChange,
  className,
  testIdPrefix = "pill-filter",
}: PillFilterTabsProps) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2",
        className,
      )}
      role="tablist"
    >
      {tabs.map((tab) => {
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            data-testid={`${testIdPrefix}-${tab.id}`}
            onClick={() => onChange(tab.id)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border min-h-[34px] px-3.5 py-1.5 text-[13px] font-semibold transition-colors",
              active
                ? "border-[#2FCBC3] bg-[#E4F8F6] text-foreground dark:bg-accent"
                : "border-input bg-white/70 text-muted-foreground dark:bg-card hover:border-primary/30 hover:text-foreground",
            )}
          >
            <span>{tab.label}</span>
            {typeof tab.count === "number" ? (
              <span
                className={cn(
                  "tabular-nums",
                  active ? "text-[#027A74]" : "text-muted-foreground",
                )}
              >
                {tab.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
