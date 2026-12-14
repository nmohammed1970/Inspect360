import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  History,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  Pencil,
  X,
} from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { ChatMarkdown } from "@/components/ChatMarkdown";
import { IvyCharacter } from "@/components/ivy/IvyCharacter";
import { IvyEntityCards, type IvyEvidenceSource } from "@/components/ivy/IvyEntityCards";
import { IvySuggestionChips } from "@/components/ivy/IvySuggestionChips";
import { IvyToolsMenu } from "@/components/ivy/IvyToolsMenu";
import { IvyChatComposer } from "@/components/ivy/IvyChatComposer";
import { defaultAskChips, type IvyPageContext } from "@/components/ivy/IvyPageContext";
import { useSidebar } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import { parseLabeledActFields, wantsDefaultsOrDone } from "@shared/ivyActFormCatalog";

export type IvyPanelMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: IvyEvidenceSource[];
  snapshotAt?: string;
  gaps?: string[];
};

type ConversationRow = {
  id: string;
  title?: string | null;
  updatedAt?: string;
};

type Props = {
  open: boolean;
  onClose: () => void;
  onMinimize: () => void;
  page: IvyPageContext;
  expanded: boolean;
  onToggleExpand: () => void;
  asksToday?: number | null;
};

const WIDTH_KEY = "ivy-de-panel-expanded";

