import { PreviewableImage } from "@/components/ImagePreview";
import { useState, useRef, useEffect, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { Link, useLocation, useSearch, useParams } from "wouter";
import { navigateWithContext } from "@/navigation";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Plus, Wrench, Upload, Sparkles, Loader2, X, Check, ChevronsUpDown, Pencil, Trash2, Clipboard, Calendar, User as UserIcon, AlertCircle, AlertTriangle, CheckCircle2, Clock, Building2, MoreVertical, ArrowRight, MessageSquare, Info, Search } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { WorkOrderFinanceLinks } from "@/components/maintenance-quotes/WorkOrderFinanceLinks";
import { EmergencyAlerts } from "@/components/maintenance/EmergencyAlerts";
import { DeleteConfirmDialog } from "@/components/DeleteConfirmDialog";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { LIST_PAGE_SIZE, ListPagination } from "@/components/ListPagination";
import { useToast } from "@/hooks/use-toast";
import { formatDistanceToNow } from "date-fns";
import { useLocale } from "@/contexts/LocaleContext";
import { LocaleDateInput } from "@/components/LocaleDateInput";
import {
  MaintenanceAiAnalysisView,
  applyMaintenanceAiNote,
} from "@/components/MaintenanceAiAnalysisView";
import { formatInspectionNote, parseInspectionNote } from "@shared/inspectionNoteSections";
import {
  formatMaintenanceStatus,
  formatWorkOrderStatus,
} from "@shared/inspectionLabels";
import {
  maintenanceRequestStatusTone,
  priorityTone as sharedPriorityTone,
  toneClass,
  workOrderStatusTone,
  type SemanticTone,
} from "@shared/statusPriorityStyles";
import { StatusBadge } from "@/components/StatusBadge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { insertMaintenanceRequestSchema } from "@shared/schema";
import type { MaintenanceRequest, Property, User } from "@shared/schema";
import { z } from "zod";
import { ObjectUploader } from "@/components/ObjectUploader";
import { ModernFilePickerInline } from "@/components/ModernFilePickerInline";
import { extractFileUrlFromUploadResponse, cn, sortByName } from "@/lib/utils";
import { useModules } from "@/hooks/use-modules";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { WorkOrderCompleteDialog } from "@/components/WorkOrderCompleteDialog";
import { ClearFiltersButton } from "@/components/ClearFiltersButton";
import { BlockSelect, PropertySelect } from "@/components/SearchableSelect";
import { pagePad, dialogContentBase } from "@/lib/responsive";
import { PageHeader } from "@/components/PageHeader";
import { LinkedCasesPanel } from "@/components/communications/LinkedCasesPanel";
import {
  PillFilterTabs,
  FilterToolbar,
  StatusPill,
  PortfolioDataTable,
  PortfolioTableHeader,
  PortfolioTableBody,
  PortfolioTableRow,
  PortfolioTableHead,
  PortfolioTableCell,
} from "@/components/workspace";

type MaintenanceRequestWithDetails = MaintenanceRequest & {
  property?: { name: string; address: string };
  reportedByUser?: { firstName: string; lastName: string };
  assignedToUser?: { firstName: string; lastName: string };
};

interface WorkOrder {
  id: string;
  status: string;
  slaDue?: string | null;
  scheduledAt?: string | null;
  arrivedAt?: string | null;
  authorisationStatus?: string | null;
  costEstimate?: number | null;
  costActual?: number | null;
  createdAt: string;
  updatedAt?: string;
  teamId?: string | null;
  assignedToId?: string | null;
  contractorId?: string | null;
  maintenanceRequest: {
    id: string;
    title: string;
    description?: string;
    priority: string;
    propertyId?: string | null;
    blockId?: string | null;
  };
  property?: { id?: string; name?: string } | null;
  block?: { id?: string; name?: string } | null;
  contractor?: {
    id?: string;
    firstName?: string;
    lastName?: string;
    email?: string;
    companyName?: string | null;
  } | null;
  assignedToUser?: {
    id?: string;
    firstName?: string;
    lastName?: string;
    email?: string;
  } | null;
  team?: {
    id?: string;
    name?: string;
    email?: string;
  } | null;
  /** Managers only: who an unassigned job has been offered to. */
  offer?: { state: "waiting" | "no_answer"; names: string[]; replyBy: string | null } | null;
}

type WorkOrderStage = { label: string; detail?: string; tone: SemanticTone };

const namedPerson = (workOrder: WorkOrder): string => {
  const user = [workOrder.assignedToUser?.firstName, workOrder.assignedToUser?.lastName].filter(Boolean).join(" ").trim();
  if (user) return user;
  const contractor = [workOrder.contractor?.firstName, workOrder.contractor?.lastName].filter(Boolean).join(" ").trim();
  return contractor || workOrder.contractor?.companyName || "";
};

const listNames = (names: string[]) =>
  names.length <= 2 ? names.join(" and ") : `${names[0]}, ${names[1]} and ${names.length - 2} more`;

/** Where a job has got to, in words: who it is waiting on, who has it, or what is needed next. */
function workOrderStage(workOrder: WorkOrder): WorkOrderStage {
  const who = namedPerson(workOrder);
  switch (workOrder.status) {
    case "completed":
      return { label: "Completed", detail: who ? `Done by ${who}` : undefined, tone: "success" };
    case "rejected":
      return { label: "Rejected", tone: "critical" };
    case "in_progress":
      return { label: "In progress", detail: who ? `${who} is working on it` : undefined, tone: "warning" };
    case "waiting_parts":
      return { label: "Waiting for parts", detail: who || undefined, tone: "action" };
    case "assigned":
      return { label: "Accepted", detail: who ? `${who} has the job` : undefined, tone: "info" };
    case "pending_acceptance": {
      const offer = workOrder.offer;
      if (offer?.state === "waiting") {
        const by = offer.replyBy
          ? new Date(offer.replyBy).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
          : "";
        return {
          label: "Awaiting acceptance",
          detail: `Offered to ${listNames(offer.names)}${by ? `. Reply due ${by}` : ""}`,
          tone: "warning",
        };
      }
      if (offer?.state === "no_answer") {
        return { label: "Nobody accepted", detail: "Ask again or assign someone yourself", tone: "critical" };
      }
      if (who) return { label: "Awaiting acceptance", detail: `Offered to ${who}`, tone: "warning" };
      return {
        label: "Needs assigning",
        detail: workOrder.team?.name ? `Not offered to ${workOrder.team.name} yet` : "No team or person chosen",
        tone: "critical",
      };
    }
    default:
      return { label: formatWorkOrderStatus(workOrder.status), tone: workOrderStatusTone(workOrder.status) };
  }
}

const workOrderAssigneeLabel = (workOrder: WorkOrder): string | null => {
  const userName = [workOrder.assignedToUser?.firstName, workOrder.assignedToUser?.lastName]
    .filter(Boolean)
    .join(" ")
    .trim();
  if (userName) return userName;
  const contractorName = [workOrder.contractor?.firstName, workOrder.contractor?.lastName]
    .filter(Boolean)
    .join(" ")
    .trim();
  if (contractorName) return contractorName;
  if (workOrder.contractor?.companyName) return workOrder.contractor.companyName;
  if (workOrder.status === "pending_acceptance") return "Awaiting acceptance";
  return null;
};

const createMaintenanceSchema = insertMaintenanceRequestSchema
  .omit({ organizationId: true }) // Backend adds this from session
  .extend({
    title: z.string().min(1, "Title is required"),
    propertyId: z.string().optional(), // Optional - can log maintenance against block only
    blockId: z.string().optional(),
    priority: z.enum(["low", "medium", "high", "urgent"]),
    dueDate: z.string().optional().or(z.date().optional()),
  }).refine((data) => data.propertyId || data.blockId, {
    message: "Either a property or a block must be selected",
    path: ["propertyId"],
  });

