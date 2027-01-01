import { DATE_TIME } from "@/lib/dates";
import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Activity,
  ChevronDown,
  ChevronUp,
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
import { tidyIvyReply } from "@/lib/ivyReply";
import { IvyCharacter } from "@/components/ivy/IvyCharacter";
import { deriveIvyMood, moodToCharacterState } from "@/components/ivy/deriveIvyMood";
import { IvyEntityCards, type IvyEvidenceSource } from "@/components/ivy/IvyEntityCards";
import { IvySuggestionChips } from "@/components/ivy/IvySuggestionChips";
import { IvyToolsMenu } from "@/components/ivy/IvyToolsMenu";
import { IvyChatComposer } from "@/components/ivy/IvyChatComposer";
import { IvyOperatorMaintenanceIntake } from "@/components/ivy/IvyOperatorMaintenanceIntake";
import { IvyInspectionActForm } from "@/components/ivy/IvyInspectionActForm";
import {
  displayOperatorMaintenanceMessage,
  intakeFromMessages,
  isOperatorMaintenanceLogIntent,
  type OperatorMaintenanceIntakeUi,
} from "@/lib/operatorIvyMaintenance";
import { IvyPanelActivity } from "@/components/ivy/IvyPanelActivity";
import { IvyLivePriorities } from "@/components/ivy/IvyLivePriorities";
import { defaultAskChips, ivyActivityHrefForPage, type IvyPageContext } from "@/components/ivy/IvyPageContext";
import type { DockAttentionItem } from "@/components/ivy/ivyDockQueue";
import { useSidebar } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import { parseLabeledActFields, wantsDefaultsOrDone } from "@shared/ivyActFormCatalog";
import {
  IVY_CARRY_OUT_INSPECTION_REPLY,
  isCarryOutInspectionIntent,
} from "@shared/ivyInspectionCarryOut";
import {
  detectForbiddenCrudDomain,
  formatForbiddenCrudReply,
  isActCrudIntent,
} from "@shared/ivyCommandIntent";

