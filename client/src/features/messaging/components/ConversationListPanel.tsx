import type { ReactNode } from "react";
import { useEffect, useMemo } from "react";
import { Loader2, Plus, Search } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { StatusPill } from "@/components/workspace/StatusPill";
import { cn } from "@/lib/utils";
import { maintenanceRequestStatusTone } from "@shared/statusPriorityStyles";
import {
  conversationAvatarFallback,
  conversationAvatarSrc,
  messagingDisplayName,
  type MessagingConversation,
} from "../types";
import { formatMessageTime, humanizeMaintenanceStatus } from "../messagingFormat";

export interface ConversationListPanelProps {
  listCategory: "direct" | "maintenance";
  onListCategoryChange: (category: "direct" | "maintenance") => void;
  listQuery: string;
  onListQueryChange: (query: string) => void;
  activeId?: string | null;
  onSelectConversation: (conversationId: string) => void;
  onNewConversation: () => void;
  compact?: boolean;
  className?: string;
  footer?: ReactNode;
}

function lastMessagePreview(
  conv: MessagingConversation,
  selfId?: string,
): string {
  const last = conv.lastMessage;
  if (!last) return "No messages yet";
  if (last.deletedAt) return "Message deleted";

  const sender =
    last.senderId === selfId
      ? "You"
      : messagingDisplayName(
          conv.participants.find((p) => p.id === last.senderId),
        );
  const body = last.body?.trim() || "Attachment";
  return `${sender}: ${body}`;
}

const unreadBadgeClass =
  "ml-1 h-4 min-w-4 justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-destructive-foreground";