export default function Maintenance() {
  const { user } = useAuth();
  const { toast } = useToast();
  const locale = useLocale();
  const [location, navigate] = useLocation();
  const searchParams = useSearch();
  const params = useParams<{ id?: string }>();
  const maintenanceId = params?.id;
  const urlPropertyId = new URLSearchParams(searchParams).get("propertyId");
  const urlBlockId = new URLSearchParams(searchParams).get("blockId");
  const urlStatus = new URLSearchParams(searchParams).get("status");
  const urlPriority = new URLSearchParams(searchParams).get("priority");
  const urlAssigned = new URLSearchParams(searchParams).get("assigned");
  const urlWoStatus = new URLSearchParams(searchParams).get("woStatus");
  const urlRequestId = new URLSearchParams(searchParams).get("requestId");
  const shouldCreate = new URLSearchParams(searchParams).get("create");
  const reservedMaintenanceIds = ["work-orders", "feedback", "finance", "new"];
  const focusedRequestId =
    urlRequestId ||
    (maintenanceId && !reservedMaintenanceIds.includes(maintenanceId) ? maintenanceId : null);
  const requestFocusAppliedRef = useRef<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isAutoOpening, setIsAutoOpening] = useState(false);
  const [editingRequest, setEditingRequest] = useState<MaintenanceRequestWithDetails | null>(null);
  const [selectedStatus, setSelectedStatus] = useState<string>(() =>
    urlStatus === "open" || urlStatus === "in_progress" || urlStatus === "completed" || urlStatus === "closed"
      ? urlStatus
      : "all",
  );
  const [filterProperty, setFilterProperty] = useState<string>(() => urlPropertyId || "all");
  const [filterBlock, setFilterBlock] = useState<string>(() => urlBlockId || "all");
  const [filterPriority, setFilterPriority] = useState<string>(() =>
    urlPriority === "urgent" || urlPriority === "high" || urlPriority === "medium" || urlPriority === "low"
      ? urlPriority
      : "all",
  );
  const [filterAssigned, setFilterAssigned] = useState<string>(() =>
    urlAssigned === "unassigned" ? "unassigned" : "all",
  );
  const [requestSearch, setRequestSearch] = useState("");
  const [workOrderSearch, setWorkOrderSearch] = useState("");
  const [selectedWorkOrderStatus, setSelectedWorkOrderStatus] = useState<string>(() =>
    urlWoStatus === "open" ||
    urlWoStatus === "pending_acceptance" ||
    urlWoStatus === "assigned" ||
    urlWoStatus === "in_progress" ||
    urlWoStatus === "waiting_parts" ||
    urlWoStatus === "completed" ||
    urlWoStatus === "rejected"
      ? urlWoStatus
      : "all",
  );
  const [requestPage, setRequestPage] = useState(1);
  const [workOrderPage, setWorkOrderPage] = useState(1);
  const [formBlockFilter, setFormBlockFilter] = useState<string>("all");
  const [uploadedImages, setUploadedImages] = useState<string[]>([]);
  const [aiSuggestions, setAiSuggestions] = useState<string>("");

  const { isModuleEnabled, isLoading: isLoadingModules } = useModules();
  // We can't do early return here because other hooks (like useQuery below) might be called conditionally if we don't watch out.
  // Actually, 'Maintenance' component uses useQuery LATER.
  // React rule: Hooks must be called in the same order.
  // If we return early here, all subsequent hooks will NOT optionally run, causing "Rendered fewer hooks than expected".
  // SOLUTION: Move all Hooks to the top, before any early return.

  const isMaintenanceEnabled = isModuleEnabled("maintenance");
  const isAiEnabled = isModuleEnabled("ai_preventative");
  // Work orders ship inside the maintenance marketplace module (no separate work_orders key)
  const isWorkOrdersEnabled = isMaintenanceEnabled;

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [currentStep, setCurrentStep] = useState<"form" | "images" | "suggestions" | "review">("form");
  const [isUploadingImages, setIsUploadingImages] = useState(false);
  const [imageUploadProgress, setImageUploadProgress] = useState(0);
  const processedMaintenanceIdRef = useRef<string | null>(null);

  // Work order creation state
  const [isWorkOrderDialogOpen, setIsWorkOrderDialogOpen] = useState(false);
  const [selectedRequestForWorkOrder, setSelectedRequestForWorkOrder] = useState<MaintenanceRequestWithDetails | null>(null);
  const [completeWorkOrderId, setCompleteWorkOrderId] = useState<string | null>(null);
  const [requestToDelete, setRequestToDelete] = useState<MaintenanceRequestWithDetails | null>(null);
  const [workOrderToDelete, setWorkOrderToDelete] = useState<WorkOrder | null>(null);
  const [scheduleWorkOrder, setScheduleWorkOrder] = useState<WorkOrder | null>(null);
  const [scheduleAtLocal, setScheduleAtLocal] = useState("");
  const [openingDiscussionId, setOpeningDiscussionId] = useState<string | null>(null);

  const { data: completionChecklists = [] } = useQuery<any[]>({
    queryKey: ["/api/completion-checklists"],
    queryFn: async () => {
      const res = await fetch("/api/completion-checklists", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch checklists");
      return res.json();
    },
  });
  const activeCompletionChecklists = completionChecklists.filter((c: any) => c.isActive !== false);

  // Demo: clerks can see org-wide work orders alongside field/admin roles.
  const canSeeWorkOrders =
    user?.role === "owner" ||
    user?.role === "clerk" ||
    user?.role === "contractor" ||
    user?.role === "maintenance_admin";
  const isAssigneeRole = user?.role === "contractor";
  const canFieldAct =
    user?.role === "clerk" ||
    user?.role === "contractor" ||
    user?.role === "maintenance_admin";
  const isMaintenanceManager =
    user?.role === "owner" || user?.role === "maintenance_admin";
  const canReassignWorkOrder =
    user?.role === "owner" || user?.role === "maintenance_admin";
  const tabFromUrl = new URLSearchParams(searchParams).get("tab");
  const defaultWorkOrdersTab =
    tabFromUrl === "work-orders" ||
    (canFieldAct && tabFromUrl !== "requests" && !urlRequestId);
  const [activeTab, setActiveTab] = useState(
    defaultWorkOrdersTab && canSeeWorkOrders ? "work-orders" : "requests",
  );

  useEffect(() => {
    if (tabFromUrl === "work-orders" && canSeeWorkOrders) {
      setActiveTab("work-orders");
    } else if (tabFromUrl === "work-orders" && !canSeeWorkOrders) {
      setActiveTab("requests");
    } else if (tabFromUrl === "requests" || urlRequestId) {
      setActiveTab("requests");
    }
  }, [tabFromUrl, canSeeWorkOrders, urlRequestId]);

  useEffect(() => {
    setRequestPage(1);
  }, [selectedStatus, filterProperty, filterBlock, filterPriority, filterAssigned, requestSearch]);

  useEffect(() => {
    setWorkOrderPage(1);
  }, [filterProperty, filterBlock, workOrderSearch, selectedWorkOrderStatus]);

  const { data: maintenancePage, isLoading, isFetching: requestsFetching } = useQuery<{
    items: MaintenanceRequestWithDetails[];
    total: number;
    page: number;
    pageSize: number;
    counts: { all: number; open: number; in_progress: number; completed: number; closed: number };
  }>({
    queryKey: [
      "/api/maintenance",
      "page",
      requestPage,
      selectedStatus,
      filterProperty,
      filterBlock,
      filterPriority,
      filterAssigned,
      requestSearch,
      focusedRequestId,
    ],
    enabled: isMaintenanceEnabled !== false,
    placeholderData: (previous) => previous,
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(requestPage),
        pageSize: String(LIST_PAGE_SIZE),
      });
      if (selectedStatus !== "all") params.set("status", selectedStatus);
      if (filterProperty !== "all") params.set("propertyId", filterProperty);
      if (filterBlock !== "all") params.set("blockId", filterBlock);
      if (filterPriority !== "all") params.set("priority", filterPriority);
      if (filterAssigned !== "all") params.set("assigned", filterAssigned);
      if (requestSearch.trim()) params.set("search", requestSearch.trim());
      if (focusedRequestId && requestFocusAppliedRef.current !== focusedRequestId) {
        params.set("focusId", focusedRequestId);
      }
      const res = await fetch(`/api/maintenance?${params}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load maintenance requests");
      return res.json();
    },
  });
  const requests = maintenancePage?.items ?? [];
  const requestTotal = maintenancePage?.total ?? 0;
  const requestCounts = maintenancePage?.counts ?? {
    all: 0,
    open: 0,
    in_progress: 0,
    completed: 0,
    closed: 0,
  };

  const { data: linkedRequest, isFetched: linkedRequestFetched, isError: linkedRequestMissing } = useQuery<MaintenanceRequestWithDetails>({
    queryKey: ["/api/maintenance", maintenanceId],
    enabled: !!maintenanceId,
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
    enabled: !!user && isMaintenanceEnabled !== false,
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

  // Fetch properties
  const { data: properties = [] } = useQuery<Property[]>({
    queryKey: ["/api/properties"],
    enabled: isMaintenanceEnabled !== false
  });

  // Fetch blocks
  const { data: blocks = [] } = useQuery<{ id: string; name: string }[]>({
    queryKey: ["/api/blocks", "summary"],
    queryFn: async () => {
      const res = await fetch("/api/blocks?summary=1", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load blocks");
      return res.json();
    },
    enabled: isMaintenanceEnabled !== false
  });

  // Fetch organization clerks (for assignment)
  const { data: clerks = [] } = useQuery<User[]>({
    queryKey: ["/api/users/clerks"],
    enabled: isMaintenanceManager && isMaintenanceEnabled !== false,
  });

  // Fetch work orders (owners: org-wide; clerks/contractors: assignee-scoped by API)
  const { data: workOrders = [], isLoading: workOrdersLoading } = useQuery<WorkOrder[]>({
    queryKey: ["/api/work-orders"],
    enabled: canSeeWorkOrders && isMaintenanceEnabled !== false,
  });

  // Fetch teams for work order assignment
  const { data: teams = [] } = useQuery<any[]>({
    queryKey: ["/api/teams"],
    enabled:
      (isMaintenanceManager || canReassignWorkOrder || canSeeWorkOrders) &&
      isMaintenanceEnabled !== false,
  });

  // Work order creation mutation
  const createWorkOrderMutation = useMutation({
    mutationFn: async (data: any) => {
      return apiRequest("POST", "/api/work-orders", data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/work-orders"] });
      queryClient.invalidateQueries({ queryKey: ["/api/maintenance"] });
      setIsWorkOrderDialogOpen(false);
      setSelectedRequestForWorkOrder(null);
      toast({ title: "Work order created successfully" });
    },
    onError: () => {
      toast({ title: "Failed to create work order", variant: "destructive" });
    },
  });

  const runPipelineMutation = useMutation({
    mutationFn: async (requestId: string) => {
      const res = await apiRequest("POST", `/api/maintenance/${requestId}/run-assignment-pipeline`, {});
      return (await res.json()) as { offered?: boolean; memberName?: string; reason?: string };
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["/api/work-orders"] });
      queryClient.invalidateQueries({ queryKey: ["/api/maintenance"] });
      if (result.offered) {
        toast({
          title: result.memberName ? `Job offered to ${result.memberName}` : "Job offered",
          description: "They have been emailed and texted. You'll be told if nobody accepts.",
        });
        return;
      }
      const why: Record<string, { title: string; description: string }> = {
        no_team: {
          title: "No team covers this type of repair",
          description: "A job has been opened, but nobody was asked. Open it and choose who should do it.",
        },
        no_eligible_member: {
          title: "Nobody in the team is free right now",
          description: "A job has been opened, but nobody was asked. Open it and assign someone yourself.",
        },
        already_assigned: { title: "This job already has someone", description: "Nobody new was asked." },
        waiting: { title: "Someone has already been asked", description: "They still have time to answer." },
      };
      const message = why[result.reason || ""] ?? {
        title: "The job could not be offered",
        description: "A job has been opened. Open it and assign someone yourself.",
      };
      toast({ ...message, variant: result.reason === "already_assigned" || result.reason === "waiting" ? "default" : "destructive" });
    },
    onError: (error: Error) => {
      toast({ title: "Could not assign", description: error.message, variant: "destructive" });
    },
  });

  // Work order status update mutation
  const updateWorkOrderStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      await apiRequest("PATCH", `/api/work-orders/${id}/status`, { status });
      return { id, status };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/work-orders"] });
      toast({ title: "Work order status updated successfully" });
    },
    onError: () => {
      toast({ title: "Failed to update work order status", variant: "destructive" });
    },
  });

  const reassignWorkOrderMutation = useMutation({
    mutationFn: async ({
      id,
      assignedToId,
      contractorId,
      status,
    }: {
      id: string;
      assignedToId: string;
      contractorId: string | null;
      status?: string;
    }) => {
      const res = await apiRequest("PATCH", `/api/work-orders/${id}`, {
        assignedToId,
        contractorId,
        ...(status ? { status } : {}),
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/work-orders"] });
      toast({ title: "Assignee updated" });
    },
    onError: (e: Error) => {
      toast({
        title: "Failed to update assignee",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  const canScheduleWorkOrder =
    user?.role === "owner" ||
    user?.role === "clerk" ||
    user?.role === "contractor" ||
    user?.role === "maintenance_admin";

  const openScheduleDialog = (workOrder: WorkOrder) => {
    const existing = workOrder.scheduledAt ? new Date(workOrder.scheduledAt) : null;
    const base =
      existing && !Number.isNaN(existing.getTime()) && existing.getTime() >= Date.now() - 60_000
        ? existing
        : new Date();
    if (!existing) {
      base.setMinutes(0, 0, 0);
      if (base.getTime() < Date.now()) {
        base.setHours(base.getHours() + 1);
      }
    }
    const pad = (n: number) => String(n).padStart(2, "0");
    const local = `${base.getFullYear()}-${pad(base.getMonth() + 1)}-${pad(base.getDate())}T${pad(base.getHours())}:${pad(base.getMinutes())}`;
    setScheduleAtLocal(local);
    setScheduleWorkOrder(workOrder);
  };

  const scheduleWorkOrderMutation = useMutation({
    mutationFn: async ({ id, scheduledAt }: { id: string; scheduledAt: string }) => {
      const res = await apiRequest("POST", `/api/work-orders/${id}/schedule`, { scheduledAt });
      return res.json();
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["/api/work-orders"] });
      setScheduleWorkOrder(null);
      toast({
        title: "Job scheduled",
        description: data?.warning || (data?.emailed || data?.notified ? "Tenant notified" : "No tenant email on file"),
      });
    },
    onError: (e: any) => {
      toast({
        title: "Failed to schedule job",
        description: e?.message || "Failed to schedule job",
        variant: "destructive",
      });
    },
  });

  const arriveOnSiteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/work-orders/${id}/arrive`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/work-orders"] });
      toast({ title: "Arrived on site", description: "Arrival recorded" });
    },
    onError: (e: any) => {
      toast({
        title: "Failed to mark arrival",
        description: e?.message || "Failed to mark arrival",
        variant: "destructive",
      });
    },
  });

  const deleteRequestMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/maintenance/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/maintenance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/work-orders"] });
      queryClient.invalidateQueries({ queryKey: ["/api/analytics/work-orders"] });
      setRequestToDelete(null);
      toast({
        title: "Request deleted",
        description: "Any linked work orders were deleted automatically.",
      });
    },
    onError: (e: any) => {
      toast({
        title: "Failed to delete request",
        description: e?.message,
        variant: "destructive",
      });
    },
  });

  const deleteWorkOrderMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/work-orders/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/work-orders"] });
      queryClient.invalidateQueries({ queryKey: ["/api/analytics/work-orders"] });
      setWorkOrderToDelete(null);
      toast({ title: "Work order deleted" });
    },
    onError: (e: any) => {
      toast({
        title: "Failed to delete work order",
        description: e?.message,
        variant: "destructive",
      });
    },
  });

  // AI analyze image mutation
  const analyzeMutation = useMutation({
    mutationFn: async ({ imageUrl, description }: { imageUrl: string; description: string }) => {
      const res = await apiRequest("POST", "/api/maintenance/analyze-image", {
        imageUrl,
        issueDescription: description,
      });
      return await res.json();
    },
    onSuccess: (data: any) => {
      const existingDesc = form.getValues("description") || "";
      const applied = applyMaintenanceAiNote(data.suggestedFixes || "", {
        preferExistingDescription: existingDesc,
      });
      setAiSuggestions(applied.aiSuggestedFixes);
      if (applied.description) {
        form.setValue("description", applied.description);
      }
      setCurrentStep("suggestions");
      toast({
        title: "AI Analysis Complete",
        description: "Review the suggested fixes below",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Analysis Failed",
        description: error.message || "Failed to analyze image",
        variant: "destructive",
      });
    },
  });

  // Create maintenance request mutation
  const createMutation = useMutation({
    mutationFn: async (data: z.infer<typeof createMaintenanceSchema> & {
      photoUrls?: string[];
      aiSuggestedFixes?: string;
    }) => {
      const res = await apiRequest("POST", "/api/maintenance", data);
      return await res.json();
    },
    onSuccess: async () => {
      try {
        console.log("[Maintenance] Request created successfully, refetching queries...");

        // Explicitly refetch to ensure we get the latest data
        await queryClient.refetchQueries({ queryKey: ["/api/maintenance"] });

        console.log("[Maintenance] Refetch complete, showing toast...");

        toast({
          title: "Success",
          description: "Maintenance request created successfully",
        });

        console.log("[Maintenance] Cleaning up form state...");

        setIsCreateOpen(false);
        form.reset();
        setUploadedImages([]);
        setAiSuggestions("");
        setCurrentStep("form");

        console.log("[Maintenance] Form cleanup complete");
      } catch (error) {
        console.error("[Maintenance] Error in onSuccess:", error);
        toast({
          title: "Warning",
          description: "Request created but there was an issue refreshing the list",
          variant: "destructive",
        });
      }
    },
    onError: (error) => {
      console.error("[Maintenance] Failed to create maintenance request:", error);
      toast({
        title: "Error",
        description: "Failed to create maintenance request",
        variant: "destructive",
      });
    },
  });

  // Update maintenance request mutation
  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<z.infer<typeof createMaintenanceSchema>> & { photoUrls?: string[]; aiSuggestedFixes?: string } }) => {
      const res = await apiRequest("PATCH", `/api/maintenance/${id}`, data);
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/maintenance"] });
      toast({
        title: "Success",
        description: "Maintenance request updated successfully",
      });

      setIsCreateOpen(false);
      setEditingRequest(null);
      form.reset();
      setUploadedImages([]);
      setAiSuggestions("");
      setCurrentStep("form");
    },
    onError: (error) => {
      console.error("[Maintenance] Failed to update maintenance request:", error);
      toast({
        title: "Error",
        description: "Failed to update maintenance request",
        variant: "destructive",
      });
    },
  });

  // Update status mutation
  const updateStatusMutation = useMutation({
    mutationFn: async ({ id, status, assignedTo }: { id: string; status: string; assignedTo?: string }) => {
      const res = await apiRequest("PATCH", `/api/maintenance/${id}`, { status, assignedTo });
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/maintenance"] });
      toast({
        title: "Success",
        description: "Maintenance request updated successfully",
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to update maintenance request",
        variant: "destructive",
      });
    },
  });

  const form = useForm<z.infer<typeof createMaintenanceSchema>>({
    resolver: zodResolver(createMaintenanceSchema),
    defaultValues: {
      title: "",
      description: "",
      propertyId: "",
      blockId: "",
      priority: "medium",
      reportedBy: user?.id || "",
    },
  });

  const handleImageFilesSelected = async (files: File[]) => {
    if (files.length === 0) return;

    setIsUploadingImages(true);
    setImageUploadProgress(0);

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        
        // Get upload parameters
        const response = await fetch("/api/objects/upload", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
        });

        if (!response.ok) {
          throw new Error(`Failed to get upload URL: ${response.statusText}`);
        }

        const data = await response.json();
        if (!data.uploadURL) {
          throw new Error("Invalid upload URL response");
        }

        // Ensure URL is absolute
        let uploadURL = data.uploadURL;
        if (uploadURL.startsWith('/')) {
          uploadURL = `${window.location.origin}${uploadURL}`;
        }

        // Upload file
        const uploadResponse = await fetch(uploadURL, {
          method: 'PUT',
          body: file,
          headers: {
            'Content-Type': file.type,
          },
        });

        if (!uploadResponse.ok) {
          throw new Error(`Upload failed: ${uploadResponse.statusText}`);
        }

        // Extract file URL
        let fileUrl: string | null = null;
        try {
          const text = await uploadResponse.text();
          let responseBody: any = null;
          if (text) {
            try {
              responseBody = JSON.parse(text);
            } catch {
              responseBody = text;
            }
          }

          const mockFile = {
            response: {
              body: responseBody,
              url: uploadResponse.headers.get('Location') || undefined,
            },
            meta: {
              originalUploadURL: uploadURL,
            },
          };

          fileUrl = extractFileUrlFromUploadResponse(mockFile, responseBody);
        } catch (e) {
          // Fallback: extract from upload URL
          try {
            const urlObj = new URL(uploadURL);
            fileUrl = urlObj.pathname;
          } catch {
            fileUrl = uploadURL;
          }
        }

        if (fileUrl) {
          const absoluteUrl = fileUrl.startsWith('/')
            ? `${window.location.origin}${fileUrl}`
            : fileUrl;

          setUploadedImages((prev) => {
            if (prev.includes(absoluteUrl)) {
              return prev;
            }
            return [...prev, absoluteUrl];
          });

          // Set ACL in background
          fetch('/api/objects/set-acl', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ photoUrl: absoluteUrl }),
          }).catch(error => {
            console.error('[Maintenance] Error setting ACL:', error);
          });
        }

        setImageUploadProgress(Math.round(((i + 1) / files.length) * 100));
      }
    } catch (error: any) {
      console.error('[Maintenance] Upload error:', error);
      toast({
        variant: "destructive",
        title: "Upload Failed",
        description: error.message || "Failed to upload images",
      });
    } finally {
      setIsUploadingImages(false);
    }
  };

  useEffect(() => {
    if (!focusedRequestId) return;
    setSelectedStatus("all");
    setFilterPriority("all");
    setFilterAssigned("all");
    setRequestSearch("");
    requestFocusAppliedRef.current = null;
  }, [focusedRequestId]);

  useEffect(() => {
    if (maintenancePage?.page && focusedRequestId && maintenancePage.page !== requestPage) {
      setRequestPage(maintenancePage.page);
    }
  }, [maintenancePage?.page, focusedRequestId, requestPage]);

  useEffect(() => {
    if (!focusedRequestId || !requests.length) return;
    const match = requests.find((request) => request.id === focusedRequestId);
    if (!match) return;
    requestFocusAppliedRef.current = focusedRequestId;
    const timer = window.setTimeout(() => {
      const nodes = [
        document.getElementById(`maintenance-request-${focusedRequestId}`),
        document.getElementById(`maintenance-request-card-${focusedRequestId}`),
      ];
      const node = nodes.find((item) => item && item.offsetParent !== null) || nodes.find(Boolean);
      node?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [focusedRequestId, requests]);

  // Deep-link: filter list to a property (e.g. from property card Maintenance action)
  useEffect(() => {
    if (urlPropertyId) {
      setFilterProperty(urlPropertyId);
    }
  }, [urlPropertyId]);

  // Deep-link: filter list to a block (Block Management / BlockDetail jobs)
  useEffect(() => {
    if (urlBlockId) {
      setFilterBlock(urlBlockId);
    }
  }, [urlBlockId]);

  useEffect(() => {
    if (
      urlStatus === "open" ||
      urlStatus === "in_progress" ||
      urlStatus === "completed" ||
      urlStatus === "closed"
    ) {
      setSelectedStatus(urlStatus);
    }
  }, [urlStatus]);

  useEffect(() => {
    if (
      urlPriority === "urgent" ||
      urlPriority === "high" ||
      urlPriority === "medium" ||
      urlPriority === "low"
    ) {
      setFilterPriority(urlPriority);
    }
  }, [urlPriority]);

  useEffect(() => {
    if (urlAssigned === "unassigned") {
      setFilterAssigned("unassigned");
    }
  }, [urlAssigned]);

  useEffect(() => {
    if (
      urlWoStatus === "open" ||
      urlWoStatus === "pending_acceptance" ||
      urlWoStatus === "assigned" ||
      urlWoStatus === "in_progress" ||
      urlWoStatus === "waiting_parts" ||
      urlWoStatus === "completed" ||
      urlWoStatus === "rejected"
    ) {
      setSelectedWorkOrderStatus(urlWoStatus);
    }
  }, [urlWoStatus]);

  // Handle URL parameters for create → dedicated form page
  useEffect(() => {
    if (shouldCreate === "true") {
      const q = urlPropertyId ? `?propertyId=${urlPropertyId}` : "";
      navigate(`/maintenance/new${q}`, { replace: true });
    }
  }, [urlPropertyId, shouldCreate, navigate]);

  // Handle dialog state change
  const handleDialogChange = (open: boolean) => {
    setIsCreateOpen(open);
    if (open && !editingRequest && !isAutoOpening) {
      // Reset form when opening dialog for a new request (unless auto-opening from URL)
      form.reset();
      setCurrentStep("form");
      setUploadedImages([]);
      setAiSuggestions("");
      setFormBlockFilter("all");
    }
    if (!open) {
      // Clear editing state when closing
      setEditingRequest(null);
      setUploadedImages([]);
      setAiSuggestions("");
      setIsAutoOpening(false);
      setFormBlockFilter("all");
    }
    // Don't reset when closing - it would cancel any pending form submission
    // Form will be reset in the mutation onSuccess callback after successful submission
  };

  if (!isLoadingModules && !isMaintenanceEnabled) {
    return (
      <div className={cn("container mx-auto min-w-0 flex flex-col items-center justify-center min-h-[60vh] text-center space-y-4", pagePad)}>
        <div className="h-16 w-16 rounded-full bg-muted flex items-center justify-center">
          <Wrench className="h-8 w-8 text-muted-foreground" />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-bold">Maintenance Module Required</h1>
          <p className="text-muted-foreground max-w-md">
            Maintenance & Work Orders features are not enabled for your organization.
            <br />
            Please contact your administrator to activate this module.
          </p>
        </div>
        <Button variant="default" onClick={() => window.location.href = "/billing"}>
          View Modules
        </Button>
      </div>
    );
  }

  const handleImageStep = async () => {
    if (uploadedImages.length === 0) {
      toast({
        title: "Image Required",
        description: "Please upload at least one image of the issue",
        variant: "destructive",
      });
      return;
    }

    if (!isAiEnabled) {
      setAiSuggestions("");
      setCurrentStep("suggestions");
      return;
    }

    // Get AI analysis
    setIsAnalyzing(true);
    try {
      await analyzeMutation.mutateAsync({
        imageUrl: uploadedImages[0],
        description: [
          form.getValues("title")?.trim() ? `Title: ${form.getValues("title").trim()}` : "",
          form.getValues("description")?.trim() ? `Description: ${form.getValues("description").trim()}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      });
    } finally {
      setIsAnalyzing(false);
    }
  };

  const onSubmit = (data: z.infer<typeof createMaintenanceSchema>) => {
    // For tenants, require images and show AI suggestions first
    if (user?.role === "tenant" && currentStep === "form" && !editingRequest) {
      setCurrentStep("images");
      return;
    }

    // Submit with images and AI suggestions
    const payload = {
      ...data,
      reportedBy: user?.id || "",
      photoUrls: uploadedImages.length > 0 ? uploadedImages : undefined,
      aiSuggestedFixes: aiSuggestions || undefined,
    };

    if (editingRequest) {
      updateMutation.mutate({ id: editingRequest.id, data: payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  // Handle edit button click → dedicated form page
  const handleEdit = (request: MaintenanceRequestWithDetails) => {
    navigate(`/maintenance/${request.id}/edit`);
    return;
    setEditingRequest(request);
    form.reset({
      title: request.title,
      description: request.description || "",
      propertyId: request.propertyId || undefined,
      blockId: request.blockId || undefined,
      priority: request.priority as "low" | "medium" | "high" | "urgent",
      reportedBy: request.reportedBy || "",
      dueDate: request.dueDate ? (() => {
        // Convert dueDate to ISO string format for the form
        const dateStr = typeof request.dueDate === 'string' ? request.dueDate : new Date(request.dueDate).toISOString();
        // Extract just the date part (YYYY-MM-DD) and add time to make it a valid ISO string
        const datePart = dateStr.split('T')[0];
        return datePart ? `${datePart}T00:00:00.000Z` : undefined;
      })() : undefined,
    });
    setUploadedImages(request.photoUrls || []);
    setAiSuggestions(request.aiSuggestedFixes || "");
    setCurrentStep("form");
    setIsCreateOpen(true);
  };

  const getPriorityBadge = (priority: string) => {
    const label = priority.charAt(0).toUpperCase() + priority.slice(1);
    const showIcon = priority === "high" || priority === "urgent";
    return (
      <StatusBadge
        tone={sharedPriorityTone(priority)}
        appearance="pill"
        testId={`badge-priority-${priority}`}
        className="gap-1"
      >
        {showIcon ? <AlertTriangle className="h-3 w-3" /> : null}
        {label}
      </StatusBadge>
    );
  };

  const getStatusBadge = (status: string) => (
    <StatusBadge
      tone={maintenanceRequestStatusTone(status)}
      appearance="solid"
      testId={`badge-status-${status}`}
    >
      {formatMaintenanceStatus(status)}
    </StatusBadge>
  );

  const priorityAccentClass = (priority: string) => {
    if (priority === "urgent" || priority === "high") return "border-l-[color:var(--brand-critical)]";
    if (priority === "medium") return "border-l-[color:var(--brand-warning)]";
    return "border-l-[color:var(--brand-teal)]";
  };

  const statusSelectClass = (status: string) =>
    cn(toneClass(maintenanceRequestStatusTone(status)), "border-0");

  const reporterInitials = (req: MaintenanceRequestWithDetails) => {
    const f = req.reportedByUser?.firstName?.[0] ?? "";
    const l = req.reportedByUser?.lastName?.[0] ?? "";
    return (f + l).toUpperCase() || "?";
  };

  const assigneeInitials = (req: MaintenanceRequestWithDetails) => {
    const f = req.assignedToUser?.firstName?.[0] ?? "";
    const l = req.assignedToUser?.lastName?.[0] ?? "";
    return (f + l).toUpperCase() || "?";
  };

  const daysOpenLabel = (createdAt?: string | Date | null) => {
    const start = createdAt ? new Date(createdAt).getTime() : Date.now();
    const days = Math.max(0, Math.floor((Date.now() - start) / 86_400_000));
    return `${days} day${days === 1 ? "" : "s"} open`;
  };

  const filteredRequests = requests;

  const requestStatusTabs = [
    { id: "all", label: "All", count: requestCounts.all },
    { id: "open", label: "Open", count: requestCounts.open },
    { id: "in_progress", label: "In progress", count: requestCounts.in_progress },
    { id: "completed", label: "Completed", count: requestCounts.completed },
    { id: "closed", label: "Closed", count: requestCounts.closed },
  ];

  const priorityTone = sharedPriorityTone;
  const statusTone = maintenanceRequestStatusTone;

  let scopedWorkOrders = workOrders;
  if (filterProperty !== "all") {
    scopedWorkOrders = scopedWorkOrders.filter(
      (wo) => wo.maintenanceRequest?.propertyId === filterProperty,
    );
  }
  if (filterBlock !== "all") {
    const blockPropertyIds = properties.filter((p) => p.blockId === filterBlock).map((p) => p.id);
    scopedWorkOrders = scopedWorkOrders.filter(
      (wo) =>
        !!wo.maintenanceRequest?.propertyId &&
        blockPropertyIds.includes(wo.maintenanceRequest.propertyId),
    );
  }
  const workOrderSearchTerm = workOrderSearch.trim().toLowerCase();
  if (workOrderSearchTerm) {
    scopedWorkOrders = scopedWorkOrders.filter((wo) => {
      const haystack = [
        wo.maintenanceRequest?.title,
        wo.maintenanceRequest?.description,
        wo.property?.name,
        wo.block?.name,
        workOrderAssigneeLabel(wo),
        wo.team?.name,
        wo.status,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(workOrderSearchTerm);
    });
  }

  const workOrderCounts = {
    all: scopedWorkOrders.length,
    open: 0,
    pending_acceptance: 0,
    assigned: 0,
    in_progress: 0,
    waiting_parts: 0,
    completed: 0,
    rejected: 0,
  };
  for (const wo of scopedWorkOrders) {
    switch (wo.status) {
      case "pending_acceptance":
      case "assigned":
      case "in_progress":
      case "waiting_parts":
        workOrderCounts[wo.status] += 1;
        workOrderCounts.open += 1;
        break;
      case "completed":
      case "rejected":
        workOrderCounts[wo.status] += 1;
        break;
      default:
        break;
    }
  }

  const workOrderStatusTabs = [
    { id: "all", label: "All", count: workOrderCounts.all },
    { id: "open", label: "Open", count: workOrderCounts.open },
    { id: "pending_acceptance", label: "Awaiting acceptance", count: workOrderCounts.pending_acceptance },
    { id: "assigned", label: "Assigned", count: workOrderCounts.assigned },
    { id: "in_progress", label: "In progress", count: workOrderCounts.in_progress },
    { id: "waiting_parts", label: "Waiting parts", count: workOrderCounts.waiting_parts },
    { id: "completed", label: "Completed", count: workOrderCounts.completed },
    { id: "rejected", label: "Rejected", count: workOrderCounts.rejected },
  ];

  if (selectedWorkOrderStatus === "open") {
    scopedWorkOrders = scopedWorkOrders.filter(
      (wo) =>
        wo.status === "pending_acceptance" ||
        wo.status === "assigned" ||
        wo.status === "in_progress" ||
        wo.status === "waiting_parts",
    );
  } else if (selectedWorkOrderStatus !== "all") {
    scopedWorkOrders = scopedWorkOrders.filter((wo) => wo.status === selectedWorkOrderStatus);
  }

  const pagedWorkOrders = scopedWorkOrders.slice(
    (workOrderPage - 1) * LIST_PAGE_SIZE,
    workOrderPage * LIST_PAGE_SIZE,
  );

  // Work order helper functions
  const formatCurrency = (amount?: number | null) => {
    if (!amount) return "N/A";
    return `£${(amount / 100).toFixed(2)}`;
  };

  const getWorkOrderStatusIcon = (status: string) => {
    switch (status) {
      case "completed":
        return <CheckCircle2 className="h-4 w-4" />;
      case "in_progress":
      case "waiting_parts":
        return <Clock className="h-4 w-4" />;
      case "rejected":
        return <AlertCircle className="h-4 w-4" />;
      case "pending_acceptance":
        return <Info className="h-4 w-4" />;
      default:
        return <UserIcon className="h-4 w-4" />;
    }
  };

  return (
    <div className={cn("container mx-auto min-w-0 space-y-6 md:space-y-8", pagePad)}>
      <PageHeader
        icon={Wrench}
        title={<span data-testid="heading-maintenance">Maintenance</span>}
        description={
          user?.role === "tenant"
            ? "Submit and track your maintenance requests"
            : "Manage requests, filters, and contractor work orders"
        }
        actions={
          <>
          <Link href={`/maintenance/new${urlPropertyId ? `?propertyId=${urlPropertyId}` : ""}`}>
            <Button data-testid="button-create-request" className="w-full sm:w-auto shrink-0">
              <Plus className="w-3.5 h-3.5 md:w-4 md:h-4 mr-1.5" />
              <span className="hidden sm:inline">New Request</span>
              <span className="sm:hidden">New</span>
            </Button>
          </Link>
          <Dialog open={isCreateOpen} onOpenChange={handleDialogChange}>
          <DialogTrigger asChild>
            <span className="hidden" />
          </DialogTrigger>
          <DialogContent className={cn(dialogContentBase, "max-w-2xl")}>
            <DialogHeader>
              <DialogTitle>
                {editingRequest
                  ? "Edit Maintenance Request"
                  : user?.role === "tenant" ? "Report Maintenance Issue" : "Create Maintenance Request"}
              </DialogTitle>
              <DialogDescription>
                {user?.role === "tenant" && currentStep === "images"
                  ? "Upload photos of the issue for AI analysis"
                  : user?.role === "tenant" && currentStep === "suggestions"
                    ? "Review AI-suggested fixes before submitting"
                    : "Submit a new maintenance request for a property"}
              </DialogDescription>
            </DialogHeader>

            {/* Tenant Multi-Step Flow */}
            {user?.role === "tenant" ? (
              <div className="space-y-4">
                {/* Step 1: Basic Form */}
                {currentStep === "form" && (
                  <Form {...form}>
                    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                      <FormField
                        control={form.control}
                        name="title"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>What's the issue?</FormLabel>
                            <FormControl>
                              <Input {...field} placeholder="e.g., Leaking faucet" data-testid="input-title" />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="propertyId"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Which property?</FormLabel>
                            <Select onValueChange={field.onChange} value={field.value}>
                              <FormControl>
                                <SelectTrigger data-testid="select-property">
                                  <SelectValue placeholder="Select your property" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {sortByName(properties).map((property) => (
                                  <SelectItem key={property.id} value={property.id}>{property.name}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="description"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Details</FormLabel>
                            <FormControl>
                              <Textarea {...field} value={field.value || ""} placeholder="Describe the issue..." data-testid="input-description" />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="dueDate"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Due Date (Optional)</FormLabel>
                            <FormControl>
                              <div className="flex items-center gap-2">
                                <Calendar className="w-4 h-4 text-muted-foreground" />
                                <LocaleDateInput
                                  value={field.value}
                                  onChange={(ymd) =>
                                    field.onChange(ymd ? `${ymd}T00:00:00.000Z` : undefined)
                                  }
                                  data-testid="input-due-date"
                                />
                              </div>
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <Button type="submit" className="w-full" data-testid="button-next-upload">
                        Next: Upload Photos <Upload className="w-4 h-4 ml-2" />
                      </Button>
                    </form>
                  </Form>
                )}

                {/* Step 2: Image Upload */}
                {currentStep === "images" && (
                  <div className="space-y-4">
                    <ModernFilePickerInline
                      onFilesSelected={handleImageFilesSelected}
                      maxFiles={5}
                      accept="image/*"
                      multiple={true}
                      isUploading={isUploadingImages}
                      uploadProgress={imageUploadProgress}
                      height={300}
                    />
                    <div className="flex flex-col gap-2">
                      {uploadedImages.length > 0 && (
                        <p className="text-sm text-muted-foreground">{uploadedImages.length} image(s) uploaded</p>
                      )}
                      <div className="flex gap-2">
                        <Button variant="outline" onClick={() => setCurrentStep("form")} className="flex-1" data-testid="button-back-to-form">Back</Button>
                        <Button onClick={handleImageStep} disabled={isAnalyzing} className="flex-1" data-testid="button-get-ai-suggestions">
                          {isAnalyzing ? (
                            <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Analyzing...</>
                          ) : (
                            <><Sparkles className="w-4 h-4 mr-2" /> Get AI Suggestions</>
                          )}
                        </Button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Step 3: AI Suggestions */}
                {currentStep === "suggestions" && (
                  !isAiEnabled ? (
                    <div className="space-y-4">
                      <Card>
                        <CardHeader>
                          <CardTitle className="flex items-center gap-2">
                            <Sparkles className="w-5 h-5 text-muted-foreground" />
                            AI Suggestions
                          </CardTitle>
                        </CardHeader>
                        <CardContent className="space-y-4 text-center py-6">
                          <div className="mx-auto w-12 h-12 bg-muted rounded-full flex items-center justify-center mb-2">
                            <span className="text-xl font-bold">Ivy</span>
                          </div>
                          <h3 className="font-semibold">AI Preventative Maintenance is disabled</h3>
                          <p className="text-sm text-muted-foreground">
                            Predictive maintenance and auto-diagnosis are available in the Premium plan.
                            <br />
                            You can still ask <strong>Ivy</strong> for help!
                          </p>
                        </CardContent>
                      </Card>
                      <div className="flex gap-2">
                        <Button variant="outline" onClick={() => setCurrentStep("images")} className="flex-1">Back</Button>
                        <Button onClick={form.handleSubmit(onSubmit)} className="flex-1">
                          Skip & Submit
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <MaintenanceAiAnalysisView
                        note={aiSuggestions}
                        description={form.watch("description") || ""}
                        onDescriptionChange={(value) => {
                          form.setValue("description", value);
                          const sections = parseInspectionNote(aiSuggestions);
                          setAiSuggestions(
                            formatInspectionNote({
                              ...sections,
                              description: value,
                            }),
                          );
                        }}
                      />
                      <div className="flex gap-2">
                        <Button variant="outline" onClick={() => setCurrentStep("images")} className="flex-1" data-testid="button-back-to-images">Back</Button>
                        <Button onClick={form.handleSubmit(onSubmit)} disabled={createMutation.isPending} className="flex-1" data-testid="button-submit-final">
                          {createMutation.isPending ? "Submitting..." : "Submit Request"}
                        </Button>
                      </div>
                    </div>
                  )
                )}
              </div>
            ) : (
              /* Standard Form for Non-Tenants with Image Upload and AI */
              <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                  <FormField
                    control={form.control}
                    name="title"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Title</FormLabel>
                        <FormControl>
                          <Input {...field} placeholder="e.g., Leaking faucet" data-testid="input-title" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  {/* Block Selection - can be used alone or to filter properties */}
                  <FormField
                    control={form.control}
                    name="blockId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Block (Optional)</FormLabel>
                        <Select
                          value={field.value || "none"}
                          onValueChange={(value) => {
                            const blockValue = value === "none" ? "" : value;
                            field.onChange(blockValue);
                            setFormBlockFilter(blockValue || "all");
                            form.setValue("propertyId", "");
                          }}
                        >
                          <FormControl>
                            <SelectTrigger data-testid="select-form-block">
                              <SelectValue placeholder="Select a block..." />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="none">None</SelectItem>
                            {sortByName(blocks).map((block) => (
                              <SelectItem key={block.id} value={block.id}>
                                {block.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <p className="text-xs text-muted-foreground">
                          Select a block to log maintenance at block level, or to filter the property list
                        </p>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="propertyId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Property (Optional if block selected)</FormLabel>
                        <Select
                          onValueChange={(value) => field.onChange(value === "none" ? "" : value)}
                          value={field.value || "none"}
                        >
                          <FormControl>
                            <SelectTrigger data-testid="select-property">
                              <SelectValue placeholder="Select a property" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="none">None (Block-level only)</SelectItem>
                            {properties
                              .filter(p => formBlockFilter === "all" || p.blockId === formBlockFilter)
                              .map((property) => (
                                <SelectItem key={property.id} value={property.id}>
                                  {property.name}
                                  {property.address ? ` - ${property.address}` : ""}
                                </SelectItem>
                              ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="priority"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Priority</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger data-testid="select-priority">
                              <SelectValue />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="low">Low</SelectItem>
                            <SelectItem value="medium">Medium</SelectItem>
                            <SelectItem value="high">High</SelectItem>
                            <SelectItem value="urgent">Urgent</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="dueDate"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Due Date (Optional)</FormLabel>
                        <FormControl>
                          <div className="flex items-center gap-2">
                            <Calendar className="w-4 h-4 text-muted-foreground" />
                            <LocaleDateInput
                              value={field.value}
                              onChange={(ymd) =>
                                field.onChange(ymd ? `${ymd}T00:00:00.000Z` : undefined)
                              }
                              data-testid="input-due-date"
                            />
                          </div>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="description"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Description</FormLabel>
                        <FormControl>
                          <Textarea {...field} value={field.value || ""} placeholder="Provide details..." data-testid="input-description" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  {/* Image Upload Section */}
                  <div className="space-y-2">
                    <FormLabel>Photos (Optional)</FormLabel>
                    <ObjectUploader
                      maxNumberOfFiles={5}
                      onGetUploadParameters={async () => {
                        const response = await fetch('/api/objects/upload', {
                          method: 'POST',
                          credentials: 'include',
                        });
                        const { uploadURL } = await response.json();
                        return {
                          method: 'PUT',
                          url: uploadURL,
                        };
                      }}
                      onComplete={async (result) => {
                        try {
                          if (result.successful && result.successful.length > 0) {
                            const newPaths: string[] = [];
                            for (const file of result.successful) {
                              let uploadURL = file.uploadURL;

                              // Normalize URL: if absolute, extract pathname; if relative, use as is
                              if (uploadURL && (uploadURL.startsWith('http://') || uploadURL.startsWith('https://'))) {
                                try {
                                  const urlObj = new URL(uploadURL);
                                  uploadURL = urlObj.pathname;
                                } catch (e) {
                                  console.error('[Maintenance] Invalid upload URL:', uploadURL);
                                  continue; // Skip this file
                                }
                              }

                              // Ensure it's a relative path starting with /objects/
                              if (!uploadURL || !uploadURL.startsWith('/objects/')) {
                                console.error('[Maintenance] Invalid file URL format:', uploadURL);
                                continue; // Skip this file
                              }

                              // Convert to absolute URL for ACL call
                              const absoluteUrl = `${window.location.origin}${uploadURL}`;
                              const response = await fetch('/api/objects/set-acl', {
                                method: 'PUT',
                                headers: { 'Content-Type': 'application/json' },
                                credentials: 'include',
                                body: JSON.stringify({ photoUrl: absoluteUrl }),
                              });

                              if (!response.ok) {
                                throw new Error('Failed to set photo permissions');
                              }

                              const { objectPath } = await response.json();
                              newPaths.push(objectPath);
                            }

                            if (newPaths.length > 0) {
                              setUploadedImages(prev => [...prev, ...newPaths]);
                            } else {
                              toast({
                                title: "Upload Error",
                                description: "No photos were uploaded successfully. Please try again.",
                                variant: "destructive",
                              });
                            }
                          }
                        } catch (error) {
                          console.error('[Maintenance] Photo upload error:', error);
                          toast({
                            title: "Upload Error",
                            description: "Failed to upload one or more photos. Please try again.",
                            variant: "destructive",
                          });
                        }
                      }}
                      buttonClassName="w-full"
                    >
                      <Upload className="w-4 h-4 mr-2" />
                      Upload Photos
                    </ObjectUploader>
                    {uploadedImages.length > 0 && (
                      <div className="flex flex-wrap gap-2 mt-2">
                        {uploadedImages.map((img, idx) => (
                          <div key={idx} className="relative" data-testid={`photo-preview-${idx}`}>
                            <PreviewableImage
                              src={img}
                              alt={`Upload ${idx + 1}`}
                              title="Maintenance photo"
                              showHint={false}
                              gallery={uploadedImages.map((src, photoIndex) => ({
                                src,
                                alt: `Upload ${photoIndex + 1}`,
                                title: "Maintenance photo",
                              }))}
                              index={idx}
                              className="h-20 w-20 object-cover rounded border"
                            />
                            <Button
                              type="button"
                              variant="destructive"
                              size="icon"
                              className="absolute -top-2 -right-2 h-6 w-6"
                              onClick={() => setUploadedImages(prev => prev.filter((_, i) => i !== idx))}
                              data-testid={`button-remove-photo-${idx}`}
                            >
                              <X className="h-3 w-3" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* AI Analysis Button */}
                  {uploadedImages.length > 0 && !aiSuggestions && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={async () => {
                        setIsAnalyzing(true);
                        try {
                          const formTitle = form.getValues("title")?.trim() || "";
                          const formDescription = form.getValues("description")?.trim() || "";
                          const notes = [
                            formTitle ? `Title: ${formTitle}` : "",
                            formDescription ? `Description: ${formDescription}` : "",
                          ]
                            .filter(Boolean)
                            .join("\n");
                          await analyzeMutation.mutateAsync({
                            imageUrl: uploadedImages[0],
                            description: notes,
                          });
                        } finally {
                          setIsAnalyzing(false);
                        }
                      }}
                      disabled={isAnalyzing}
                      className="w-full"
                      data-testid="button-analyze-images"
                    >
                      {isAnalyzing ? (
                        <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Analyzing...</>
                      ) : (
                        <><Sparkles className="w-4 h-4 mr-2" /> Get AI Suggestions</>
                      )}
                    </Button>
                  )}

                  {/* AI Suggestions Display */}
                  {aiSuggestions && (
                    <MaintenanceAiAnalysisView
                      note={aiSuggestions}
                      description={form.watch("description") || ""}
                      onDescriptionChange={(value) => {
                        form.setValue("description", value);
                        const sections = parseInspectionNote(aiSuggestions);
                        setAiSuggestions(
                          formatInspectionNote({
                            ...sections,
                            description: value,
                          }),
                        );
                      }}
                    />
                  )}

                  <Button type="submit" className="w-full" disabled={createMutation.isPending || updateMutation.isPending} data-testid="button-submit-request">
                    {createMutation.isPending || updateMutation.isPending
                      ? editingRequest ? "Updating..." : "Creating..."
                      : editingRequest ? "Update Request" : "Create Request"}
                  </Button>
                </form>
              </Form>
            )}
          </DialogContent>
        </Dialog>
          </>
        }
      />

      {isMaintenanceEnabled && ["owner", "compliance", "maintenance_admin"].includes(user?.role || "") ? <EmergencyAlerts /> : null}

      {maintenanceId ? (
        <LinkedCasesPanel entityType="maintenance_request" entityId={maintenanceId} />
      ) : null}

      {/* Tabs for Requests and Work Orders */}
      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          setActiveTab(value);
          if (value === "work-orders") {
            navigate("/maintenance?tab=work-orders");
          } else {
            navigate("/maintenance?tab=requests");
          }
        }}
        className="space-y-6 md:space-y-8"
      >
        <TabsList>
          <TabsTrigger value="requests" data-testid="tab-requests">
            <Wrench className="w-4 h-4 mr-2" />
            Requests
          </TabsTrigger>
          {canSeeWorkOrders && (
            <TabsTrigger value="work-orders" data-testid="tab-work-orders" disabled={!isWorkOrdersEnabled}>
              <Clipboard className="w-4 h-4 mr-2" />
              Work Orders
            </TabsTrigger>
          )}
        </TabsList>

        {/* REQUESTS TAB */}
        <TabsContent value="requests" className="space-y-6 md:space-y-8">
          {user?.role !== "tenant" && (
            <div className="space-y-3">
              <PillFilterTabs
                tabs={requestStatusTabs}
                value={selectedStatus}
                onChange={setSelectedStatus}
                testIdPrefix="button-filter"
              />
              <FilterToolbar
                filterCount={[filterBlock, filterProperty, filterPriority, filterAssigned].filter((v) => v !== "all").length}
                end={
                  (filterBlock !== "all" ||
                    filterProperty !== "all" ||
                    selectedStatus !== "all" ||
                    filterPriority !== "all" ||
                    filterAssigned !== "all" ||
                    requestSearch.trim()) ? (
                    <ClearFiltersButton
                      onClick={() => {
                        setSelectedStatus("all");
                        setFilterBlock("all");
                        setFilterProperty("all");
                        setFilterPriority("all");
                        setFilterAssigned("all");
                        setRequestSearch("");
                      }}
                      data-testid="button-clear-filters"
                    />
                  ) : (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {filteredRequests.length} shown
                    </span>
                  )
                }
              >
                <div className="relative w-full sm:min-w-[14rem] sm:flex-1 sm:max-w-sm">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={requestSearch}
                    onChange={(e) => setRequestSearch(e.target.value)}
                    placeholder="Search requests..."
                    className="h-9 pl-9"
                    data-testid="input-search-requests"
                  />
                </div>
                <BlockSelect
                  blocks={blocks}
                  value={filterBlock === "all" ? "" : filterBlock}
                  allowNone
                  noneValue=""
                  noneLabel="All Blocks"
                  placeholder="All Blocks"
                  size="sm"
                  className="w-full sm:w-[14rem]"
                  onValueChange={(v) => setFilterBlock(v || "all")}
                  data-testid="select-filter-block"
                />
                <PropertySelect
                  properties={properties.filter(
                    (p) => filterBlock === "all" || p.blockId === filterBlock,
                  )}
                  value={filterProperty === "all" ? "" : filterProperty}
                  allowNone
                  noneValue=""
                  noneLabel="All Properties"
                  placeholder="All Properties"
                  size="sm"
                  className="w-full sm:w-[14rem]"
                  onValueChange={(v) => setFilterProperty(v || "all")}
                  data-testid="select-filter-property"
                />
                <Select value={filterPriority} onValueChange={setFilterPriority}>
                  <SelectTrigger className="h-9 w-full sm:w-[10rem]" data-testid="select-filter-priority">
                    <SelectValue placeholder="All priorities" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All priorities</SelectItem>
                    <SelectItem value="urgent">Urgent</SelectItem>
                    <SelectItem value="high">High</SelectItem>
                    <SelectItem value="urgent">Urgent</SelectItem>
                    <SelectItem value="medium">Medium</SelectItem>
                    <SelectItem value="low">Low</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={filterAssigned} onValueChange={setFilterAssigned}>
                  <SelectTrigger className="h-9 w-full sm:w-[11rem]" data-testid="select-filter-assigned">
                    <SelectValue placeholder="All assignees" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All assignees</SelectItem>
                    <SelectItem value="unassigned">Unassigned</SelectItem>
                  </SelectContent>
                </Select>
              </FilterToolbar>
                        </div>
          )}

          {/* Maintenance Requests List */}
          <section className="space-y-3" aria-labelledby="maint-list-heading">
            <div className="flex items-center gap-2">
              <Wrench className="h-4 w-4 text-primary" />
              <h2 id="maint-list-heading" className="text-sm font-semibold tracking-tight">
                Requests
              </h2>
              <div className="h-px flex-1 bg-border" />
              <span className="text-xs text-muted-foreground tabular-nums">
                {requestTotal}
              </span>
            </div>
            {isLoading ? (
              <div className="text-center py-8 text-muted-foreground">Loading...</div>
            ) : filteredRequests.length === 0 ? (
              <Card>
                <CardContent className="flex flex-col items-center justify-center py-12">
                  <Wrench className="w-12 h-12 text-muted-foreground mb-4" />
                  <p className="text-lg font-semibold mb-2" data-testid="text-no-requests">No maintenance requests</p>
                  <p className="text-sm text-muted-foreground">
                    {requestSearch.trim()
                      ? "No requests match your search"
                      : selectedStatus === "all"
                        ? "Create your first maintenance request to get started"
                        : `No ${selectedStatus.replace("-", " ")} requests found`}
                  </p>
                </CardContent>
              </Card>
            ) : (
              <>
            {/* Desktop table */}
            <div className="hidden md:block">
              <PortfolioDataTable minWidth="900px">
                <PortfolioTableHeader>
                  <PortfolioTableRow>
                    <PortfolioTableHead className="h-9">Request</PortfolioTableHead>
                    <PortfolioTableHead className="h-9">Priority</PortfolioTableHead>
                    <PortfolioTableHead className="h-9">Status</PortfolioTableHead>
                    <PortfolioTableHead className="h-9">Property</PortfolioTableHead>
                    <PortfolioTableHead className="h-9">Age</PortfolioTableHead>
                    <PortfolioTableHead className="h-9">Job</PortfolioTableHead>
                    <PortfolioTableHead className="h-9 text-right">Actions</PortfolioTableHead>
                  </PortfolioTableRow>
                </PortfolioTableHeader>
                <PortfolioTableBody>
                  {filteredRequests.map((request) => {
                    const linkedWorkOrder = workOrders.find(
                      (wo) => wo.maintenanceRequest?.id === request.id,
                    );
                    const canManage =
                      user?.role === "owner" ||
                      user?.role === "clerk" ||
                      user?.role === "maintenance_admin";
                    const canOwnerAct =
                      isMaintenanceManager && request.status !== "completed";
                    const canCreateWorkOrder =
                      isWorkOrdersEnabled &&
                      !linkedWorkOrder &&
                      canSeeWorkOrders &&
                      request.status !== "completed" &&
                      request.status !== "closed";
                    return (
                      <PortfolioTableRow
                        key={request.id}
                        id={`maintenance-request-${request.id}`}
                        data-testid={`row-request-${request.id}`}
                        className={focusedRequestId === request.id ? "bg-amber-50 ring-2 ring-amber-400" : undefined}
                      >
                        <PortfolioTableCell className="py-2.5">
                          <div className="min-w-0 max-w-[18rem]">
                            <p className="truncate text-sm font-medium text-foreground">
                              {request.title}
                            </p>
                            {request.category ? (
                              <p className="truncate text-xs font-medium text-[color:var(--brand-slate)]">{request.category}</p>
                            ) : null}
                            {request.reportedByUser ? (
                              <p className="truncate text-xs text-muted-foreground">
                                {request.reportedByUser.firstName}{" "}
                                {request.reportedByUser.lastName}
                              </p>
                            ) : null}
                          </div>
                        </PortfolioTableCell>
                        <PortfolioTableCell className="py-2.5">
                          <StatusPill tone={priorityTone(request.priority)}>
                            {request.priority?.charAt(0).toUpperCase() +
                              (request.priority?.slice(1) || "")}
                          </StatusPill>
                        </PortfolioTableCell>
                        <PortfolioTableCell className="py-2.5">
                          {canOwnerAct ? (
                            <Select
                              value={request.status}
                              onValueChange={(status) =>
                                updateStatusMutation.mutate({ id: request.id, status })
                              }
                            >
                              <SelectTrigger
                  className={cn(
                                  "h-7 w-auto min-w-[7rem] gap-1 rounded-full border px-2.5 text-[11px] font-medium shadow-none [&>svg]:h-3 [&>svg]:w-3",
                                  statusSelectClass(request.status),
                                )}
                                data-testid={`select-status-${request.id}`}
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="open">Open</SelectItem>
                                <SelectItem value="in_progress">In Progress</SelectItem>
                                <SelectItem value="completed">Completed</SelectItem>
                                <SelectItem value="closed">Closed</SelectItem>
                              </SelectContent>
                            </Select>
                          ) : (
                            <StatusPill tone={statusTone(request.status)}>
                              {formatMaintenanceStatus(request.status)}
                            </StatusPill>
                          )}
                        </PortfolioTableCell>
                        <PortfolioTableCell className="py-2.5">
                          <span className="line-clamp-2 min-w-[7rem] max-w-[12rem] text-sm">
                            {request.property?.name || "Unknown"}
                          </span>
                        </PortfolioTableCell>
                        <PortfolioTableCell className="py-2.5 whitespace-nowrap text-xs text-muted-foreground">
                          {daysOpenLabel(request.createdAt)}
                        </PortfolioTableCell>
                        <PortfolioTableCell className="py-2.5 text-sm">
                          {linkedWorkOrder ? (
                            (() => {
                              const stage = workOrderStage(linkedWorkOrder);
                              return (
                                <div className="min-w-[9rem] max-w-[15rem]" data-testid={`text-job-stage-${request.id}`}>
                                  <StatusPill tone={stage.tone}>{stage.label}</StatusPill>
                                  {stage.detail ? (
                                    <p className="mt-1 text-xs text-muted-foreground">{stage.detail}</p>
                                  ) : null}
                                </div>
                              );
                            })()
                          ) : request.assignedToUser ? (
                            `${request.assignedToUser.firstName} ${request.assignedToUser.lastName}`
                          ) : request.status === "completed" || request.status === "closed" ? (
                            "—"
                          ) : (
                            <span className="text-xs text-muted-foreground">No job opened yet</span>
                          )}
                        </PortfolioTableCell>
                        <PortfolioTableCell className="py-2.5">
                          <div className="flex flex-wrap items-center justify-end gap-y-1 gap-x-0.5">
                            {(isMaintenanceManager || user?.role === "tenant") && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 px-2 text-primary"
                                disabled={openingDiscussionId === request.id}
                                onClick={() => openMaintenanceDiscussion(request.id)}
                                data-testid={`button-discussion-${request.id}`}
                              >
                                {openingDiscussionId === request.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <>
                                    Open
                                    {(discussionUnreadByRequestId.get(request.id) || 0) >
                                      0 && (
                                      <Badge className="ml-1 h-4 min-w-4 rounded-full px-1 text-[10px]">
                                        {discussionUnreadByRequestId.get(request.id)}
                                      </Badge>
                                    )}
                                  </>
                                )}
                              </Button>
                            )}
                            {linkedWorkOrder && (canOwnerAct || canFieldAct) ? (
                              <Button
                                variant="outline"
                                size="sm"
                                className="ml-1 h-8 rounded-full border-primary/40 px-3 text-xs text-primary hover:bg-primary/10 hover:text-primary"
                                onClick={() =>
                                  navigateWithContext(navigate, {
                                    href: `/maintenance/work-orders/${linkedWorkOrder.id}`,
                                    fromPath: location,
                                    fromLabel: "Maintenance",
                                  })
                                }
                                data-testid={`button-view-work-order-${request.id}`}
                              >
                                Open WO
                              </Button>
                            ) : null}
                            {canCreateWorkOrder ? (
                              <Button
                                size="sm"
                                className="ml-1 h-8 rounded-full px-3 text-xs"
                                onClick={() => {
                                  setSelectedRequestForWorkOrder(request);
                                  setIsWorkOrderDialogOpen(true);
                                }}
                                data-testid={`button-create-work-order-${request.id}`}
                              >
                                <Plus className="mr-1 h-3.5 w-3.5" />
                                Create WO
                              </Button>
                            ) : null}
                            {canCreateWorkOrder && !linkedWorkOrder ? (
                              <Button
                                size="sm"
                                variant="outline"
                                className="ml-1 h-8 rounded-full px-3 text-xs"
                                disabled={runPipelineMutation.isPending}
                                onClick={() => runPipelineMutation.mutate(request.id)}
                                title="Opens a job and offers it to the best available person in the matching team"
                                data-testid={`button-auto-assign-${request.id}`}
                              >
                                Auto-assign
                              </Button>
                            ) : null}
                            {canManage ? (
                              <>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-8 w-8 text-muted-foreground hover:text-foreground"
                                  onClick={() => handleEdit(request)}
                                  data-testid={`button-edit-${request.id}`}
                                  aria-label="Edit request"
                                >
                                  <Pencil className="h-4 w-4" />
                                </Button>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-8 w-8 text-muted-foreground hover:text-destructive"
                                  onClick={() => setRequestToDelete(request)}
                                  data-testid={`button-delete-${request.id}`}
                                  aria-label="Delete request"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </>
                            ) : null}
                          </div>
                        </PortfolioTableCell>
                      </PortfolioTableRow>
                    );
                  })}
                </PortfolioTableBody>
              </PortfolioDataTable>
                        </div>
            {/* Mobile cards */}
            <div className="space-y-3 md:hidden">
              {filteredRequests.map((request) => {
                const linkedWorkOrder = workOrders.find(
                  (wo) => wo.maintenanceRequest?.id === request.id,
                );
                const canManage =
                  user?.role === "owner" ||
                  user?.role === "clerk" ||
                  user?.role === "maintenance_admin";
                const canOwnerAct =
                  isMaintenanceManager && request.status !== "completed";
                const canCreateWorkOrder =
                  isWorkOrdersEnabled &&
                  !linkedWorkOrder &&
                  canSeeWorkOrders &&
                  request.status !== "completed" &&
                  request.status !== "closed";
                const isHmoFinding =
                  request.source === "hmo_finding" ||
                  (request.aiAnalysisJson as any)?.source === "hmo_finding";

                return (
                <Card
                  key={request.id}
                  id={`maintenance-request-card-${request.id}`}
                  data-testid={`card-request-${request.id}`}
                  className={cn(
                    "overflow-hidden surface-glass-panel shadow-card border-l-4",
                    priorityAccentClass(request.priority),
                    focusedRequestId === request.id && "ring-2 ring-amber-400 bg-amber-50/80",
                  )}
                >
                  <CardContent className="p-4 md:p-5 space-y-3">
                    {/* Top: title + priority / status / menu */}
                    <div className="flex items-start justify-between gap-3">
                      <h3
                        className="min-w-0 flex-1 text-base font-semibold leading-snug text-foreground md:text-[17px]"
                        data-testid={`text-title-${request.id}`}
                      >
                        {request.title}
                      </h3>
                      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                        {getPriorityBadge(request.priority)}
                        {canOwnerAct ? (
                          <Select
                            value={request.status}
                            onValueChange={(status) =>
                              updateStatusMutation.mutate({ id: request.id, status })
                            }
                          >
                            <SelectTrigger
                              className={cn(
                                "h-7 w-auto min-w-[7.5rem] gap-1 rounded-full border px-2.5 text-[11px] font-medium shadow-none [&>svg]:h-3 [&>svg]:w-3",
                                statusSelectClass(request.status),
                              )}
                              data-testid={`select-status-${request.id}`}
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="open" data-testid={`option-status-open-${request.id}`}>Open</SelectItem>
                              <SelectItem value="in_progress" data-testid={`option-status-progress-${request.id}`}>In Progress</SelectItem>
                              <SelectItem value="completed" data-testid={`option-status-completed-${request.id}`}>Completed</SelectItem>
                              <SelectItem value="closed" data-testid={`option-status-closed-${request.id}`}>Closed</SelectItem>
                            </SelectContent>
                          </Select>
                        ) : (
                          getStatusBadge(request.status)
                        )}
                        {canManage && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 text-muted-foreground"
                                data-testid={`button-request-menu-${request.id}`}
                                aria-label="Request actions"
                              >
                                <MoreVertical className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
                                onClick={() => handleEdit(request)}
                                data-testid={`button-edit-${request.id}`}
                              >
                                <Pencil className="mr-2 h-4 w-4" />
                                Edit
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onClick={() => setRequestToDelete(request)}
                                data-testid={`button-delete-${request.id}`}
                              >
                                <Trash2 className="mr-2 h-4 w-4" />
                                Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </div>
                    </div>

                    {/* Meta: property + age */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground md:text-[13px]">
                      <span className="inline-flex min-w-0 items-center gap-1.5" data-testid={`text-property-${request.id}`}>
                        <Building2 className="h-3.5 w-3.5 shrink-0 text-[color:var(--brand-slate)]" />
                        <span className="truncate">
                          {request.property?.name || "Unknown"}
                          {request.property?.address ? `, ${request.property.address}` : ""}
                        </span>
                      </span>
                      {request.category ? (
                        <span className="inline-flex items-center gap-1.5" data-testid={`text-repair-type-${request.id}`}>
                          <Wrench className="h-3.5 w-3.5 shrink-0 text-[color:var(--brand-slate)]" />
                          {request.category}
                        </span>
                      ) : null}
                      <span className="inline-flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 shrink-0 text-[color:var(--brand-slate)]" />
                        {daysOpenLabel(request.createdAt)}
                      </span>
                    </div>

                    {isHmoFinding && request.verificationStatus === "awaiting_verification" && (
                      <div className="rounded-lg border border-[color:var(--brand-warning)]/40 bg-[color:var(--brand-warning)]/10 px-3 py-2 text-sm text-[color:var(--brand-slate)]">
                        HMO work reported complete — awaiting authorised verification before
                        this request can close.
                      </div>
                    )}

                    {/* Footer */}
                    <div className="flex flex-col gap-3 border-t border-border/70 pt-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <Avatar className="h-8 w-8 border border-border/60 bg-muted">
                          <AvatarFallback className="bg-[color:var(--brand-mist)] text-[11px] font-semibold text-[color:var(--brand-navy)]">
                            {reporterInitials(request)}
                          </AvatarFallback>
                        </Avatar>
                        <span
                          className="truncate text-sm font-medium text-foreground"
                          data-testid={`text-reporter-${request.id}`}
                        >
                          {request.reportedByUser
                            ? `${request.reportedByUser.firstName} ${request.reportedByUser.lastName}`
                            : "Unknown"}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                        {canOwnerAct && clerks.length > 0 && (
                          request.assignedToUser ? (
                            <div
                              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-background px-2.5 text-xs font-medium"
                              data-testid={`text-assignee-${request.id}`}
                            >
                              <Avatar className="h-5 w-5">
                                <AvatarFallback className="bg-[color:var(--brand-navy)] text-[9px] text-white">
                                  {assigneeInitials(request)}
                                </AvatarFallback>
                              </Avatar>
                              {request.assignedToUser.firstName} {request.assignedToUser.lastName}
                            </div>
                          ) : (
                            <Select
                              onValueChange={(assignedTo) =>
                                updateStatusMutation.mutate({
                                  id: request.id,
                                  status: "in_progress",
                                  assignedTo,
                                })
                              }
                            >
                              <SelectTrigger
                                className="h-8 w-auto min-w-[6.5rem] gap-1 rounded-full border-border px-3 text-xs shadow-none"
                                data-testid={`select-assign-${request.id}`}
                              >
                                <SelectValue placeholder="+ Assign" />
                              </SelectTrigger>
                              <SelectContent>
                                {clerks.map((clerk) => (
                                  <SelectItem
                                    key={clerk.id}
                                    value={clerk.id}
                                    data-testid={`option-clerk-${clerk.id}`}
                                  >
                                    {clerk.firstName} {clerk.lastName}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          )
                          )}

                        {(isMaintenanceManager || user?.role === "tenant") && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 rounded-full px-3 text-xs"
                            disabled={openingDiscussionId === request.id}
                            onClick={() => openMaintenanceDiscussion(request.id)}
                            data-testid={`button-discussion-${request.id}`}
                          >
                            {openingDiscussionId === request.id ? (
                              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <MessageSquare className="mr-1.5 h-3.5 w-3.5" />
                            )}
                            Discussion
                            {(discussionUnreadByRequestId.get(request.id) || 0) > 0 && (
                              <Badge className="ml-1.5 h-4 min-w-4 rounded-full px-1 text-[10px]">
                                {discussionUnreadByRequestId.get(request.id)}
                              </Badge>
                            )}
                          </Button>
                        )}

                        {isWorkOrdersEnabled &&
                          linkedWorkOrder &&
                          (canOwnerAct || canFieldAct) && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-8 rounded-full border-primary/40 px-3 text-xs text-primary hover:bg-primary/10 hover:text-primary"
                              onClick={() => {
                                navigateWithContext(navigate, {
                                  href: `/maintenance/work-orders/${linkedWorkOrder.id}`,
                                  fromPath: location,
                                  fromLabel: "Maintenance",
                                });
                              }}
                              data-testid={`button-view-work-order-${request.id}`}
                            >
                              Open work order
                              <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                            </Button>
                          )}
                        {canCreateWorkOrder && (
                          <Button
                            size="sm"
                            className="h-8 rounded-full px-3 text-xs"
                            onClick={() => {
                              setSelectedRequestForWorkOrder(request);
                              setIsWorkOrderDialogOpen(true);
                            }}
                            data-testid={`button-create-work-order-${request.id}`}
                          >
                            <Plus className="mr-1.5 h-3.5 w-3.5" />
                            Create work order
                          </Button>
                        )}

                        {canOwnerAct &&
                          isHmoFinding &&
                            (request.verificationStatus === "awaiting_verification" ||
                              request.verificationStatus === "rejected" ||
                              request.status === "in_progress") && (
                              <>
                                <Button
                                  size="sm"
                                className="h-8 rounded-full"
                                  data-testid={`button-hmo-verify-${request.id}`}
                                  onClick={async () => {
                                    try {
                                      await apiRequest(
                                        "POST",
                                        `/api/maintenance/${request.id}/hmo-verification`,
                                        { action: "verify" },
                                      );
                                      queryClient.invalidateQueries({
                                        queryKey: ["/api/maintenance"],
                                      });
                                      toast({ title: "HMO issue verified closed" });
                                    } catch (e: any) {
                                      toast({
                                        title: "Verification failed",
                                        description: e.message,
                                        variant: "destructive",
                                      });
                                    }
                                  }}
                                >
                                  Confirm resolved
                                </Button>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                className="h-8 rounded-full"
                                  data-testid={`button-hmo-reject-${request.id}`}
                                  onClick={async () => {
                                    try {
                                      await apiRequest(
                                        "POST",
                                        `/api/maintenance/${request.id}/hmo-verification`,
                                        { action: "reject", notes: "Rejected — reopen" },
                                      );
                                      queryClient.invalidateQueries({
                                        queryKey: ["/api/maintenance"],
                                      });
                                      toast({ title: "Reopened — verification rejected" });
                                    } catch (e: any) {
                                      toast({
                                        title: "Could not reject",
                                        description: e.message,
                                        variant: "destructive",
                                      });
                                    }
                                  }}
                                >
                                  Reject — reopen
                                </Button>
                              </>
                            )}
                        </div>
                    </div>
                  </CardContent>
                </Card>
                );
              })}
            </div>
              </>
            )}
            <ListPagination
              page={requestPage}
              pageSize={LIST_PAGE_SIZE}
              total={requestTotal}
              isFetching={requestsFetching}
              onPageChange={setRequestPage}
              noun="requests"
            />
          </section>
        </TabsContent>

        {/* WORK ORDERS TAB */}
        <TabsContent value="work-orders" className="space-y-6 md:space-y-8">
          {!isWorkOrdersEnabled ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <Clipboard className="h-12 w-12 text-muted-foreground mb-4" />
                <h3 className="text-lg font-semibold mb-2">Work Orders Module Locked</h3>
                <p className="text-muted-foreground text-center">
                  The Work Orders feature is not enabled for your organization.<br />
                  Please contact your administrator to activate Work Orders.
                </p>
                <Button variant="default" className="mt-6" onClick={() => window.location.href = "/billing"}>
                  View Modules
                </Button>
              </CardContent>
            </Card>
          ) : (
            <>
              <div className="space-y-3">
                <PillFilterTabs
                  tabs={workOrderStatusTabs}
                  value={selectedWorkOrderStatus}
                  onChange={setSelectedWorkOrderStatus}
                  testIdPrefix="button-work-order-filter"
                />
              <FilterToolbar
                filterCount={[filterBlock, filterProperty].filter((v) => v !== "all").length}
                end={
                  workOrderSearch.trim() ||
                  filterBlock !== "all" ||
                  filterProperty !== "all" ||
                  selectedWorkOrderStatus !== "all" ? (
                    <ClearFiltersButton
                      onClick={() => {
                        setWorkOrderSearch("");
                        setFilterBlock("all");
                        setFilterProperty("all");
                        setSelectedWorkOrderStatus("all");
                      }}
                      data-testid="button-clear-work-order-filters"
                    />
                  ) : (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {scopedWorkOrders.length} shown
                    </span>
                  )
                }
              >
                <div className="relative w-full sm:min-w-[14rem] sm:flex-1 sm:max-w-sm">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={workOrderSearch}
                    onChange={(e) => setWorkOrderSearch(e.target.value)}
                    placeholder="Search work orders..."
                    className="h-9 pl-9"
                    data-testid="input-search-work-orders"
                  />
                </div>
                <BlockSelect
                  blocks={blocks}
                  value={filterBlock === "all" ? "" : filterBlock}
                  allowNone
                  noneValue=""
                  noneLabel="All Blocks"
                  placeholder="All Blocks"
                  size="sm"
                  className="w-full sm:w-[14rem]"
                  onValueChange={(v) => setFilterBlock(v || "all")}
                  data-testid="select-work-order-filter-block"
                />
                <PropertySelect
                  properties={properties.filter(
                    (p) => filterBlock === "all" || p.blockId === filterBlock,
                  )}
                  value={filterProperty === "all" ? "" : filterProperty}
                  allowNone
                  noneValue=""
                  noneLabel="All Properties"
                  placeholder="All Properties"
                  size="sm"
                  className="w-full sm:w-[14rem]"
                  onValueChange={(v) => setFilterProperty(v || "all")}
                  data-testid="select-work-order-filter-property"
                />
              </FilterToolbar>
              </div>

              {/* Work Orders list */}
              <section className="space-y-3" aria-labelledby="maint-wo-list-heading">
                <div className="flex items-center gap-2">
                  <Clipboard className="h-4 w-4 text-primary" />
                  <h2 id="maint-wo-list-heading" className="text-sm font-semibold tracking-tight">
                    Work Orders
                  </h2>
                  <div className="h-px flex-1 bg-border" />
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {scopedWorkOrders.length}
                  </span>
                </div>

                {workOrdersLoading ? (
                  <div className="text-center py-8 text-muted-foreground">Loading work orders...</div>
                ) : scopedWorkOrders.length === 0 ? (
                  <Card>
                    <CardContent className="flex flex-col items-center justify-center py-12">
                      <UserIcon className="h-12 w-12 text-muted-foreground mb-4" />
                      <h3 className="text-lg font-semibold mb-2">
                        {workOrderSearch.trim() || selectedWorkOrderStatus !== "all"
                          ? "No matching work orders"
                          : isAssigneeRole
                            ? "No Work Orders Assigned"
                            : "No work orders"}
                      </h3>
                      <p className="text-muted-foreground text-center">
                        {workOrderSearch.trim() || selectedWorkOrderStatus !== "all"
                          ? "Try a different search or clear filters"
                          : isAssigneeRole
                            ? "You don't have any Work Orders assigned to you yet. New assignments will appear here."
                            : "Create work orders from maintenance requests"}
                      </p>
                    </CardContent>
                  </Card>
                ) : (
                  <div className="grid gap-3">
                    {pagedWorkOrders.map((workOrder) => (
                      <Card
                        key={workOrder.id}
                        data-testid={`card-work-order-${workOrder.id}`}
                        className={cn(
                          "shadow-sm overflow-hidden border-l-4",
                          workOrder.status === "pending_acceptance" && "border-l-slate-400",
                          workOrder.status === "assigned" && "border-l-blue-500",
                          workOrder.status === "waiting_parts" && "border-l-orange-500",
                          workOrder.status === "in_progress" && "border-l-amber-500",
                          (workOrder.status === "completed" || workOrder.status === "rejected") && "border-l-emerald-500",
                        )}
                      >
                        <CardHeader className="p-4 md:p-5">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2 mb-2">
                                {getWorkOrderStatusIcon(workOrder.status)}
                                <CardTitle className="text-base md:text-lg font-semibold leading-snug">
                                  {workOrder.maintenanceRequest.title}
                                </CardTitle>
                                <StatusBadge
                                  tone={sharedPriorityTone(workOrder.maintenanceRequest.priority)}
                                  appearance="soft"
                                  className="capitalize"
                                >
                                  {workOrder.maintenanceRequest.priority}
                                </StatusBadge>
                              </div>
                              <CardDescription className="line-clamp-2">
                                {workOrder.maintenanceRequest.description || "No description provided"}
                              </CardDescription>
                              {workOrderStage(workOrder).detail ? (
                                <p className="mt-2 text-sm font-medium text-foreground" data-testid={`text-work-order-stage-${workOrder.id}`}>
                                  {workOrderStage(workOrder).detail}
                                </p>
                              ) : null}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {(user?.role === "owner" ||
                                user?.role === "clerk" ||
                                user?.role === "maintenance_admin") && (
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-8 w-8 text-destructive hover:text-destructive"
                                  onClick={() => setWorkOrderToDelete(workOrder)}
                                  data-testid={`button-delete-work-order-${workOrder.id}`}
                                  title="Delete work order"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </Button>
                              )}
                              <StatusBadge
                                tone={workOrderStage(workOrder).tone}
                                appearance="soft"
                                className="normal-case"
                                testId={`badge-work-order-stage-${workOrder.id}`}
                              >
                                {workOrderStage(workOrder).label}
                              </StatusBadge>
                              {(workOrder as any).authorisationStatus === "quote_required" ? (
                                <Badge variant="outline" className="bg-amber-50 text-amber-900 border-amber-200">
                                  Quote required
                                </Badge>
                              ) : null}
                              {(workOrder as any).authorisationStatus === "authorised" ? (
                                <Badge variant="outline" className="border-primary/25 bg-primary/10 text-primary">
                                  Authorised
                                </Badge>
                              ) : null}
                            </div>
                          </div>
                        </CardHeader>
                        <CardContent className="p-4 md:p-5 pt-0">
                          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
                            {(workOrder.property?.name || workOrder.block?.name) && (
                              <div className="flex items-center gap-2 text-sm">
                                <Clipboard className="h-4 w-4 text-muted-foreground shrink-0" />
                                <div className="min-w-0">
                                  <p className="font-medium">Location</p>
                                  <p className="text-muted-foreground truncate">
                                    {[workOrder.property?.name, workOrder.block?.name].filter(Boolean).join(" · ")}
                                  </p>
                                </div>
                              </div>
                            )}

                            {workOrder.team && (
                              <div className="flex items-center gap-2 text-sm">
                                <UserIcon className="h-4 w-4 text-muted-foreground shrink-0" />
                                <div className="min-w-0">
                                  <p className="font-medium">Assigned Team</p>
                                  <p className="text-muted-foreground truncate" data-testid={`text-team-${workOrder.id}`}>
                                    {workOrder.team.name}
                                  </p>
                                </div>
                              </div>
                            )}

                              <div className="flex items-center gap-2 text-sm">
                                <UserIcon className="h-4 w-4 text-muted-foreground shrink-0" />
                                <div className="min-w-0">
                                <p className="font-medium">Assigned to</p>
                                <p
                                  className="text-muted-foreground truncate"
                                  data-testid={`text-wo-assignee-${workOrder.id}`}
                                >
                                  {workOrderAssigneeLabel(workOrder) || "Unassigned"}
                                  </p>
                                </div>
                              </div>

                            {workOrder.slaDue && (
                              <div className="flex items-center gap-2 text-sm">
                                <Calendar className="h-4 w-4 text-muted-foreground shrink-0" />
                                <div>
                                  <p className="font-medium">SLA Due</p>
                                  <p className="text-muted-foreground">
                                    {formatDistanceToNow(new Date(workOrder.slaDue), { addSuffix: true })}
                                  </p>
                                </div>
                              </div>
                            )}

                            {workOrder.scheduledAt && (
                              <div className="flex items-center gap-2 text-sm">
                                <Clock className="h-4 w-4 text-muted-foreground shrink-0" />
                                <div>
                                  <p className="font-medium">Scheduled visit</p>
                                  <p className="text-muted-foreground">
                                    {new Date(workOrder.scheduledAt).toLocaleString("en-GB", {
                                      dateStyle: "medium",
                                      timeStyle: "short",
                                    })}
                                  </p>
                                </div>
                              </div>
                            )}

                            {workOrder.arrivedAt && (
                              <div className="flex items-center gap-2 text-sm">
                                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                                <div>
                                  <p className="font-medium">Arrived on site</p>
                                  <p className="text-muted-foreground">
                                    {new Date(workOrder.arrivedAt).toLocaleString("en-GB", {
                                      dateStyle: "medium",
                                      timeStyle: "short",
                                    })}
                                  </p>
                                </div>
                              </div>
                            )}

                            {(workOrder.costEstimate || workOrder.costActual) && (
                              <div className="flex items-center gap-2 text-sm">
                                <span className="h-4 w-4 text-muted-foreground flex items-center justify-center font-semibold shrink-0">£</span>
                                <div>
                                  <p className="font-medium">Cost</p>
                                  <p className="text-muted-foreground">
                                    {workOrder.costActual
                                      ? `Actual: ${formatCurrency(workOrder.costActual)}`
                                      : `Est: ${formatCurrency(workOrder.costEstimate)}`}
                                  </p>
                                </div>
                              </div>
                            )}

                            <div className="flex items-center gap-2 text-sm">
                              <Clock className="h-4 w-4 text-muted-foreground shrink-0" />
                              <div>
                                <p className="font-medium">Created</p>
                                <p className="text-muted-foreground">
                                  {formatDistanceToNow(new Date(workOrder.createdAt), { addSuffix: true })}
                                </p>
                              </div>
                            </div>
                          </div>

                          {(() => {
                            const isClosedWo =
                              workOrder.status === "completed" ||
                              workOrder.status === "rejected";
                            const quoteRequired =
                              workOrder.authorisationStatus === "quote_required";
                            const canMarkComplete =
                              canFieldAct &&
                              !isClosedWo &&
                              !quoteRequired &&
                              workOrder.status !== "pending_acceptance";
                            const canUpdateStatus =
                              isMaintenanceManager &&
                              !isClosedWo &&
                              workOrder.status !== "pending_acceptance";
                            const canFieldVisit =
                              canScheduleWorkOrder &&
                              !isClosedWo &&
                              !quoteRequired;

                            return (
                              <div className="mt-4 space-y-3 pt-3 border-t">
                                <div className="flex flex-wrap items-center gap-2">
                                  {canReassignWorkOrder &&
                                    !isClosedWo &&
                                    (workOrder.teamId || workOrder.team?.id) && (
                                      <WorkOrderAssigneeSelect
                                        workOrder={workOrder}
                                        disabled={reassignWorkOrderMutation.isPending}
                                        onAssign={({ assignedToId, contractorId }) => {
                                          reassignWorkOrderMutation.mutate({
                                            id: workOrder.id,
                                            assignedToId,
                                            contractorId,
                                            status:
                                              workOrder.status === "pending_acceptance"
                                                ? "assigned"
                                                : undefined,
                                          });
                                        }}
                                      />
                                    )}
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-8"
                                    onClick={() =>
                                      navigateWithContext(navigate, {
                                        href: `/maintenance/work-orders/${workOrder.id}`,
                                        fromPath: location,
                                        fromLabel: "Maintenance",
                                      })
                                    }
                                    data-testid={`button-view-work-order-${workOrder.id}`}
                                  >
                                    View details
                                  </Button>
                                  {canUpdateStatus && (
                              <div className="flex items-center gap-2">
                                      <label className="text-sm font-medium">Status</label>
                                <Select
                                  value={workOrder.status}
                                  onValueChange={(status) => {
                                    if (status === "completed") {
                                      setCompleteWorkOrderId(workOrder.id);
                                      return;
                                    }
                                          updateWorkOrderStatusMutation.mutate({
                                            id: workOrder.id,
                                            status,
                                          });
                                        }}
                                      >
                                        <SelectTrigger
                                          className={cn(
                                            "w-full sm:w-auto sm:min-w-0 sm:max-w-[12rem] h-8 rounded-full border-0 text-[11px] font-medium",
                                            toneClass(workOrderStatusTone(workOrder.status)),
                                          )}
                                          data-testid={`select-work-order-status-${workOrder.id}`}
                                        >
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="assigned">Assigned</SelectItem>
                                    <SelectItem value="in_progress">In Progress</SelectItem>
                                          <SelectItem value="waiting_parts">
                                            Waiting Parts
                                          </SelectItem>
                                          {!quoteRequired && (
                                    <SelectItem value="completed">Completed</SelectItem>
                                          )}
                                  </SelectContent>
                                </Select>
                              </div>
                            )}
                                  {canFieldVisit && (
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-8"
                                      onClick={() => openScheduleDialog(workOrder)}
                                      data-testid={`button-schedule-work-order-${workOrder.id}`}
                              >
                                      <Calendar className="w-3.5 h-3.5 mr-1.5" />
                                      {workOrder.scheduledAt ? "Reschedule" : "Schedule Job"}
                              </Button>
                            )}
                                  {canFieldVisit && !workOrder.arrivedAt && (
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className="h-8"
                                      disabled={arriveOnSiteMutation.isPending}
                                      onClick={() => arriveOnSiteMutation.mutate(workOrder.id)}
                                      data-testid={`button-arrive-work-order-${workOrder.id}`}
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                                      {arriveOnSiteMutation.isPending
                                        ? "Recording…"
                                        : "Arrived on Site"}
                                    </Button>
                                  )}
                                  {canMarkComplete && (
                                    <Button
                                      size="sm"
                                      className="h-8"
                                      onClick={() => setCompleteWorkOrderId(workOrder.id)}
                                      data-testid={`button-mark-complete-${workOrder.id}`}
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                                      Mark Job As Complete
                                    </Button>
                                  )}
                          </div>
                                {quoteRequired && !isClosedWo && (
                                  <p className="text-xs text-muted-foreground">
                                    Quotation must be accepted before scheduling or completing.
                                  </p>
                                )}
                                <WorkOrderFinanceLinks
                                  workOrderId={workOrder.id}
                                  authorisationStatus={workOrder.authorisationStatus}
                                  workOrderStatus={workOrder.status}
                                />
                              </div>
                            );
                          })()}
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                )}
                <ListPagination
                  page={workOrderPage}
                  pageSize={LIST_PAGE_SIZE}
                  total={scopedWorkOrders.length}
                  onPageChange={setWorkOrderPage}
                  noun="work orders"
                />
              </section>
            </>
          )}
        </TabsContent>
      </Tabs>

      <WorkOrderCompleteDialog
        workOrderId={completeWorkOrderId}
        open={!!completeWorkOrderId}
        onOpenChange={(open) => {
          if (!open) setCompleteWorkOrderId(null);
        }}
        existingSignature={
          workOrders.find((w: any) => w.id === completeWorkOrderId)?.customerSignatureJson
        }
      />

      <Dialog
        open={!!scheduleWorkOrder}
        onOpenChange={(open) => {
          if (!open) setScheduleWorkOrder(null);
        }}
      >
        <DialogContent className={cn(dialogContentBase, "max-w-md")} data-testid="dialog-schedule-work-order">
              <DialogHeader>
            <DialogTitle>
              {scheduleWorkOrder?.scheduledAt ? "Reschedule Job" : "Schedule Job"}
            </DialogTitle>
                <DialogDescription>
              {scheduleWorkOrder?.maintenanceRequest?.title || "Set a visit time. Active tenants will be notified."}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4">
                  <div className="space-y-2">
              <Label htmlFor="schedule-at">Visit date and time</Label>
              <Input
                id="schedule-at"
                type="datetime-local"
                value={scheduleAtLocal}
                onChange={(e) => setScheduleAtLocal(e.target.value)}
                data-testid="input-schedule-at"
              />
              <p className="text-xs text-muted-foreground">
                Active tenants at the property will receive email and in-app notice.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => setScheduleWorkOrder(null)}
                disabled={scheduleWorkOrderMutation.isPending}
              >
                Cancel
              </Button>
              <Button
                data-testid="button-confirm-schedule"
                disabled={scheduleWorkOrderMutation.isPending || !scheduleAtLocal}
                onClick={() => {
                  if (!scheduleWorkOrder || !scheduleAtLocal) return;
                  const when = new Date(scheduleAtLocal);
                  if (Number.isNaN(when.getTime())) {
                    toast({ title: "Invalid date/time", variant: "destructive" });
                    return;
                  }
                  scheduleWorkOrderMutation.mutate({
                    id: scheduleWorkOrder.id,
                    scheduledAt: when.toISOString(),
                  });
                }}
              >
                {scheduleWorkOrderMutation.isPending ? "Saving…" : "Confirm schedule"}
              </Button>
                  </div>
                    </div>
        </DialogContent>
      </Dialog>

      {/* Work Order Creation Dialog */}
      {selectedRequestForWorkOrder && (
        <Dialog open={isWorkOrderDialogOpen} onOpenChange={setIsWorkOrderDialogOpen}>
          <DialogContent className={cn(dialogContentBase, "max-w-2xl")} data-testid="dialog-create-work-order">
            <DialogHeader>
              <DialogTitle>Create Work Order</DialogTitle>
              <DialogDescription>
                Create a work order from maintenance request: {selectedRequestForWorkOrder.title}
              </DialogDescription>
            </DialogHeader>
            <WorkOrderForm
              maintenanceRequest={selectedRequestForWorkOrder}
              teams={teams}
              completionChecklists={activeCompletionChecklists}
              onSubmit={(data) => createWorkOrderMutation.mutate(data)}
              isSubmitting={createWorkOrderMutation.isPending}
            />
          </DialogContent>
        </Dialog>
      )}

      <DeleteConfirmDialog
        open={!!requestToDelete}
        onOpenChange={(open) => {
          if (!open) setRequestToDelete(null);
        }}
        title="Delete maintenance request?"
        description="This permanently deletes the maintenance request"
        itemName={requestToDelete?.title}
        warning={
          (() => {
            const linkedCount = requestToDelete
              ? workOrders.filter((wo) => wo.maintenanceRequest?.id === requestToDelete.id).length
              : 0;
            if (linkedCount > 0) {
              return `Any work order(s) against this maintenance request will be deleted automatically (${linkedCount} linked). This cannot be undone.`;
            }
            return "Any work order(s) created against this maintenance request will be deleted automatically. This cannot be undone.";
          })()
        }
        isPending={deleteRequestMutation.isPending}
        onConfirm={() => {
          if (requestToDelete) deleteRequestMutation.mutate(requestToDelete.id);
        }}
      />

      <DeleteConfirmDialog
        open={!!workOrderToDelete}
        onOpenChange={(open) => {
          if (!open) setWorkOrderToDelete(null);
        }}
        title="Delete work order?"
        description="This permanently deletes the work order. The related maintenance request is kept."
        itemName={workOrderToDelete?.maintenanceRequest?.title}
        isPending={deleteWorkOrderMutation.isPending}
        onConfirm={() => {
          if (workOrderToDelete) deleteWorkOrderMutation.mutate(workOrderToDelete.id);
        }}
      />
    </div>
  );
}

const WorkOrderAssigneeSelect = ({
  workOrder,
  disabled,
  onAssign,
}: {
  workOrder: WorkOrder;
  disabled?: boolean;
  onAssign: (data: { assignedToId: string; contractorId: string | null }) => void;
}) => {
  const teamId = workOrder.teamId || workOrder.team?.id || "";
  const { data: members = [], isLoading } = useQuery<any[]>({
    queryKey: ["/api/teams", teamId, "members"],
    queryFn: async () => {
      const res = await fetch(`/api/teams/${teamId}/members`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load team members");
      return res.json();
    },
    enabled: Boolean(teamId),
  });

  const currentValue =
    workOrder.assignedToId ||
    workOrder.contractorId ||
    workOrder.contractor?.id ||
    undefined;

  return (
    <div className="flex items-center gap-2 min-w-0">
      <label className="text-sm font-medium shrink-0">Assign to</label>
      <Select
        value={currentValue}
        disabled={disabled || isLoading || members.length === 0}
        onValueChange={(value) => {
          const member = members.find(
            (m: any) => m.userId === value || m.contactId === value,
          );
          const assignedToId =
            member?.userId || member?.contact?.linkedUserId || value;
          const contractorId = member?.contactId || null;
          onAssign({ assignedToId, contractorId });
        }}
      >
        <SelectTrigger
          className="h-8 w-full sm:w-auto sm:min-w-[12rem] sm:max-w-[16rem] text-xs"
          data-testid={`select-wo-assignee-${workOrder.id}`}
        >
          <SelectValue
            placeholder={isLoading ? "Loading…" : "Select team member"}
          />
        </SelectTrigger>
        <SelectContent>
          {members.map((member: any) => {
            const person = member.user || member.contact;
            if (!person) return null;
            const value = member.userId || member.contactId;
            if (!value) return null;
            const kind = member.userId ? "Staff" : "Contractor";
            return (
              <SelectItem key={member.id} value={value}>
                {person.firstName} {person.lastName}
                {person.email ? ` (${person.email})` : ""} — {kind}
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>
    </div>
  );
};

// Work Order Creation Form Component
function WorkOrderForm({
  maintenanceRequest,
  teams,
  completionChecklists = [],
  onSubmit,
  isSubmitting,
}: {
  maintenanceRequest: MaintenanceRequestWithDetails;
  teams: any[];
  completionChecklists?: any[];
  onSubmit: (data: any) => void;
  isSubmitting: boolean;
}) {
  const locale = useLocale();
  const { toast } = useToast();
  const [selectedTeamId, setSelectedTeamId] = useState<string>("");
  const [assignmentMethod, setAssignmentMethod] = useState<"auto" | "manual">("auto");
  const [assignedToId, setAssignedToId] = useState<string>("");
  const [teamMembers, setTeamMembers] = useState<any[]>([]);
  const [isLoadingMembers, setIsLoadingMembers] = useState(false);
  const [slaDue, setSlaDue] = useState<string>("");
  const [costEstimate, setCostEstimate] = useState<string>("");
  const [completionChecklistId, setCompletionChecklistId] = useState<string>("__none__");

  useEffect(() => {
    setAssignedToId("");
    if (selectedTeamId && selectedTeamId !== "none") {
      setIsLoadingMembers(true);
      fetch(`/api/teams/${selectedTeamId}/members`, { credentials: "include" })
        .then((res) => res.json())
        .then((members) => {
          setTeamMembers(Array.isArray(members) ? members : []);
          setIsLoadingMembers(false);
        })
        .catch(() => {
          setTeamMembers([]);
          setIsLoadingMembers(false);
        });
    } else {
      setTeamMembers([]);
    }
  }, [selectedTeamId]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!selectedTeamId || selectedTeamId === "none") {
      toast({
        title: "Select a maintenance team",
        description: "Work orders can only be assigned to people on a Maintenance Team.",
        variant: "destructive",
      });
      return;
    }

    if (assignmentMethod === "manual") {
    if (!assignedToId || assignedToId === "none") {
      toast({
        title: "Select a team member",
        description: "Choose an inspector or maintenance contractor from the selected team.",
        variant: "destructive",
      });
      return;
    }

    const member = teamMembers.find(
      (m: any) => m.userId === assignedToId || m.contactId === assignedToId,
    );
    // Prefer linked user account when a contact is selected so clerk portals match
    const resolvedAssignedToId =
      member?.userId || member?.contact?.linkedUserId || assignedToId;
    const contractorId = member?.contactId || undefined;

    onSubmit({
      maintenanceRequestId: maintenanceRequest.id,
      teamId: selectedTeamId,
      contractorId,
      assignedToId: resolvedAssignedToId,
        assignmentMethod: "manual",
      slaDue: slaDue ? new Date(`${slaDue}T12:00:00`).toISOString() : undefined,
      costEstimate: costEstimate ? Math.round(parseFloat(costEstimate) * 100) : undefined,
      status: "assigned",
        completionChecklistId:
          completionChecklistId === "__none__" ? null : completionChecklistId,
      });
      return;
    }

    onSubmit({
      maintenanceRequestId: maintenanceRequest.id,
      teamId: selectedTeamId,
      assignedToId: null,
      assignmentMethod: "auto",
      slaDue: slaDue ? new Date(`${slaDue}T12:00:00`).toISOString() : undefined,
      costEstimate: costEstimate ? Math.round(parseFloat(costEstimate) * 100) : undefined,
      status: "pending_acceptance",
      completionChecklistId:
        completionChecklistId === "__none__" ? null : completionChecklistId,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {teams.length === 0 ? (
        <div className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
          No maintenance teams yet. Create a team under{" "}
          <span className="font-medium text-foreground">Settings → Maintenance Team</span> and add
          inspectors or maintenance contractors, then assign work orders here.
        </div>
      ) : (
        <>
          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="team">
              Maintenance Team <span className="text-destructive">*</span>
            </label>
            <Select value={selectedTeamId} onValueChange={setSelectedTeamId}>
              <SelectTrigger id="team" data-testid="select-team">
                <SelectValue placeholder="Select a maintenance team" />
              </SelectTrigger>
              <SelectContent>
                {teams.map((team: any) => (
                  <SelectItem key={team.id} value={team.id} data-testid={`option-team-${team.id}`}>
                    {team.name}
                    {team.email && ` (${team.email})`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {selectedTeamId && selectedTeamId !== "none" && (
            <div className="space-y-3">
              <div className="space-y-2">
                <label className="text-sm font-medium">
                  Assignment Method <span className="text-destructive">*</span>
                </label>
                <RadioGroup
                  value={assignmentMethod}
                  onValueChange={(v) => setAssignmentMethod(v as "auto" | "manual")}
                  className="gap-3"
                  data-testid="radio-assignment-method"
                >
                  <div className="flex items-start gap-3">
                    <RadioGroupItem value="auto" id="assign-auto" className="mt-1" />
                    <div className="space-y-0.5">
                      <Label htmlFor="assign-auto" className="font-medium cursor-pointer">
                        Offer to the whole team
                      </Label>
                      <p className="text-sm text-muted-foreground">
                        Everyone in the team who is free and has the right skills is emailed and
                        texted. The first to accept gets the job.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <RadioGroupItem value="manual" id="assign-manual" className="mt-1" />
                    <div className="space-y-0.5">
                      <Label htmlFor="assign-manual" className="font-medium cursor-pointer">
                        Manually assign team member
                      </Label>
                      <p className="text-sm text-muted-foreground">
                        Select a specific team member to assign the work order to.
                      </p>
                    </div>
                  </div>
                </RadioGroup>
              </div>

              {assignmentMethod === "auto" ? (
                <Alert>
                  <Info className="h-4 w-4" />
                  <AlertDescription>
                    Team members will receive an email and SMS invitation, subject to available SMS
                    credits. They have 1 hour to reply to an urgent job and 24 hours for the rest. If
                    nobody accepts, your maintenance admins are told.
                  </AlertDescription>
                </Alert>
              ) : (
            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor="assigned-to">
                Assign to Team Member <span className="text-destructive">*</span>
              </label>
              <Select
                value={assignedToId}
                onValueChange={setAssignedToId}
                disabled={isLoadingMembers || teamMembers.length === 0}
              >
                <SelectTrigger id="assigned-to" data-testid="select-assigned-to">
                  <SelectValue
                    placeholder={
                      isLoadingMembers
                        ? "Loading members..."
                        : teamMembers.length === 0
                          ? "No members on this team"
                          : "Select inspector or contractor"
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {teamMembers.map((member: any) => {
                    const person = member.user || member.contact;
                    if (!person) return null;
                    const value = member.userId || member.contactId;
                        const kind = member.userId
                          ? "Inspector / Staff"
                          : "Maintenance Contractor";
                    return (
                      <SelectItem
                        key={member.id}
                        value={value}
                        data-testid={`option-member-${member.id}`}
                      >
                        {person.firstName} {person.lastName}
                        {person.email ? ` (${person.email})` : ""} — {kind}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Only people added to this Maintenance Team can be assigned.
              </p>
                </div>
              )}
            </div>
          )}
        </>
      )}

      <div className="space-y-2">
        <label className="text-sm font-medium" htmlFor="sla-due">
          SLA Due Date
        </label>
        <LocaleDateInput
          id="sla-due"
          value={slaDue || null}
          onChange={(ymd) => setSlaDue(ymd || "")}
          data-testid="input-sla-due"
        />
      </div>

      <div className="space-y-2">
        <label className="text-sm font-medium" htmlFor="cost-estimate">
          Cost Estimate ({locale.currencySymbol})
        </label>
        <Input
          id="cost-estimate"
          type="number"
          step="0.01"
          placeholder="0.00"
          value={costEstimate}
          onChange={(e) => setCostEstimate(e.target.value)}
          data-testid="input-cost-estimate"
        />
      </div>

      <div className="space-y-2">
        <label className="text-sm font-medium" htmlFor="wo-completion-checklist">
          Completion checklist (optional)
        </label>
        <Select value={completionChecklistId} onValueChange={setCompletionChecklistId}>
          <SelectTrigger id="wo-completion-checklist" data-testid="select-wo-create-checklist">
            <SelectValue placeholder="None" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__none__">None</SelectItem>
            {completionChecklists.map((c: any) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">
          Required steps and a customer signature are needed before marking the work order
          completed.
        </p>
      </div>

      <div className="flex justify-end gap-2 pt-4">
        <Button
          type="button"
          variant="outline"
          onClick={() => {}}
          disabled={isSubmitting}
          data-testid="button-cancel-work-order"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={isSubmitting || teams.length === 0}
          data-testid="button-submit-work-order"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              Creating...
            </>
          ) : (
            "Create Work Order"
          )}
        </Button>
      </div>
    </form>
  );
}