function displayAskUserMessage(text: string): string {
  return String(text || "")
    .replace(/\s*Record:\s*\/\S+\.?$/i, "")
    .trim() || text;
}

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
  /** Live attention items from GET /api/ivy/attention — shown on open, no AI. */
  attentionItems?: DockAttentionItem[];
  /** How many there are in all; the list itself is capped. */
  attentionTotal?: number;
  attentionLoading?: boolean;
  /** Text another page asked to put in the box, such as a suggestion from Portfolio Watch. */
  seed?: { text: string; at: number } | null;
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
  attentionItems = [],
  attentionTotal,
  attentionLoading = false,
  seed = null,
}: Props) {
  const { toast } = useToast();
  const { isMobile } = useSidebar();
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (seed?.text) setMessage(seed.text);
  }, [seed]);
  const [messages, setMessages] = useState<IvyPanelMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [maintenanceIntake, setMaintenanceIntake] = useState<OperatorMaintenanceIntakeUi | null>(null);
  const [uploadedImage, setUploadedImage] = useState<string | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  /** Shows IVY's activity in the panel in place of the chat. */
  const [activityOpen, setActivityOpen] = useState(false);
  /** While chatting, attention stays as a compact bar so it never covers messages. */
  const [attentionExpanded, setAttentionExpanded] = useState(false);
  const [preview, setPreview] = useState<any>(null);
  /** Pending CRUD draft while IVY asks for missing required fields. */
  const [actDraft, setActDraft] = useState<{
    instruction: string;
    actionType: string;
    draftParams: Record<string, unknown>;
    fields: Array<{ field: string; label: string; hint?: string }>;
  } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  /** Charlie-style dock: fixed right width; expand widens but never covers the left nav. */
  const panelWidthPx = isMobile ? "100vw" : expanded ? "min(720px, calc(100vw - 16rem))" : "480px";

  const { data: channelStatus } = useQuery<{
    tenantMessaging?: { connected?: boolean; note?: string };
    sms?: { connected?: boolean; note?: string };
    summary?: string;
  }>({
    queryKey: ["/api/ivy/channels/status"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/channels/status")).json(),
    staleTime: 60_000,
  });

  /** Informational only — Message tenant is always available via communications inbox. */
  const channelNote =
    channelStatus?.tenantMessaging?.note || channelStatus?.summary || null;

  const { data: conversations = [] } = useQuery<ConversationRow[]>({
    queryKey: ["/api/ivy/conversations"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/conversations")).json(),
    enabled: open && historyOpen,
  });

  const { data: emailSettings } = useQuery<{
    offeredAt?: string | null;
    orgEmailDigestsEnabled?: boolean;
  }>({
    queryKey: ["/api/ivy/emails"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/emails")).json(),
    enabled: open,
    staleTime: 60_000,
  });
  const showEmailOffer =
    open &&
    !!emailSettings &&
    !emailSettings.offeredAt &&
    !!emailSettings.orgEmailDigestsEnabled;

  const askMut = useMutation({
    mutationFn: async (
      input: string | { text: string; imageUrl?: string | null; finding?: DockAttentionItem | null },
    ) => {
      const text = typeof input === "string" ? input : input.text;
      const imageUrl = typeof input === "string" ? uploadedImage : input.imageUrl ?? uploadedImage;
      const finding = typeof input === "string" ? null : input.finding || null;
      const res = await apiRequest("POST", "/api/ivy/chat", {
        message: text,
        imageUrl: imageUrl || undefined,
        finding: finding || undefined,
        conversationId,
        // The question itself is already on screen; send only what came before it.
        history: (messages[messages.length - 1]?.role === "user" ? messages.slice(0, -1) : messages).slice(-8).map((m) => ({ role: m.role, content: m.content })),
        pageLabel: page.label,
        contextType: page.contextType,
        contextId: page.contextId ?? null,
        pageKey: page.pageKey || undefined,
        location: page.query ? `${page.path}?${page.query}` : page.path || undefined,
      });
      return res.json();
    },
    // Show the question straight away instead of with the answer.
    onMutate: (input) => {
      const id = `${Date.now()}-u`;
      const text = typeof input === "string" ? input : input.text;
      setMessages((prev) => [
        ...prev,
        { id, role: "user", content: displayAskUserMessage(text) },
      ]);
      setMessage("");
      return { id };
    },
    onSuccess: (data, input, context) => {
      const text = typeof input === "string" ? input : input.text;
      if (data.conversationId) setConversationId(data.conversationId);
      setMaintenanceIntake(data.maintenanceIntake || null);
      setUploadedImage(null);
      setMessages((prev) => [
        ...prev.map((m) =>
          m.id === context?.id
            ? {
                ...m,
                content: displayAskUserMessage(
                  displayOperatorMaintenanceMessage(text, data.maintenanceIntake),
                ),
              }
            : m,
        ),
        {
          id: `${Date.now()}-a`,
          role: "assistant",
          content: data.response,
          sources: data.sources,
          snapshotAt: data.snapshotAt,
          gaps: data.gaps,
        },
      ]);
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/usage/today"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/conversations"] });
    },
    onError: (e: any, input, context) => {
      // Put the question back in the box so it can be sent again.
      setMessages((prev) => prev.filter((m) => m.id !== context?.id));
      if (typeof input === "string") setMessage(input);
      toast({ variant: "destructive", title: "IVY Ask failed", description: e.message });
    },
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
      setMaintenanceIntake(intakeFromMessages(rows || []));
      setUploadedImage(null);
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
    setActivityOpen(false);

    const forbiddenDomain = detectForbiddenCrudDomain(text);
    if (forbiddenDomain) {
      setMessages((prev) => [
        ...prev,
        { id: `${Date.now()}-u`, role: "user", content: text },
        { id: `${Date.now()}-a`, role: "assistant", content: formatForbiddenCrudReply(forbiddenDomain) },
      ]);
      setMessage("");
      setActDraft(null);
      return;
    }

    if (isCarryOutInspectionIntent(text, page.contextType)) {
      setMessages((prev) => [
        ...prev,
        { id: `${Date.now()}-u`, role: "user", content: text },
        { id: `${Date.now()}-a`, role: "assistant", content: IVY_CARRY_OUT_INSPECTION_REPLY },
      ]);
      setMessage("");
      setActDraft(null);
      return;
    }

    const intakeActive =
      maintenanceIntake?.status === "intake" || maintenanceIntake?.status === "awaiting_confirm";
    if (intakeActive || isOperatorMaintenanceLogIntent(text)) {
      askMut.mutate(text);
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

    if (isActCrudIntent(text)) {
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

  /** Push app content left (Charlie parity) — do not cover nav/main. */
  useEffect(() => {
    const root = document.documentElement;
    if (!open) {
      root.removeAttribute("data-ivy-open");
      root.style.removeProperty("--ivy-panel-width");
      return;
    }
    root.setAttribute("data-ivy-open", "true");
    root.style.setProperty("--ivy-panel-width", panelWidthPx);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      root.removeAttribute("data-ivy-open");
      root.style.removeProperty("--ivy-panel-width");
      window.removeEventListener("keydown", onKey);
    };
  }, [open, panelWidthPx, onClose]);

  if (!open) return null;

  const chips = defaultAskChips(page.pageKey || page.contextType);
  const activityHref = ivyActivityHrefForPage(page);
  const reviewItems = attentionItems;
  const reviewTotal = Math.max(attentionTotal ?? 0, reviewItems.length);
  const hasReviewItems = reviewItems.length > 0;
  const sectionName = page.label?.trim() || "this section";
  const clearTitle =
    sectionName.toLowerCase() === "dashboard"
      ? "Nothing urgent on the Dashboard"
      : `Nothing urgent in ${sectionName}`;
  const working = askMut.isPending || previewMut.isPending || confirmMut.isPending;
  const inspectionActOpen =
    actDraft?.actionType === "create_inspection" ||
    actDraft?.actionType === "assign_inspection" ||
    actDraft?.actionType === "schedule_inspection";
  const sendLocked = working || inspectionActOpen;
  const panelMood = deriveIvyMood({
    pending: working,
    error: askMut.isError || previewMut.isError || confirmMut.isError,
    justSucceeded: confirmMut.isSuccess && !working,
  });
  const panelCharState = moodToCharacterState(panelMood);

  const startNewChat = () => {
    setActivityOpen(false);
    setMessages([]);
    setConversationId(undefined);
    setMaintenanceIntake(null);
    setMessage("");
    setUploadedImage(null);
    setPreview(null);
    setActDraft(null);
    setHistoryOpen(false);
    setToolsOpen(false);
    setAttentionExpanded(false);
  };

  const closeChat = () => {
    startNewChat();
    onClose();
  };

  return (
    <div
      className={cn(
        "ivy-de-sidebar fixed top-0 right-0 bottom-0 z-[55] flex h-[100dvh] flex-col overflow-hidden",
        "border-l border-border/80 bg-background shadow-2xl rounded-none",
      )}
      style={{ width: panelWidthPx }}
      data-testid="ivy-digital-employee-panel"
      data-expanded={expanded ? "true" : "false"}
      role="complementary"
      aria-label="IVY Digital Employee"
    >
      {/* Header — Charlie-clean */}
      <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-background px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <IvyCharacter state={panelCharState} size="md" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="text-base font-semibold leading-tight tracking-tight text-foreground">IVY</h2>
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-emerald-500"
                title={
                  asksToday != null
                    ? `Online · ${asksToday} ask${asksToday === 1 ? "" : "s"} today`
                    : "Online"
                }
                aria-label="Online"
              />
            </div>
            <p
              className="mt-0.5 truncate text-xs text-muted-foreground"
              title={page.blurb || undefined}
              data-testid="ivy-looking-at"
            >
              {page.label}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn("h-8 w-8 text-muted-foreground", activityOpen && "bg-primary/10 text-primary")}
            title={
              activityOpen
                ? "Back to chat"
                : activityHref.includes("?")
                  ? `What IVY has done: ${page.label}`
                  : "What IVY has done"
            }
            aria-label={activityOpen ? "Back to chat" : "IVY activity for this page"}
            aria-pressed={activityOpen}
            onClick={() => {
              setHistoryOpen(false);
              setToolsOpen(false);
              setActivityOpen((v) => !v);
            }}
            data-testid="button-ivy-activity"
          >
            <Activity className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground"
            title="Past conversations"
            onClick={() => {
              setActivityOpen(false);
              setHistoryOpen((v) => !v);
            }}
            data-testid="button-ivy-history"
          >
            <History className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground"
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
            className="h-8 w-8 text-muted-foreground"
            title={expanded ? "Narrow panel" : "Widen panel"}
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
            className="h-8 w-8 text-muted-foreground"
            title="Minimize to corner"
            onClick={onMinimize}
            data-testid="button-ivy-minimize"
          >
            <Minus className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground"
            title="Close chat"
            onClick={closeChat}
            data-testid="button-ivy-close"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {showEmailOffer ? (
        <div
          className="border-b border-border/60 bg-primary/[0.04] px-3 py-2 text-xs space-y-1.5"
          data-testid="ivy-email-offer"
        >
          <p className="font-medium">Want morning or urgent IVY emails?</p>
          <p className="text-muted-foreground">
            Optional digests to your account email. You can change this anytime in Manage IVY.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              className="h-7"
              onClick={async () => {
                try {
                  await apiRequest("PUT", "/api/ivy/emails", {
                    morningEnabled: true,
                    markOffered: true,
                    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                  });
                  queryClient.invalidateQueries({ queryKey: ["/api/ivy/emails"] });
                  toast({ title: "Morning emails enabled" });
                } catch (e: any) {
                  toast({
                    variant: "destructive",
                    title: "Could not save",
                    description: e.message,
                  });
                }
              }}
            >
              Yes, mornings
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-7"
              onClick={async () => {
                try {
                  await apiRequest("PUT", "/api/ivy/emails", { markOffered: true });
                  queryClient.invalidateQueries({ queryKey: ["/api/ivy/emails"] });
                } catch {
                  /* ignore */
                }
              }}
            >
              No thanks
            </Button>
          </div>
        </div>
      ) : null}

      {historyOpen ? (
        <div className="border-b border-border/60 bg-muted/30 px-3 py-2 max-h-40 overflow-y-auto">
          <p className="text-xs font-semibold text-muted-foreground mb-1.5">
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

      {/* While chatting: compact attention bar above messages (never covers the thread) */}
      {hasReviewItems && messages.length > 0 ? (
        <div
          className="shrink-0 border-b border-border/50 bg-background/95 px-3 py-2"
          data-testid="ivy-panel-attention-strip"
        >
          <button
            type="button"
            className="flex w-full items-center justify-between gap-2 rounded-lg px-1.5 py-1 text-left text-xs font-medium text-foreground hover:bg-muted/60"
            onClick={() => setAttentionExpanded((v) => !v)}
            aria-expanded={attentionExpanded}
          >
            <span>
              {reviewTotal} still {reviewTotal === 1 ? "needs" : "need"} attention
            </span>
            {attentionExpanded ? (
              <ChevronUp className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            )}
          </button>
          {attentionExpanded ? (
            <div className="mt-2 max-h-36 overflow-y-auto overscroll-contain pr-0.5">
              <IvyLivePriorities
                items={reviewItems}
                total={reviewTotal}
                resetKey={`${page.pageKey || ""}:${page.path || ""}:${page.contextId || ""}:${page.query || ""}`}
                onAsk={(prompt, item) => askMut.mutate({ text: prompt, finding: item })}
                onOpenRecord={onClose}
              />
            </div>
          ) : null}
        </div>
      ) : null}

      {activityOpen ? (
        <IvyPanelActivity
          href={activityHref}
          pageLabel={page.label?.trim() || "this page"}
          onBack={() => setActivityOpen(false)}
          onNavigate={() => setActivityOpen(false)}
        />
      ) : null}

      {/* Chat stays mounted while activity is shown, so the conversation and scroll position survive. */}
      <div className={activityOpen ? "hidden" : "contents"}>
      {/* Messages */}
      <ScrollArea className="flex-1 bg-muted/30 px-4 py-4" ref={scrollRef}>
        {messages.length === 0 ? (
          <div
            className={cn(
              "flex flex-col space-y-3",
              hasReviewItems ? "items-stretch" : "items-center text-center py-10",
            )}
          >
            {hasReviewItems ? (
              <>
                <div className="flex gap-2.5 items-start">
                  <div className="h-7 w-7 shrink-0 rounded-full bg-[color:var(--brand-teal-deep,#007e86)] text-[11px] font-bold text-white flex items-center justify-center mt-0.5">
                    I
                  </div>
                  <div className="min-w-0 flex-1 rounded-2xl border border-border/60 bg-background px-3.5 py-3 shadow-sm space-y-3">
                    <p className="text-sm text-foreground leading-relaxed">
                      Here&apos;s what needs a look right now. Open an item, or ask me in plain
                      English.
                    </p>
                    <IvyLivePriorities
                      items={reviewItems}
                      total={reviewTotal}
                      resetKey={`${page.pageKey || ""}:${page.path || ""}:${page.contextId || ""}:${page.query || ""}`}
                      onAsk={(prompt, item) => askMut.mutate({ text: prompt, finding: item })}
                      onOpenRecord={onClose}
                    />
                  </div>
                </div>
                <IvySuggestionChips
                  chips={chips}
                  onSelect={(chip) => askMut.mutate(chip)}
                  disabled={askMut.isPending}
                  className="pl-9"
                />
              </>
            ) : (
              <>
                <IvyCharacter state="idle" size="xl" />
                <div>
                  <p className="text-sm font-semibold">
                    {attentionLoading ? `Checking ${sectionName}…` : clearTitle}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1 max-w-[280px]">
                    {attentionLoading
                      ? "Looking for anything that needs attention on this page."
                      : `No open issues need attention in ${sectionName}. Ask me if you want a closer look.`}
                  </p>
                </div>
                <IvySuggestionChips
                  chips={chips}
                  onSelect={(chip) => askMut.mutate(chip)}
                  disabled={askMut.isPending}
                  className="justify-center"
                />
                <Link href="/ivy/decisions" className="text-xs text-primary hover:underline">
                  Open Decision Centre →
                </Link>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-3.5">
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
                className={cn("flex gap-2.5", m.role === "user" ? "flex-row-reverse" : "")}
              >
                {m.role === "assistant" ? (
                  <div className="h-7 w-7 shrink-0 rounded-full bg-[color:var(--brand-teal-deep,#007e86)] text-[11px] font-bold text-white flex items-center justify-center mt-0.5">
                    I
                  </div>
                ) : (
                  <div className="h-7 w-7 shrink-0 rounded-full bg-foreground/10 text-[10px] font-semibold text-foreground flex items-center justify-center mt-0.5">
                    You
                  </div>
                )}
                <div
                  className={cn(
                    "max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed shadow-sm",
                    m.role === "user"
                      ? "bg-[color:var(--brand-teal-deep,#007e86)] text-white"
                      : "bg-background border border-border/60 text-foreground",
                  )}
                >
                  {m.role === "assistant" ? (
                    <>
                      <ChatMarkdown content={tidyIvyReply(m.content)} onInternalNavigate={onClose} />
                      {m.sources?.length ? (
                        <div className="mt-3 pt-3 border-t border-border/50">
                          <p className="text-xs font-semibold text-muted-foreground mb-2">
                            Open related
                          </p>
                          <IvyEntityCards sources={m.sources} className="mt-0" onOpenRecord={onClose} />
                        </div>
                      ) : null}
                      {m.sources?.length && m.snapshotAt ? (
                        <div className="mt-2 text-[10px] text-muted-foreground space-y-0.5">
                          <p>Snapshot · {new Date(m.snapshotAt).toLocaleString("en-GB", DATE_TIME)}</p>
                          {m.gaps?.length ? <p>Gaps: {m.gaps.slice(0, 2).join("; ")}</p> : null}
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <p className="whitespace-pre-wrap">{displayAskUserMessage(m.content)}</p>
                  )}
                </div>
              </div>
            );
            })}
            {askMut.isPending ? (
              <div className="flex gap-2.5 items-center text-xs text-muted-foreground pl-0.5">
                <div className="h-7 w-7 shrink-0 rounded-full bg-[color:var(--brand-teal-deep,#007e86)] text-[11px] font-bold text-white flex items-center justify-center">
                  I
                </div>
                <div className="inline-flex items-center gap-1.5 rounded-2xl border border-border/60 bg-background px-3 py-2 shadow-sm">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                  IVY is working…
                </div>
              </div>
            ) : null}
          </div>
        )}

        {preview ? (
          <div className="mt-3 rounded-2xl border border-border/70 bg-background p-3.5 text-sm space-y-2 shadow-sm">
            <p className="text-xs font-semibold text-muted-foreground">
              Preview
            </p>
            <p className="font-medium">{preview.proposal?.actionType || preview.actionType}</p>
            <ul className="list-disc pl-5 text-xs space-y-0.5 text-muted-foreground">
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
                  className="rounded-lg"
                  onClick={() => confirmMut.mutate(preview.proposal.id)}
                  disabled={confirmMut.isPending || inspectionActOpen}
                >
                  {preview.proposal.requiresApproval ? "Send for approval" : "Do it"}
                </Button>
              ) : null}
              <Button size="sm" variant="outline" className="rounded-lg" onClick={() => setPreview(null)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : null}
      </ScrollArea>

      {messages.length > 0 ? (
        <div className="bg-background px-4 pt-2 pb-0 border-t border-border/40">
          <IvySuggestionChips
            chips={chips.slice(0, 3)}
            onSelect={(chip) => submitMessage(chip)}
            disabled={sendLocked}
          />
        </div>
      ) : null}

      <div className="relative">
        <IvyToolsMenu
          open={toolsOpen}
          onClose={() => setToolsOpen(false)}
          onAsk={(prompt) => submitMessage(prompt)}
          onInstruct={(instruction) => {
            if (isCarryOutInspectionIntent(instruction, page.contextType)) {
              submitMessage(instruction);
              return;
            }
            previewMut.mutate({ instruction, userVisibleText: instruction });
          }}
          channelNote={channelNote}
        />
        <div className="px-3 pt-2 space-y-2">
          <IvyOperatorMaintenanceIntake
            intake={maintenanceIntake}
            disabled={working}
            uploadedImage={uploadedImage}
            onUploadedImage={setUploadedImage}
            onSend={(text, imageUrl) => askMut.mutate({ text, imageUrl })}
          />
          {inspectionActOpen && actDraft ? (
            <IvyInspectionActForm
              actionType={actDraft.actionType}
              draftParams={actDraft.draftParams}
              disabled={working}
              onCancel={() => setActDraft(null)}
              onContinue={(hintParams, userVisibleText) => {
                previewMut.mutate({
                  instruction: actDraft.instruction,
                  hintParams: { ...actDraft.draftParams, ...hintParams },
                  userVisibleText,
                });
              }}
            />
          ) : null}
        </div>
        <IvyChatComposer
          value={message}
          onChange={setMessage}
          onSubmit={() => {
            if (!message.trim() || inspectionActOpen) return;
            submitMessage(message.trim());
          }}
          onToggleTools={() => setToolsOpen((v) => !v)}
          pending={working}
          disabled={inspectionActOpen}
          placeholder={
            maintenanceIntake?.needsProperty
              ? "Type the property name…"
              : inspectionActOpen
                ? "Select the required inspection fields to continue"
                : actDraft
                  ? `Reply with the ${actDraft.fields.map((f) => f.label.toLowerCase()).join(" / ")}…`
                  : undefined
          }
        />
      </div>
      </div>
    </div>
  );
}

/** Always start compact; expand is an explicit full-page action. */
export function readPanelExpandedDefault(): boolean {
  return false;
}
