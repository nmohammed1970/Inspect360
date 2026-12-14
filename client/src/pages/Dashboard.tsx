import { useEffect, useState, useMemo } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useEntitlement } from "@/hooks/useEntitlement";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import { useToast } from "@/hooks/use-toast";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PdfActionButton } from "@/components/PdfActionButton";
import { Progress } from "@/components/ui/progress";
import { 
  Building2, 
  ClipboardCheck, 
  FileText, 
  CreditCard, 
  AlertTriangle, 
  Search, 
  Settings,
  TrendingUp,
  Users,
  Wrench,
  Package,
  Eye,
  EyeOff,
  Clock,
  CheckCircle2,
  AlertCircle,
  CalendarClock,
  ShieldAlert,
  Home,
  Timer,
  Activity,
  ChevronRight,
  RefreshCw,
  Filter,
  Download,
  Banknote,
  LayoutDashboard,
  MessageSquare,
  UserRound,
} from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Label } from "@/components/ui/label";
import { pagePad } from "@/lib/responsive";
import { cn, sortByName } from "@/lib/utils";
import { Link, useLocation } from "wouter";
import { ContextualLink } from "@/navigation";
import { StatusBadge } from "@/components/StatusBadge";
import { priorityTone } from "@shared/statusPriorityStyles";
import { PageHeader } from "@/components/PageHeader";
import { MetricSummaryCard, type MetricDotTone } from "@/components/workspace";
import { IvyBriefingCard } from "@/components/ivy/IvyBriefingCard";

function formatInclusiveUtcDate(iso: string | null | undefined): string {
  if (!iso) return "the expiration date";
  const inclusive = new Date(new Date(iso).getTime() - 1);
  if (Number.isNaN(inclusive.getTime())) return "the expiration date";
  return inclusive.toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}
import { TagSearch } from "@/components/TagSearch";
import { BuyCreditsButton } from "@/components/BuyCreditsButton";
import ComplianceCalendar from "@/components/ComplianceCalendar";
import ComplianceDocumentCalendar from "@/components/ComplianceDocumentCalendar";
import { 
  BarChart, 
  Bar, 
  LineChart, 
  Line, 
  AreaChart,
  Area,
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  Legend, 
  ResponsiveContainer 
} from "recharts";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Tooltip as UiTooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { ClearFiltersButton } from "@/components/ClearFiltersButton";
import { FiltersSection } from "@/components/FiltersSection";
import { CompanyModulesSettings } from "@/components/CompanyModulesSettings";
import type { Property, Block, Organization } from "@shared/schema";

interface DashboardStats {
  totals: {
    properties: number;
    blocks: number;
    inspections: number;
    maintenance: number;
    compliance: number;
  };
  alerts: {
    overdueInspections: number;
    overdueInspectionsList: Array<{
      id: string;
      propertyId: string | null;
      blockId: string | null;
      type: string;
      scheduledDate: string;
      daysOverdue: number;
    }>;
    overdueCompliance: number;
    overdueComplianceList: Array<{
      id: string;
      propertyId: string | null;
      blockId: string | null;
      documentType: string;
      expiryDate: string;
      daysOverdue: number;
    }>;
    urgentMaintenance: number;
    urgentMaintenanceList: Array<{
      id: string;
      title: string;
      propertyId: string;
      priority: string;
      dueDate?: string | null;
      daysOverdue?: number;
      createdAt: string;
    }>;
    overdueRent: number;
    overdueRentList: Array<{
      id: string;
      propertyId: string;
      tenantName: string;
      periodLabel: string;
      amountOutstanding: string;
      currency: string;
      dueDate: string;
      daysOverdue: number;
    }>;
  };
  upcoming: {
    inspectionsDueNext7Days: number;
    inspectionsDueNext30Days: number;
    complianceExpiringNext30Days: number;
    complianceExpiringNext90Days: number;
  };
  kpis: {
    occupancyRate: number;
    complianceRate: number;
    inspectionCompletionRate: number;
    avgMaintenanceResolutionDays: number | null;
    openMaintenanceCount: number;
    inProgressMaintenanceCount: number;
    unassignedMaintenanceCount?: number;
    pendingIvyDecisions?: number;
  };
  risk: {
    propertiesAtRiskCount: number;
    blocksAtRiskCount: number;
    propertiesAtRiskIds: string[];
    blocksAtRiskIds: string[];
  };
  trends: {
    inspections: Array<{ week: string; completed: number }>;
    maintenance: Array<{ week: string; created: number }>;
  };
}

// Widget visibility configuration
type WidgetKey = "kpis" | "alerts" | "trends" | "upcoming" | "risk" | "portfolio" | "inspectionSchedule" | "complianceSchedule";

const defaultWidgets: Record<WidgetKey, boolean> = {
  kpis: true,
  alerts: true,
  trends: true,
  upcoming: true,
  risk: true,
  portfolio: true,
  inspectionSchedule: false,
  complianceSchedule: false,
};

const widgetLabels: Record<WidgetKey, string> = {
  kpis: "KPI Cards",
  alerts: "Action Required Alerts",
  trends: "Activity Trends",
  upcoming: "Upcoming Due Items",
  risk: "Risk Summary",
  portfolio: "Portfolio Overview",
  inspectionSchedule: "Inspection Schedule",
  complianceSchedule: "Compliance Schedule",
};

