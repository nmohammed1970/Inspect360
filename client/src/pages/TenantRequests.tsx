import { PreviewableImage } from "@/components/ImagePreview";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ChevronRight,
  ClipboardList,
  FileText,
  Inbox,
  List,
  MessageSquare,
  Plus,
  Loader2,
  PoundSterling,
  Wrench,
} from "lucide-react";
import { useLocation, useSearch } from "wouter";
import { format } from "date-fns";
import { TenantLogRequestDialog } from "@/components/TenantLogRequestDialog";
import { cn } from "@/lib/utils";
import { textBreak } from "@/lib/responsive";
import { StatusBadge } from "@/components/StatusBadge";
import {
  maintenanceRequestStatusTone,
  priorityTone,
  publicCaseStatusTone,
} from "@shared/statusPriorityStyles";
import { formatMaintenanceStatus } from "@shared/inspectionLabels";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
  TenantBand,
  TenantEmpty,
  TenantFilterTiles,
  TenantFlow,
  TenantLoading,
  TenantPage,
  TenantPageHeader,
} from "@/components/tenant/tenantUi";

interface TenantRequestsProps {
  openCreateOnMount?: boolean;
}

const CLOSED = new Set(["resolved", "closed"]);

function caseCategory(item: any): string {
  const key = String(item.categoryKey || item.shortcut || item.category || "").toLowerCase();
  if (key.includes("maint") || key.includes("repair")) return "repair";
  if (key.includes("rent")) return "rent";
  if (key.includes("tenanc")) return "tenancy";
  return "general";
}

