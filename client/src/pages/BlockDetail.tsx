import { PreviewableImage } from "@/components/ImagePreview";
import { useEffect, useState } from "react";
import { LIST_PAGE_SIZE, ListPagination } from "@/components/ListPagination";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useRoute, Link, useLocation, useSearch } from "wouter";
import { ContextualLink, useBackHref, navigateWithContext } from "@/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import ComplianceCalendar from "@/components/ComplianceCalendar";
import ComplianceDocumentCalendar from "@/components/ComplianceDocumentCalendar";
import {
  ComplianceDocumentCard,
  type ComplianceDocumentCardDoc,
} from "@/components/ComplianceDocumentCard";
import { ObjectUploader } from "@/components/ObjectUploader";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import { SiteMaintenanceFinancePanel } from "@/components/maintenance-quotes/SiteMaintenanceFinancePanel";
import { MapPreview } from "@/components/MapPreview";
import { type Tag } from "@shared/schema";
import { 
  ArrowLeft, Building2, MapPin, Users, CheckCircle2, Calendar as CalendarIcon, 
  AlertTriangle, FileCheck, ClipboardCheck, Upload,
  Wrench, Package, FileText, Activity, ExternalLink, LayoutDashboard,
  Layers, Landmark, User, Calendar
} from "lucide-react";
import {
  computeDocumentComplianceRate,
  DEFAULT_COMPLIANCE_DOC_TYPES,
  filterApplicableComplianceTypes,
} from "@shared/complianceDocTypes";
import {
  formatInspectionStatus,
  formatInspectionType,
} from "@shared/inspectionLabels";
import { inspectionStatusTone } from "@shared/statusPriorityStyles";
import { StatusBadge } from "@/components/StatusBadge";
import { cn } from "@/lib/utils";
import { pagePad, formGrid2, textBreak, tabsListScroll } from "@/lib/responsive";
import { BlockLocationsPanel } from "@/pages/block-management/BlockLocationsPanel";
import type { BmAuditEvent } from "@shared/blockManagementSchema";

interface BlockInspectionRow {
  id: string;
  templateName: string;
  type?: string | null;
  scheduledDate: string;
  status: string;
  inspectorName?: string;
  propertyId?: string | null;
  propertyName?: string | null;
  blockId?: string | null;
  scope?: "block" | "unit";
}

interface PropertyStats {
  totalUnits: number;
  occupiedUnits: number;
  occupancyStatus: string;
  complianceRate: number;
  complianceStatus: string;
  inspectionsDue: number;
  inspectionsOverdue: number;
}

interface Property {
  id: string;
  name: string;
  address: string;
  blockId: string | null;
  stats: PropertyStats;
}

interface BlockStats {
  totalProperties: number;
  totalUnits: number;
  occupiedUnits: number;
  occupancyRate: number;
  occupancyStatus?: string;
  complianceRate: number;
  inspectionsDue: number;
  overdueInspections: number;
  pendingInspections?: number;
}

interface Block {
  id: string;
  name: string;
  address: string;
  notes?: string | null;
  imageUrl?: string | null;
  managerUserId?: string | null;
  useType?: string | null;
  status?: string | null;
  storeys?: number | null;
  heightMetres?: string | number | null;
  uprn?: string | null;
  reference?: string | null;
  managementStart?: string | Date | null;
  managementEnd?: string | Date | null;
  dutyholderNotes?: string | null;
  emergencyContacts?: Array<{
    name?: string;
    role?: string;
    phone?: string;
    email?: string;
  }> | null;
  stats?: BlockStats | null;
  openMaintenance?: number;
}

interface ComplianceDoc {
  id: string;
  documentName: string;
  documentType: string;
  documentUrl: string;
  validFrom?: string | null;
  expiryDate: string | null;
  status: string;
  uploadedAt: string;
  createdAt?: string;
  propertyId?: string | null;
  blockId?: string | null;
  sourceWorkOrderId?: string | null;
}

