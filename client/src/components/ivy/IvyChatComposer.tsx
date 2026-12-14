import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, Mic, Send, Wrench } from "lucide-react";
import { cn } from "@/lib/utils";

type Props = {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onToggleTools: () => void;
  disabled?: boolean;
  pending?: boolean;
  placeholder?: string;
  className?: string;
};

export function IvyChatComposer({
  value,
  onChange,
  onSubmit,
  onToggleTools,
  disabled,
  pending,
  placeholder = "Ask IVY anything in plain English…",
  className,
}: Props) {
  return (
    <form
      className={cn("flex items-end gap-1.5 border-t border-border/70 bg-background/95 px-3 py-2.5", className)}
      onSubmit={(e) => {
        e.preventDefault();
        if (!value.trim() || pending || disabled) return;
        onSubmit();
      }}
      data-testid="ivy-chat-composer"
    >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="shrink-0 text-xs text-muted-foreground hover:text-primary"
        onClick={onToggleTools}
        disabled={disabled || pending}
        data-testid="button-ivy-tools"
      >
        <Wrench className="h-3.5 w-3.5 mr-1" />
        Tools
      </Button>
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled || pending}
        className="flex-1 rounded-full border-border/80 bg-muted/40 h-10 text-sm"
        data-testid="input-ivy-message"
        aria-label="Message IVY"
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="shrink-0 text-muted-foreground"
        disabled
        title="Speak instead of typing (coming soon)"
        aria-label="Speak instead of typing (coming soon)"
      >
        <Mic className="h-4 w-4" />
      </Button>
      <Button
        type="submit"
        size="icon"
        disabled={!value.trim() || pending || disabled}
        className="shrink-0 rounded-full bg-primary hover:bg-primary/90"
        data-testid="button-ivy-send"
      >
        {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
      </Button>
    </form>
  );
}
