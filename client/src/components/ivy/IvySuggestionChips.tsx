import { Button } from "@/components/ui/button";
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
    <div className={cn("flex flex-wrap gap-1.5", className)} data-testid="ivy-suggestion-chips">
      {chips.map((chip) => (
        <Button
          key={chip}
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          className="h-auto rounded-full border-primary/20 bg-background/80 px-3 py-1 text-xs font-normal text-foreground hover:bg-primary/5 hover:border-primary/35"
          onClick={() => onSelect(chip)}
        >
          {chip}
        </Button>
      ))}
    </div>
  );
}