export function IvyDigitalEmployeePanel({
  open,
  onClose,
  onMinimize,
  page,
  expanded,
  onToggleExpand,
  asksToday,
}: Props) {
  const { toast } = useToast();
  const { state: sidebarState, isMobile } = useSidebar();
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState<IvyPanelMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [toolsOpen, setToolsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [preview, setPreview] = useState<any>(null);
  /** Pending CRUD draft while IVY asks for missing required fields. */
  const [actDraft, setActDraft] = useState<{
    instruction: string;
    actionType: string;
    draftParams: Record<string, unknown>;
    fields: Array<{ field: string; label: string; hint?: string }>;
  } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  /** Expanded mode fills the main content area only — never covers the side menu. */
  const expandedLeft = isMobile
    ? "0px"
    : sidebarState === "collapsed"
      ? "var(--sidebar-width-icon, 3rem)"
      : "var(--sidebar-width, 16rem)";

  const { data: channelStatus } = useQuery<{
    heyteam?: { connected?: boolean; note?: string };
    sms?: { connected?: boolean; note?: string };
    summary?: string;
  }>({
    queryKey: ["/api/ivy/channels/status"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/channels/status")).json(),
    staleTime: 60_000,
  });

  const channelNote =
    channelStatus?.summary ||
    channelStatus?.heyteam?.note ||
    (channelStatus?.heyteam?.connected === false
      ? "HeyTeam/SMS not connected — connect when API contract verified."
      : null);

  const { data: conversations = [] } = useQuery<ConversationRow[]>({
    queryKey: ["/api/ivy/conversations"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/conversations")).json(),
    enabled: open && historyOpen,
  });

  const askMut = useMutation({
    mutationFn: async (text: string) => {
      const res = await apiRequest("POST", "/api/ivy/chat", {
        message: text,
        conversationId,
        history: messages.slice(-8).map((m) => ({ role: m.role, content: m.content })),
        pageLabel: page.label,
        contextType: page.contextType,
        contextId: page.contextId ?? null,
        pageKey: page.pageKey || undefined,
        location: page.query ? `${page.path}?${page.query}` : page.path || undefined,
      });
      return res.json();
    },
    onSuccess: (data, text) => {
      if (data.conversationId) setConversationId(data.conversationId);
      setMessages((prev) => [
        ...prev,
        { id: `${Date.now()}-u`, role: "user", content: text },
        {
          id: `${Date.now()}-a`,
          role: "assistant",
          content: data.response,
          sources: data.sources,
          snapshotAt: data.snapshotAt,
          gaps: data.gaps,
        },
      ]);
      setMessage("");
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/usage/today"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/conversations"] });
    },
    onError: (e: any) =>
      toast({ variant: "destructive", title: "IVY Ask failed", description: e.message }),
  });

  const loadConvMut = useMutation({
    mutationFn: async (id: string) => {
      const rows = await (await apiRequest("GET", `/api/ivy/conversations/${id}/messages`)).json();
      return { id, rows };
    },
    onSuccess: ({ id, rows }) => {
      setConversationId(id);
      setMessages(
        (rows || []).map((r: any, i: number) => ({
          id: r.id || `${id}-${i}`,
          role: r.role === "user" ? "user" : "assistant",
          content: r.content || "",
          sources: r.sourcesJson || undefined,
        })),
      );
      setHistoryOpen(false);
    },
  });

  const previewMut = useMutation({
    mutationFn: async (input: {
      instruction: string;
      hintParams?: Record<string, unknown>;
      userVisibleText?: string;
    }) => {
      const res = await (
        await apiRequest("POST", "/api/ivy/proposals/preview", {
          instruction: input.instruction,
          contextType: page.contextType,
          contextId: page.contextId,
          hintParams: input.hintParams,
        })
      ).json();
      return { ...res, _userText: input.userVisibleText || input.instruction, _instruction: input.instruction };
    },
    onSuccess: (data) => {
      const userText = String(data._userText || "");
      if (data.needsInput && Array.isArray(data.fields) && data.fields.length) {
        setActDraft({
          instruction: String(data._instruction || userText),
          actionType: String(data.actionType || ""),
          draftParams: (data.draftParams || {}) as Record<string, unknown>,
          fields: data.fields,
        });
        setPreview(null);
        setMessages((prev) => [
          ...prev,
          { id: `${Date.now()}-u`, role: "user", content: userText },
          {
            id: `${Date.now()}-a`,
            role: "assistant",
            content:
              data.message ||
              `I can do that — I still need: ${data.fields.map((f: any) => f.label).join(", ")}.`,
          },
        ]);
        setMessage("");
        return;
      }
      setActDraft(null);
      setPreview(data);
      setMessages((prev) => [
        ...prev,
        { id: `${Date.now()}-u`, role: "user", content: userText },
        {
          id: `${Date.now()}-a`,
          role: "assistant",
          content: `Here's a preview to ${data.proposal?.title || data.title || "run that action"}. Confirm below to proceed.`,
        },
      ]);
      setMessage("");
    },
    onError: (e: any) => {
      const msg = String(e?.message || "Preview failed");
      // Always surface in chat so the message isn't hidden under the panel chrome
      setMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-a`,
          role: "assistant",
          content: `I couldn't prepare that change: ${msg}`,
        },
      ]);
      setActDraft(null);
      toast({ variant: "destructive", title: "Preview failed", description: msg });
    },
  });

  const confirmMut = useMutation({
    mutationFn: async (proposalId: string) =>
      (await apiRequest("POST", `/api/ivy/proposals/${proposalId}/confirm`, {})).json(),
    onSuccess: (data) => {
      setPreview(null);
      setActDraft(null);
      const approved =
        !(data?.requiresApproval || data?.proposal?.requiresApproval);
      setMessages((prev) => [
        ...prev,
        {
          id: `${Date.now()}-a`,
          role: "assistant",
          content: approved
            ? "Done — I've queued that change. It should appear in the portfolio shortly."
            : "Sent for approval in Decision Centre.",
        },
      ]);
      toast({
        title: approved ? "IVY action queued" : "Sent for approval",
        description: data?.message || "Confirm completed.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/jobs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/decisions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/properties"] });
      queryClient.invalidateQueries({ queryKey: ["/api/blocks"] });
    },
    onError: (e: any) =>
      toast({ variant: "destructive", title: "Confirm failed", description: e.message }),
  });

  const submitMessage = (raw: string) => {
    const text = raw.trim();
    if (!text) return;

    const forbidden = detectForbiddenCrudClient(text);
    if (forbidden) {
      setMessages((prev) => [
        ...prev,
        { id: `${Date.now()}-u`, role: "user", content: text },
        { id: `${Date.now()}-a`, role: "assistant", content: forbidden },
      ]);
      setMessage("");
      setActDraft(null);
      return;
    }

    if (actDraft) {
      const hintParams: Record<string, unknown> = { ...actDraft.draftParams };
      const labeled = parseLabeledActFields(text);
      Object.assign(hintParams, labeled);
      if (wantsDefaultsOrDone(text)) {
        hintParams.acceptDefaults = true;
      }

      const missing = actDraft.fields.map((f) => f.field);
      if (Object.keys(labeled).length === 0 && !hintParams.acceptDefaults) {
        if (missing.length === 1 && missing[0] === "address") {
          hintParams.address = text.replace(/^(?:address\s*[:=]\s*)/i, "").trim();
        } else if (missing.length === 1 && missing[0] === "name") {
          hintParams.name = text.replace(/^(?:name\s*[:=]\s*)/i, "").trim();
        } else if (missing.length === 1 && missing[0] === "blockId") {
          hintParams.blockName = text.replace(/^(?:block\s*[:=]\s*)/i, "").trim();
        } else if (missing.length === 1 && missing[0] === "title") {
          hintParams.title = text.replace(/^(?:title\s*[:=]\s*)/i, "").trim();
        } else if (missing.length === 1 && missing[0] === "type") {
          hintParams.type = text.replace(/^(?:type\s*[:=]\s*)/i, "").trim();
        } else if (missing.length === 1 && missing[0] === "propertyId") {
          hintParams.propertyName = text.replace(/^(?:(?:unit|property|block)\s*[:=]\s*)/i, "").trim();
        } else if (missing.length === 1 && missing[0] === "scheduledDate") {
          hintParams.scheduledDate = text.replace(/^(?:date\s*[:=]\s*)/i, "").trim();
        }
      }

      const combined = `${actDraft.instruction}\n${text}`;
      previewMut.mutate({
        instruction: combined,
        hintParams,
        userVisibleText: text,
      });
      return;
    }

    if (isCrudInstructIntent(text)) {
      previewMut.mutate({ instruction: text, userVisibleText: text });
      return;
    }

    askMut.mutate(text);
  };

  // Scroll so the latest assistant reply starts at the top of the viewport (not the bottom).
  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    const viewport = root.querySelector("[data-radix-scroll-area-viewport]") as HTMLElement | null;
    if (!viewport) return;

    const alignAnchorToTop = () => {
      const anchor = viewport.querySelector(
        '[data-ivy-scroll-anchor="true"]',
      ) as HTMLElement | null;
      if (!anchor) {
        if (askMut.isPending) viewport.scrollTop = viewport.scrollHeight;
        return;
      }
      const delta = anchor.getBoundingClientRect().top - viewport.getBoundingClientRect().top - 8;
      viewport.scrollTop += delta;
    };

    const raf = requestAnimationFrame(() => requestAnimationFrame(alignAnchorToTop));
    const timer = window.setTimeout(alignAnchorToTop, 60);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [messages, preview, askMut.isPending]);

  useEffect(() => {
    try {
      sessionStorage.setItem(WIDTH_KEY, expanded ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, [expanded]);

  useEffect(() => {
    if (!open || !expanded) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onToggleExpand();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, expanded, onToggleExpand]);

  if (!open) return null;

  const chips = defaultAskChips(page.pageKey || page.contextType);
  const working = askMut.isPending || previewMut.isPending || confirmMut.isPending;

  const startNewChat = () => {
    setMessages([]);
    setConversationId(undefined);
    setPreview(null);
    setActDraft(null);
    setHistoryOpen(false);
    setToolsOpen(false);
  };

  return (
    <div
      className={cn(
        "fixed z-[99998] flex flex-col overflow-hidden border border-border/80 bg-background shadow-2xl",
        expanded
          ? "top-0 right-0 bottom-0 h-[100dvh] max-w-none rounded-none border-l"
          : "bottom-6 right-6 w-[min(520px,calc(100vw-1.5rem))] h-[min(720px,calc(100vh-3rem))] rounded-2xl",
      )}
      style={
        expanded
          ? { left: expandedLeft, width: "auto" }
          : undefined
      }
      data-testid="ivy-digital-employee-panel"
      data-expanded={expanded ? "true" : "false"}
      role="dialog"
      aria-modal={expanded ? true : undefined}
      aria-label="IVY Digital Employee"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 border-b border-border/70 bg-gradient-to-r from-primary/[0.06] via-background to-[color:var(--brand-mist)] px-3 py-2.5">
        <div className="flex min-w-0 items-start gap-2.5">
          <IvyCharacter state={working ? "working" : "idle"} size="md" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h2 className="text-sm font-semibold tracking-tight">IVY</h2>
              <span className="text-[10px] font-medium uppercase tracking-wide text-primary/90">
                Digital Employee
              </span>
            </div>
            {asksToday != null ? (
              <p className="text-[10px] text-muted-foreground mt-0.5">
                {asksToday} ask{asksToday === 1 ? "" : "s"} today
              </p>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            title="Past conversations"
            onClick={() => setHistoryOpen((v) => !v)}
            data-testid="button-ivy-history"
          >
            <History className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            title="Start new chat"
            onClick={startNewChat}
            data-testid="button-ivy-new-chat"
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            title={expanded ? "Exit full page" : "Expand to full page"}
            onClick={onToggleExpand}
            data-testid="button-ivy-expand"
            aria-pressed={expanded}
          >
            {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            title="Minimize to corner"
            onClick={() => {
              if (expanded) onToggleExpand();
              onMinimize();
            }}
            data-testid="button-ivy-minimize"
          >
            <Minus className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            title="Close"
            onClick={() => {
              if (expanded) onToggleExpand();
              onClose();
            }}
            data-testid="button-ivy-close"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Looking at */}
      <div className="border-b border-border/50 px-3 py-1.5">
        <button
          type="button"
          className="text-[11px] text-muted-foreground hover:text-primary"
          data-testid="ivy-looking-at"
        >
          Looking at: <span className="font-medium text-foreground">{page.label}</span>
        </button>
      </div>

      {historyOpen ? (
        <div className="border-b border-border/60 bg-muted/30 px-3 py-2 max-h-40 overflow-y-auto">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">
            Past conversations
          </p>
          {(conversations || []).length === 0 ? (
            <p className="text-xs text-muted-foreground">No saved chats yet.</p>
          ) : (
            <ul className="space-y-1">
              {conversations.slice(0, 12).map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className="w-full rounded-lg px-2 py-1.5 text-left text-xs hover:bg-primary/5"
                    onClick={() => loadConvMut.mutate(c.id)}
                    disabled={loadConvMut.isPending}
                  >
                    {c.title || "IVY conversation"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {/* Messages */}
      <ScrollArea className="flex-1 px-3 py-3" ref={scrollRef}>
        {messages.length === 0 ? (
          <div className="flex flex-col items-center text-center space-y-3 py-8">
            <IvyCharacter state="idle" size="xl" />
            <div>
              <p className="text-sm font-semibold">Just ask in plain English</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-[260px]">
                Hi, I&apos;m IVY — your digital employee for property operations. Answers cite evidence.
              </p>
            </div>
            <IvySuggestionChips
              chips={chips}
              onSelect={(chip) => askMut.mutate(chip)}
              disabled={askMut.isPending}
              className="justify-center"
            />
            <Link href="/ivy" className="text-xs text-primary hover:underline">
              Open workspace →
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {messages.map((m, index) => {
              const isLatestAssistant =
                m.role === "assistant" && index === messages.length - 1;
              const isLatestUserWhilePending =
                askMut.isPending && m.role === "user" && index === messages.length - 1;
              return (
              <div
                key={m.id}
                data-ivy-scroll-anchor={
                  isLatestAssistant || isLatestUserWhilePending ? "true" : undefined
                }
                className={cn("flex gap-2", m.role === "user" ? "flex-row-reverse" : "")}
              >
                {m.role === "assistant" ? (
                  <IvyCharacter state="idle" size="sm" />
                ) : (
                  <div className="h-8 w-8 shrink-0 rounded-full bg-primary/15 text-[10px] font-semibold text-primary flex items-center justify-center">
                    You
                  </div>
                )}
                <div
                  className={cn(
                    "max-w-[85%] rounded-2xl px-3 py-2 text-sm",
                    m.role === "user"
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted/80 border border-border/60",
                  )}
                >
                  {m.role === "assistant" ? (
                    <>
                      <ChatMarkdown content={m.content} />
                      {m.sources?.length ? <IvyEntityCards sources={m.sources} /> : null}
                      {m.sources?.length && m.snapshotAt ? (
                        <div className="mt-1.5 text-[10px] text-muted-foreground space-y-0.5">
                          <p>Snapshot · {new Date(m.snapshotAt).toLocaleString("en-GB")}</p>
                          {m.gaps?.length ? <p>Gaps: {m.gaps.slice(0, 2).join("; ")}</p> : null}
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <p className="whitespace-pre-wrap">{m.content}</p>
                  )}
                </div>
              </div>
            );
            })}
            {askMut.isPending ? (
              <div className="flex gap-2 items-center text-xs text-muted-foreground">
                <IvyCharacter state="working" size="sm" />
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                IVY is working…
              </div>
            ) : null}
          </div>
        )}

        {preview ? (
          <div className="mt-3 rounded-2xl border border-primary/20 bg-primary/[0.04] p-3 text-sm space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Preview</p>
            <p className="font-medium">{preview.proposal?.actionType || preview.actionType}</p>
            <ul className="list-disc pl-5 text-xs space-y-0.5">
              <li>
                Affected:{" "}
                {preview.proposal?.affectedRecordsJson?.length ?? preview.affectedCount ?? "—"}
              </li>
              <li>
                Cost:{" "}
                {preview.potentialCostMinor
                  ? `£${(preview.potentialCostMinor / 100).toFixed(2)}`
                  : "£0.00"}
              </li>
              <li>
                {preview.proposal?.requiresApproval ? "Requires Decision Centre" : "Employee can confirm"}
              </li>
            </ul>
            {preview.proposal?.rationale ? (
              <p className="text-xs text-muted-foreground">{preview.proposal.rationale}</p>
            ) : null}
            <div className="flex gap-2 pt-1">
              {preview.proposal?.id ? (
                <Button
                  size="sm"
                  onClick={() => confirmMut.mutate(preview.proposal.id)}
                  disabled={confirmMut.isPending}
                >
                  {preview.proposal.requiresApproval ? "Send for approval" : "Do it"}
                </Button>
              ) : null}
              <Button size="sm" variant="outline" onClick={() => setPreview(null)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : null}
      </ScrollArea>

      {messages.length > 0 ? (
        <div className="px-3 pb-1">
          <IvySuggestionChips
            chips={chips.slice(0, 3)}
            onSelect={(chip) => submitMessage(chip)}
            disabled={working}
          />
        </div>
      ) : null}

      <div className="relative">
        <IvyToolsMenu
          open={toolsOpen}
          onClose={() => setToolsOpen(false)}
          onAsk={(prompt) => submitMessage(prompt)}
          onInstruct={(instruction) =>
            previewMut.mutate({ instruction, userVisibleText: instruction })
          }
          channelNote={channelNote}
        />
        <IvyChatComposer
          value={message}
          onChange={setMessage}
          onSubmit={() => {
            if (!message.trim()) return;
            submitMessage(message.trim());
          }}
          onToggleTools={() => setToolsOpen((v) => !v)}
          pending={working}
          placeholder={
            actDraft
              ? `Reply with the ${actDraft.fields.map((f) => f.label.toLowerCase()).join(" / ")}…`
              : undefined
          }
        />
      </div>
    </div>
  );
}

/** Client-side mirror of server forbidden CRUD (contacts + team). */
export function detectForbiddenCrudClient(text: string): string | null {
  const t = String(text || "").toLowerCase();
  const mutating =
    /\b(add|create|delete|remove|update|edit|invite|hire|fire|deactivate|activate|rename|change|set)\b/.test(
      t,
    );
  if (!mutating) return null;
  if (/\bcontacts?\b/.test(t) || /\b(address\s*book|directory)\b/.test(t)) {
    return "I can't create, edit, or delete contacts. Use the Contacts page for that — it's outside what I'm allowed to change.";
  }
  if (
    (/\b(team\s*members?|staff|colleagues?)\b/.test(t) ||
      /\b(invite|role|permissions?|password)\b/.test(t) ||
      (/\b(team|staff|users?|members?)\b/.test(t) &&
        !/\b(work[\s-]?order|maintenance|inspection|property|unit|block)\b/.test(t)))
  ) {
    return "I can't manage team members, staff accounts, roles, or teams. Use Team settings for that — identity and access stay human-only.";
  }
  return null;
}

/** Detect ops CRUD so chat routes to Instruct preview (not Ask Q&A). */
export function isCrudInstructIntent(text: string): boolean {
  if (detectForbiddenCrudClient(text)) return false;
  const t = String(text || "").toLowerCase();
  const verb =
    /\b(add|create|delete|remove|update|edit|rename|change|set|assign|schedule|raise|open|log|book)\b/.test(
      t,
    );
  const noun =
    /\b(unit|units|propert(?:y|ies)|block|blocks|building|buildings|flat|flats|inspection|inspections|maintenance|repair|repairs|work[\s-]?order|work[\s-]?orders|compliance|certificate|certificates|tag|tags|case|cases)\b/.test(
      t,
    );
  return verb && noun;
}

/** Always start compact; expand is an explicit full-page action. */
export function readPanelExpandedDefault(): boolean {
  return false;
}