export default function TenantRequests({ openCreateOnMount = false }: TenantRequestsProps) {
  const [, navigate] = useLocation();
  const search = useSearch();
  const urlParams = new URLSearchParams(search);
  const shouldCreate = urlParams.get("create") === "true";
  const { communicationsEnabled } = useCompanyModules();

  const { toast } = useToast();
  const [isCreateOpen, setIsCreateOpen] = useState(openCreateOnMount || shouldCreate);
  const [openingDiscussionId, setOpeningDiscussionId] = useState<string | null>(null);
  const [filter, setFilter] = useState("all");

  const requestsQuery = useQuery<any[]>({
    queryKey: ["/api/tenant/maintenance-requests"],
    enabled: !communicationsEnabled,
  });
  const requests = requestsQuery.data || [];

  const casesQuery = useQuery<{ items: any[] }>({
    queryKey: ["/api/communications/tenant/cases"],
    enabled: !!communicationsEnabled,
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/communications/tenant/cases");
      return res.json();
    },
  });

  const { data: maintenanceConversations = [] } = useQuery<
    Array<{ id: string; maintenanceRequestId?: string | null; unreadCount?: number }>
  >({
    queryKey: ["/api/messaging/conversations", "maintenance"],
    queryFn: async () => {
      const res = await apiRequest(
        "GET",
        "/api/messaging/conversations?category=maintenance",
      );
      return res.json();
    },
    refetchInterval: 60_000,
  });

  const discussionUnreadByRequestId = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of maintenanceConversations) {
      if (c.maintenanceRequestId && (c.unreadCount || 0) > 0) {
        map.set(c.maintenanceRequestId, c.unreadCount || 0);
      }
    }
    return map;
  }, [maintenanceConversations]);

  const openMaintenanceDiscussion = async (requestId: string) => {
    setOpeningDiscussionId(requestId);
    try {
      const res = await apiRequest("POST", "/api/messaging/maintenance-discussions", {
        maintenanceRequestId: requestId,
      });
      const conv = await res.json();
      navigate(`/messages/${conv.id}`);
    } catch (err) {
      toast({
        title: "Could not open discussion",
        description: err instanceof Error ? err.message : "Try again",
        variant: "destructive",
      });
    } finally {
      setOpeningDiscussionId(null);
    }
  };

  useEffect(() => {
    if (shouldCreate || openCreateOnMount) {
      setIsCreateOpen(true);
    }
  }, [shouldCreate, openCreateOnMount]);

  const handleDialogChange = (open: boolean) => {
    setIsCreateOpen(open);
    if (!open && shouldCreate) {
      navigate("/tenant/requests", { replace: true });
    }
    if (!open && openCreateOnMount) {
      navigate("/tenant/requests", { replace: true });
    }
  };

  const isLoading = communicationsEnabled
    ? casesQuery.isLoading
    : requestsQuery.isLoading;

  if (isLoading) {
    return (
      <TenantLoading
        variant="list"
        onRetry={() => (communicationsEnabled ? casesQuery.refetch() : requestsQuery.refetch())}
      />
    );
  }

  const caseItems = casesQuery.data?.items || [];
  const openCreate = () =>
    communicationsEnabled ? navigate("/tenant/requests/new") : setIsCreateOpen(true);

  const filteredCases = caseItems.filter((c) => filter === "all" || caseCategory(c) === filter);
  const filteredRequests =
    filter === "all" || filter === "repair" ? requests : [];

  return (
    <TenantPage>
      <TenantPageHeader
        icon={<ClipboardList className="h-5 w-5" />}
        title={communicationsEnabled ? "My Requests" : "My Maintenance Requests"}
        subtitle={
          communicationsEnabled
            ? "Track repairs, rent, tenancy, and other requests"
            : "Track your submitted maintenance requests"
        }
        actions={
          <Button onClick={openCreate} data-testid="button-log-new-request">
            <Plus className="h-4 w-4" />
            {communicationsEnabled ? "New Request" : "Log a Maintenance Request"}
          </Button>
        }
      />

      <TenantBand
        icon={<List className="h-5 w-5" />}
        title="Your requests"
        subtitle="Everything you've sent to your property manager"
        tone="navy"
      >
        {communicationsEnabled ? (
          <TenantFilterTiles
            value={filter}
            onChange={setFilter}
            tiles={[
              { id: "all", label: "All", sub: `${caseItems.filter((c) => !CLOSED.has(String(c.publicStatus || "").toLowerCase())).length} open`, count: caseItems.length, icon: <Inbox className="h-4 w-4" />, tone: "teal" },
              { id: "repair", label: "Repair / maintenance", sub: `${caseItems.filter((c) => caseCategory(c) === "repair" && !CLOSED.has(String(c.publicStatus || "").toLowerCase())).length} open`, count: caseItems.filter((c) => caseCategory(c) === "repair").length, icon: <Wrench className="h-4 w-4" />, tone: "navy" },
              { id: "rent", label: "Rent & payments", sub: `${caseItems.filter((c) => caseCategory(c) === "rent" && !CLOSED.has(String(c.publicStatus || "").toLowerCase())).length} open`, count: caseItems.filter((c) => caseCategory(c) === "rent").length, icon: <PoundSterling className="h-4 w-4" />, tone: "pink" },
              { id: "tenancy", label: "Tenancy", sub: `${caseItems.filter((c) => caseCategory(c) === "tenancy" && !CLOSED.has(String(c.publicStatus || "").toLowerCase())).length} open`, count: caseItems.filter((c) => caseCategory(c) === "tenancy").length, icon: <FileText className="h-4 w-4" />, tone: "amber" },
              { id: "general", label: "General", sub: `${caseItems.filter((c) => caseCategory(c) === "general" && !CLOSED.has(String(c.publicStatus || "").toLowerCase())).length} open`, count: caseItems.filter((c) => caseCategory(c) === "general").length, icon: <MessageSquare className="h-4 w-4" />, tone: "slate" },
            ]}
          />
        ) : null}

        <div className="tp-card">
          {communicationsEnabled ? (
            <>
              <div className="tp-card-head">
                <div className="tp-card-icon tone-navy">
                  <Inbox className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="tp-card-title">
                    {filter === "repair"
                      ? "Repair / maintenance"
                      : filter === "rent"
                        ? "Rent & payments"
                        : filter === "tenancy"
                          ? "Tenancy"
                          : filter === "general"
                            ? "General"
                            : "All requests"}
                  </p>
                  <p className="tp-subtitle">Open first, then most recent</p>
                </div>
                <span className="tp-pill tp-pill-navy">
                  {filteredCases.length} request{filteredCases.length === 1 ? "" : "s"}
                </span>
              </div>
              {filteredCases.length === 0 ? (
              <TenantEmpty
                icon={<Inbox className="h-5 w-5" />}
                title="No requests yet"
                description="When you send a request, you can track it here."
                action={
                  <Button onClick={openCreate}>
                    <Plus className="h-4 w-4" />
                    New Request
                  </Button>
                }
              >
                <TenantFlow
                  steps={[
                    { title: "Send a request", detail: "Repair, rent, tenancy or general" },
                    { title: "Manager replies", detail: "You’ll get a notification" },
                    { title: "Track progress", detail: "See every update here" },
                    { title: "Resolved", detail: "Closed once it’s sorted" },
                  ]}
                />
              </TenantEmpty>
            ) : (
              <div className="tp-table tp-req-table">
                <div className="tp-req-row is-head">
                  <span>Request</span>
                  <span className="ccat">Category</span>
                  <span className="cupd">Updated</span>
                  <span className="cstat">Status</span>
                  <span />
                </div>
                {filteredCases.map((c) => {
                  const category = caseCategory(c);
                  const tone =
                    category === "repair"
                      ? { bg: "#DCE5F0", fg: "#013765", label: "Repair / maintenance", Icon: Wrench }
                      : category === "rent"
                        ? { bg: "#FCDDDF", fg: "#B91C22", label: "Rent & payments", Icon: PoundSterling }
                        : category === "tenancy"
                          ? { bg: "#E5E2FC", fg: "#433AA8", label: "Tenancy", Icon: FileText }
                          : { bg: "#E3E8EF", fg: "#3E5372", label: "General", Icon: MessageSquare };
                  const Icon = tone.Icon;
                  const updated = c.updatedAt || c.lastMessageAt || c.createdAt;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className="tp-req-row"
                      onClick={() => navigate(`/tenant/requests/${c.id}`)}
                      data-testid={`case-${c.id}`}
                    >
                      <div className="tp-charge">
                        <div className="tp-charge-icon" style={{ background: tone.bg, color: tone.fg }}>
                          <Icon className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">{c.subject}</p>
                          <p className="tp-subtitle">{c.reference}</p>
                        </div>
                      </div>
                      <span className="ccat text-sm" style={{ color: "#4B5D75" }}>
                        {tone.label}
                      </span>
                      <span className="cupd text-sm" style={{ color: "#4B5D75" }}>
                        {updated ? format(new Date(updated), "d MMM yyyy") : "—"}
                      </span>
                      <div className="cstat">
                        <StatusBadge tone={publicCaseStatusTone(c.publicStatus)} appearance="soft">
                          {c.publicStatus}
                        </StatusBadge>
                      </div>
                      <ChevronRight className="h-4 w-4" style={{ color: "#4B5D75" }} />
                    </button>
                  );
                })}
              </div>
            )}
            </>
          ) : filteredRequests.length === 0 ? (
            <TenantEmpty
              icon={<ClipboardList className="h-5 w-5" />}
              title="No Requests Yet"
              description="You haven't submitted any maintenance requests yet."
              action={
                <Button onClick={() => setIsCreateOpen(true)} data-testid="button-new-request">
                  <ClipboardList className="h-4 w-4" />
                  Log a Maintenance Request
                </Button>
              }
            />
          ) : (
            <div className="space-y-3">
              {filteredRequests.map((request) => (
                <div key={request.id} className="rounded-lg border p-4" data-testid={`request-${request.id}`}>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className={cn("min-w-0 flex-1", textBreak)}>
                      <p className="text-base font-semibold">{request.title}</p>
                      {request.description ? (
                        <p className="mt-2 text-sm text-muted-foreground">{request.description}</p>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <StatusBadge tone={maintenanceRequestStatusTone(request.status)} appearance="soft" className="capitalize">
                        {formatMaintenanceStatus(request.status)}
                      </StatusBadge>
                      <StatusBadge tone={priorityTone(request.priority)} appearance="soft" className="capitalize">
                        {request.priority}
                      </StatusBadge>
                    </div>
                  </div>
                  {request.photoUrls && request.photoUrls.length > 0 ? (
                    <div className="mt-3 flex max-w-full gap-2 overflow-x-auto">
                      {request.photoUrls.map((url: string, index: number) => (
                        <PreviewableImage
                          key={index}
                          src={url}
                          alt={`Maintenance photo ${index + 1}`}
                          title={request.title || "Maintenance request"}
                          caption={`Photo ${index + 1}`}
                          gallery={request.photoUrls.map((src: string, photoIndex: number) => ({
                            src,
                            alt: `Maintenance photo ${photoIndex + 1}`,
                            title: request.title || "Maintenance request",
                            caption: `Photo ${photoIndex + 1}`,
                          }))}
                          index={index}
                          className="h-24 w-24 shrink-0 rounded-lg object-cover"
                        />
                      ))}
                    </div>
                  ) : null}
                  {request.aiSuggestedFixes ? (
                    <div className={cn("mt-3 rounded-lg bg-muted p-3", textBreak)}>
                      <div className="text-sm font-semibold">AI Suggested Fixes:</div>
                      <div className="whitespace-pre-wrap text-sm text-muted-foreground">
                        {request.aiSuggestedFixes}
                      </div>
                    </div>
                  ) : null}
                  <div className="mt-3 flex flex-col gap-2 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
                    <span>Submitted: {format(new Date(request.createdAt), "d MMM yyyy, HH:mm")}</span>
                    <div className="flex items-center gap-2">
                      {request.assignedTo ? <span>Assigned to maintenance team</span> : null}
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8"
                        disabled={openingDiscussionId === request.id}
                        onClick={() => openMaintenanceDiscussion(request.id)}
                        data-testid={`button-discussion-${request.id}`}
                      >
                        {openingDiscussionId === request.id ? (
                          <Loader2 className="h-3.5 w-3.5" />
                        ) : (
                          <MessageSquare className="h-3.5 w-3.5" />
                        )}
                        Discussion
                        {(discussionUnreadByRequestId.get(request.id) || 0) > 0 ? (
                          <Badge className="ml-1.5 h-4 min-w-4 rounded-full px-1 text-[10px]">
                            {discussionUnreadByRequestId.get(request.id)}
                          </Badge>
                        ) : null}
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </TenantBand>

      <TenantLogRequestDialog open={isCreateOpen} onOpenChange={handleDialogChange} />
    </TenantPage>
  );
}