export default function BlockDetail() {
  const [, params] = useRoute("/blocks/:id");
  const [, navigate] = useLocation();
  const searchParams = useSearch();
  const blockId = params?.id;
  const [propertyPage, setPropertyPage] = useState(1);
  const [selectedComplianceDoc, setSelectedComplianceDoc] = useState<string | null>(null);
  const { toast } = useToast();
  const { complianceEnabled, maintenanceEnabled, tenanciesEnabled, blockManagementEnabled } =
    useCompanyModules();
  const blocksListHref = blockManagementEnabled
    ? "/block-management/overview"
    : "/blocks";
  const blocksListLabel = blockManagementEnabled ? "Portfolio" : "Blocks";
  const backHref = useBackHref(blocksListHref);
  const urlTab = new URLSearchParams(searchParams).get("tab");
  const resolvedTab = (() => {
    if (blockManagementEnabled) {
      if (urlTab === "overview") return "overview";
      if (urlTab === "locations") return "locations";
      if (urlTab === "people" && tenanciesEnabled) return "people";
      if (urlTab === "assets") return "assets";
      if (urlTab === "inspections" || urlTab === "inspection-schedule") return "inspections";
      if (urlTab === "compliance" || urlTab === "compliance-schedule") {
        return complianceEnabled ? "compliance" : "overview";
      }
      if (urlTab === "jobs" && maintenanceEnabled) return "jobs";
      if (urlTab === "finance") return "finance";
      if (urlTab === "documents") return "documents";
      if (urlTab === "activity") return "activity";
      if (urlTab === "properties") return "locations";
      if (urlTab === "quotes-invoices" && maintenanceEnabled) return "finance";
      return "overview";
    }
    if (urlTab === "people" && tenanciesEnabled) return "people";
    if (urlTab === "inspections") return "inspections";
    if (urlTab === "compliance" || urlTab === "compliance-schedule") {
      return complianceEnabled ? "compliance-schedule" : "properties";
    }
    if (urlTab === "inspection-schedule") return "inspection-schedule";
    if (urlTab === "quotes-invoices" && maintenanceEnabled) return "quotes-invoices";
    return "properties";
  })();
  const [activeTab, setActiveTab] = useState(resolvedTab);
  useEffect(() => {
    setActiveTab(resolvedTab);
  }, [resolvedTab]);

  const setBlockTab = (tab: string) => {
    setActiveTab(tab);
    if (!blockId) return;
    const params = new URLSearchParams(searchParams);
    params.set("tab", tab);
    navigate(`/blocks/${blockId}?${params.toString()}`, { replace: true });
  };

  const { data: block, isLoading: blockLoading } = useQuery<Block>({
    queryKey: ["/api/blocks", blockId],
    queryFn: async () => {
      const res = await fetch(`/api/blocks/${blockId}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch block");
      return res.json();
    },
    enabled: !!blockId,
  });

  const blockTrail = [
    { href: blocksListHref, label: blocksListLabel },
    { href: `/blocks/${blockId}`, label: block?.name || "Block" },
  ];

  const updateBlockImage = useMutation({
    mutationFn: async (imageUrl: string) => {
      return await apiRequest("PATCH", `/api/blocks/${blockId}`, { imageUrl });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/blocks", blockId] });
      queryClient.invalidateQueries({ queryKey: ["/api/blocks"] });
      toast({
        title: "Success",
        description: "Block photo updated successfully",
      });
    },
    onError: () => {
      toast({
        title: "Error",
        description: "Failed to update block photo",
        variant: "destructive",
      });
    },
  });

  const getBlockImageUploadParameters = async () => {
    const response = await fetch("/api/objects/upload", {
      method: "POST",
      credentials: "include",
    });
    const { uploadURL } = await response.json();
    return {
      method: "PUT" as const,
      url: uploadURL,
    };
  };

  const handleBlockImageUploadComplete = (result: {
    successful: Array<{ uploadURL?: string }>;
  }) => {
    if (!result.successful?.length) return;
    let fileUrl = result.successful[0].uploadURL;
    if (!fileUrl) return;
    if (fileUrl.startsWith("http://") || fileUrl.startsWith("https://")) {
      try {
        const urlObj = new URL(fileUrl);
        fileUrl = `/objects${urlObj.pathname}`;
      } catch {
        fileUrl = `/objects/${fileUrl}`;
      }
    }
    updateBlockImage.mutate(fileUrl);
  };

  const { data: properties = [], isLoading: propertiesLoading } = useQuery<Property[]>({
    queryKey: ["/api/blocks", blockId, "properties"],
    queryFn: async () => {
      const res = await fetch(`/api/blocks/${blockId}/properties`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch properties");
      return res.json();
    },
    enabled: !!blockId,
  });

  const { data: blockInspections = [], isLoading: blockInspectionsLoading } = useQuery<
    BlockInspectionRow[]
  >({
    queryKey: ["/api/blocks", blockId, "inspections"],
    queryFn: async () => {
      const res = await fetch(`/api/blocks/${blockId}/inspections`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch inspections");
      return res.json();
    },
    enabled: !!blockId,
  });

  const { data: complianceReport, isLoading: complianceReportLoading } = useQuery({
    queryKey: ["/api/blocks", blockId, "compliance-report"],
    queryFn: async () => {
      const res = await fetch(`/api/blocks/${blockId}/compliance-report`, { credentials: "include" });
      if (!res.ok) return null;
      return res.json();
    },
    enabled: !!blockId && complianceEnabled,
  });

  const { data: compliance = [], isLoading: complianceLoading } = useQuery<ComplianceDoc[]>({
    queryKey: ["/api/blocks", blockId, "compliance"],
    queryFn: async () => {
      const res = await fetch(`/api/blocks/${blockId}/compliance`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch compliance documents");
      return res.json();
    },
    enabled: !!blockId && complianceEnabled,
  });

  const { data: complianceTags = [] } = useQuery<Tag[]>({
    queryKey: ["/api/tags"],
    enabled: !!blockId && complianceEnabled,
  });

  const { data: selectedComplianceDocTags = [] } = useQuery<Tag[]>({
    queryKey: ["/api/compliance", selectedComplianceDoc, "tags"],
    enabled: Boolean(selectedComplianceDoc) && complianceEnabled,
  });

  const addComplianceTagMutation = useMutation({
    mutationFn: ({ docId, tagId }: { docId: string; tagId: string }) =>
      apiRequest("POST", `/api/compliance/${docId}/tags/${tagId}`, {}),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ["/api/compliance", vars.docId, "tags"] });
      queryClient.invalidateQueries({ queryKey: ["/api/blocks", blockId, "compliance"] });
    },
  });

  const removeComplianceTagMutation = useMutation({
    mutationFn: ({ docId, tagId }: { docId: string; tagId: string }) =>
      apiRequest("DELETE", `/api/compliance/${docId}/tags/${tagId}`, {}),
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ["/api/compliance", vars.docId, "tags"] });
      queryClient.invalidateQueries({ queryKey: ["/api/blocks", blockId, "compliance"] });
    },
  });

  const blockComplianceReturnPath = blockId
    ? `/blocks/${blockId}?tab=${blockManagementEnabled ? "compliance" : "compliance-schedule"}`
    : "/blocks";

  const { data: bmActivity = [], isLoading: bmActivityLoading } = useQuery<BmAuditEvent[]>({
    queryKey: ["/api/block-management/blocks", blockId, "activity"],
    queryFn: async () => {
      const res = await fetch(`/api/block-management/blocks/${blockId}/activity?limit=40`, {
        credentials: "include",
      });
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !!blockId && blockManagementEnabled,
  });

  const { data: financeSummary } = useQuery<{
    annualBudget?: number | null;
    actualYtd?: number | null;
    committedTotal?: number | null;
    arrears?: number | null;
    budgetVarianceStatus?: string | null;
  } | null>({
    queryKey: ["/api/block-management/finance/summary", blockId],
    queryFn: async () => {
      const res = await fetch(
        `/api/block-management/finance/summary?blockId=${encodeURIComponent(blockId!)}`,
        { credentials: "include" },
      );
      if (!res.ok) return null;
      return res.json();
    },
    enabled: !!blockId && blockManagementEnabled,
  });

  const openComplianceEdit = (doc: ComplianceDocumentCardDoc) => {
    navigateWithContext(navigate, {
      href: `/compliance/${doc.id}/edit`,
      fromPath: blockComplianceReturnPath,
      fromLabel: block?.name || "Block",
      trail: [
        { href: blocksListHref, label: blocksListLabel },
        { href: blockComplianceReturnPath, label: block?.name || "Block" },
      ],
    });
  };

  const openComplianceUpload = () => {
    const href = blockId
      ? `/compliance/new?blockId=${encodeURIComponent(blockId)}`
      : "/compliance/new";
    navigateWithContext(navigate, {
      href,
      fromPath: blockComplianceReturnPath,
      fromLabel: block?.name || "Block",
      trail: [
        { href: blocksListHref, label: blocksListLabel },
        { href: blockComplianceReturnPath, label: block?.name || "Block" },
      ],
    });
  };

  // Match the Compliance Documents calendar: coverage of required types from uploaded docs
  const { data: complianceApplicability } = useQuery<{ notApplicable: string[] }>({
    queryKey: ["/api/blocks", blockId, "compliance-applicability"],
    queryFn: async () => {
      const res = await fetch(`/api/blocks/${blockId}/compliance-applicability`, {
        credentials: "include",
      });
      if (!res.ok) return { notApplicable: [] };
      return res.json();
    },
    enabled: !!blockId && complianceEnabled,
  });

  const complianceRateFromDocs = computeDocumentComplianceRate(
    compliance.map((d) => ({
      documentType: d.documentType,
      validFrom: d.validFrom,
      expiryDate: d.expiryDate,
    })),
    new Date(),
    filterApplicableComplianceTypes(
      DEFAULT_COMPLIANCE_DOC_TYPES,
      complianceApplicability?.notApplicable ?? [],
    ),
  );

  if (blockLoading || propertiesLoading) {
    return (
      <div className={cn("container mx-auto min-w-0", pagePad)}>
        <div className="text-center py-12">Loading...</div>
      </div>
    );
  }

  if (!block) {
    return (
      <div className={cn("container mx-auto min-w-0", pagePad)}>
        <div className="text-center py-12">
          <p className="text-muted-foreground">Block not found</p>
          <Link href={backHref}>
            <Button variant="outline" className="mt-4">
              <ArrowLeft className="mr-2 h-4 w-4" />
              Back to {blocksListLabel}
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className={cn("container mx-auto min-w-0 space-y-4 md:space-y-6", pagePad)}>
      {/* Header */}
      <div className="flex items-center gap-2 md:gap-4">
        <Link href={backHref}>
          <Button variant="ghost" size="sm" className="text-xs md:text-sm" data-testid="button-back-to-blocks">
            <ArrowLeft className="h-3 w-3 md:h-4 md:w-4 mr-1 md:mr-2" />
            <span className="hidden sm:inline">Back to {blocksListLabel}</span>
            <span className="sm:hidden">Back</span>
          </Button>
        </Link>
      </div>

      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className={cn("space-y-2 flex-1", textBreak)}>
            <h1 className="text-xl md:text-2xl lg:text-3xl font-bold flex items-center gap-2 md:gap-3" data-testid="heading-block-name">
              <Building2 className="h-5 w-5 md:h-6 md:w-6 lg:h-8 lg:w-8 text-primary shrink-0" />
              <span className="truncate">{block.name}</span>
            </h1>
            <div className="flex items-center gap-2 text-xs md:text-sm text-muted-foreground">
              <MapPin className="h-3 w-3 md:h-4 md:w-4 shrink-0" />
              <span className="truncate" data-testid="text-block-address">{block.address}</span>
            </div>
          </div>
        </div>

        {/* Block Image and Map Section — opens media picker directly */}
        <div className={formGrid2}>
          <Card className="overflow-hidden">
            {block.imageUrl ? (
              <div className="relative aspect-video">
                <PreviewableImage
                  src={block.imageUrl}
                  alt={block.name}
                  title={block.name}
                  className="w-full h-full object-cover"
                  data-testid="img-block"
                />
                <div className="absolute bottom-2 left-2 z-10">
                  <ObjectUploader
                    maxNumberOfFiles={1}
                    maxFileSize={10 * 1024 * 1024}
                    buttonVariant="secondary"
                    buttonClassName="h-9 px-3"
                    onGetUploadParameters={getBlockImageUploadParameters}
                    onComplete={handleBlockImageUploadComplete}
                  >
                    <Upload className="h-4 w-4 mr-2" />
                    Change Photo
                  </ObjectUploader>
                </div>
              </div>
            ) : (
              <div
                className="aspect-video bg-muted [&>div]:h-full [&>div>button]:h-full [&>div>button]:w-full [&>div>button]:rounded-none"
                data-testid="button-upload-block-image"
              >
                <ObjectUploader
                  maxNumberOfFiles={1}
                  maxFileSize={10 * 1024 * 1024}
                  buttonVariant="ghost"
                  buttonClassName="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground hover:bg-muted/80"
                  onGetUploadParameters={getBlockImageUploadParameters}
                  onComplete={handleBlockImageUploadComplete}
                >
                  <Upload className="h-16 w-16 opacity-50" />
                  <span className="text-sm font-medium">Upload Block Photo</span>
                  <span className="text-xs font-normal">Click to add an image</span>
                </ObjectUploader>
              </div>
            )}
          </Card>

          <Card className="overflow-hidden">
            <MapPreview
              address={block.address}
              title={block.address ? `Map of ${block.address}` : undefined}
              testId="map-embed-block"
              externalLinkTestId="link-map-external-block"
            />
          </Card>
        </div>
      </div>

      {/* Block summary — same pattern as Property detail */}
      {block.stats && (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Occupancy</CardTitle>
              <Users className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {block.stats.occupancyStatus ??
                  ((block.stats.totalUnits ?? 0) > 0 &&
                  (block.stats.occupiedUnits ?? 0) === (block.stats.totalUnits ?? 0)
                    ? "Occupied"
                    : "Vacant")}
              </div>
              <p className="text-xs text-muted-foreground">
                {block.stats.occupiedUnits ?? 0}/{block.stats.totalUnits ?? 0} units occupied
              </p>
            </CardContent>
          </Card>

          {complianceEnabled && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium">Compliance</CardTitle>
                <CheckCircle2 className="h-4 w-4 text-muted-foreground" />
              </CardHeader>
              <CardContent>
                <div className="text-2xl font-bold">{complianceRateFromDocs}%</div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Inspections</CardTitle>
              <ClipboardCheck className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {block.stats.pendingInspections ??
                  (block.stats.inspectionsDue ?? 0) + (block.stats.overdueInspections ?? 0)}
              </div>
              <p className="text-xs text-muted-foreground">
                {(block.stats.overdueInspections ?? 0) > 0
                  ? `${block.stats.overdueInspections} overdue`
                  : "Pending"}
              </p>
            </CardContent>
          </Card>

          {maintenanceEnabled && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Maintenance</CardTitle>
              <Wrench className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{block.openMaintenance ?? 0}</div>
              <p className="text-xs text-muted-foreground">Open requests</p>
            </CardContent>
          </Card>
          )}
        </div>
      )}

      {/* Tabs */}
      <Tabs
        value={activeTab}
        onValueChange={setBlockTab}
        className="space-y-6 min-w-0"
      >
        <TabsList className={tabsListScroll}>
          {blockManagementEnabled ? (
            <>
              <TabsTrigger value="overview" data-testid="tab-overview" className="shrink-0 gap-1.5">
                <LayoutDashboard className="h-4 w-4 shrink-0" />
                <span>Overview</span>
              </TabsTrigger>
              <TabsTrigger value="locations" data-testid="tab-locations" className="shrink-0 gap-1.5">
                <Layers className="h-4 w-4 shrink-0" />
                <span>Locations</span>
              </TabsTrigger>
              {tenanciesEnabled && (
                <TabsTrigger value="people" data-testid="tab-people" className="shrink-0 gap-1.5">
                  <Users className="h-4 w-4 shrink-0" />
                  <span>People</span>
                </TabsTrigger>
              )}
              <TabsTrigger value="assets" data-testid="tab-assets" className="shrink-0 gap-1.5">
                <Package className="h-4 w-4 shrink-0" />
                <span>Assets</span>
              </TabsTrigger>
              <TabsTrigger value="inspections" data-testid="tab-inspections" className="shrink-0 gap-1.5">
                <ClipboardCheck className="h-4 w-4 shrink-0" />
                <span>Inspections</span>
              </TabsTrigger>
              {complianceEnabled && (
                <TabsTrigger value="compliance" data-testid="tab-compliance" className="shrink-0 gap-1.5">
                  <FileCheck className="h-4 w-4 shrink-0" />
                  <span>Compliance</span>
                </TabsTrigger>
              )}
              {maintenanceEnabled && (
                <TabsTrigger value="jobs" data-testid="tab-jobs" className="shrink-0 gap-1.5">
                  <Wrench className="h-4 w-4 shrink-0" />
                  <span>Jobs</span>
                </TabsTrigger>
              )}
              <TabsTrigger value="finance" data-testid="tab-finance" className="shrink-0 gap-1.5">
                <Landmark className="h-4 w-4 shrink-0" />
                <span>Finance</span>
              </TabsTrigger>
              <TabsTrigger value="documents" data-testid="tab-documents" className="shrink-0 gap-1.5">
                <FileText className="h-4 w-4 shrink-0" />
                <span>Documents</span>
              </TabsTrigger>
              <TabsTrigger value="activity" data-testid="tab-activity" className="shrink-0 gap-1.5">
                <Activity className="h-4 w-4 shrink-0" />
                <span>Activity</span>
              </TabsTrigger>
            </>
          ) : (
            <>
              <TabsTrigger value="properties" data-testid="tab-properties" className="shrink-0 gap-1.5">
                <Building2 className="h-4 w-4 shrink-0" />
                <span>Properties ({properties.length})</span>
              </TabsTrigger>
              <TabsTrigger value="inspections" data-testid="tab-inspections" className="shrink-0 gap-1.5">
                <ClipboardCheck className="h-4 w-4 shrink-0" />
                <span>Inspections</span>
              </TabsTrigger>
              <TabsTrigger value="inspection-schedule" data-testid="tab-inspection-schedule" className="shrink-0 gap-1.5">
                <ClipboardCheck className="h-4 w-4 shrink-0" />
                <span>Inspection Schedule</span>
              </TabsTrigger>
              {complianceEnabled && (
                <TabsTrigger value="compliance-schedule" data-testid="tab-compliance-schedule" className="shrink-0 gap-1.5">
                  <FileCheck className="h-4 w-4 shrink-0" />
                  <span>Compliance Documents</span>
                </TabsTrigger>
              )}
              {maintenanceEnabled && (
                <TabsTrigger value="quotes-invoices" data-testid="tab-quotes-invoices" className="shrink-0 gap-1.5">
                  <Wrench className="h-4 w-4 shrink-0" />
                  <span>Quotes &amp; invoices</span>
                </TabsTrigger>
              )}
            </>
          )}
        </TabsList>

        {blockManagementEnabled && (
          <TabsContent value="overview" className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium">Block metadata</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Status</span>
                    <span className="capitalize">{block.status || "—"}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Use type</span>
                    <span className="capitalize">{(block.useType || "—").replace(/_/g, " ")}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Reference</span>
                    <span>{block.reference || "—"}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">UPRN</span>
                    <span>{block.uprn || "—"}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Storeys</span>
                    <span>{block.storeys ?? "—"}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Height (m)</span>
                    <span>{block.heightMetres != null && block.heightMetres !== "" ? String(block.heightMetres) : "—"}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Management</span>
                    <span className="text-right">
                      {block.managementStart
                        ? new Date(block.managementStart).toLocaleDateString("en-GB")
                        : "—"}
                      {block.managementEnd
                        ? ` → ${new Date(block.managementEnd).toLocaleDateString("en-GB")}`
                        : ""}
                    </span>
                  </div>
                  <Link href={`/blocks/${blockId}/edit`}>
                    <Button variant="outline" size="sm" className="mt-2" data-testid="button-edit-block-from-overview">
                      Edit block
                    </Button>
                  </Link>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium">Critical / open</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  {complianceEnabled ? (
                    <ContextualLink
                      href={`/compliance?blockId=${encodeURIComponent(blockId!)}&status=expired`}
                      fromLabel={block.name}
                      trail={blockTrail}
                      className="flex items-center justify-between hover:underline"
                    >
                      <span className="inline-flex items-center gap-2">
                        <AlertTriangle className="h-4 w-4 text-destructive" />
                        Compliance
                      </span>
                      <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
                    </ContextualLink>
                  ) : null}
                  {maintenanceEnabled ? (
                    <ContextualLink
                      href={`/maintenance?blockId=${encodeURIComponent(blockId!)}&status=open`}
                      fromLabel={block.name}
                      trail={blockTrail}
                      className="flex items-center justify-between hover:underline"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Wrench className="h-4 w-4" />
                        Open maintenance ({block.openMaintenance ?? 0})
                      </span>
                      <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
                    </ContextualLink>
                  ) : null}
                  <button
                    type="button"
                    className="flex w-full items-center justify-between text-left hover:underline"
                    onClick={() => setBlockTab("locations")}
                  >
                    <span className="inline-flex items-center gap-2">
                      <Layers className="h-4 w-4" />
                      Locations &amp; units ({properties.length})
                    </span>
                  </button>
                  <ContextualLink
                    href={`/inspections/new?blockId=${encodeURIComponent(blockId!)}`}
                    fromLabel={block.name}
                    trail={blockTrail}
                    className="flex items-center justify-between hover:underline"
                  >
                    <span className="inline-flex items-center gap-2">
                      <ClipboardCheck className="h-4 w-4" />
                      Start block inspection ({block.stats?.inspectionsDue ?? 0} due)
                    </span>
                    <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
                  </ContextualLink>
                  <Link href={`/block-management/mobilisation`}>
                    <Button variant="outline" size="sm" className="mt-1">
                      Mobilisation
                    </Button>
                  </Link>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium">Dutyholder</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <p className="text-muted-foreground whitespace-pre-wrap">
                    {block.dutyholderNotes || "No dutyholder notes yet."}
                  </p>
                  {block.emergencyContacts && block.emergencyContacts.length > 0 ? (
                    <ul className="space-y-1 pt-2 border-t">
                      {block.emergencyContacts.map((c, i) => (
                        <li key={i}>
                          {[c.name, c.role, c.phone, c.email].filter(Boolean).join(" · ")}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-muted-foreground">No emergency contacts listed.</p>
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>
        )}

        {blockManagementEnabled && (
          <TabsContent value="locations" className="space-y-4">
            <BlockLocationsPanel
              blockId={blockId!}
              blockName={block.name}
              fromPath={`/blocks/${blockId}?tab=locations`}
            />
          </TabsContent>
        )}

        {blockManagementEnabled && tenanciesEnabled && (
          <TabsContent value="people" className="space-y-4">
            <Card>
              <CardContent className="flex flex-col items-start gap-3 py-8">
                <Users className="h-8 w-8 text-muted-foreground" />
                <div>
                  <h3 className="font-semibold">People &amp; residents</h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    Leaseholders and tenants for this block live in existing tenancy and stakeholder records.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <ContextualLink
                    href={`/blocks/${blockId}/tenants`}
                    fromLabel={block.name}
                    trail={blockTrail}
                  >
                    <Button data-testid="button-open-block-tenants">
                      Open block tenants
                      <ExternalLink className="ml-2 h-4 w-4" />
                    </Button>
                  </ContextualLink>
                  <ContextualLink
                    href={`/block-management/people`}
                    fromLabel={block.name}
                    trail={blockTrail}
                  >
                    <Button variant="outline" data-testid="button-open-bm-people">
                      Stakeholder directory
                    </Button>
                  </ContextualLink>
                  <ContextualLink
                    href={`/communications?blockId=${encodeURIComponent(blockId!)}`}
                    fromLabel={block.name}
                    trail={blockTrail}
                  >
                    <Button variant="outline">Hub cases</Button>
                  </ContextualLink>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {blockManagementEnabled && (
          <TabsContent value="assets" className="space-y-4">
            <Card>
              <CardContent className="flex flex-col items-start gap-3 py-8">
                <Package className="h-8 w-8 text-muted-foreground" />
                <div>
                  <h3 className="font-semibold">Assets &amp; plant</h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    Asset Inventory filtered to this block — locations bind plant to floors and common areas.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <ContextualLink
                    href={`/asset-inventory?blockId=${encodeURIComponent(blockId!)}`}
                    fromLabel={block.name}
                    trail={blockTrail}
                  >
                    <Button data-testid="button-open-block-assets">
                      Open asset inventory
                      <ExternalLink className="ml-2 h-4 w-4" />
                    </Button>
                  </ContextualLink>
                  <Button variant="outline" onClick={() => setBlockTab("locations")}>
                    Manage locations
                  </Button>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        )}

        <TabsContent value="inspections" className="space-y-4" data-testid="tab-content-inspections">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold">Inspections</h2>
              <p className="text-sm text-muted-foreground">
                Block-level inspections and all unit inspections under this block.
              </p>
            </div>
            <Link href={`/inspections?blockId=${encodeURIComponent(blockId!)}&create=true`}>
              <Button data-testid="button-new-block-inspection" size="sm" className="text-xs md:text-sm h-8 md:h-10 px-2 md:px-4">
                <ClipboardCheck className="mr-1 md:mr-2 h-3 w-3 md:h-4 md:w-4" />
                <span className="hidden sm:inline">New Inspection</span>
                <span className="sm:hidden">New</span>
              </Button>
            </Link>
          </div>

          {blockInspectionsLoading ? (
            <Card>
              <CardContent className="py-12 text-center text-sm text-muted-foreground">
                Loading inspections…
              </CardContent>
            </Card>
          ) : blockInspections.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <ClipboardCheck className="h-12 w-12 text-muted-foreground mb-4" />
                <p className="text-muted-foreground">No inspections yet</p>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {blockInspections.map((inspection) => (
                <Link key={inspection.id} href={`/inspections/${inspection.id}/capture`}>
                  <Card
                    className="rounded-lg border-border/80 shadow-sm cursor-pointer"
                    data-testid={`card-block-inspection-${inspection.id}`}
                  >
                    <CardHeader>
                      <div className="flex items-start justify-between gap-4">
                        <div className="space-y-2 flex-1 min-w-0">
                          <CardTitle className="text-base">{inspection.templateName}</CardTitle>
                          {inspection.type ? (
                            <p className="text-sm text-muted-foreground">
                              {formatInspectionType(inspection.type)}
                            </p>
                          ) : null}
                          <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
                            <div className="flex items-center gap-1">
                              <Calendar className="h-3 w-3" />
                              <span>
                                {inspection.scheduledDate
                                  ? new Date(inspection.scheduledDate).toLocaleDateString()
                                  : "—"}
                              </span>
                            </div>
                            {inspection.inspectorName ? (
                              <div className="flex items-center gap-1">
                                <User className="h-3 w-3" />
                                <span>{inspection.inspectorName}</span>
                              </div>
                            ) : null}
                            <div className="flex items-center gap-1">
                              {inspection.scope === "unit" || inspection.propertyId ? (
                                <>
                                  <Building2 className="h-3 w-3" />
                                  <span>{inspection.propertyName || "Unit"}</span>
                                </>
                              ) : (
                                <>
                                  <Layers className="h-3 w-3" />
                                  <span>Block</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                        <StatusBadge
                          tone={inspectionStatusTone(inspection.status)}
                          appearance="solid"
                          className="capitalize shrink-0"
                        >
                          {formatInspectionStatus(inspection.status)}
                        </StatusBadge>
                      </div>
                    </CardHeader>
                  </Card>
                </Link>
              ))}
            </div>
          )}

          {blockManagementEnabled ? (
            <Card>
              <CardContent className="flex flex-wrap gap-2 py-4">
                <Button variant="outline" onClick={() => setBlockTab("overview")}>
                  Back to overview
                </Button>
                <ContextualLink
                  href={`/inspections?blockId=${encodeURIComponent(blockId!)}`}
                  fromLabel={block.name}
                  trail={blockTrail}
                >
                  <Button variant="outline">
                    Open inspections list
                    <ExternalLink className="ml-2 h-4 w-4" />
                  </Button>
                </ContextualLink>
              </CardContent>
            </Card>
          ) : null}
        </TabsContent>

        {blockManagementEnabled && maintenanceEnabled && (
          <TabsContent value="jobs" className="space-y-4">
            <Card>
              <CardContent className="flex flex-col items-start gap-3 py-8">
                <Wrench className="h-8 w-8 text-muted-foreground" />
                <div>
                  <h3 className="font-semibold">Maintenance jobs</h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    Open requests and work for this block. Quotes &amp; invoices stay in the finance engine.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <ContextualLink
                    href={`/maintenance?blockId=${encodeURIComponent(blockId!)}`}
                    fromLabel={block.name}
                    trail={blockTrail}
                  >
                    <Button data-testid="button-open-block-jobs">
                      Open maintenance
                      <ExternalLink className="ml-2 h-4 w-4" />
                    </Button>
                  </ContextualLink>
                  <ContextualLink
                    href={`/block-management/maintenance?blockId=${encodeURIComponent(blockId!)}`}
                    fromLabel={block.name}
                    trail={blockTrail}
                  >
                    <Button variant="outline">Jobs board</Button>
                  </ContextualLink>
                  <ContextualLink
                    href={`/block-management/ppm?blockId=${encodeURIComponent(blockId!)}`}
                    fromLabel={block.name}
                    trail={blockTrail}
                  >
                    <Button variant="outline">PPM plans</Button>
                  </ContextualLink>
                  <Button variant="outline" onClick={() => setBlockTab("finance")}>
                    Quotes &amp; invoices
                  </Button>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {blockManagementEnabled && (
          <TabsContent value="finance" className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium">Budget</CardTitle>
                </CardHeader>
                <CardContent className="text-2xl font-bold">
                  {financeSummary?.annualBudget != null ? financeSummary.annualBudget.toLocaleString() : "—"}
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium">Actual YTD</CardTitle>
                </CardHeader>
                <CardContent className="text-2xl font-bold">
                  {financeSummary?.actualYtd != null ? financeSummary.actualYtd.toLocaleString() : "—"}
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium">Commitments</CardTitle>
                </CardHeader>
                <CardContent className="text-2xl font-bold">
                  {financeSummary?.committedTotal != null
                    ? financeSummary.committedTotal.toLocaleString()
                    : "—"}
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium">Arrears</CardTitle>
                </CardHeader>
                <CardContent className="text-2xl font-bold">
                  {financeSummary?.arrears != null ? financeSummary.arrears.toLocaleString() : "—"}
                </CardContent>
              </Card>
            </div>
            <Card>
              <CardContent className="flex flex-col items-start gap-3 py-6">
                <Landmark className="h-8 w-8 text-muted-foreground" />
                <div>
                  <h3 className="font-semibold">Service charge &amp; site finance</h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    Imported SC budgets/balances and maintenance quotes for this block — no duplicate ledger.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <ContextualLink
                    href={`/block-management/finance?blockId=${encodeURIComponent(blockId!)}`}
                    fromLabel={block.name}
                    trail={blockTrail}
                  >
                    <Button data-testid="button-open-block-finance">
                      Open SC finance
                      <ExternalLink className="ml-2 h-4 w-4" />
                    </Button>
                  </ContextualLink>
                </div>
                {maintenanceEnabled && blockId ? (
                  <div className="w-full pt-4 border-t space-y-3">
                    <h4 className="text-sm font-medium">Quotes &amp; invoices</h4>
                    <SiteMaintenanceFinancePanel scope="block" scopeId={blockId} />
                  </div>
                ) : null}
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {blockManagementEnabled && (
          <TabsContent value="documents" className="space-y-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium flex items-center gap-2">
                  <FileText className="h-4 w-4" />
                  Linked compliance documents
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {!complianceEnabled ? (
                  <p className="text-sm text-muted-foreground">Compliance module is off.</p>
                ) : complianceLoading ? (
                  <p className="text-sm text-muted-foreground">Loading…</p>
                ) : compliance.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No block-level compliance documents yet.</p>
                ) : (
                  <ul className="space-y-2 text-sm">
                    {compliance.slice(0, 8).map((doc) => (
                      <li key={doc.id} className="flex justify-between gap-2">
                        <span className="truncate">{doc.documentType || doc.documentName}</span>
                        <Badge variant="outline" className="shrink-0 capitalize">
                          {doc.status || "—"}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex flex-wrap gap-2 mt-2">
                  {complianceEnabled ? (
                    <Button variant="outline" size="sm" onClick={() => setBlockTab("compliance")}>
                      View compliance tab
                    </Button>
                  ) : null}
                  <ContextualLink
                    href={`/block-management/documents?blockId=${encodeURIComponent(blockId!)}`}
                    fromLabel={block.name}
                    trail={blockTrail}
                  >
                    <Button variant="outline" size="sm">
                      Building documents
                      <ExternalLink className="ml-2 h-3.5 w-3.5" />
                    </Button>
                  </ContextualLink>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {blockManagementEnabled && (
          <TabsContent value="activity" className="space-y-4">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium flex items-center gap-2">
                  <Activity className="h-4 w-4" />
                  Block activity
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {bmActivityLoading ? (
                  <p className="text-sm text-muted-foreground">Loading…</p>
                ) : bmActivity.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No BM audit events yet. Location creates and moves will appear here.
                  </p>
                ) : (
                  <ul className="space-y-2 text-sm">
                    {bmActivity.map((ev) => (
                      <li
                        key={ev.id}
                        className="flex flex-col gap-0.5 border-b border-border/60 pb-2 last:border-0"
                      >
                        <div className="flex justify-between gap-2">
                          <span className="font-medium capitalize">
                            {ev.action.replace(/_/g, " ")} · {ev.entityType.replace(/_/g, " ")}
                          </span>
                          <span className="text-xs text-muted-foreground shrink-0">
                            {ev.createdAt
                              ? new Date(ev.createdAt).toLocaleString("en-GB")
                              : ""}
                          </span>
                        </div>
                        {ev.summary ? (
                          <span className="text-muted-foreground">{ev.summary}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {/* Properties Tab (non-BM workspace) */}
        {!blockManagementEnabled && (
        <TabsContent value="properties" className="space-y-4">
          {properties.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <Building2 className="h-12 w-12 text-muted-foreground mb-4" />
                <h3 className="text-lg font-semibold mb-2">No properties yet</h3>
                <p className="text-muted-foreground text-center mb-4">
                  Properties assigned to this block will appear here
                </p>
                <Link href="/properties">
                  <Button>View All Properties</Button>
                </Link>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4">
              {properties.slice((propertyPage - 1) * LIST_PAGE_SIZE, propertyPage * LIST_PAGE_SIZE).map((property) => (
                <ContextualLink
                  key={property.id}
                  href={`/properties/${property.id}`}
                  fromLabel={block?.name ?? "Block"}
                >
                  <Card className="rounded-lg border-border/80 shadow-sm cursor-pointer" data-testid={`card-property-${property.id}`}>
                    <CardHeader>
                      <div className="flex items-start justify-between">
                        <div>
                          <CardTitle className="flex items-center gap-2">
                            <Building2 className="h-5 w-5 text-primary" />
                            {property.name}
                          </CardTitle>
                          <p className="text-sm text-muted-foreground mt-1">{property.address}</p>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent>
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        {/* Occupancy */}
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 text-sm font-medium">
                            <Users className="h-4 w-4 text-muted-foreground" />
                            Occupancy
                          </div>
                          <p className="text-sm font-semibold">
                            {property.stats?.occupancyStatus ?? "Vacant"}
                          </p>
                        </div>

                        {/* Compliance */}
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 text-sm font-medium">
                            <CheckCircle2 className="h-4 w-4 text-muted-foreground" />
                            Compliance
                          </div>
                          <Badge 
                            variant={(property.stats?.complianceRate ?? 0) >= 80 ? "default" : "destructive"}
                            className="text-xs"
                          >
                            {property.stats?.complianceRate ?? 0}%
                          </Badge>
                        </div>

                        {/* Due Soon */}
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 text-sm font-medium">
                            <CalendarIcon className="h-4 w-4 text-muted-foreground" />
                            Due Soon
                          </div>
                          <Badge 
                            variant={(property.stats?.inspectionsDue || 0) > 0 ? "secondary" : "outline"}
                            className="text-xs"
                          >
                            {property.stats?.inspectionsDue || 0} inspection{(property.stats?.inspectionsDue || 0) !== 1 ? 's' : ''}
                          </Badge>
                        </div>

                        {/* Overdue */}
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 text-sm font-medium">
                            <AlertTriangle className="h-4 w-4 text-muted-foreground" />
                            Overdue
                          </div>
                          <Badge 
                            variant={(property.stats?.inspectionsOverdue || 0) > 0 ? "destructive" : "outline"}
                            className="text-xs"
                          >
                            {property.stats?.inspectionsOverdue || 0} inspection{(property.stats?.inspectionsOverdue || 0) !== 1 ? 's' : ''}
                          </Badge>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </ContextualLink>
              ))}
            </div>
          )}
          <ListPagination
            page={propertyPage}
            pageSize={LIST_PAGE_SIZE}
            total={properties.length}
            onPageChange={setPropertyPage}
            noun="properties"
          />
        </TabsContent>
        )}

        {/* Inspection Schedule Tab (non-BM) */}
        {!blockManagementEnabled && (
        <TabsContent value="inspection-schedule" className="space-y-6">
          <ComplianceCalendar 
            entityType="block"
            entityId={blockId}
          />
        </TabsContent>
        )}

        {!blockManagementEnabled && maintenanceEnabled && blockId ? (
          <TabsContent value="quotes-invoices" className="space-y-4">
            <div className="space-y-1">
              <h2 className="text-xl font-semibold">Quotes &amp; invoices</h2>
              <p className="text-sm text-muted-foreground">
                Quotations and invoices stamped to this block (including unit-level jobs).
              </p>
            </div>
            <SiteMaintenanceFinancePanel scope="block" scopeId={blockId} />
          </TabsContent>
        ) : null}

        {/* Compliance Documents Tab */}
        {complianceEnabled && (
        <TabsContent
          value={blockManagementEnabled ? "compliance" : "compliance-schedule"}
          className="space-y-6"
        >
          {blockManagementEnabled ? (
            <div className="flex flex-wrap gap-2">
              <ContextualLink
                href={`/compliance?blockId=${encodeURIComponent(blockId!)}`}
                fromLabel={block.name}
                trail={blockTrail}
              >
                <Button variant="outline" size="sm">
                  Open compliance module
                  <ExternalLink className="ml-2 h-3.5 w-3.5" />
                </Button>
              </ContextualLink>
              <ContextualLink
                href={`/inspections/new?blockId=${encodeURIComponent(blockId!)}`}
                fromLabel={block.name}
                trail={blockTrail}
              >
                <Button variant="outline" size="sm">
                  Start block inspection
                </Button>
              </ContextualLink>
            </div>
          ) : null}
          <ComplianceDocumentCalendar 
            entityType="block"
            entityId={blockId}
          />

          {/* Compliance Documents Section */}
          <div className="flex justify-between items-center">
            <h2 className="text-xl font-semibold">Compliance Documents</h2>
            <Button
              data-testid="button-upload-block-compliance"
              onClick={openComplianceUpload}
            >
              <Upload className="mr-2 h-4 w-4" />
              Upload Document
            </Button>
          </div>

          {/* Documents List */}
          {complianceLoading ? (
            <Card>
              <CardContent className="py-12 text-center text-muted-foreground">
                Loading documents...
              </CardContent>
            </Card>
          ) : compliance.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12">
                <FileCheck className="h-12 w-12 text-muted-foreground mb-4" />
                <h3 className="text-lg font-semibold mb-2">No compliance documents</h3>
                <p className="text-muted-foreground text-center">
                  Upload block-level compliance documents like building insurance or fire safety certificates.
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4">
              {compliance.map((doc) => (
                <ComplianceDocumentCard
                  key={doc.id}
                  doc={{
                    id: doc.id,
                    documentType: doc.documentType,
                    validFrom: doc.validFrom || doc.createdAt || doc.uploadedAt,
                    expiryDate: doc.expiryDate,
                    propertyId: doc.propertyId,
                    blockId: doc.blockId ?? blockId,
                    sourceWorkOrderId: doc.sourceWorkOrderId,
                    createdAt: doc.createdAt || doc.uploadedAt,
                  }}
                  hideEntityChips
                  allTags={complianceTags}
                  docTags={selectedComplianceDoc === doc.id ? selectedComplianceDocTags : []}
                  tagsExpanded={selectedComplianceDoc === doc.id}
                  onExpandTags={setSelectedComplianceDoc}
                  onAddTag={(docId, tagId) => addComplianceTagMutation.mutate({ docId, tagId })}
                  onRemoveTag={(docId, tagId) => removeComplianceTagMutation.mutate({ docId, tagId })}
                  onEdit={openComplianceEdit}
                />
              ))}
            </div>
          )}
        </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
