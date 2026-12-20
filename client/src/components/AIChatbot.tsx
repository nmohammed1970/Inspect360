import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  CheckCircle2,
  History,
  ImagePlus,
  Loader2,
  Maximize2,
  Minimize2,
  Minus,
  Pencil,
  Send,
  SkipForward,
  X,
} from "lucide-react";
import { ObjectUploader } from "@/components/ObjectUploader";
import { PreviewableImage } from "@/components/ImagePreview";
import { cn } from "@/lib/utils";
import { objectPathFromUploaderResult } from "@/lib/chatUploadUrl";
import { canSkipIvyIntakeStep } from "@/lib/ivyIntakeActions";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ChatMarkdown } from "@/components/ChatMarkdown";
import { IvyCharacter } from "@/components/ivy/IvyCharacter";
import { useSidebar } from "@/components/ui/sidebar";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import { useLocation } from "wouter";
import type { ChatMessage } from "@shared/schema";

const WELCOME_PROMPTS = [
  { label: "Boiler not working", ask: "My boiler isn't working and there's no hot water" },
  { label: "Leak under the sink", ask: "There's a leak under the kitchen sink" },
  { label: "Mould on a wall", ask: "There's black mould on the bedroom wall" },
  { label: "Window won't lock", ask: "My bedroom window won't lock" },
];