export default function Dashboard() {
  const { toast } = useToast();
  const { user, isLoading, isAuthenticated } = useAuth();
  const { data: entitlement } = useEntitlement();
  const {
    rentalsEnabled,
    tenanciesEnabled,
    complianceEnabled,
    maintenanceEnabled,
    communicationsEnabled,
    blockManagementEnabled,
  } = useCompanyModules();
  const blocksListHref = blockManagementEnabled ? "/block-management/overview" : "/blocks";
  const [location, setLocation] = useLocation();
  const featuresLocked = !!entitlement?.locked;

  const { data: landingOrg } = useQuery<Organization>({
    queryKey: ["/api/organizations", user?.organizationId],
    enabled: !!user?.organizationId && !!communicationsEnabled,
  });

  // Optional org preference: home "/" can open Communications.
  // Never steal an explicit Dashboard click (/dashboard).
  useEffect(() => {
    if (location !== "/") return;
    if (
      communicationsEnabled &&
      landingOrg?.communicationsDefaultLanding &&
      !featuresLocked
    ) {
      setLocation("/communications");
    }
  }, [
    location,
    communicationsEnabled,
    landingOrg?.communicationsDefaultLanding,
    featuresLocked,
    setLocation,
  ]);
  const [tagSearchOpen, setTagSearchOpen] = useState(false);
  const [isExportingPDF, setIsExportingPDF] = useState(false);
  
  // Filter state
  const [filterBlockId, setFilterBlockId] = useState<string>("");
  const [filterPropertyId, setFilterPropertyId] = useState<string>("");
  
  // Widget visibility state - loaded from localStorage
  const [visibleWidgets, setVisibleWidgets] = useState<Record<WidgetKey, boolean>>(() => {
    try {
      const stored = localStorage.getItem("dashboard_widgets");
      return stored ? JSON.parse(stored) : defaultWidgets;
    } catch {
      return defaultWidgets;
    }
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState("dashboard");
  // Inspection Schedule widget filter state
  const [inspectionScheduleBlockId, setInspectionScheduleBlockId] = useState<string>("");
  const [inspectionSchedulePropertyId, setInspectionSchedulePropertyId] = useState<string>("");
  
  // Compliance Schedule widget filter state
  const [complianceScheduleBlockId, setComplianceScheduleBlockId] = useState<string>("");
  const [complianceSchedulePropertyId, setComplianceSchedulePropertyId] = useState<string>("");

  // Save widget preferences to localStorage
  useEffect(() => {
    localStorage.setItem("dashboard_widgets", JSON.stringify(visibleWidgets));
  }, [visibleWidgets]);

  const toggleWidget = (key: WidgetKey) => {
    setVisibleWidgets(prev => ({ ...prev, [key]: !prev[key] }));
  };

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      toast({
        title: "Unauthorized",
        description: "You are logged out. Logging in again...",
        variant: "destructive",
      });
      setTimeout(() => {
        window.location.href = "/api/login";
      }, 500);
      return;
    }
  }, [isAuthenticated, isLoading, toast, user]);

  // Build query parameters for filtered stats
  const statsQueryParams = useMemo(() => {
    const params = new URLSearchParams();
    if (filterBlockId) params.set("blockId", filterBlockId);
    if (filterPropertyId) params.set("propertyId", filterPropertyId);
    return params.toString();
  }, [filterBlockId, filterPropertyId]);

  const { data: stats, isLoading: statsLoading, refetch: refetchStats } = useQuery<DashboardStats>({
    queryKey: ["/api/dashboard/stats", statsQueryParams],
    queryFn: async () => {
      const url = statsQueryParams 
        ? `/api/dashboard/stats?${statsQueryParams}` 
        : "/api/dashboard/stats";
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) throw new Error("Failed to fetch stats");
      return res.json();
    },
    enabled: isAuthenticated,
    refetchInterval: 60000, // Refresh every minute
  });

  type MaintenanceInboxItem = {
    id: string;
    kind: "tenant_request" | "inspector_request" | "quote" | "tenant_message" | "expired_document";
    title: string;
    subtitle: string;
    createdAt: string;
    href: string;
    meta?: {
      priority?: string | null;
      quoteReference?: string | null;
      source?: string | null;
      messagePreview?: string | null;
      status?: string | null;
    };
  };

  const canSeeMaintenanceInbox =
    maintenanceEnabled &&
    (user?.role === "owner" || user?.role === "maintenance_admin");
  const isMaintenanceAdmin = user?.role === "maintenance_admin";

  const { data: maintenanceInbox, refetch: refetchInbox } = useQuery<{
    items: MaintenanceInboxItem[];
    count: number;
  }>({
    queryKey: ["/api/dashboard/maintenance-inbox", statsQueryParams],
    queryFn: async () => {
      const url = statsQueryParams
        ? `/api/dashboard/maintenance-inbox?${statsQueryParams}`
        : "/api/dashboard/maintenance-inbox";
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch maintenance inbox");
      return res.json();
    },
    enabled: isAuthenticated && canSeeMaintenanceInbox,
    refetchInterval: 60000,
  });

  const { data: properties = [] } = useQuery<Property[]>({
    queryKey: ["/api/properties"],
    enabled: isAuthenticated && !featuresLocked,
  });

  const { data: blocks = [] } = useQuery<Block[]>({
    queryKey: ["/api/blocks"],
    enabled: isAuthenticated && !featuresLocked,
  });

  // Get credit balance from billing API
  const { data: creditBalance } = useQuery<{ total: number }>({
    queryKey: ["/api/billing/inspection-balance"],
    enabled: isAuthenticated && !!user?.organizationId && user?.role === "owner",
  });

  // Auto-select first block for Inspection Schedule when blocks load
  useEffect(() => {
    if (blocks.length > 0 && !inspectionScheduleBlockId) {
      setInspectionScheduleBlockId(blocks[0].id);
    }
  }, [blocks, inspectionScheduleBlockId]);

  // Auto-select first block for Compliance Schedule when blocks load
  useEffect(() => {
    if (blocks.length > 0 && !complianceScheduleBlockId) {
      setComplianceScheduleBlockId(blocks[0].id);
    }
  }, [blocks, complianceScheduleBlockId]);

  // Inspection Schedule compliance report query
  const inspectionScheduleEntityType = inspectionSchedulePropertyId ? 'property' : (inspectionScheduleBlockId ? 'block' : null);
  const inspectionScheduleEntityId = inspectionSchedulePropertyId || inspectionScheduleBlockId || null;
  
  const { data: inspectionComplianceReport, isLoading: inspectionComplianceLoading } = useQuery({
    queryKey: ["/api/compliance-report", inspectionScheduleEntityType, inspectionScheduleEntityId],
    queryFn: async () => {
      if (!inspectionScheduleEntityType || !inspectionScheduleEntityId) return null;
      // Use the correct API endpoint pattern
      const endpoint = inspectionScheduleEntityType === 'property'
        ? `/api/properties/${inspectionScheduleEntityId}/compliance-report`
        : `/api/blocks/${inspectionScheduleEntityId}/compliance-report`;
      const res = await fetch(endpoint, { credentials: 'include' });
      if (!res.ok) return null;
      return res.json();
    },
    enabled: isAuthenticated && !featuresLocked && visibleWidgets.inspectionSchedule && !!inspectionScheduleEntityId,
  });

  // Compliance Schedule documents query
  const complianceScheduleEntityType = complianceSchedulePropertyId ? 'property' : (complianceScheduleBlockId ? 'block' : null);
  const complianceScheduleEntityId = complianceSchedulePropertyId || complianceScheduleBlockId || null;
  
  const { data: complianceDocuments = [], isLoading: complianceDocumentsLoading } = useQuery({
    queryKey: ["/api/compliance-documents", complianceScheduleEntityType, complianceScheduleEntityId],
    queryFn: async () => {
      if (!complianceScheduleEntityType || !complianceScheduleEntityId) return [];
      const endpoint = complianceScheduleEntityType === 'property' 
        ? `/api/properties/${complianceScheduleEntityId}/compliance-documents`
        : `/api/blocks/${complianceScheduleEntityId}/compliance-documents`;
      const res = await fetch(endpoint, { credentials: 'include' });
      if (!res.ok) return [];
      return res.json();
    },
    enabled: isAuthenticated && !featuresLocked && complianceEnabled && visibleWidgets.complianceSchedule && !!complianceScheduleEntityId,
  });

  // Filter properties for schedule widgets based on selected block
  const inspectionScheduleFilteredProperties = useMemo(() => {
    if (!inspectionScheduleBlockId) return properties;
    return properties.filter((p: any) => p.blockId === inspectionScheduleBlockId);
  }, [properties, inspectionScheduleBlockId]);

  const complianceScheduleFilteredProperties = useMemo(() => {
    if (!complianceScheduleBlockId) return properties;
    return properties.filter((p: any) => p.blockId === complianceScheduleBlockId);
  }, [properties, complianceScheduleBlockId]);

  // Create lookup maps for property/block names
  const propertyMap = useMemo(() => {
    const map = new Map<string, string>();
    properties.forEach(p => map.set(p.id, p.name));
    return map;
  }, [properties]);

  const blockMap = useMemo(() => {
    const map = new Map<string, string>();
    blocks.forEach(b => map.set(b.id, b.name));
    return map;
  }, [blocks]);

  // Filter properties based on selected block
  const filteredProperties = useMemo(() => {
    if (!filterBlockId) return properties;
    return properties.filter((p: any) => p.blockId === filterBlockId);
  }, [properties, filterBlockId]);

  // Clear property filter when block changes and property is no longer valid
  useEffect(() => {
    if (filterBlockId && filterPropertyId) {
      const property = properties.find((p: any) => p.id === filterPropertyId);
      if (property && (property as any).blockId !== filterBlockId) {
        setFilterPropertyId("");
      }
    }
  }, [filterBlockId, filterPropertyId, properties]);

  // Check if filters are active
  const hasActiveFilters = filterBlockId || filterPropertyId;

  // Handle export dashboard PDF
  const handleExportDashboardPDF = async () => {
    setIsExportingPDF(true);
    try {
      const params = new URLSearchParams();
      if (filterBlockId) params.set("blockId", filterBlockId);
      if (filterPropertyId) params.set("propertyId", filterPropertyId);
      
      const url = `/api/reports/dashboard/pdf${params.toString() ? `?${params.toString()}` : ''}`;
      const response = await fetch(url, {
        method: "GET",
        credentials: "include",
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ message: "Failed to generate PDF report" }));
        throw new Error(errorData.message || "Failed to generate PDF report");
      }

      const blob = await response.blob();
      
      if (blob.size === 0) {
        throw new Error("Generated PDF file is empty");
      }

      const urlObj = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = urlObj;
      const filterText = filterPropertyId 
        ? `property-${filterPropertyId}` 
        : filterBlockId 
        ? `block-${filterBlockId}` 
        : 'all-portfolio';
      a.download = `dashboard-report-${filterText}-${new Date().toISOString().split('T')[0]}.pdf`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(urlObj);
      document.body.removeChild(a);

      toast({
        title: "Report Generated",
        description: "Your dashboard PDF report has been downloaded successfully.",
      });
    } catch (error: any) {
      console.error("Export error:", error);
      toast({
        title: "Export Failed",
        description: error.message || "Failed to generate PDF report. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsExportingPDF(false);
    }
  };

  if (isLoading || statsLoading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="flex items-center gap-2 text-muted-foreground">
          <RefreshCw className="h-5 w-5 animate-spin" />
          <span>Loading dashboard...</span>
        </div>
      </div>
    );
  }

  const creditsRemaining = creditBalance?.total ?? 0;
  const creditsLow = creditsRemaining < 5 && !featuresLocked && !entitlement?.warning;

  // Separate queues — rent is routine arrears, not critical safety
  const queueUrgentSafety = maintenanceEnabled ? (stats?.alerts.urgentMaintenance || 0) : 0;
  const queueOverdueObligations =
    (stats?.alerts.overdueInspections || 0) +
    (complianceEnabled ? (stats?.alerts.overdueCompliance || 0) : 0);
  const queueRoutineArrears = rentalsEnabled ? (stats?.alerts.overdueRent || 0) : 0;
  const queueInformational = stats?.kpis?.unassignedMaintenanceCount ?? 0;
  const queueDueDecisions = stats?.kpis?.pendingIvyDecisions ?? 0;
  const criticalSafetyTotal = queueUrgentSafety + queueOverdueObligations;
  const queueTotal =
    queueUrgentSafety +
    queueDueDecisions +
    queueOverdueObligations +
    queueRoutineArrears +
    queueInformational;

  const getKpiDot = (value: number, thresholds: { good: number; warning: number }): MetricDotTone => {
    if (value >= thresholds.good) return "success";
    if (value >= thresholds.warning) return "warning";
    return "critical";
  };

  return (
    <div className={cn("container mx-auto min-w-0 space-y-4 md:space-y-6", pagePad)}>
      <div className="flex flex-col gap-4">
        <PageHeader
          icon={LayoutDashboard}
          title="Operations Dashboard"
          titleTestId="text-dashboard-title"
          description={
            <>
              Welcome back,{" "}
              <span className="font-medium text-foreground">{user?.firstName || user?.email}</span>
            </>
          }
          actions={
            <div className="flex items-center gap-2 flex-wrap">
              <UiTooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      void refetchStats();
                      if (canSeeMaintenanceInbox) void refetchInbox();
                    }}
                    data-testid="button-refresh-stats"
                  >
                    <RefreshCw className="h-4 w-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  <p>Refresh dashboard stats and alerts</p>
                </TooltipContent>
              </UiTooltip>
              <Dialog
                open={settingsOpen}
                onOpenChange={(open) => {
                  setSettingsOpen(open);
                  if (open) setSettingsTab("dashboard");
                }}
              >
                <UiTooltip>
                  <TooltipTrigger asChild>
                    <DialogTrigger asChild>
                      <Button variant="outline" size="sm" data-testid="button-dashboard-settings">
                        <Settings className="h-4 w-4" />
                      </Button>
                    </DialogTrigger>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>Dashboard configuration and internal modules</p>
                  </TooltipContent>
                </UiTooltip>
                <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle>Dashboard Settings</DialogTitle>
                    <DialogDescription>
                      Configure dashboard sections or enable and disable internal modules
                    </DialogDescription>
                  </DialogHeader>
                  <Tabs value={settingsTab} onValueChange={setSettingsTab} className="w-full">
                    <TabsList className="grid w-full grid-cols-2">
                      <TabsTrigger value="dashboard" data-testid="tab-dashboard-configuration">
                        Dashboard Configuration
                      </TabsTrigger>
                      <TabsTrigger value="modules" data-testid="tab-internal-modules">
                        Internal Modules
                      </TabsTrigger>
                    </TabsList>
                    <TabsContent value="dashboard" className="mt-4">
                      <div className="space-y-4">
                        <p className="text-sm text-muted-foreground">
                          Choose which sections to display on your dashboard
                        </p>
                        {(Object.keys(widgetLabels) as WidgetKey[])
                          .filter((key) => key !== "complianceSchedule" || complianceEnabled)
                          .map((key) => (
                          <div key={key} className="flex items-center justify-between gap-4 p-2 rounded-lg border">
                            <div className="flex items-center gap-3">
                              {visibleWidgets[key] ? (
                                <Eye className="h-4 w-4 text-muted-foreground" />
                              ) : (
                                <EyeOff className="h-4 w-4 text-muted-foreground" />
                              )}
                              <span className="text-sm font-medium">{widgetLabels[key]}</span>
                            </div>
                            <Checkbox
                              checked={visibleWidgets[key]}
                              onCheckedChange={() => toggleWidget(key)}
                              data-testid={`checkbox-widget-${key}`}
                            />
                          </div>
                        ))}
                      </div>
                    </TabsContent>
                    <TabsContent value="modules" className="mt-4">
                      <p className="text-sm text-muted-foreground mb-4">
                        Turn modules off to hide them across the app. Existing records are kept and become available again when re-enabled.
                      </p>
                      <CompanyModulesSettings />
                    </TabsContent>
                  </Tabs>
                </DialogContent>
              </Dialog>
            </div>
          }
        />

        <FiltersSection headingId="dashboard-filters-heading">
        {/* Filter Row - Desktop */}
        <div className="hidden md:flex flex-wrap items-center gap-3">
          <UiTooltip>
            <TooltipTrigger asChild>
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-muted-foreground" />
                <Select value={filterBlockId} onValueChange={(val) => setFilterBlockId(val === "__all__" ? "" : val)}>
                  <SelectTrigger className="w-full sm:w-[180px] sm:min-w-0 h-8" data-testid="filter-block">
                    <SelectValue placeholder="All Blocks" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__all__">All Blocks</SelectItem>
                    {sortByName(blocks).map((block) => (
                      <SelectItem key={block.id} value={block.id}>
                        {block.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </TooltipTrigger>
            <TooltipContent>
              <p>Filter dashboard metrics by block</p>
            </TooltipContent>
          </UiTooltip>
          <UiTooltip>
            <TooltipTrigger asChild>
              <div className="flex items-center gap-2">
                <Home className="h-4 w-4 text-muted-foreground" />
                <Select value={filterPropertyId} onValueChange={(val) => setFilterPropertyId(val === "__all__" ? "" : val)}>
                  <SelectTrigger className="w-full sm:w-[180px] sm:min-w-0" data-testid="filter-property">
                    <SelectValue placeholder="All Properties" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__all__">All Properties</SelectItem>
                    {filteredProperties.map((property) => (
                      <SelectItem key={property.id} value={property.id}>
                        {property.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </TooltipTrigger>
            <TooltipContent>
              <p>Filter dashboard metrics by property</p>
            </TooltipContent>
          </UiTooltip>
          <UiTooltip>
            <TooltipTrigger asChild>
              <Button 
                onClick={() => setTagSearchOpen(true)} 
                variant="outline"
                size="sm"
                data-testid="button-search-tags"
              >
                <Search className="h-4 w-4 mr-2" />
                Search
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              <p>Search properties, blocks, and inspections by tags</p>
            </TooltipContent>
          </UiTooltip>
          {hasActiveFilters && (
            <UiTooltip>
              <TooltipTrigger asChild>
                <ClearFiltersButton
                  onClick={() => {
                    setFilterBlockId("");
                    setFilterPropertyId("");
                  }}
                  data-testid="button-clear-filters"
                />
              </TooltipTrigger>
              <TooltipContent>
                <p>Reset block and property filters</p>
              </TooltipContent>
            </UiTooltip>
          )}
          {hasActiveFilters && (
            <Badge variant="secondary" className="text-xs">
              Filtered View
            </Badge>
          )}
          <UiTooltip>
            <TooltipTrigger asChild>
              <PdfActionButton
                onClick={handleExportDashboardPDF}
                pending={isExportingPDF}
                className="ml-auto"
                data-testid="button-export-dashboard-pdf"
              >
                <Download className="h-4 w-4 mr-2" />
                Export PDF Report
              </PdfActionButton>
            </TooltipTrigger>
            <TooltipContent>
              <p>Download a PDF summary of current dashboard metrics</p>
            </TooltipContent>
          </UiTooltip>
        </div>

        {/* Filter Row - Mobile */}
        <div className="flex md:hidden gap-2 items-center">
          <Sheet>
            <UiTooltip>
              <TooltipTrigger asChild>
                <SheetTrigger asChild>
                  <Button variant="outline" size="sm" className="shrink-0 relative h-8">
                    <Filter className="w-4 h-4 mr-2" />
                    Filters
                    {hasActiveFilters && (
                      <span className="absolute -top-1 -right-1 w-2 h-2 bg-primary rounded-full" />
                    )}
                  </Button>
                </SheetTrigger>
              </TooltipTrigger>
              <TooltipContent>
                <p>Filter dashboard by block or property</p>
              </TooltipContent>
            </UiTooltip>
            <SheetContent side="bottom" className="h-[85vh] overflow-y-auto">
              <SheetHeader>
                <SheetTitle>Filters</SheetTitle>
                <SheetDescription>
                  Filter dashboard by block or property
                </SheetDescription>
              </SheetHeader>
              <div className="space-y-4 mt-6">
                <div className="space-y-2">
                  <Label>Block</Label>
                  <Select value={filterBlockId} onValueChange={(val) => setFilterBlockId(val === "__all__" ? "" : val)}>
                    <SelectTrigger>
                      <SelectValue placeholder="All Blocks" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all__">All Blocks</SelectItem>
                      {sortByName(blocks).map((block) => (
                        <SelectItem key={block.id} value={block.id}>
                          {block.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Property</Label>
                  <Select value={filterPropertyId} onValueChange={(val) => setFilterPropertyId(val === "__all__" ? "" : val)}>
                    <SelectTrigger>
                      <SelectValue placeholder="All Properties" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all__">All Properties</SelectItem>
                      {filteredProperties.map((property) => (
                        <SelectItem key={property.id} value={property.id}>
                          {property.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {hasActiveFilters && (
                  <ClearFiltersButton
                    className="w-full"
                    onClick={() => {
                      setFilterBlockId("");
                      setFilterPropertyId("");
                    }}
                  />
                )}
              </div>
            </SheetContent>
          </Sheet>
          <UiTooltip>
            <TooltipTrigger asChild>
              <Button
                onClick={() => setTagSearchOpen(true)}
                variant="outline"
                size="sm"
                className="shrink-0"
                data-testid="button-search-tags-mobile"
              >
                <Search className="h-4 w-4 mr-2" />
                Search
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              <p>Search properties, blocks, and inspections by tags</p>
            </TooltipContent>
          </UiTooltip>
          <UiTooltip>
            <TooltipTrigger asChild>
              <PdfActionButton
                onClick={handleExportDashboardPDF}
                pending={isExportingPDF}
                className="flex-1"
                data-testid="button-export-dashboard-pdf-mobile"
              >
                <Download className="h-4 w-4 mr-2" />
                Export PDF
              </PdfActionButton>
            </TooltipTrigger>
            <TooltipContent>
              <p>Download a PDF summary of current dashboard metrics</p>
            </TooltipContent>
          </UiTooltip>
        </div>
        </FiltersSection>
      </div>

      {/* Trial / credit entitlement warning */}
      {(entitlement?.code === "TRIAL_ACTIVE" || entitlement?.code === "TRIAL_EXPIRING") && entitlement.daysRemaining != null && (
        <Card className="border-yellow-500/50 bg-yellow-500/5" data-testid="banner-trial-expiring">
          <CardContent className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="font-semibold text-yellow-700 dark:text-yellow-400">
                Your free trial expires in {entitlement.daysRemaining} {entitlement.daysRemaining === 1 ? "day" : "days"}
              </p>
              <p className="text-sm text-muted-foreground">
                Choose a plan to keep full access after your trial ends.
              </p>
            </div>
            <BuyCreditsButton testId="button-buy-credits-trial" label="View pricing" />
          </CardContent>
        </Card>
      )}
      {entitlement?.code === "TRIAL_EXPIRED" && (
        <Card className="border-destructive/50 bg-destructive/5" data-testid="banner-trial-expired">
          <CardContent className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="font-semibold text-destructive">Trial Period Ended</p>
              <p className="text-sm text-muted-foreground">
                Your free trial has ended and some features are locked. Subscribe or buy credits to continue.
              </p>
            </div>
            <BuyCreditsButton testId="button-buy-credits-trial-expired" label="View pricing" />
          </CardContent>
        </Card>
      )}
      {/* Credits Low Alert */}
      {creditsLow && user?.role === "owner" && (
        <UiTooltip>
          <TooltipTrigger asChild>
            <Card className="border-yellow-500/50 bg-yellow-500/5">
              <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <div className="flex-shrink-0 w-10 h-10 rounded-full bg-yellow-500/10 flex items-center justify-center">
                    <CreditCard className="w-5 h-5 text-yellow-600" />
                  </div>
                  <div>
                    <p className="font-semibold text-yellow-700 dark:text-yellow-400">AI Credits Running Low</p>
                    <p className="text-sm text-muted-foreground">{creditsRemaining} credits remaining</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Link href="/billing">
                    <Button size="sm" variant="outline" data-testid="button-view-plan">View billing</Button>
                  </Link>
                  <BuyCreditsButton testId="button-buy-credits-low" />
                </div>
              </CardContent>
            </Card>
          </TooltipTrigger>
          <TooltipContent>
            <p>Credits are used for AI features — top up from Pricing when you need more</p>
          </TooltipContent>
        </UiTooltip>
      )}

      {/* KPI Cards Row */}
      {visibleWidgets.kpis && (
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3 md:gap-4" data-testid="panel-kpis">
        {tenanciesEnabled && (
          <MetricSummaryCard
            testId="kpi-occupancy"
            value={`${stats?.kpis?.occupancyRate ?? 0}%`}
            label="Occupancy Rate"
            subLabel="Properties occupied"
            tone={getKpiDot(stats?.kpis?.occupancyRate ?? 0, { good: 90, warning: 75 })}
            icon={Home}
          />
        )}

        {complianceEnabled && (
          <Link href="/compliance" className="min-w-0">
            <MetricSummaryCard
              testId="kpi-compliance"
              value={`${stats?.kpis?.complianceRate ?? 0}%`}
              label="Compliance Rate"
              subLabel="Valid documents"
              tone={getKpiDot(stats?.kpis?.complianceRate ?? 0, { good: 50, warning: 50 })}
              icon={ShieldAlert}
              className="h-full"
            />
          </Link>
        )}

        <Link href="/inspections" className="min-w-0">
          <MetricSummaryCard
            testId="kpi-inspection-completion"
            value={`${stats?.kpis?.inspectionCompletionRate ?? 0}%`}
            label="Inspection Rate (90d)"
            subLabel="Completed recently"
            tone={getKpiDot(stats?.kpis?.inspectionCompletionRate ?? 0, { good: 90, warning: 70 })}
            icon={CheckCircle2}
            className="h-full"
          />
        </Link>

        {maintenanceEnabled && (
        <>
          <Link href="/maintenance" className="min-w-0">
            <MetricSummaryCard
              testId="kpi-resolution-time"
              value={
                stats?.kpis?.avgMaintenanceResolutionDays == null
                  ? "N/A"
                  : `${stats.kpis.avgMaintenanceResolutionDays}d`
              }
              label="Avg Resolution Time"
              subLabel={
                stats?.kpis?.avgMaintenanceResolutionDays == null
                  ? "No closures in period"
                  : "Days to close"
              }
              tone={
                stats?.kpis?.avgMaintenanceResolutionDays == null
                  ? "muted"
                  : getKpiDot(10 - stats.kpis.avgMaintenanceResolutionDays, { good: 5, warning: 0 })
              }
              icon={Timer}
              className="h-full"
            />
          </Link>
          <Link href="/maintenance?status=open" className="min-w-0">
            <MetricSummaryCard
              testId="kpi-open-maintenance"
              value={stats?.kpis?.openMaintenanceCount ?? 0}
              label="Open Requests"
              subLabel="Awaiting action"
              tone="info"
              icon={Wrench}
              className="h-full"
            />
          </Link>
          <Link href="/maintenance?tab=work-orders" className="min-w-0">
            <MetricSummaryCard
              testId="kpi-in-progress"
              value={stats?.kpis?.inProgressMaintenanceCount ?? 0}
              label="In Progress"
              subLabel="Being worked"
              tone="primary"
              icon={Activity}
              className="h-full"
            />
          </Link>
        </>
        )}
      </div>
      )}

      {/* Credit expiry — below KPI cards */}
      {entitlement?.warning === "credits" && entitlement.daysRemaining != null && (
        <Card className="border-yellow-500/50 bg-yellow-500/5" data-testid="banner-credits-expiring">
          <CardContent className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="font-semibold text-yellow-700 dark:text-yellow-400">
                Your credits expire in {entitlement.daysRemaining} {entitlement.daysRemaining === 1 ? "day" : "days"}
              </p>
              <p className="text-sm text-muted-foreground">
                Credits expire on {formatInclusiveUtcDate(entitlement.creditExpiryAt)}. Top up or upgrade before then.
              </p>
            </div>
            <BuyCreditsButton testId="button-buy-credits-expiry" label="Buy credits" />
          </CardContent>
        </Card>
      )}
      {entitlement?.code === "CREDITS_EXPIRED" && (
        <Card className="border-destructive/50 bg-destructive/5" data-testid="banner-credits-expired">
          <CardContent className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="font-semibold text-destructive">Credits Expired</p>
              <p className="text-sm text-muted-foreground">
                Your credits have expired and some features are locked. Top up or choose a plan to continue.
              </p>
            </div>
            <BuyCreditsButton testId="button-buy-credits-expired" label="Buy credits" />
          </CardContent>
        </Card>
      )}

      {/* Separate alert queues — rent is routine, not critical safety */}
      {queueTotal > 0 && (
        <Card className="surface-glass-panel surface-glass-hover border-border" data-testid="panel-alert-queues">
          <CardContent className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-sm">Alert queues</p>
              <Badge variant="secondary" className="text-xs">
                {queueTotal} items · {criticalSafetyTotal} safety-critical
              </Badge>
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge variant={queueUrgentSafety ? "destructive" : "outline"} className="text-xs">
                Urgent safety · {queueUrgentSafety}
              </Badge>
              <Badge variant={queueDueDecisions ? "default" : "outline"} className="text-xs">
                Due decisions · {queueDueDecisions}
              </Badge>
              <Badge variant={queueOverdueObligations ? "destructive" : "outline"} className="text-xs">
                Overdue obligations · {queueOverdueObligations}
              </Badge>
              <Badge variant="outline" className="text-xs">
                Routine arrears · {queueRoutineArrears}
              </Badge>
              <Badge variant="outline" className="text-xs">
                Informational · {queueInformational}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Safety-critical excludes routine rent arrears. Open Action Required below for details.
            </p>
          </CardContent>
        </Card>
      )}

      <IvyBriefingCard />

      {/* New Requests feed — owner + maintenance_admin */}
      {canSeeMaintenanceInbox && (
        <Card
          className="border-primary/25 bg-primary/[0.04]"
          data-testid="panel-new-requests"
        >
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-3">
              <CardTitle className="text-lg font-semibold flex items-center gap-2">
                <Wrench className="h-5 w-5 text-primary" />
                New Requests
              </CardTitle>
              <Badge
                className="bg-emerald-600 text-white hover:bg-emerald-600"
                data-testid="badge-new-requests-count"
              >
                {maintenanceInbox?.count ?? 0} items
              </Badge>
            </div>
            <CardDescription>
              Unassigned tenant and inspector requests, quotes, tenant discussion messages,
              and expired team certificates. Assigned work leaves this list. An expired
              certificate stays until a new expiry date is saved.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {(maintenanceInbox?.items?.length ?? 0) === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <CheckCircle2 className="h-8 w-8 mx-auto mb-2 text-green-500" />
                <p>No new maintenance items</p>
              </div>
            ) : (
              <div
                className="max-h-[calc((4.75rem*5)+(0.5rem*4))] overflow-y-auto overscroll-contain space-y-2 pr-1"
                data-testid="panel-new-requests-scroll"
              >
                {(maintenanceInbox?.items ?? []).map((item) => {
                  const kindMeta =
                    item.kind === "tenant_request"
                      ? {
                          label: "Tenant",
                          icon: <UserRound className="h-4 w-4 text-sky-600" />,
                          chip: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200",
                        }
                      : item.kind === "inspector_request"
                        ? {
                            label: "Inspector",
                            icon: <ClipboardCheck className="h-4 w-4 text-violet-600" />,
                            chip: "bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200",
                          }
                        : item.kind === "quote"
                          ? {
                              label: "Quote",
                              icon: <FileText className="h-4 w-4 text-amber-600" />,
                              chip: "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200",
                            }
                          : item.kind === "expired_document"
                            ? {
                                label: "Expired",
                                icon: <AlertTriangle className="h-4 w-4 text-red-600" />,
                                chip: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200",
                              }
                          : {
                              label: "Message",
                              icon: <MessageSquare className="h-4 w-4 text-emerald-600" />,
                              chip: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200",
                            };
                  return (
                    <Link key={item.id} href={item.href}>
                      <div
                        className="flex items-center justify-between gap-3 p-3 surface-glass-row cursor-pointer min-h-[4.75rem]"
                        data-testid={`inbox-item-${item.id}`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center shrink-0">
                            {kindMeta.icon}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2 mb-0.5">
                              <Badge className={cn("text-[10px] px-1.5 py-0", kindMeta.chip)}>
                                {kindMeta.label}
                              </Badge>
                              {item.meta?.priority ? (
                                <StatusBadge
                                  tone={priorityTone(String(item.meta.priority))}
                                  appearance="soft"
                                  className="text-[10px] px-1.5 py-0 capitalize"
                                >
                                  {item.meta.priority}
                                </StatusBadge>
                              ) : null}
                            </div>
                            <p className="font-medium text-sm truncate">{item.title}</p>
                            <p className="text-xs text-muted-foreground truncate">{item.subtitle}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] text-muted-foreground hidden sm:inline">
                            {item.createdAt
                              ? new Date(item.createdAt).toLocaleString(undefined, {
                                  dateStyle: "medium",
                                  timeStyle: "short",
                                })
                              : ""}
                          </span>
                          <ChevronRight className="h-4 w-4 text-muted-foreground" />
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column - Alerts */}
        <div className="lg:col-span-2 space-y-6">
          {/* Alerts Tabs — owners/compliance; maintenance_admin uses New Requests above */}
          {visibleWidgets.alerts && !isMaintenanceAdmin && (
          <Card className="surface-glass-panel surface-glass-hover" data-testid="panel-alerts-detail">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <UiTooltip>
                  <TooltipTrigger asChild>
                    <CardTitle className="text-lg font-semibold flex items-center gap-2 cursor-help">
                      <AlertCircle className="h-5 w-5 text-destructive" />
                      Action Required
                    </CardTitle>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>Overdue inspections, expired compliance, urgent maintenance, and overdue rent</p>
                  </TooltipContent>
                </UiTooltip>
                <Badge variant="secondary" className="text-xs">
                  {queueTotal} across queues
                </Badge>
              </div>
            </CardHeader>
            <CardContent>
              <Tabs defaultValue="urgent_safety" className="w-full min-w-0">
                <TabsList className="flex flex-wrap h-auto gap-1">
                  {maintenanceEnabled && (
                    <TabsTrigger value="urgent_safety" className="text-xs md:text-sm" data-testid="tab-urgent-safety">
                      Urgent safety ({queueUrgentSafety})
                    </TabsTrigger>
                  )}
                  <TabsTrigger value="due_decisions" className="text-xs md:text-sm" data-testid="tab-due-decisions">
                    Due decisions ({queueDueDecisions})
                  </TabsTrigger>
                  <TabsTrigger value="overdue_obligations" className="text-xs md:text-sm" data-testid="tab-overdue-obligations">
                    Overdue ({queueOverdueObligations})
                  </TabsTrigger>
                  {rentalsEnabled && (
                    <TabsTrigger value="routine_arrears" className="text-xs md:text-sm" data-testid="tab-routine-arrears">
                      Arrears ({queueRoutineArrears})
                    </TabsTrigger>
                  )}
                  <TabsTrigger value="informational" className="text-xs md:text-sm" data-testid="tab-informational">
                    Info ({queueInformational})
                  </TabsTrigger>
                </TabsList>
                
                <TabsContent value="due_decisions" className="mt-4">
                  <div className="text-center py-6 space-y-3">
                    <p className="text-sm text-muted-foreground">
                      {queueDueDecisions === 0
                        ? "No IVY decisions awaiting approval."
                        : `${queueDueDecisions} decision(s) need a human in Decision Centre.`}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button asChild variant="outline" size="sm">
                        <Link href="/ivy/decisions">Open Decision Centre</Link>
                      </Button>
                      <Button asChild variant="outline" size="sm">
                        <Link href="/ivy/watch">Portfolio Watch</Link>
                      </Button>
                    </div>
                  </div>
                </TabsContent>

                <TabsContent value="overdue_obligations" className="mt-4">
                  {(stats?.alerts?.overdueInspectionsList?.length ?? 0) === 0 &&
                  (stats?.alerts?.overdueComplianceList?.length ?? 0) === 0 ? (
                    <div className="text-center py-8 text-muted-foreground">
                      <CheckCircle2 className="h-8 w-8 mx-auto mb-2 text-green-500" />
                      <p>No overdue obligations</p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div
                        className="max-h-[calc((4.75rem*5)+(0.5rem*4))] overflow-y-auto overscroll-contain space-y-2 pr-1"
                        data-testid="alerts-overdue-scroll"
                      >
                        {(stats?.alerts?.overdueInspectionsList ?? []).map((item) => (
                          <ContextualLink key={item.id} href={`/inspections/${item.id}/capture`} fromLabel="Dashboard">
                            <div className="flex items-center justify-between p-3 surface-glass-row cursor-pointer min-h-[4.75rem]" data-testid={`alert-inspection-${item.id}`}>
                              <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-full bg-red-100 dark:bg-red-900/20 flex items-center justify-center">
                                  <ClipboardCheck className="h-4 w-4 text-red-600 dark:text-red-400" />
                                </div>
                                <div>
                                  <p className="font-medium text-sm">
                                    {item.propertyId ? propertyMap.get(item.propertyId) || 'Property' :
                                     item.blockId ? blockMap.get(item.blockId) || 'Block' : 'Unknown'}
                                  </p>
                                  <p className="text-xs text-muted-foreground">Inspection · {item.type}</p>
                                </div>
                              </div>
                              <Badge variant="destructive" className="text-xs">{item.daysOverdue}d overdue</Badge>
                            </div>
                          </ContextualLink>
                        ))}
                        {complianceEnabled &&
                          (stats?.alerts?.overdueComplianceList ?? []).map((item) => (
                            <Link
                              key={item.id}
                              href={
                                item.propertyId
                                  ? `/properties/${item.propertyId}?tab=compliance`
                                  : item.blockId
                                    ? `/blocks/${item.blockId}?tab=compliance`
                                    : `/compliance`
                              }
                            >
                              <div className="flex items-center justify-between p-3 surface-glass-row cursor-pointer min-h-[4.75rem]" data-testid={`alert-compliance-${item.id}`}>
                                <div className="flex items-center gap-3">
                                  <div className="w-8 h-8 rounded-full bg-red-100 dark:bg-red-900/20 flex items-center justify-center">
                                    <FileText className="h-4 w-4 text-red-600 dark:text-red-400" />
                                  </div>
                                  <div>
                                    <p className="font-medium text-sm">
                                      {item.propertyId ? propertyMap.get(item.propertyId) || 'Property' :
                                       item.blockId ? blockMap.get(item.blockId) || 'Block' : 'Unknown'}
                                    </p>
                                    <p className="text-xs text-muted-foreground">Compliance · {item.documentType}</p>
                                  </div>
                                </div>
                                <Badge variant="destructive" className="text-xs">{item.daysOverdue}d expired</Badge>
                              </div>
                            </Link>
                          ))}
                      </div>
                    </div>
                  )}
                </TabsContent>

                <TabsContent value="informational" className="mt-4">
                  <div className="text-center py-6 space-y-2 text-sm text-muted-foreground">
                    <p>{queueInformational} unassigned maintenance item(s) (informational).</p>
                    <Button asChild variant="outline" size="sm">
                      <Link href="/maintenance">Open maintenance</Link>
                    </Button>
                  </div>
                </TabsContent>

                {maintenanceEnabled && (
                <TabsContent value="urgent_safety" className="mt-4">
                  {(stats?.alerts?.urgentMaintenanceList?.length ?? 0) === 0 ? (
                    <div className="text-center py-8 text-muted-foreground">
                      <CheckCircle2 className="h-8 w-8 mx-auto mb-2 text-green-500" />
                      <p>No urgent maintenance requests</p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div
                        className="max-h-[calc((4.75rem*5)+(0.5rem*4))] overflow-y-auto overscroll-contain space-y-2 pr-1"
                        data-testid="alerts-maintenance-scroll"
                      >
                        {(stats?.alerts?.urgentMaintenanceList ?? []).map((item) => (
                          <ContextualLink key={item.id} href={`/maintenance/${item.id}`} fromLabel="Dashboard">
                            <div className="flex items-center justify-between p-3 surface-glass-row cursor-pointer min-h-[4.75rem]" data-testid={`alert-maintenance-${item.id}`}>
                              <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-full bg-orange-100 dark:bg-orange-900/20 flex items-center justify-center">
                                  <Wrench className="h-4 w-4 text-orange-600 dark:text-orange-400" />
                                </div>
                                <div>
                                  <p className="font-medium text-sm truncate min-w-0">{item.title}</p>
                                  <p className="text-xs text-muted-foreground">
                                    {item.propertyId ? propertyMap.get(item.propertyId) || 'Property' : 'Unknown'}
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <Badge
                                  variant="outline"
                                  className="text-xs border-orange-500 text-orange-600 min-w-[4.5rem] shrink-0 justify-center capitalize"
                                >
                                  {item.priority}
                                </Badge>
                                {item.daysOverdue && item.daysOverdue > 0 && (
                                  <Badge variant="destructive" className="text-xs">
                                    {item.daysOverdue}d overdue
                                  </Badge>
                                )}
                              </div>
                            </div>
                          </ContextualLink>
                        ))}
                      </div>
                      {(stats?.alerts?.urgentMaintenance ?? 0) > 10 && (
                        <Link href="/maintenance?priority=urgent">
                          <Button variant="ghost" className="w-full text-sm" data-testid="link-view-all-maintenance">
                            View all {stats?.alerts?.urgentMaintenance} urgent requests
                            <ChevronRight className="h-4 w-4 ml-1" />
                          </Button>
                        </Link>
                      )}
                    </div>
                  )}
                </TabsContent>
                )}

                <TabsContent value="routine_arrears" className="mt-4">
                  {(stats?.alerts?.overdueRentList?.length ?? 0) === 0 ? (
                    <div className="text-center py-8 text-muted-foreground">
                      <CheckCircle2 className="h-8 w-8 mx-auto mb-2 text-green-500" />
                      <p>No overdue rent</p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div
                        className="max-h-[calc((4.75rem*5)+(0.5rem*4))] overflow-y-auto overscroll-contain space-y-2 pr-1"
                        data-testid="alerts-rent-scroll"
                      >
                        {(stats?.alerts?.overdueRentList ?? []).map((item) => (
                          <ContextualLink key={item.id} href={`/properties/${item.propertyId}?tab=rent-collection`} fromLabel="Dashboard">
                            <div className="flex items-center justify-between p-3 surface-glass-row cursor-pointer min-h-[4.75rem]" data-testid={`alert-rent-${item.id}`}>
                              <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-full bg-red-100 dark:bg-red-900/20 flex items-center justify-center">
                                  <Banknote className="h-4 w-4 text-red-600 dark:text-red-400" />
                                </div>
                                <div>
                                  <p className="font-medium text-sm">
                                    {propertyMap.get(item.propertyId) || "Property"}
                                  </p>
                                  <p className="text-xs text-muted-foreground">
                                    {item.tenantName} · {item.periodLabel}
                                  </p>
                                </div>
                              </div>
                              <div className="text-right">
                                <Badge variant="destructive" className="text-xs">
                                  {item.daysOverdue}d overdue
                                </Badge>
                              </div>
                            </div>
                          </ContextualLink>
                        ))}
                      </div>
                      {(stats?.alerts?.overdueRent ?? 0) > 10 && (
                        <p className="text-center text-xs text-muted-foreground pt-2">
                          Showing 10 of {stats?.alerts?.overdueRent} overdue rent periods
                        </p>
                      )}
                    </div>
                  )}
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
          )}

          {/* Trend Charts */}
          {visibleWidgets.trends && (
          <Card className="surface-glass-panel surface-glass-hover" data-testid="panel-trends">
            <CardHeader className="pb-3">
              <UiTooltip>
                <TooltipTrigger asChild>
                  <CardTitle className="text-lg font-semibold flex items-center gap-2 cursor-help">
                    <TrendingUp className="h-5 w-5 text-primary" />
                    Activity Trends (12 Weeks)
                  </CardTitle>
                </TooltipTrigger>
                <TooltipContent>
                  <p>Scheduled, completed, and overdue inspections over the last 12 weeks</p>
                </TooltipContent>
              </UiTooltip>
            </CardHeader>
            <CardContent>
              <div className="h-[250px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={stats?.trends?.inspections ?? []}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                    <XAxis 
                      dataKey="week" 
                      stroke="hsl(var(--muted-foreground))" 
                      tick={{ fontSize: 10 }}
                      interval="preserveStartEnd"
                    />
                    <YAxis 
                      stroke="hsl(var(--muted-foreground))" 
                      tick={{ fontSize: 10 }}
                      allowDecimals={false}
                    />
                    <Tooltip 
                      contentStyle={{ 
                        backgroundColor: 'hsl(var(--background))', 
                        border: '1px solid hsl(var(--border))',
                        borderRadius: '0.5rem',
                        fontSize: '0.75rem'
                      }} 
                    />
                    <Legend 
                      wrapperStyle={{ fontSize: '0.75rem' }}
                    />
                    <Line 
                      type="monotone" 
                      dataKey="scheduled" 
                      name="Scheduled"
                      stroke="#3b82f6"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                      activeDot={{ r: 5 }}
                    />
                    <Line 
                      type="monotone" 
                      dataKey="completed" 
                      name="Completed"
                      stroke="hsl(var(--primary))"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                      activeDot={{ r: 5 }}
                    />
                    <Line 
                      type="monotone" 
                      dataKey="overdue" 
                      name="Overdue"
                      stroke="#ef4444"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                      activeDot={{ r: 5 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
          )}
        </div>

        {/* Right Column - Upcoming & Risk */}
        <div className="space-y-6">
          {/* Upcoming Due */}
          {visibleWidgets.upcoming && (
          <Card className="surface-glass-panel surface-glass-hover" data-testid="panel-upcoming">
            <CardHeader className="pb-3">
              <UiTooltip>
                <TooltipTrigger asChild>
                  <CardTitle className="text-lg font-semibold flex items-center gap-2 cursor-help">
                    <CalendarClock className="h-5 w-5 text-yellow-600" />
                    Upcoming Due
                  </CardTitle>
                </TooltipTrigger>
                <TooltipContent>
                  <p>Inspections and compliance items due soon</p>
                </TooltipContent>
              </UiTooltip>
            </CardHeader>
            <CardContent className="space-y-4">
              <UiTooltip>
                <TooltipTrigger asChild>
                  <Link href="/inspections?due=7">
                    <div className="flex items-center justify-between p-3 surface-glass-row cursor-pointer" data-testid="upcoming-inspections-7d">
                      <div className="flex items-center gap-3">
                        <ClipboardCheck className="h-4 w-4 text-muted-foreground" />
                        <span className="text-sm">Inspections (7 days)</span>
                      </div>
                      <Badge variant="secondary">{stats?.upcoming?.inspectionsDueNext7Days ?? 0}</Badge>
                    </div>
                  </Link>
                </TooltipTrigger>
                <TooltipContent>
                  <p>Inspections scheduled within the next 7 days</p>
                </TooltipContent>
              </UiTooltip>
              
              <UiTooltip>
                <TooltipTrigger asChild>
                  <Link href="/inspections?due=30">
                    <div className="flex items-center justify-between p-3 surface-glass-row cursor-pointer" data-testid="upcoming-inspections-30d">
                      <div className="flex items-center gap-3">
                        <ClipboardCheck className="h-4 w-4 text-muted-foreground" />
                        <span className="text-sm">Inspections (30 days)</span>
                      </div>
                      <Badge variant="secondary">{stats?.upcoming?.inspectionsDueNext30Days ?? 0}</Badge>
                    </div>
                  </Link>
                </TooltipTrigger>
                <TooltipContent>
                  <p>Inspections scheduled within the next 30 days</p>
                </TooltipContent>
              </UiTooltip>

              {complianceEnabled && (
              <UiTooltip>
                <TooltipTrigger asChild>
                  <Link href="/compliance?expiring=30">
                    <div className="flex items-center justify-between p-3 surface-glass-row cursor-pointer" data-testid="upcoming-compliance-30d">
                      <div className="flex items-center gap-3">
                        <FileText className="h-4 w-4 text-muted-foreground" />
                        <span className="text-sm">Compliance (30 days)</span>
                      </div>
                      <Badge variant="secondary">{stats?.upcoming?.complianceExpiringNext30Days ?? 0}</Badge>
                    </div>
                  </Link>
                </TooltipTrigger>
                <TooltipContent>
                  <p>Compliance documents expiring within 30 days</p>
                </TooltipContent>
              </UiTooltip>
              )}

              {complianceEnabled && (
              <UiTooltip>
                <TooltipTrigger asChild>
                  <Link href="/compliance?expiring=90">
                    <div className="flex items-center justify-between p-3 surface-glass-row cursor-pointer" data-testid="upcoming-compliance-90d">
                      <div className="flex items-center gap-3">
                        <FileText className="h-4 w-4 text-muted-foreground" />
                        <span className="text-sm">Compliance (90 days)</span>
                      </div>
                      <Badge variant="secondary">{stats?.upcoming?.complianceExpiringNext90Days ?? 0}</Badge>
                    </div>
                  </Link>
                </TooltipTrigger>
                <TooltipContent>
                  <p>Compliance documents expiring within 90 days</p>
                </TooltipContent>
              </UiTooltip>
              )}
            </CardContent>
          </Card>
          )}

          {/* Risk Summary */}
          {visibleWidgets.risk && (
          <Card className="surface-glass-panel surface-glass-hover" data-testid="panel-risk">
            <CardHeader className="pb-3">
              <UiTooltip>
                <TooltipTrigger asChild>
                  <CardTitle className="text-lg font-semibold flex items-center gap-2 cursor-help">
                    <ShieldAlert className="h-5 w-5 text-red-600" />
                    At Risk
                  </CardTitle>
                </TooltipTrigger>
                <TooltipContent>
                  <p>Properties or blocks with overdue inspections or compliance</p>
                </TooltipContent>
              </UiTooltip>
              <CardDescription className="text-xs">
                Properties or blocks with overdue items
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm">Properties at Risk</span>
                </div>
                <Badge variant={stats?.risk?.propertiesAtRiskCount ? "destructive" : "secondary"}>
                  {stats?.risk?.propertiesAtRiskCount ?? 0}
                </Badge>
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm">Blocks at Risk</span>
                </div>
                <Badge variant={stats?.risk?.blocksAtRiskCount ? "destructive" : "secondary"}>
                  {stats?.risk?.blocksAtRiskCount ?? 0}
                </Badge>
              </div>

              {(stats?.risk?.propertiesAtRiskCount ?? 0) > 0 && (
                <div className="pt-2 border-t">
                  <p className="text-xs text-muted-foreground mb-2">Properties needing attention:</p>
                  <div className="flex flex-wrap gap-1">
                    {(stats?.risk?.propertiesAtRiskIds ?? []).slice(0, 5).map((id) => (
                      <ContextualLink key={id} href={`/properties/${id}`} fromLabel="Dashboard">
                        <Badge variant="outline" className="text-xs cursor-pointer transition-colors hover:bg-muted/60" data-testid={`risk-property-${id}`}>
                          {propertyMap.get(id) || 'Property'}
                        </Badge>
                      </ContextualLink>
                    ))}
                    {(stats?.risk?.propertiesAtRiskIds?.length ?? 0) > 5 && (
                      <Link href="/properties?status=at-risk">
                        <Badge variant="outline" className="text-xs cursor-pointer transition-colors hover:bg-muted/60">
                          +{(stats?.risk?.propertiesAtRiskIds?.length ?? 0) - 5} more
                        </Badge>
                      </Link>
                    )}
                  </div>
                </div>
              )}

              {(stats?.risk?.blocksAtRiskCount ?? 0) > 0 && (
                <div className="pt-2 border-t">
                  <p className="text-xs text-muted-foreground mb-2">Blocks needing attention:</p>
                  <div className="flex flex-wrap gap-1">
                    {(stats?.risk?.blocksAtRiskIds ?? []).slice(0, 5).map((id) => (
                      <ContextualLink key={id} href={`/blocks/${id}`} fromLabel="Dashboard">
                        <Badge variant="outline" className="text-xs cursor-pointer transition-colors hover:bg-muted/60" data-testid={`risk-block-${id}`}>
                          {blockMap.get(id) || 'Block'}
                        </Badge>
                      </ContextualLink>
                    ))}
                    {(stats?.risk?.blocksAtRiskIds?.length ?? 0) > 5 && (
                      <Link href={blockManagementEnabled ? "/block-management/overview?status=at-risk" : "/blocks?status=at-risk"}>
                        <Badge variant="outline" className="text-xs cursor-pointer transition-colors hover:bg-muted/60">
                          +{(stats?.risk?.blocksAtRiskIds?.length ?? 0) - 5} more
                        </Badge>
                      </Link>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
          )}

          {/* Quick Stats */}
          {visibleWidgets.portfolio && (
          <Card className="surface-glass-panel surface-glass-hover" data-testid="panel-portfolio">
            <CardHeader className="pb-3">
              <UiTooltip>
                <TooltipTrigger asChild>
                  <CardTitle className="text-lg font-semibold flex items-center gap-2 cursor-help">
                    <Building2 className="h-5 w-5 text-primary" />
                    Portfolio Overview
                  </CardTitle>
                </TooltipTrigger>
                <TooltipContent>
                  <p>Totals across your properties, blocks, inspections, and more</p>
                </TooltipContent>
              </UiTooltip>
            </CardHeader>
            <CardContent className="space-y-3">
              <Link href="/properties">
                <div className="flex items-center justify-between p-2 surface-glass-row cursor-pointer rounded-lg" data-testid="stat-properties">
                  <span className="text-sm text-muted-foreground">Properties</span>
                  <span className="font-semibold">{stats?.totals?.properties ?? 0}</span>
                </div>
              </Link>
              <Link href={blocksListHref}>
                <div className="flex items-center justify-between p-2 surface-glass-row cursor-pointer rounded-lg" data-testid="stat-blocks">
                  <span className="text-sm text-muted-foreground">
                    {blockManagementEnabled ? "Block portfolio" : "Blocks"}
                  </span>
                  <span className="font-semibold">{stats?.totals?.blocks ?? 0}</span>
                </div>
              </Link>
              <Link href="/inspections">
                <div className="flex items-center justify-between p-2 surface-glass-row cursor-pointer rounded-lg" data-testid="stat-inspections">
                  <span className="text-sm text-muted-foreground">Total Inspections</span>
                  <span className="font-semibold">{stats?.totals?.inspections ?? 0}</span>
                </div>
              </Link>
              {complianceEnabled && (
                <Link href="/compliance">
                  <div className="flex items-center justify-between p-2 surface-glass-row cursor-pointer rounded-lg" data-testid="stat-compliance">
                    <span className="text-sm text-muted-foreground">Compliance Docs</span>
                    <span className="font-semibold">{stats?.totals?.compliance ?? 0}</span>
                  </div>
                </Link>
              )}
              {maintenanceEnabled && (
              <Link href="/maintenance">
                <div className="flex items-center justify-between p-2 surface-glass-row cursor-pointer rounded-lg" data-testid="stat-maintenance">
                  <span className="text-sm text-muted-foreground">Maintenance Requests</span>
                  <span className="font-semibold">{stats?.totals?.maintenance ?? 0}</span>
                </div>
              </Link>
              )}
            </CardContent>
          </Card>
          )}
        </div>
      </div>

      {/* Inspection Schedule Widget */}
      {visibleWidgets.inspectionSchedule && (
        <Card className="surface-glass-panel surface-glass-hover" data-testid="panel-inspection-schedule">
          <CardHeader className="pb-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <CardTitle className="text-lg font-semibold flex items-center gap-2">
                <ClipboardCheck className="h-5 w-5 text-primary" />
                Inspection Schedule
              </CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={inspectionScheduleBlockId}
                  onValueChange={(value) => {
                    setInspectionScheduleBlockId(value === "all" ? "" : value);
                    setInspectionSchedulePropertyId("");
                  }}
                >
                  <SelectTrigger className="w-full sm:w-[160px] sm:min-w-0" data-testid="select-inspection-block">
                    <SelectValue placeholder="Select Block" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Blocks</SelectItem>
                    {sortByName(blocks).map((block: Block) => (
                      <SelectItem key={block.id} value={block.id}>{block.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={inspectionSchedulePropertyId}
                  onValueChange={(value) => setInspectionSchedulePropertyId(value === "all" ? "" : value)}
                >
                  <SelectTrigger className="w-full sm:w-[180px] sm:min-w-0" data-testid="select-inspection-property">
                    <SelectValue placeholder="Select Property" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Properties</SelectItem>
                    {inspectionScheduleFilteredProperties.map((property: Property) => (
                      <SelectItem key={property.id} value={property.id}>{property.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <ComplianceCalendar 
              entityType={inspectionScheduleEntityType as 'property' | 'block' || 'property'}
              entityId={inspectionScheduleEntityId || undefined}
            />
          </CardContent>
        </Card>
      )}

      {/* Compliance Schedule Widget */}
      {complianceEnabled && visibleWidgets.complianceSchedule && (
        <Card className="surface-glass-panel surface-glass-hover" data-testid="panel-compliance-schedule">
          <CardHeader className="pb-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <CardTitle className="text-lg font-semibold flex items-center gap-2">
                <FileText className="h-5 w-5 text-primary" />
                Compliance Schedule
              </CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={complianceScheduleBlockId}
                  onValueChange={(value) => {
                    setComplianceScheduleBlockId(value === "all" ? "" : value);
                    setComplianceSchedulePropertyId("");
                  }}
                >
                  <SelectTrigger className="w-full sm:w-[160px] sm:min-w-0" data-testid="select-compliance-block">
                    <SelectValue placeholder="Select Block" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Blocks</SelectItem>
                    {sortByName(blocks).map((block: Block) => (
                      <SelectItem key={block.id} value={block.id}>{block.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={complianceSchedulePropertyId}
                  onValueChange={(value) => setComplianceSchedulePropertyId(value === "all" ? "" : value)}
                >
                  <SelectTrigger className="w-full sm:w-[180px] sm:min-w-0" data-testid="select-compliance-property">
                    <SelectValue placeholder="Select Property" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Properties</SelectItem>
                    {complianceScheduleFilteredProperties.map((property: Property) => (
                      <SelectItem key={property.id} value={property.id}>{property.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <ComplianceDocumentCalendar 
              entityType={complianceScheduleEntityType as 'property' | 'block' || 'property'}
              entityId={complianceScheduleEntityId || undefined}
            />
          </CardContent>
        </Card>
      )}

      <TagSearch open={tagSearchOpen} onOpenChange={setTagSearchOpen} />
    </div>
  );
}
