import { Children, useState, type ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type FilterToolbarProps = {
  children: ReactNode;
  className?: string;
  /** Optional trailing actions (clear, count) */
  end?: ReactNode;
  /**
   * How many filters are set. When given, phones show the first child (the search box)
   * and keep the rest behind one "Filters" button.
   */
  filterCount?: number;
};

/**
 * Compact filter bar — search + selects without heavy “Filters” section chrome.
 */
export function FilterToolbar({ children, className, end, filterCount }: FilterToolbarProps) {
  const [open, setOpen] = useState(false);
  const [search, ...filters] = Children.toArray(children);
  return (
    <div
      className={cn(
        "flex flex-col gap-2 rounded-xl border border-[color:var(--surface-glass-border)] bg-[color:var(--surface-glass)] p-3 shadow-card",
        "backdrop-blur-[var(--surface-glass-blur)] [-webkit-backdrop-filter:blur(var(--surface-glass-blur))]",
        "sm:flex-row sm:flex-wrap sm:items-center",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        {filterCount === undefined ? children : (
          <>
            <div className="flex min-w-0 gap-2 sm:contents">
              {search}
              <Button
                type="button"
                variant="outline"
                className="h-9 shrink-0 sm:hidden"
                aria-expanded={open}
                onClick={() => setOpen((shown) => !shown)}
                data-testid="button-toggle-filters"
              >
                <SlidersHorizontal className="h-4 w-4" aria-hidden />
                Filters{filterCount ? ` (${filterCount})` : ""}
              </Button>
            </div>
            <div className={cn("flex flex-col gap-2 sm:contents", !open && "max-sm:hidden")}>{filters}</div>
          </>
        )}
      </div>
      {end ? <div className="flex shrink-0 items-center gap-2 sm:ml-auto">{end}</div> : null}
    </div>
  );
}
