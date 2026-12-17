import { cn } from "@/lib/utils";

type Props = {
  chips: string[];
  onSelect: (chip: string) => void;
  disabled?: boolean;
  className?: string;
};

export function IvySuggestionChips({ chips, onSelect, disabled, className }: Props) {
  if (!chips.length) return null;
  return (
    <div
      className={cn("flex flex-wrap items-center gap-x-3 gap-y-1.5", className)}
      data-testid="ivy-suggestion-chips"
    >
      {chips.map((chip, i) => {
        const isPill = i === chips.length - 1 && chips.length > 1;
        return (
          <button
            key={chip}
            type="button"
            disabled={disabled}
            onClick={() => onSelect(chip)}
            className={cn(
              "text-xs transition-colors disabled:opacity-50",
              isPill
                ? "rounded-full border border-border/80 bg-background px-3 py-1 font-medium text-foreground hover:bg-muted/60"
                : "font-medium text-primary hover:underline underline-offset-2",
            )}
          >
            {chip}
          </button>
        );
      })}
    </div>
  );
}
