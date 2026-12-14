import { Link } from "wouter";
import {
  ClipboardList,
  AlertTriangle,
  RefreshCw,
  Scale,
  MessageSquare,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type IvyToolAction =
  | { kind: "ask"; id: string; label: string; description: string; prompt: string; icon: LucideIcon }
  | { kind: "instruct"; id: string; label: string; description: string; instruction: string; icon: LucideIcon }
  | { kind: "link"; id: string; label: string; description: string; href: string; icon: LucideIcon }
  | {
      kind: "blocked";
      id: string;
      label: string;
      description: string;
      reason: string;
      icon: LucideIcon;
    };

type Props = {
  open: boolean;
  onClose: () => void;
  onAsk: (prompt: string) => void;
  onInstruct: (instruction: string) => void;
  channelNote?: string | null;
  className?: string;
};

export function buildIvyTools(channelNote?: string | null): IvyToolAction[] {
  const messageBlocked = !channelNote || /not connected|offline|stub|unavailable/i.test(channelNote);
  return [
    {
      kind: "ask",
      id: "overdue-insp",
      label: "Overdue inspections",
      description: "Summarise overdue inspections",
      prompt: "Summarise overdue inspections with counts and top items.",
      icon: ClipboardList,
    },
    {
      kind: "ask",
      id: "urgent-maint",
      label: "Urgent maintenance",
      description: "Show urgent open maintenance",
      prompt: "Show urgent maintenance that still needs attention.",
      icon: AlertTriangle,
    },
    {
      kind: "instruct",
      id: "refresh-briefing",
      label: "Refresh briefing",
      description: "Regenerate morning briefing",
      instruction: "Refresh the IVY morning briefing",
      icon: RefreshCw,
    },
    {
      kind: "instruct",
      id: "run-monitor",
      label: "Run monitor scan",
      description: "Scan for overdue and blocked work",
      instruction: "Run an IVY monitor scan for overdue and urgent exceptions",
      icon: Wrench,
    },
    {
      kind: "link",
      id: "decisions",
      label: "Decision Centre",
      description: "Review pending approvals",
      href: "/ivy/decisions",
      icon: Scale,
    },
    messageBlocked
      ? {
          kind: "blocked",
          id: "message-tenant",
          label: "Message tenant",
          description: "Outbound messaging",
          reason: channelNote || "HeyTeam/SMS not connected — connect when API contract verified.",
          icon: MessageSquare,
        }
      : {
          kind: "instruct",
          id: "message-tenant",
          label: "Message tenant",
          description: "Draft tenant message (preview)",
          instruction: "Prepare a tenant reminder preview for overdue items",
          icon: MessageSquare,
        },
  ];
}

export function IvyToolsMenu({
  open,
  onClose,
  onAsk,
  onInstruct,
  channelNote,
  className,
}: Props) {
  if (!open) return null;
  const tools = buildIvyTools(channelNote);

  return (
    <div
      className={cn(
        "absolute bottom-14 left-3 right-3 z-20 rounded-2xl border border-border/80 bg-background shadow-lg p-2 space-y-0.5",
        className,
      )}
      data-testid="ivy-tools-menu"
      role="menu"
    >
      {tools.map((tool) => {
        const Icon = tool.icon;
        const base =
          "flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left hover:bg-primary/[0.06] transition";
        if (tool.kind === "ask") {
          return (
            <button
              key={tool.id}
              type="button"
              role="menuitem"
              className={base}
              onClick={() => {
                onAsk(tool.prompt);
                onClose();
              }}
            >
              <Icon className="h-4 w-4 mt-0.5 text-primary shrink-0" />
              <span>
                <span className="block text-sm font-medium">{tool.label}</span>
                <span className="block text-[11px] text-muted-foreground">{tool.description}</span>
              </span>
            </button>
          );
        }
        if (tool.kind === "instruct") {
          return (
            <button
              key={tool.id}
              type="button"
              role="menuitem"
              className={base}
              onClick={() => {
                onInstruct(tool.instruction);
                onClose();
              }}
            >
              <Icon className="h-4 w-4 mt-0.5 text-primary shrink-0" />
              <span>
                <span className="block text-sm font-medium">{tool.label}</span>
                <span className="block text-[11px] text-muted-foreground">{tool.description}</span>
              </span>
            </button>
          );
        }
        if (tool.kind === "link") {
          return (
            <Link
              key={tool.id}
              href={tool.href}
              className={base}
              onClick={onClose}
              role="menuitem"
            >
              <Icon className="h-4 w-4 mt-0.5 text-primary shrink-0" />
              <span>
                <span className="block text-sm font-medium">{tool.label}</span>
                <span className="block text-[11px] text-muted-foreground">{tool.description}</span>
              </span>
            </Link>
          );
        }
        return (
          <div
            key={tool.id}
            role="menuitem"
            className={cn(base, "opacity-70 cursor-not-allowed")}
            title={tool.reason}
          >
            <Icon className="h-4 w-4 mt-0.5 text-muted-foreground shrink-0" />
            <span>
              <span className="block text-sm font-medium">{tool.label}</span>
              <span className="block text-[11px] text-muted-foreground">{tool.reason}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}
