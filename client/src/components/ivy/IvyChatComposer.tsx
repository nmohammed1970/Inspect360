import { Button } from "@/components/ui/button";
import { Loader2, Mic, Plus, Send } from "lucide-react";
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
      className={cn(
        "border-t border-border/60 bg-background px-3 pt-2.5 pb-3 space-y-2",
        className,
      )}
      onSubmit={(e) => {
        e.preventDefault();
        if (!value.trim() || pending || disabled) return;
        onSubmit();
      }}
      data-testid="ivy-chat-composer"
    >
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            if (!value.trim() || pending || disabled) return;
            onSubmit();
          }
        }}
        placeholder={placeholder}
        disabled={disabled || pending}
        rows={2}
        className={cn(
          "w-full resize-none rounded-2xl border-0 bg-muted/50 px-3.5 py-3 text-sm",
          "placeholder:text-muted-foreground/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25",
          "disabled:opacity-60",
        )}
        data-testid="input-ivy-message"
        aria-label="Message IVY"
      />
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9 shrink-0 rounded-xl border-border/80 bg-background px-3 text-xs font-medium"
          onClick={onToggleTools}
          disabled={disabled || pending}
          data-testid="button-ivy-tools"
        >
          <Plus className="h-3.5 w-3.5 mr-1" />
          Tools
        </Button>
        <div className="flex-1" />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-9 w-9 shrink-0 rounded-xl text-muted-foreground"
          disabled
          title="Speak instead of typing (coming soon)"
          aria-label="Speak instead of typing (coming soon)"
        >
          <Mic className="h-4 w-4" />
        </Button>
        <Button
          type="submit"
          size="sm"
          disabled={!value.trim() || pending || disabled}
          className="h-9 shrink-0 rounded-xl px-4 bg-[color:var(--brand-teal-deep,#007e86)] hover:bg-[color:var(--brand-teal,#00bdb8)]"
          data-testid="button-ivy-send"
        >
          {pending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <>
              Send
              <Send className="h-3.5 w-3.5 ml-1.5 opacity-90" />
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
