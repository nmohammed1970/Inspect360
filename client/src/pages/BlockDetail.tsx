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
  Wrench, Package, FileText, Activity, ExternalLink, LayoutDashboard
} from "lucide-react";
import {
  computeDocumentComplianceRate,
  DEFAULT_COMPLIANCE_DOC_TYPES,
  filterApplicableComplianceTypes,
} from "@shared/complianceDocTypes";
import { cn } from "@/lib/utils";
import { pagePad, formGrid2, textBreak, tabsListScroll } from "@/lib/responsive";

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
  const backHref = useBackHref("/blocks");
  const [, params] = useRoute("/blocks/:id");
  const [, navigate] = useLocation();
  const searchParams = useSearch();
  const blockId = params?.id;
  const [propertyPage, setPropertyPage] = useState(1);
  const [selectedComplianceDoc, setSelectedComplianceDoc] = useState<string | null>(null);
  const { toast } = useToast();
  const { complianceEnabled, maintenanceEnabled, tenanciesEnabled, blockManagementEnabled } =
    useCompanyModules();
  const urlTab = new URLSearchParams(searchParams).get("tab");
  const resolvedTab = (() => {
    if (urlTab === "overview" && blockManagementEnabled) return "overview";
    if (urlTab === "people" && tenanciesEnabled) return "people";
    if (urlTab === "assets") return "assets";
    if (urlTab === "jobs" && maintenanceEnabled) return "jobs";
    if (urlTab === "documents" || urlTab === "activity") return "documents";
    if (urlTab === "compliance" || urlTab === "compliance-schedule") {
      return complianceEnabled ? "compliance-schedule" : "properties";
    }
    if (urlTab === "inspection-schedule") return "inspection-schedule";
    if (urlTab === "quotes-invoices" && maintenanceEnabled) return "quotes-invoices";
    return blockManagementEnabled ? "overview" : "properties";
  })();
  const [activeTab, setActiveTab] = useState(resolvedTab);
  useEffect(() => {
    setActiveTab(resolvedTab);
  }, [resolvedTab]);

  const { data: block, isLoading: blockLoading } = useQuery<Block>({
    queryKey: ["/api/blocks", blockId],
    queryFn: async () => {
      const res = await fetch(`/api/blocks/${blockId}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to fetch block");
      return res.json();
    },
    enabled: !!blockId,
  });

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
    ? `/blocks/${blockId}?tab=compliance-schedule`
    : "/blocks";

  const openComplianceEdit = (doc: ComplianceDocumentCardDoc) => {
    navigateWithContext(navigate, {
      href: `/compliance/${doc.id}/edit`,
      fromPath: blockComplianceReturnPath,
      fromLabel: block?.name || "Block",
      trail: [
        { href: "/blocks", label: "Blocks" },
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
        { href: "/blocks", label: "Blocks" },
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
              Back to Blocks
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
            <span className="hidden sm:inline">Back to Blocks</span>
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
        onValueChange={setActiveTab}
        className="space-y-6 min-w-0"
      >
        <TabsList className={tabsListScroll}>
          {blockManagementEnabled && (
            <TabsTrigger value="overview" data-testid="tab-overview" className="shrink-0 gap-1.5">
              <LayoutDashboard className="h-4 w-4 shrink-0" />
              <span>Overview</span>
            </TabsTrigger>
          )}
          <TabsTrigger value="properties" data-testid="tab-properties" className="shrink-0 gap-1.5">
            <Building2 className="h-4 w-4 shrink-0" />
            <span>Properties ({properties.length})</span>
          </TabsTrigger>
          {blockManagementEnabled && tenanciesEnabled && (
            <TabsTrigger value="people" data-testid="tab-people" className="shrink-0 gap-1.5">
              <Users className="h-4 w-4 shrink-0" />
              <span>People</span>
            </TabsTrigger>
          )}
          {blockManagementEnabled && (
            <TabsTrigger value="assets" data-testid="tab-assets" className="shrink-0 gap-1.5">
              <Package className="h-4 w-4 shrink-0" />
              <span>Assets</span>
            </TabsTrigger>
          )}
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
          {blockManagementEnabled && maintenanceEnabled && (
            <TabsTrigger value="jobs" data-testid="tab-jobs" className="shrink-0 gap-1.5">
              <Wrench className="h-4 w-4 shrink-0" />
              <span>Jobs</span>
            </TabsTrigger>
          )}
          {maintenanceEnabled && (
            <TabsTrigger value="quotes-invoices" data-testid="tab-quotes-invoices" className="shrink-0 gap-1.5">
              <Wrench className="h-4 w-4 shrink-0" />
              <span>Quotes &amp; invoices</span>
            </TabsTrigger>
          )}
          {blockManagementEnabled && (
            <TabsTrigger value="documents" data-testid="tab-documents" className="shrink-0 gap-1.5">
              <FileText className="h-4 w-4 shrink-0" />
              <span>Documents / Activity</span>
            </TabsTrigger>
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
                    onClick={() => setActiveTab("inspection-schedule")}
                  >
                    <span className="inline-flex items-center gap-2">
                      <ClipboardCheck className="h-4 w-4" />
                      Upcoming inspections ({block.stats?.inspectionsDue ?? 0})
                    </span>
                  </button>
                  <ContextualLink
                    href={`/inspections/new?blockId=${encodeURIComponent(blockId!)}`}
                    fromLabel={block.name}
                    className="flex items-center justify-between hover:underline"
                  >
                    <span className="inline-flex items-center gap-2">
                      <ClipboardCheck className="h-4 w-4" />
                      Start block inspection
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

        {blockManagementEnabled && tenanciesEnabled && (
          <TabsContent value="people" className="space-y-4">
            <Card>
              <CardContent className="flex flex-col items-start gap-3 py-8">
                <Users className="h-8 w-8 text-muted-foreground" />
                <div>
                  <h3 className="font-semibold">People &amp; residents</h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    Leaseholders and tenants for this block live in the existing tenancy records.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link href={`/blocks/${blockId}/tenants`}>
                    <Button data-testid="button-open-block-tenants">
                      Open block tenants
                      <ExternalLink className="ml-2 h-4 w-4" />
                    </Button>
                  </Link>
                  <Link href={`/block-management/people`}>
                    <Button variant="outline" data-testid="button-open-bm-people">
                      Stakeholder directory
                    </Button>
                  </Link>
                  <Link href={`/communications?blockId=${encodeURIComponent(blockId!)}`}>
                    <Button variant="outline">Hub cases</Button>
                  </Link>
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
                    Asset Inventory filtered to this block — no duplicate asset engine.
                  </p>
                </div>
                <ContextualLink href={`/asset-inventory?blockId=${encodeURIComponent(blockId!)}`} fromLabel={block.name}>
                  <Button data-testid="button-open-block-assets">
                    Open asset inventory
                    <ExternalLink className="ml-2 h-4 w-4" />
                  </Button>
                </ContextualLink>
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {blockManagementEnabled && maintenanceEnabled && (
          <TabsContent value="jobs" className="space-y-4">
            <Card>
              <CardContent className="flex flex-col items-start gap-3 py-8">
                <Wrench className="h-8 w-8 text-muted-foreground" />
                <div>
                  <h3 className="font-semibold">Maintenance jobs</h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    Open requests and work for properties in this block.
                  </p>
                </div>
                <ContextualLink
                  href={`/maintenance?blockId=${encodeURIComponent(blockId!)}`}
                  fromLabel={block.name}
                >
                  <Button data-testid="button-open-block-jobs">
                    Open maintenance
                    <ExternalLink className="ml-2 h-4 w-4" />
                  </Button>
                </ContextualLink>
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {blockManagementEnabled && (
          <TabsContent value="documents" className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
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
                  {complianceEnabled ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-2"
                      onClick={() => setActiveTab("compliance-schedule")}
                    >
                      View compliance tab
                    </Button>
                  ) : null}
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium flex items-center gap-2">
                    <Activity className="h-4 w-4" />
                    Recent activity
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-muted-foreground">
                    Full golden-thread activity feed lands in a later phase. For now use Compliance,
                    Inspections, and Maintenance modules for operational history.
                  </p>
                </CardContent>
              </Card>
            </div>
          </TabsContent>
        )}

        {/* Properties Tab */}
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

        {/* Inspection Schedule Tab */}
        <TabsContent value="inspection-schedule" className="space-y-6">
          <ComplianceCalendar 
            entityType="block"
            entityId={blockId}
          />
        </TabsContent>

        {maintenanceEnabled && blockId ? (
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
        <TabsContent value="compliance-schedule" className="space-y-6">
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
      </Tabs>
    </div>
  );
}
