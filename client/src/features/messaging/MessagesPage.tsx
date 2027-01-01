import { HeaderArt } from "@/components/HeaderArt";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useParams } from "wouter";
import { MessageSquare, MessagesSquare } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { MessagingConversation } from "./types";
import { ConversationListPanel } from "./components/ConversationListPanel";
import { ChatThread } from "./components/ChatThread";
import { NewConversationDialog } from "./components/NewConversationDialog";

export default function MessagesPage() {
  const { user } = useAuth();
  const params = useParams<{ conversationId?: string }>();
  const [, setLocation] = useLocation();
  const activeId = params.conversationId;

  const [listCategory, setListCategory] = useState<"direct" | "maintenance">(
    "direct",
  );
  const [listQuery, setListQuery] = useState("");
  const [newOpen, setNewOpen] = useState(false);

  const { data: activeConversationDetail } = useQuery<MessagingConversation>({
    queryKey: ["/api/messaging/conversations", activeId, "detail"],
    queryFn: async () => {
      const res = await apiRequest(
        "GET",
        `/api/messaging/conversations/${activeId}`,
      );
      return res.json();
    },
    enabled: !!user && !!activeId,
  });

  const isMaintenanceThread = activeConversationDetail?.type === "maintenance";
  const canViewMaintenanceRequest = Boolean(
    activeConversationDetail?.maintenanceRequest?.requestId,
  );

  useEffect(() => {
    if (!activeConversationDetail) return;
    if (
      activeConversationDetail.type === "maintenance" &&
      listCategory !== "maintenance"
    ) {
      setListCategory("maintenance");
    } else if (
      (activeConversationDetail.type === "direct" ||
        activeConversationDetail.type === "group") &&
      listCategory !== "direct"
    ) {
      setListCategory("direct");
    }
  }, [activeConversationDetail?.id, activeConversationDetail?.type]);

  const viewMaintenanceRequest = () => {
    const mrId =
      activeConversationDetail?.maintenanceRequestId ||
      activeConversationDetail?.maintenanceRequest?.requestId;
    if (!mrId) return;
    if (user?.role === "tenant") {
      setLocation("/tenant/requests");
    } else {
      setLocation(`/maintenance?requestId=${encodeURIComponent(mrId)}`);
    }
  };

  const headerLeading = useMemo(
    () => (
      <Button
        variant="ghost"
        size="sm"
        className="md:hidden"
        onClick={() => setLocation("/messages")}
      >
        Back
      </Button>
    ),
    [setLocation],
  );

  const headerTrailing = useMemo(
    () =>
      canViewMaintenanceRequest ? (
        <div className="flex shrink-0 items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-8 shrink-0"
            onClick={viewMaintenanceRequest}
            data-testid="button-view-maintenance-request"
          >
            View request
          </Button>
        </div>
      ) : null,
    [canViewMaintenanceRequest, activeConversationDetail, user?.role],
  );

  const isTenant = user?.role === "tenant";

  return (
    <div
      className={cn(
        "flex min-h-0 w-full flex-col overflow-hidden",
        isTenant ? "tp-messages" : "h-[calc(100vh-3.5rem)]",
      )}
    >
      {isTenant ? (
        <div className="tp-phd !mb-5">
          <div className="tp-phd-icon" aria-hidden>
            <MessagesSquare className="h-5 w-5" />
          </div>
          <div>
            <h1 className="tp-title">Messages</h1>
            <p className="tp-subtitle">Chat with your property manager and maintenance team</p>
          </div>
          <HeaderArt />
        </div>
      ) : (
        <div className="shrink-0 px-3.5 pb-4 pt-3.5 sm:px-6 sm:pt-6 xl:px-12">
          <PageHeader
            icon={MessagesSquare}
            title="Messages"
            description="Direct is for people. Maintenance is for discussions about a repair request."
          />
        </div>
      )}
      <div
        className={cn(
          "flex overflow-hidden",
          isTenant
            ? "tp-messages-frame"
            : "surface-glass mx-3.5 mb-4 min-h-0 flex-1 rounded-card sm:mx-6 xl:mx-12",
        )}
      >
      <aside
        className={cn(
          "flex w-full flex-col border-r bg-white/50 md:w-[20rem] lg:w-[22rem]",
          activeId ? "hidden md:flex" : "flex",
        )}
      >
        <ConversationListPanel
          listCategory={listCategory}
          onListCategoryChange={setListCategory}
          listQuery={listQuery}
          onListQueryChange={setListQuery}
          activeId={activeId}
          onSelectConversation={(id) => setLocation(`/messages/${id}`)}
          onNewConversation={() => setNewOpen(true)}
        />
      </aside>

      <section
        className={cn(
          "flex min-w-0 flex-1 flex-col",
          // Keep the send button clear of the floating IVY button in the corner.
          !isTenant && "[&_[data-messaging-composer]]:pr-20",
          !activeId ? "hidden md:flex" : "flex",
        )}
      >
        {!activeId ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-muted-foreground">
            <MessageSquare className="h-10 w-10 opacity-40" />
            <p className="text-base font-semibold text-[color:var(--brand-navy)]">Select a conversation</p>
            <p className="max-w-sm text-sm">
              Open a chat from the list on the left. Use Direct for people, and Maintenance for a repair request.
            </p>
            {isTenant ? (
              <>
                <p className="text-xs">Your messages with the property team appear here.</p>
                <Button variant="outline" onClick={() => setNewOpen(true)}>
                  New message
                </Button>
              </>
            ) : null}
          </div>
        ) : (
          <ChatThread
            conversationId={activeId}
            headerLeading={headerLeading}
            headerTrailing={headerTrailing}
            onExpandFull={() => setLocation(`/messages/${activeId}`)}
          />
        )}
      </section>

      <NewConversationDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        listCategory={listCategory}
        onCreated={(conv) => {
          if (conv.type === "maintenance") setListCategory("maintenance");
          setLocation(`/messages/${conv.id}`);
        }}
      />
      </div>
    </div>
  );
}