export const ConversationListPanel = ({
  listCategory,
  onListCategoryChange,
  listQuery,
  onListQueryChange,
  activeId,
  onSelectConversation,
  onNewConversation,
  compact = false,
  className,
  footer,
}: ConversationListPanelProps) => {
  const { user } = useAuth();

  const { data: conversations = [], isLoading: loadingList } = useQuery<
    MessagingConversation[]
  >({
    queryKey: ["/api/messaging/conversations", listCategory, listQuery],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("category", listCategory);
      if (listQuery.trim()) params.set("q", listQuery.trim());
      const res = await apiRequest(
        "GET",
        `/api/messaging/conversations?${params.toString()}`,
      );
      return res.json();
    },
    enabled: !!user,
  });

  const { data: allConversations = [] } = useQuery<MessagingConversation[]>({
    queryKey: ["/api/messaging/conversations", "all", ""],
    queryFn: async () => {
      const res = await apiRequest(
        "GET",
        `/api/messaging/conversations?category=all`,
      );
      return res.json();
    },
    enabled: !!user,
  });

  useEffect(() => {
    if (!activeId) return;
    const node = document.querySelector(
      `[data-testid="button-conversation-${activeId}"]`,
    );
    node?.scrollIntoView({ block: "nearest" });
  }, [activeId, conversations]);

  const { directUnread, maintenanceUnread } = useMemo(() => {
    let direct = 0;
    let maintenance = 0;
    for (const conv of allConversations) {
      const count = conv.unreadCount || 0;
      if (count <= 0) continue;
      if (conv.type === "maintenance") maintenance += count;
      else direct += count;
    }
    return { directUnread: direct, maintenanceUnread: maintenance };
  }, [allConversations]);

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col", className)}>
      <div className={cn("space-y-3 border-b bg-background", compact ? "p-2" : "p-4")}>
        {!compact ? (
          <div>
            <p className="text-sm font-semibold text-[color:var(--brand-navy)]">Inbox</p>
            <p className="text-xs text-muted-foreground">
              {listCategory === "maintenance"
                ? "Discussions linked to maintenance requests"
                : "Direct chats with people in your organisation"}
            </p>
          </div>
        ) : null}
        <div
          className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
          role="tablist"
          aria-label="Inbox type"
        >
          <button
            type="button"
            role="tab"
            aria-selected={listCategory === "direct"}
            className={cn(
              "inline-flex items-center justify-center gap-1 rounded-md px-2 py-2 text-xs font-semibold transition-colors",
              listCategory === "direct"
                ? "bg-[color:var(--brand-navy)] text-white shadow-sm"
                : "text-muted-foreground hover:bg-background/70",
            )}
            onClick={() => onListCategoryChange("direct")}
            data-testid="tab-direct-messages"
          >
            <span>Direct</span>
            {directUnread > 0 && (
              <Badge
                className={unreadBadgeClass}
                data-testid="badge-tab-direct-unread"
              >
                {directUnread > 99 ? "99+" : directUnread}
              </Badge>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={listCategory === "maintenance"}
            className={cn(
              "inline-flex items-center justify-center gap-1 rounded-md px-2 py-2 text-xs font-semibold transition-colors",
              listCategory === "maintenance"
                ? "bg-[color:var(--brand-navy)] text-white shadow-sm"
                : "text-muted-foreground hover:bg-background/70",
            )}
            onClick={() => onListCategoryChange("maintenance")}
            data-testid="tab-maintenance-discussions"
          >
            <span>Maintenance</span>
            {maintenanceUnread > 0 && (
              <Badge
                className={unreadBadgeClass}
                data-testid="badge-tab-maintenance-unread"
              >
                {maintenanceUnread > 99 ? "99+" : maintenanceUnread}
              </Badge>
            )}
          </button>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder={
                listCategory === "maintenance"
                  ? "Search by issue, property, or reference"
                  : "Search conversations"
              }
              value={listQuery}
              onChange={(e) => onListQueryChange(e.target.value)}
              data-testid="input-messaging-search"
            />
          </div>
          <Button
            size={compact ? "icon" : "sm"}
            className={compact ? undefined : "h-9 shrink-0 gap-1 px-3"}
            onClick={onNewConversation}
            aria-label="New conversation"
            title="New conversation"
            data-testid="button-new-conversation"
          >
            <Plus className="h-4 w-4" />
            {compact ? null : <span>New</span>}
          </Button>
        </div>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        {loadingList ? (
          <div className="flex justify-center p-8">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : conversations.length === 0 ? (
          <div className="p-6 text-center text-sm text-muted-foreground">
            {listCategory === "maintenance"
              ? "No maintenance discussions yet. Start one from a request."
              : "No conversations yet. Start a new message."}
          </div>
        ) : (
          conversations.map((conv) => {
            const other = conv.participants.filter((p) => p.id !== user?.id);
            const avatarUser = other[0];
            const isMr = conv.type === "maintenance";
            const status = conv.maintenanceRequest?.status;
            const reference = conv.maintenanceRequest?.reference;
            const requestMissing = isMr && !conv.maintenanceRequest;
            const selected = activeId === conv.id;
            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => onSelectConversation(conv.id)}
                aria-current={selected ? "true" : undefined}
                className={cn(
                  "flex w-full items-start gap-3 border-b border-l-[3px] border-l-transparent text-left transition-colors hover:bg-muted/60",
                  compact ? "px-2 py-2.5" : "px-4 py-3.5",
                  selected && "border-l-[color:var(--brand-navy)] bg-[#eef6f8]",
                )}
                data-testid={`button-conversation-${conv.id}`}
              >
                <Avatar className={cn("mt-0.5", compact ? "h-9 w-9" : "h-10 w-10")}>
                  <AvatarImage src={conversationAvatarSrc(conv, avatarUser)} />
                  <AvatarFallback>
                    {conversationAvatarFallback(conv, avatarUser)}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="truncate text-sm font-semibold text-[color:var(--brand-navy)]">
                      {conv.title}
                    </p>
                    <span className="shrink-0 pt-0.5 text-[11px] text-muted-foreground">
                      {formatMessageTime(
                        conv.lastMessageAt || conv.lastMessage?.createdAt,
                      )}
                    </span>
                  </div>
                  {isMr ? (
                    <div className="mt-1.5 space-y-1">
                      {requestMissing ? (
                        <p className="truncate text-xs text-muted-foreground">
                          Request details unavailable
                        </p>
                      ) : (
                        <>
                          <p className="truncate text-xs text-muted-foreground">
                            {conv.maintenanceRequest?.propertyLabel || "No property linked"}
                          </p>
                          <div className="flex min-w-0 items-center gap-2">
                            {reference ? (
                              <span className="truncate text-[11px] font-medium text-[color:var(--brand-navy)]">
                                {reference}
                              </span>
                            ) : null}
                            {status ? (
                              <StatusPill
                                tone={maintenanceRequestStatusTone(status)}
                                className="shrink-0"
                              >
                                {humanizeMaintenanceStatus(status)}
                              </StatusPill>
                            ) : null}
                          </div>
                        </>
                      )}
                    </div>
                  ) : null}
                  <div className="mt-1.5 flex items-center gap-2">
                    <p
                      className={cn(
                        "truncate text-xs",
                        conv.unreadCount > 0
                          ? "font-medium text-foreground"
                          : "text-muted-foreground",
                      )}
                    >
                      {lastMessagePreview(conv, user?.id)}
                    </p>
                    {conv.unreadCount > 0 && (
                      <Badge
                        className={cn(
                          "ml-auto h-5 min-w-5 justify-center rounded-full px-1.5 text-[10px]",
                          "bg-destructive text-destructive-foreground hover:bg-destructive",
                        )}
                      >
                        {conv.unreadCount > 99 ? "99+" : conv.unreadCount}
                      </Badge>
                    )}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </ScrollArea>
      {footer}
    </div>
  );
};
