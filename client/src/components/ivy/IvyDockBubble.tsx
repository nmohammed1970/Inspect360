import type { ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Props = {
  eyebrow: string;
  title: ReactNode;
  hint?: string;
  onDismiss?: () => void;
  dismissLabel?: string;
  onBodyClick?: () => void;
  testId?: string;
  className?: string;
};

/**
 * Shared chrome for FAB dock announcements (attention + tips).
 * Same width, padding, eyebrow, dismiss control.
 */
export function IvyDockBubble({
  eyebrow,
  title,
  hint,
  onDismiss,
  dismissLabel = "Dismiss",
  onBodyClick,
  testId,
  className,
}: Props) {
  const body = (
    <>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-primary">{eyebrow}</p>
      <div className="mt-0.5 text-sm font-medium leading-snug line-clamp-2">{title}</div>
      {hint ? <p className="mt-0.5 text-[11px] text-muted-foreground">{hint}</p> : null}
    </>
  );

  return (
    <div
      className={cn(
        "w-[min(300px,calc(100vw-1.5rem))] rounded-2xl border border-border/80 bg-background shadow-xl",
        "px-3 py-2.5",
        className,
      )}
      data-testid={testId}
      role="status"
      aria-live="polite"
    >
      <div className="flex items-start gap-2">
        {onBodyClick ? (
          <button
            type="button"
            className="min-w-0 flex-1 cursor-pointer text-left"
            onClick={onBodyClick}
            data-testid={testId ? `${testId}-body` : undefined}
          >
            {body}
          </button>
        ) : (
          <div className="min-w-0 flex-1 text-left">{body}</div>
        )}
        {onDismiss ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 shrink-0 -mt-0.5 -mr-1"
            onClick={onDismiss}
            aria-label={dismissLabel}
            data-testid={testId ? `${testId}-dismiss` : undefined}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        ) : null}
      </div>
    </div>
  );
}