export function AIChatbot() {
  const { isMobile } = useSidebar();
  const [, setLocation] = useLocation();
  const { communicationsEnabled, maintenanceEnabled } = useCompanyModules();
  const [isOpen, setIsOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [message, setMessage] = useState("");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [showConversations, setShowConversations] = useState(false);
  const [uploadedImage, setUploadedImage] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { toast } = useToast();

  const panelWidthPx = isMobile ? "100vw" : expanded ? "min(720px, calc(100vw - 16rem))" : "480px";

  const { data: conversations = [], isLoading: isLoadingConversations, error: conversationsError } = useQuery<any[]>({
    queryKey: ["/api/chat/conversations"],
    queryFn: async () => {
      const response = await apiRequest("GET", "/api/chat/conversations");
      return response.json();
    },
    enabled: isOpen,
  });

  const { data: messages = [], isLoading: isLoadingMessages, error: messagesError } = useQuery<ChatMessage[]>({
    queryKey: conversationId ? ["/api/chat/conversations", conversationId, "messages"] : ["no-conversation"],
    queryFn: async () => {
      if (!conversationId) return [];
      const response = await apiRequest("GET", `/api/chat/conversations/${conversationId}/messages`);
      return response.json();
    },
    enabled: !!conversationId && isOpen,
    retry: false,
  });

  const sendMessageMutation = useMutation({
    mutationFn: async ({ message, imageUrl }: { message: string; imageUrl?: string | null }) => {
      let convId = conversationId;

      if (!convId) {
        const convResponse = await apiRequest("POST", "/api/chat/conversations", {
          title: (message || "Maintenance").substring(0, 50),
        });
        const convData: any = await convResponse.json();
        convId = convData.id;
        setConversationId(convId);
      }

      const messageResponse = await apiRequest("POST", `/api/chat/conversations/${convId}/messages`, {
        content: message,
        imageUrl: imageUrl || undefined,
      });
      await messageResponse.json();

      return convId;
    },
    onSuccess: (convId) => {
      queryClient.invalidateQueries({ queryKey: ["/api/chat/conversations", convId, "messages"] });
      queryClient.invalidateQueries({ queryKey: ["/api/chat/conversations"] });
      queryClient.invalidateQueries({ queryKey: ["/api/tenant/maintenance-requests"] });
      queryClient.invalidateQueries({ queryKey: ["/api/communications/tenant/cases"] });
      setMessage("");
      setUploadedImage(null);
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Message Failed",
        description: error.message || "Failed to send message",
      });
    },
  });

  useEffect(() => {
    const viewport = scrollRef.current?.querySelector(
      "[data-radix-scroll-area-viewport]",
    ) as HTMLElement | null;
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
  }, [messages, sendMessageMutation.isPending]);

  const closePanel = useCallback(() => {
    setIsOpen(false);
    setExpanded(false);
    setShowConversations(false);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (!isOpen) {
      root.removeAttribute("data-ivy-open");
      root.style.removeProperty("--ivy-panel-width");
      return;
    }
    root.setAttribute("data-ivy-open", "true");
    root.style.setProperty("--ivy-panel-width", panelWidthPx);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closePanel();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      root.removeAttribute("data-ivy-open");
      root.style.removeProperty("--ivy-panel-width");
      window.removeEventListener("keydown", onKey);
    };
  }, [isOpen, panelWidthPx, closePanel]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if ((!message.trim() && !uploadedImage) || sendMessageMutation.isPending) return;
    sendMessageMutation.mutate({ message: message.trim(), imageUrl: uploadedImage });
  };

  const currentConversation = conversations.find((conv) => conv.id === conversationId);
  const intakeActive =
    currentConversation?.ivyMaintenanceStatus === "intake" ||
    currentConversation?.ivyMaintenanceStatus === "awaiting_confirm";
  const canConfirm = currentConversation?.ivyMaintenanceStatus === "awaiting_confirm";
  const lastAssistantMessage = useMemo(
    () => [...messages].reverse().find((msg) => msg.role === "assistant"),
    [messages],
  );
  const canSkip = canSkipIvyIntakeStep(
    currentConversation?.ivyMaintenanceStatus,
    lastAssistantMessage?.content,
  );

  const handleNewConversation = () => {
    setConversationId(null);
    setShowConversations(false);
    setMessage("");
    setUploadedImage(null);
  };

  const handleSelectConversation = (id: string) => {
    setConversationId(id);
    setShowConversations(false);
  };

  return (
    <>
      {!isOpen ? (
        <div className="group/tenant-ivy-fab fixed bottom-6 right-6 z-[99999] flex items-end gap-2">
          <div
            className={cn(
              "mb-2 max-w-[220px] rounded-2xl bg-[color:var(--brand-deep-navy)] px-3 py-2 text-left text-xs text-white shadow-lg",
              "pointer-events-none opacity-0 transition-opacity duration-150",
              "group-hover/tenant-ivy-fab:opacity-100 group-focus-within/tenant-ivy-fab:opacity-100",
            )}
            aria-hidden
          >
            <span className="font-medium">Hi, I&apos;m IVY.</span>
            <span className="mt-0.5 block text-white/80">Ask me about your property.</span>
          </div>
          <button
            type="button"
            onClick={() => setIsOpen(true)}
            className={cn(
              "relative h-[4.75rem] w-[4.75rem] rounded-full",
              "flex items-center justify-center overflow-visible",
              "bg-gradient-to-b from-white via-[color:var(--brand-mist,#e5f8f7)] to-[#d7f3f1]",
              "border-[3px] border-white",
              "shadow-[0_10px_28px_rgba(0,51,78,0.18),0_2px_8px_rgba(0,189,184,0.18),inset_0_1px_0_rgba(255,255,255,0.9)]",
              "cursor-pointer transition-transform duration-200 hover:scale-105",
              "focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/25",
            )}
            style={{ minWidth: 76, minHeight: 76 }}
            data-testid="button-chatbot-open"
            aria-label="Open IVY. Hi, I'm IVY. Ask me about your property."
          >
            <span
              className="pointer-events-none absolute inset-1 rounded-full bg-[radial-gradient(circle_at_35%_28%,rgba(255,255,255,0.95),transparent_55%)]"
              aria-hidden
            />
            <span className="relative z-[1] drop-shadow-[0_2px_4px_rgba(0,51,78,0.12)]" aria-hidden>
              <IvyCharacter state="idle" size="lg" />
            </span>
            <span className="absolute bottom-1 right-1 z-[2] h-3 w-3 rounded-full border-2 border-white bg-[color:var(--brand-success)] shadow-sm" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {isOpen ? (
        <div
          className={cn(
            "ivy-de-sidebar fixed top-0 right-0 bottom-0 z-[55] flex h-[100dvh] flex-col overflow-hidden",
            "border-l border-border/80 bg-background shadow-2xl rounded-none",
          )}
          style={{ width: panelWidthPx }}
          data-testid="tenant-ivy-panel"
          data-expanded={expanded ? "true" : "false"}
          role="complementary"
          aria-label="IVY"
        >
          <div className="flex items-start justify-between gap-2 border-b border-border/60 bg-background px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <IvyCharacter state={sendMessageMutation.isPending ? "thinking" : "idle"} size="md" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-1.5">
                  <h2 className="text-[15px] font-semibold tracking-tight text-foreground">IVY</h2>
                  <span className="text-xs font-medium text-primary">Ask about your property</span>
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">Online · Ready to help</p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground"
                title="Past conversations"
                aria-label="Past conversations"
                aria-expanded={showConversations}
                onClick={() => setShowConversations((v) => !v)}
                data-testid="button-show-conversations"
              >
                <History className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground"
                title="Start new chat"
                aria-label="Start new chat"
                onClick={handleNewConversation}
                data-testid="button-new-chat"
              >
                <Pencil className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground"
                title={expanded ? "Narrow panel" : "Widen panel"}
                aria-label={expanded ? "Narrow panel" : "Widen panel"}
                onClick={() => setExpanded((v) => !v)}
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
                aria-label="Minimize to corner"
                onClick={closePanel}
                data-testid="button-ivy-minimize"
              >
                <Minus className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-muted-foreground"
                title="Close"
                onClick={closePanel}
                data-testid="button-chatbot-close"
                aria-label="Close IVY"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="flex items-start justify-between gap-3 border-b border-border/50 bg-background px-4 py-2">
            <p className="text-left text-[12px] text-muted-foreground min-w-0">
              Looking at: <span className="font-semibold text-foreground">Your property</span>
            </p>
            <p className="max-w-[55%] text-right text-[11px] leading-snug text-muted-foreground shrink-0">
              Tenancy, property, and maintenance
            </p>
          </div>

          {showConversations ? (
            <div className="border-b border-border/60 bg-muted/30 px-3 py-2 max-h-40 overflow-y-auto">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">
                Past conversations
              </p>
              {isLoadingConversations ? (
                <div className="flex items-center justify-center py-4">
                  <Loader2 className="h-4 w-4 animate-spin text-primary" />
                </div>
              ) : conversationsError ? (
                <Alert variant="destructive">
                  <AlertDescription>Failed to load conversation history</AlertDescription>
                </Alert>
              ) : conversations.length === 0 ? (
                <p className="text-xs text-muted-foreground">No saved chats yet.</p>
              ) : (
                <ul className="space-y-1">
                  {conversations.slice(0, 12).map((conv) => (
                    <li key={conv.id}>
                      <button
                        type="button"
                        className="w-full rounded-lg px-2 py-1.5 text-left text-xs hover:bg-primary/5"
                        onClick={() => handleSelectConversation(conv.id)}
                        data-testid={`conversation-${conv.id}`}
                      >
                        {conv.title || "Untitled"}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}

          <div
            className="sr-only"
            aria-live="polite"
            aria-atomic="false"
            data-testid="ivy-live-status"
          >
            {lastAssistantMessage?.content || ""}
          </div>
          <ScrollArea className="min-h-0 flex-1 bg-muted/30 px-4 py-4" ref={scrollRef}>
            {!conversationId && messages.length === 0 ? (
              <div className="flex flex-col items-center text-center space-y-3 py-8">
                <IvyCharacter state="idle" size="xl" />
                <div>
                  <p className="text-sm font-semibold">Hi, I&apos;m IVY.</p>
                  <p className="text-xs text-muted-foreground mt-1 max-w-[320px]">
                    Describe your issue and upload a photo. IVY can suggest fixes and help you log a
                    maintenance request.
                  </p>
                </div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Try asking
                </p>
                <div className="tp-chips">
                  {WELCOME_PROMPTS.map((prompt) => (
                    <button
                      key={prompt.label}
                      type="button"
                      className="tp-chip"
                      onClick={() => setMessage(prompt.ask)}
                    >
                      {prompt.label}
                    </button>
                  ))}
                </div>
                {communicationsEnabled || maintenanceEnabled ? (
                  <p className="text-xs text-muted-foreground">
                    Issue not resolved, or prefer to skip the AI?{" "}
                    <button
                      type="button"
                      className="font-semibold text-[color:var(--brand-navy)] underline-offset-2 hover:underline"
                      onClick={() => {
                        closePanel();
                        setLocation(communicationsEnabled ? "/tenant/requests/new" : "/tenant/log-request");
                      }}
                    >
                      Log a maintenance request
                    </button>
                  </p>
                ) : null}
              </div>
            ) : messagesError ? (
              <Alert variant="destructive" className="m-4">
                <AlertDescription>Failed to load messages. Please try again.</AlertDescription>
              </Alert>
            ) : isLoadingMessages ? (
              <div className="flex items-center justify-center h-full">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
              </div>
            ) : (
              <div className="space-y-3.5">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={cn("flex gap-2.5", msg.role === "user" ? "flex-row-reverse" : "")}
                    data-testid={`message-${msg.role}-${msg.id}`}
                  >
                    {msg.role === "assistant" ? (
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
                        msg.role === "user"
                          ? "bg-[color:var(--brand-teal-deep,#007e86)] text-white"
                          : "bg-background border border-border/60 text-foreground",
                      )}
                    >
                      {msg.role === "assistant" ? (
                        <ChatMarkdown content={msg.content} />
                      ) : (
                        <p className="whitespace-pre-wrap">{msg.content}</p>
                      )}
                      {msg.imageUrl ? (
                        <PreviewableImage
                          src={msg.imageUrl}
                          alt="Uploaded maintenance photo"
                          title="Maintenance photo"
                          className="mt-2 max-h-64 w-full rounded-xl object-cover"
                          data-testid="ivy-chat-photo"
                        />
                      ) : null}
                    </div>
                  </div>
                ))}
                {sendMessageMutation.isPending ? (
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
          </ScrollArea>

          <div className="border-t border-border/60 bg-background px-3 pt-2.5 pb-3 space-y-2">
            {canConfirm && (
              <Button
                type="button"
                className="ivy-intake-confirm"
                disabled={sendMessageMutation.isPending}
                onClick={() => sendMessageMutation.mutate({ message: "confirm", imageUrl: uploadedImage })}
                data-testid="button-ivy-confirm-maintenance"
              >
                <CheckCircle2 className="h-4 w-4" />
                Confirm and submit request
              </Button>
            )}
            {!intakeActive ? (
              <ObjectUploader
                buttonVariant="outline"
                buttonClassName="w-full"
                onGetUploadParameters={async () => {
                  const response = await fetch("/api/objects/upload", {
                    method: "POST",
                    credentials: "include",
                  });
                  if (!response.ok) {
                    throw new Error(`Failed to get upload URL: ${response.statusText}`);
                  }
                  const data = await response.json();
                  if (!data.uploadURL) {
                    throw new Error("Invalid upload URL response");
                  }
                  return { method: "PUT", url: data.uploadURL };
                }}
                onComplete={(result) => {
                  const fileUrl = objectPathFromUploaderResult(result);
                  if (fileUrl) {
                    setUploadedImage(fileUrl);
                    return;
                  }
                  toast({
                    variant: "destructive",
                    title: "Upload Error",
                    description: "The photo uploaded, but it could not be shown. Please try again.",
                  });
                }}
              >
                <ImagePlus className="h-4 w-4" />
                Add a photo
              </ObjectUploader>
            ) : null}
            {intakeActive && (
              <div className={cn("grid gap-2", canSkip ? "grid-cols-2" : "grid-cols-1")}>
                <ObjectUploader
                  buttonVariant="outline"
                  buttonClassName="ivy-intake-attach"
                  onGetUploadParameters={async () => {
                    const response = await fetch("/api/objects/upload", {
                      method: "POST",
                      credentials: "include",
                    });
                    if (!response.ok) {
                      throw new Error(`Failed to get upload URL: ${response.statusText}`);
                    }
                    const data = await response.json();
                    if (!data.uploadURL) {
                      throw new Error("Invalid upload URL response");
                    }
                    return { method: "PUT", url: data.uploadURL };
                  }}
                  onComplete={(result) => {
                    const fileUrl = objectPathFromUploaderResult(result);
                    if (fileUrl) {
                      setUploadedImage(fileUrl);
                      return;
                    }
                    toast({
                      variant: "destructive",
                      title: "Upload Error",
                      description: "The photo uploaded, but it could not be shown. Please try again.",
                    });
                  }}
                >
                  <ImagePlus className="h-4 w-4" />
                  Attach a photo
                </ObjectUploader>
                {canSkip ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="ivy-intake-skip"
                    disabled={sendMessageMutation.isPending}
                    onClick={() => sendMessageMutation.mutate({ message: "skip" })}
                    data-testid="button-ivy-skip"
                  >
                    <SkipForward className="h-4 w-4" />
                    Skip
                  </Button>
                ) : null}
              </div>
            )}
            {uploadedImage && (
              <div
                className="flex items-center gap-3 rounded-xl border border-[rgba(4,198,189,0.28)] bg-[#f4fffe] p-2"
                data-testid="ivy-composer-photo"
              >
                <PreviewableImage
                  src={uploadedImage}
                  alt="Attached maintenance photo"
                  title="Attached photo"
                  showHint={false}
                  className="h-16 w-16 rounded-lg object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground">Photo ready to send</p>
                  <p className="text-xs text-muted-foreground">Send it with your message, or remove it.</p>
                </div>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 shrink-0 text-muted-foreground"
                  onClick={() => setUploadedImage(null)}
                  aria-label="Remove attached photo"
                  data-testid="button-ivy-remove-photo"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            )}
            <form
              className="space-y-2"
              onSubmit={handleSubmit}
              data-testid="tenant-ivy-composer"
            >
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmit();
                  }
                }}
                placeholder="Ask about your property..."
                aria-label="Ask IVY about your property"
                disabled={sendMessageMutation.isPending}
                rows={2}
                className={cn(
                  "w-full resize-none rounded-2xl border-0 bg-muted/50 px-3.5 py-3 text-sm",
                  "placeholder:text-muted-foreground/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25",
                  "disabled:opacity-60",
                )}
                data-testid="input-message"
              />
              <div className="flex items-center justify-end">
                <Button
                  type="submit"
                  size="sm"
                  disabled={(!message.trim() && !uploadedImage) || sendMessageMutation.isPending}
                  className="h-9 shrink-0 rounded-xl px-4 bg-[color:var(--brand-teal-deep,#007e86)] hover:bg-[color:var(--brand-teal,#00bdb8)]"
                  data-testid="button-send"
                  aria-label="Send message"
                >
                  {sendMessageMutation.isPending ? (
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
          </div>
        </div>
      ) : null}
    </>
  );
}
