import { useState, useRef, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Send, User, Loader2, X, CheckCircle2 } from "lucide-react";
import { ObjectUploader } from "@/components/ObjectUploader";
import { cn, extractFileUrlFromUploadResponse } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ChatMarkdown } from "@/components/ChatMarkdown";
import { IvyCharacter } from "@/components/ivy/IvyCharacter";
import type { ChatMessage } from "@shared/schema";

export function AIChatbot() {
  const [isOpen, setIsOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [showConversations, setShowConversations] = useState(false);
  const [uploadedImage, setUploadedImage] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { toast } = useToast();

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
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if ((!message.trim() && !uploadedImage) || sendMessageMutation.isPending) return;

    sendMessageMutation.mutate({ message: message.trim(), imageUrl: uploadedImage });
  };

  const currentConversation = conversations.find((conv) => conv.id === conversationId);
  const intakeActive =
    currentConversation?.ivyMaintenanceStatus === "intake" ||
    currentConversation?.ivyMaintenanceStatus === "awaiting_confirm";
  const canConfirm = currentConversation?.ivyMaintenanceStatus === "awaiting_confirm";

  const handleNewConversation = () => {
    setConversationId(null);
    setShowConversations(false);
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
            <span className="relative z-[1] drop-shadow-[0_2px_4px_rgba(0,51,78,0.12)]" aria-hidden>
              <IvyCharacter state="idle" size="lg" />
            </span>
          </button>
        </div>
      ) : null}

      <Dialog open={isOpen} onOpenChange={setIsOpen}>
        <DialogContent hideCloseButton className="max-w-2xl h-[600px] max-h-[min(85vh,calc(100dvh-2rem))] p-0 flex flex-col min-h-0">
          <DialogHeader className="px-6 py-4 border-b">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span aria-hidden>
                  <IvyCharacter state="idle" size="sm" />
                </span>
                <div>
                  <DialogTitle>IVY</DialogTitle>
                  <p className="text-sm text-muted-foreground">Ask about your property</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {conversations.length > 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setShowConversations(!showConversations)}
                    data-testid="button-show-conversations"
                  >
                    History ({conversations.length})
                  </Button>
                )}
                {conversationId && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleNewConversation}
                    data-testid="button-new-chat"
                  >
                    New Chat
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setIsOpen(false)}
                  data-testid="button-chatbot-close"
                  aria-label="Close IVY"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </DialogHeader>

          <ScrollArea className="flex-1 min-h-0 p-6" ref={scrollRef}>
            {showConversations ? (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold mb-4">Conversation History</h3>
                {isLoadingConversations ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="h-6 w-6 animate-spin text-primary" />
                  </div>
                ) : conversationsError ? (
                  <Alert variant="destructive">
                    <AlertDescription>Failed to load conversation history</AlertDescription>
                  </Alert>
                ) : conversations.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    No conversation history yet
                  </div>
                ) : (
                  conversations.map((conv) => (
                    <Card
                      key={conv.id}
                      className="p-3 surface-glass-row cursor-pointer"
                      onClick={() => handleSelectConversation(conv.id)}
                      data-testid={`conversation-${conv.id}`}
                    >
                      <div className="font-medium text-sm">{conv.title || "Untitled"}</div>
                      <div className="text-xs text-muted-foreground">
                        {new Date(conv.createdAt).toLocaleDateString()}
                      </div>
                    </Card>
                  ))
                )}
              </div>
            ) : !conversationId && messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-center space-y-4">
                <span aria-hidden>
                  <IvyCharacter state="idle" size="xl" />
                </span>
                <div>
                  <h3 className="text-lg font-semibold">Hi, I&apos;m IVY</h3>
                  <p className="text-sm text-muted-foreground mt-2">
                    Ask me about your property, or describe a repair and I can suggest fixes and log a maintenance request.
                  </p>
                </div>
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
              <div className="space-y-4">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                    data-testid={`message-${msg.role}-${msg.id}`}
                  >
                    {msg.role === 'assistant' && (
                      <div className="flex-shrink-0" aria-hidden>
                        <IvyCharacter state="idle" size="sm" />
                      </div>
                    )}
                    <div
                      className={`max-w-[80%] rounded-lg px-4 py-2 ${
                        msg.role === 'user'
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-muted'
                      }`}
                    >
                      {msg.role === "assistant" ? (
                        <ChatMarkdown content={msg.content} />
                      ) : (
                        <p className="text-sm whitespace-pre-wrap">{msg.content}</p>
                      )}
                      <p className="text-xs mt-1 opacity-70">
                        {msg.createdAt ? new Date(msg.createdAt).toLocaleTimeString() : ''}
                      </p>
                    </div>
                    {msg.role === 'user' && (
                      <div className="flex-shrink-0">
                        <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center">
                          <User className="h-5 w-5 text-primary-foreground" />
                        </div>
                      </div>
                    )}
                  </div>
                ))}
                {sendMessageMutation.isPending && (
                  <div className="flex gap-3 justify-start">
                    <div className="flex-shrink-0" aria-hidden>
                      <IvyCharacter state="thinking" size="sm" />
                    </div>
                    <div className="bg-muted rounded-lg px-4 py-2">
                      <Loader2 className="h-4 w-4 animate-spin" />
                    </div>
                  </div>
                )}
              </div>
            )}
          </ScrollArea>

          <div className="border-t p-4 space-y-2">
            {canConfirm && (
              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={sendMessageMutation.isPending}
                onClick={() => sendMessageMutation.mutate({ message: "confirm" })}
                data-testid="button-ivy-confirm-maintenance"
              >
                <CheckCircle2 className="h-4 w-4 mr-2" />
                Confirm and submit request
              </Button>
            )}
            {intakeActive && (
              <ObjectUploader
                buttonVariant="outline"
                buttonClassName="w-full h-9"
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
                  const uploadURL = result.successful?.[0]?.uploadURL || result.successful?.[0]?.source;
                  const fileUrl = extractFileUrlFromUploadResponse(uploadURL);
                  if (fileUrl) setUploadedImage(fileUrl);
                }}
              />
            )}
            {uploadedImage && (
              <p className="text-xs text-muted-foreground">Photo attached. Send a message or type skip.</p>
            )}
            <form onSubmit={handleSubmit} className="flex gap-2">
              <Input
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Ask about your property..."
                aria-label="Ask IVY about your property"
                disabled={sendMessageMutation.isPending}
                data-testid="input-message"
              />
              <Button
                type="submit"
                disabled={(!message.trim() && !uploadedImage) || sendMessageMutation.isPending}
                data-testid="button-send"
                aria-label="Send message"
              >
                <Send className="h-4 w-4" />
              </Button>
            </form>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
