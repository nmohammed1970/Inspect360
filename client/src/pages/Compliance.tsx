import { useState, useEffect, useRef, useMemo } from "react";
import { LIST_PAGE_SIZE, ListPagination, useDebouncedValue } from "@/components/ListPagination";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Link, useSearch, useLocation } from "wouter";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription, SheetTrigger } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FileText, Upload, AlertTriangle, Calendar, ShieldAlert, Check, Filter, ArrowUpDown, ArrowUp, ArrowDown, X } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { type ComplianceDocument, type Tag, type Block, type Property } from "@shared/schema";
import { useAuth } from "@/hooks/useAuth";
import ComplianceDocumentCalendar from "@/components/ComplianceDocumentCalendar";
import { ComplianceDocumentCard } from "@/components/ComplianceDocumentCard";
import { Separator } from "@/components/ui/separator";
import { cn, sortByName } from "@/lib/utils";
import { ClearFiltersButton } from "@/components/ClearFiltersButton";
import { FiltersSection } from "@/components/FiltersSection";
import { pagePad } from "@/lib/responsive";
import { PageHeader } from "@/components/PageHeader";
import { MetricSummaryCard } from "@/components/workspace";
import { IVY_FOCUS_CLASS, scrollToIvyRecord } from "@/lib/ivyRecordFocus";

const STATUS_LABELS: Record<string, string> = {
  current: "Current",
  expiring: "Expiring Soon",
  expired: "Expired",
  no_expiry: "No expiry date",
};

export default function Compliance() {
  const [selectedDoc, setSelectedDoc] = useState<string | null>(null);
  const { user, isLoading: authLoading } = useAuth();
  
  // Filter and sort state
  const [filterType, setFilterType] = useState<string>("all");
  const [filterStatus, setFilterStatus] = useState<string>(() => {
    const status = new URLSearchParams(window.location.search).get("status");
    return status && status in STATUS_LABELS ? status : "all";
  });
  const [filterProperty, setFilterProperty] = useState<string>("all");
  const [filterBlock, setFilterBlock] = useState<string>("all");
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState<"date" | "type" | "status" | "expiry">("expiry");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [filterPopoverOpen, setFilterPopoverOpen] = useState(false);
  
  // Get URL parameters for property or block context
  const searchParams = useSearch();
  const [, setLocation] = useLocation();
  const urlParams = new URLSearchParams(searchParams);
  const propertyIdFromUrl = urlParams.get("propertyId");
  const blockIdFromUrl = urlParams.get("blockId");
  const statusFromUrl = urlParams.get("status");
  const documentIdFromUrl = urlParams.get("documentId");
  const missingTypeFromUrl = urlParams.get("missingType");
  const shouldCreate = urlParams.get("create");
  const focusAppliedRef = useRef<string | null>(null);

  // Apply property/block filter from URL (e.g. Properties card → /compliance?propertyId=...)
  // This applies to EVERY property/block link, not only new ones.
  useEffect(() => {
    if (propertyIdFromUrl) {
      setFilterProperty(propertyIdFromUrl);
      setFilterBlock("all");
    } else if (blockIdFromUrl) {
      setFilterBlock(blockIdFromUrl);
      setFilterProperty("all");
    }
    if (statusFromUrl && statusFromUrl in STATUS_LABELS) {
      setFilterStatus(statusFromUrl);
    }
  }, [propertyIdFromUrl, blockIdFromUrl, statusFromUrl]);

  useEffect(() => {
    if (!documentIdFromUrl && !missingTypeFromUrl) return;
    setFilterType("all");
    setFilterStatus("all");
    setSearchTerm("");
    setSortBy("expiry");
    setSortOrder("asc");
    focusAppliedRef.current = null;
  }, [documentIdFromUrl, missingTypeFromUrl]);

  // URL context always wins so a property/block Compliance link cannot show org-wide docs
  const effectivePropertyFilter = propertyIdFromUrl || filterProperty;
  const effectiveBlockFilter = propertyIdFromUrl
    ? "all"
    : (blockIdFromUrl || filterBlock);

  const clearPropertyFilter = () => {
    setFilterProperty("all");
    if (propertyIdFromUrl) {
      const newParams = new URLSearchParams(searchParams);
      newParams.delete("propertyId");
      const q = newParams.toString();
      setLocation(`/compliance${q ? `?${q}` : ""}`, { replace: true });
    }
  };

  const clearBlockFilter = () => {
    setFilterBlock("all");
    if (blockIdFromUrl) {
      const newParams = new URLSearchParams(searchParams);
      newParams.delete("blockId");
      const q = newParams.toString();
      setLocation(`/compliance${q ? `?${q}` : ""}`, { replace: true });
    }
  };

  const setPropertyFilter = (propertyId: string) => {
    setFilterProperty(propertyId);
    if (propertyIdFromUrl || blockIdFromUrl || propertyId !== "all") {
      const newParams = new URLSearchParams(searchParams);
      newParams.delete("blockId");
      if (propertyId === "all") newParams.delete("propertyId");
      else newParams.set("propertyId", propertyId);
      const q = newParams.toString();
      setLocation(`/compliance${q ? `?${q}` : ""}`, { replace: true });
    }
  };

  const setBlockFilter = (blockId: string) => {
    setFilterBlock(blockId);
    setFilterProperty("all");
    if (propertyIdFromUrl || blockIdFromUrl || blockId !== "all") {
      const newParams = new URLSearchParams(searchParams);
      newParams.delete("propertyId");
      if (blockId === "all") newParams.delete("blockId");
      else newParams.set("blockId", blockId);
      const q = newParams.toString();
      setLocation(`/compliance${q ? `?${q}` : ""}`, { replace: true });
    }
  };

  const hasActiveFilters =
    filterType !== "all" ||
    filterStatus !== "all" ||
    effectivePropertyFilter !== "all" ||
    effectiveBlockFilter !== "all" ||
    sortBy !== "expiry" ||
    sortOrder !== "asc";

  const clearAllFilters = () => {
    setFilterType("all");
    setFilterStatus("all");
    setFilterProperty("all");
    setFilterBlock("all");
    setSortBy("expiry");
    setSortOrder("asc");
    if (propertyIdFromUrl || blockIdFromUrl) {
      const newParams = new URLSearchParams(searchParams);
      newParams.delete("propertyId");
      newParams.delete("blockId");
      const q = newParams.toString();
      setLocation(`/compliance${q ? `?${q}` : ""}`, { replace: true });
    }
  };

  const debouncedSearch = useDebouncedValue(searchTerm);
  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, filterType, filterStatus, effectivePropertyFilter, effectiveBlockFilter, sortBy, sortOrder]);

  const { data: compliancePage, isLoading, isFetching } = useQuery<{
    items: ComplianceDocument[];
    total: number;
    page: number;
    counts: { total: number; expired: number; dueSoon: number; valid: number; expiring: number; noExpiry?: number };
    documentTypes: string[];
    calendar: Array<{ id: string; documentType: string; validFrom?: string | Date | null; expiryDate: string | Date | null; documentUrl: string | null; createdAt: string | Date | null }>;
  }>({
    queryKey: ["/api/compliance", "page", page, debouncedSearch, filterType, filterStatus, effectivePropertyFilter, effectiveBlockFilter, sortBy, sortOrder, documentIdFromUrl],
    placeholderData: (previous) => previous,
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(LIST_PAGE_SIZE),
        sortBy,
        sortOrder,
      });
      if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
      if (filterType !== "all") params.set("documentType", filterType);
      if (filterStatus !== "all") params.set("status", filterStatus);
      if (effectivePropertyFilter !== "all") params.set("propertyId", effectivePropertyFilter);
      if (effectiveBlockFilter !== "all") params.set("blockId", effectiveBlockFilter);
      if (documentIdFromUrl && focusAppliedRef.current !== documentIdFromUrl) {
        params.set("focusId", documentIdFromUrl);
      }
      const res = await fetch(`/api/compliance?${params}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load compliance documents");
      return res.json();
    },
  });
  const documents = compliancePage?.items ?? [];
  const complianceCounts = compliancePage?.counts ?? { total: 0, expired: 0, dueSoon: 0, valid: 0, expiring: 0 };

  const { data: properties = [] } = useQuery<Property[]>({
    queryKey: ['/api/properties'],
    enabled: !!user?.organizationId,
  });

  const { data: blocks = [] } = useQuery<Block[]>({
    queryKey: ['/api/blocks'],
    enabled: !!user?.organizationId,
  });

  const sortedProperties = useMemo(() => sortByName(properties), [properties]);
  const sortedBlocks = useMemo(() => sortByName(blocks), [blocks]);

  const { data: allTags = [] } = useQuery<Tag[]>({
    queryKey: ['/api/tags'],
    enabled: !!user?.organizationId,
  });

  const { data: docTags = [] } = useQuery<Tag[]>({
    queryKey: ['/api/compliance', selectedDoc, 'tags'],
    enabled: !!selectedDoc,
  });

  const addTagMutation = useMutation({
    mutationFn: ({ docId, tagId }: { docId: string; tagId: string }) =>
      apiRequest("POST", `/api/compliance/${docId}/tags/${tagId}`, {}),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/compliance"] });
      if (selectedDoc) {
        queryClient.invalidateQueries({
          queryKey: ["/api/compliance", selectedDoc, "tags"],
        });
      }
    },
  });

  const removeTagMutation = useMutation({
    mutationFn: ({ docId, tagId }: { docId: string; tagId: string }) =>
      apiRequest("DELETE", `/api/compliance/${docId}/tags/${tagId}`, {}),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/compliance"] });
      if (selectedDoc) {
        queryClient.invalidateQueries({
          queryKey: ["/api/compliance", selectedDoc, "tags"],
        });
      }
    },
  });

  const openComplianceEdit = (doc: { id: string }) => {
    setLocation(`/compliance/${doc.id}/edit`);
  };

  useEffect(() => {
    if (compliancePage?.page && documentIdFromUrl && compliancePage.page !== page) {
      setPage(compliancePage.page);
    }
  }, [compliancePage?.page, documentIdFromUrl, page]);

  useEffect(() => {
    if (!documentIdFromUrl || !documents.length) return;
    const doc = documents.find((d) => d.id === documentIdFromUrl);
    if (!doc) return;
    focusAppliedRef.current = documentIdFromUrl;
    setSelectedDoc(doc.id);
    const timer = window.setTimeout(() => scrollToIvyRecord(`compliance-doc-${doc.id}`), 80);
    return () => window.clearTimeout(timer);
  }, [documentIdFromUrl, documents]);

  useEffect(() => {
    if (!missingTypeFromUrl) return;
    const timer = window.setTimeout(() => scrollToIvyRecord("compliance-missing"), 80);
    return () => window.clearTimeout(timer);
  }, [missingTypeFromUrl, propertyIdFromUrl, blockIdFromUrl]);

  // Redirect legacy ?create=true links to the shared upload page
  useEffect(() => {
    if (shouldCreate !== "true") return;
    const params = new URLSearchParams();
    if (propertyIdFromUrl) params.set("propertyId", propertyIdFromUrl);
    else if (blockIdFromUrl) params.set("blockId", blockIdFromUrl);
    const q = params.toString();
    setLocation(`/compliance/new${q ? `?${q}` : ""}`, { replace: true });
  }, [shouldCreate, propertyIdFromUrl, blockIdFromUrl, setLocation]);

  const newComplianceHref = (() => {
    const params = new URLSearchParams();
    if (propertyIdFromUrl) params.set("propertyId", propertyIdFromUrl);
    else if (blockIdFromUrl) params.set("blockId", blockIdFromUrl);
    const q = params.toString();
    return `/compliance/new${q ? `?${q}` : ""}`;
  })();

  const getPropertyName = (propertyId: string | null): string | null => {
    if (!propertyId) return null;
    const property = properties.find(p => p.id === propertyId);
    return property?.name || null;
  };

  const getBlockName = (blockId: string | null): string | null => {
    if (!blockId) return null;
    const block = blocks.find(b => b.id === blockId);
    return block?.name || null;
  };

  // Get unique document types for filter
  const documentTypes = compliancePage?.documentTypes ?? [];

  const filteredAndSortedDocs = documents;

  if (authLoading) {
    return (
      <div className="container mx-auto min-w-0 p-4 md:p-6">
        <p className="text-muted-foreground">Loading...</p>
      </div>
    );
  }

  if (!user || (user.role !== "owner" && user.role !== "compliance")) {
    return (
      <div className="container mx-auto min-w-0 p-4 md:p-6">
        <Alert className="border-yellow-500 bg-yellow-50 dark:bg-yellow-950">
          <ShieldAlert className="h-4 w-4 text-yellow-600" />
          <AlertDescription className="text-yellow-800 dark:text-yellow-200">
            Access denied. Only organization owners and compliance officers can access this page.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className={cn("container mx-auto min-w-0 space-y-4 md:space-y-6", pagePad)}>
      <PageHeader
        icon={FileText}
        title={<span data-testid="heading-compliance">Compliance</span>}
        description={
          propertyIdFromUrl
            ? `Documents for ${getPropertyName(propertyIdFromUrl) || "this property"}`
            : blockIdFromUrl
              ? `Documents for ${getBlockName(blockIdFromUrl) || "this block"}`
              : "Manage compliance documents and certifications"
        }
        actions={
        <>
        <Link href={newComplianceHref}>
            <Button className="w-full sm:w-auto shrink-0" data-testid="button-upload-document">
              <Upload className="w-4 h-4 mr-2" />
              <span className="hidden sm:inline">Upload Document</span>
              <span className="sm:hidden">Upload</span>
            </Button>
        </Link>
        </>
        }
      />

      <FiltersSection headingId="compliance-filters-heading">
      {/* Filter and Sort Controls - Desktop */}
      <div className="hidden md:flex flex-wrap gap-3 items-center">
        {/* Search Bar */}
        <div className="w-full flex-1 sm:max-w-md sm:min-w-0">
          <Input
            placeholder="Search by type, property, or block..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full h-8"
          />
        </div>
        
        {/* Active filter chips */}
        {filterType !== "all" && (
          <Badge variant="secondary" className="gap-1">
            Type: {filterType}
            <button
              onClick={() => setFilterType("all")}
              className="ml-1 hover:bg-destructive/20 rounded-full p-0.5"
            >
              <X className="w-3 h-3" />
            </button>
          </Badge>
        )}
        {filterStatus !== "all" && (
          <Badge variant="secondary" className="gap-1">
            Status: {STATUS_LABELS[filterStatus]}
            <button
              onClick={() => setFilterStatus("all")}
              className="ml-1 hover:bg-destructive/20 rounded-full p-0.5"
            >
              <X className="w-3 h-3" />
            </button>
          </Badge>
        )}
        {effectivePropertyFilter !== "all" && (
          <Badge variant="secondary" className="gap-1">
            Property: {getPropertyName(effectivePropertyFilter) || effectivePropertyFilter}
            <button
              onClick={clearPropertyFilter}
              className="ml-1 hover:bg-destructive/20 rounded-full p-0.5"
            >
              <X className="w-3 h-3" />
            </button>
          </Badge>
        )}
        {effectiveBlockFilter !== "all" && (
          <Badge variant="secondary" className="gap-1">
            Block: {getBlockName(effectiveBlockFilter) || effectiveBlockFilter}
            <button
              onClick={clearBlockFilter}
              className="ml-1 hover:bg-destructive/20 rounded-full p-0.5"
            >
              <X className="w-3 h-3" />
            </button>
          </Badge>
        )}

        {/* Add Filter Button */}
        <Popover open={filterPopoverOpen} onOpenChange={setFilterPopoverOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" className="gap-2">
              <Filter className="w-4 h-4" />
              Add Filter
              {hasActiveFilters && (
                <Badge variant="secondary" className="ml-1">
                  {[
                    filterType !== "all" ? 1 : 0,
                    filterStatus !== "all" ? 1 : 0,
                    effectivePropertyFilter !== "all" ? 1 : 0,
                    effectiveBlockFilter !== "all" ? 1 : 0,
                    sortBy !== "expiry" || sortOrder !== "asc" ? 1 : 0
                  ].reduce((a, b) => a + b, 0)}
                </Badge>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-80" align="end">
            <div className="space-y-4">
              <div className="font-medium">Filters & Sort</div>
              
              {/* Filter by Type */}
              <div className="space-y-2">
                <Label className="text-sm">Document Type</Label>
                <Select value={filterType} onValueChange={setFilterType}>
                  <SelectTrigger>
                    <SelectValue placeholder="All Types" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Types</SelectItem>
                    {documentTypes.map((type) => (
                      <SelectItem key={type} value={type}>{type}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              
              {/* Filter by Status */}
              <div className="space-y-2">
                <Label className="text-sm">Status</Label>
                <Select value={filterStatus} onValueChange={setFilterStatus}>
                  <SelectTrigger>
                    <SelectValue placeholder="All Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Status</SelectItem>
                    {Object.entries(STATUS_LABELS).map(([value, label]) => (
                      <SelectItem key={value} value={value}>{label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              
              {/* Filter by Property */}
              <div className="space-y-2">
                <Label className="text-sm">Property</Label>
                <Select value={effectivePropertyFilter} onValueChange={setPropertyFilter}>
                  <SelectTrigger>
                    <SelectValue placeholder="All Properties" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Properties</SelectItem>
                    {sortedProperties.map((property) => (
                      <SelectItem key={property.id} value={property.id}>
                        {property.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              
              {/* Filter by Block */}
              <div className="space-y-2">
                <Label className="text-sm">Block</Label>
                <Select value={effectiveBlockFilter} onValueChange={setBlockFilter}>
                  <SelectTrigger>
                    <SelectValue placeholder="All Blocks" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Blocks</SelectItem>
                    {sortedBlocks.map((block) => (
                      <SelectItem key={block.id} value={block.id}>
                        {block.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              
              {/* Sort */}
              <div className="space-y-2">
                <Label className="text-sm">Sort By</Label>
                <div className="flex gap-2">
                  <Select value={sortBy} onValueChange={(value) => setSortBy(value as typeof sortBy)}>
                    <SelectTrigger className="flex-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="date">Date</SelectItem>
                      <SelectItem value="type">Type</SelectItem>
                      <SelectItem value="status">Status</SelectItem>
                      <SelectItem value="expiry">Expiry Date</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={() => setSortOrder(sortOrder === "asc" ? "desc" : "asc")}
                    title={sortOrder === "asc" ? "Ascending" : "Descending"}
                  >
                    {sortOrder === "asc" ? <ArrowUp className="w-4 h-4" /> : <ArrowDown className="w-4 h-4" />}
                  </Button>
                </div>
              </div>
              
              {/* Clear Filters */}
              {hasActiveFilters && (
                <ClearFiltersButton
                  className="w-full"
                  onClick={clearAllFilters}
                />
              )}
            </div>
          </PopoverContent>
        </Popover>
        {hasActiveFilters && (
          <ClearFiltersButton onClick={clearAllFilters} />
        )}
      </div>

      {/* Filter and Sort Controls - Mobile */}
      <div className="flex md:hidden gap-2 items-center">
        {/* Search Bar */}
        <div className="relative flex-1">
          <Input
            placeholder="Search..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full h-8"
          />
        </div>
        
        {/* Filter Button */}
        <Sheet>
          <SheetTrigger asChild>
            <Button variant="outline" size="sm" className="shrink-0 relative h-8">
              <Filter className="w-4 h-4 mr-2" />
              Filters
              {hasActiveFilters && (
                <span className="absolute -top-1 -right-1 w-2 h-2 bg-primary rounded-full" />
              )}
            </Button>
          </SheetTrigger>
          <SheetContent side="bottom" className="h-[85vh] overflow-y-auto">
            <SheetHeader>
              <SheetTitle>Filters & Sort</SheetTitle>
              <SheetDescription>
                Filter compliance documents by type, status, property, block, or sort order
              </SheetDescription>
            </SheetHeader>
            <div className="space-y-4 mt-6">
              {/* Filter by Type */}
              <div className="space-y-2">
                <Label className="text-sm font-medium">Document Type</Label>
                <Select value={filterType} onValueChange={setFilterType}>
                  <SelectTrigger>
                    <SelectValue placeholder="All Types" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Types</SelectItem>
                    {documentTypes.map((type) => (
                      <SelectItem key={type} value={type}>{type}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              
              {/* Filter by Status */}
              <div className="space-y-2">
                <Label className="text-sm font-medium">Status</Label>
                <Select value={filterStatus} onValueChange={setFilterStatus}>
                  <SelectTrigger>
                    <SelectValue placeholder="All Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Status</SelectItem>
                    {Object.entries(STATUS_LABELS).map(([value, label]) => (
                      <SelectItem key={value} value={value}>{label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              
              {/* Filter by Property */}
              <div className="space-y-2">
                <Label className="text-sm font-medium">Property</Label>
                <Select value={effectivePropertyFilter} onValueChange={setPropertyFilter}>
                  <SelectTrigger>
                    <SelectValue placeholder="All Properties" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Properties</SelectItem>
                    {sortedProperties.map((property) => (
                      <SelectItem key={property.id} value={property.id}>
                        {property.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              
              {/* Filter by Block */}
              <div className="space-y-2">
                <Label className="text-sm font-medium">Block</Label>
                <Select value={effectiveBlockFilter} onValueChange={setBlockFilter}>
                  <SelectTrigger>
                    <SelectValue placeholder="All Blocks" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Blocks</SelectItem>
                    {sortedBlocks.map((block) => (
                      <SelectItem key={block.id} value={block.id}>
                        {block.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              
              {/* Sort */}
              <div className="space-y-2">
                <Label className="text-sm font-medium">Sort By</Label>
                <div className="flex gap-2">
                  <Select value={sortBy} onValueChange={(value) => setSortBy(value as typeof sortBy)}>
                    <SelectTrigger className="flex-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="date">Date</SelectItem>
                      <SelectItem value="type">Type</SelectItem>
                      <SelectItem value="status">Status</SelectItem>
                      <SelectItem value="expiry">Expiry Date</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={() => setSortOrder(sortOrder === "asc" ? "desc" : "asc")}
                    title={sortOrder === "asc" ? "Ascending" : "Descending"}
                  >
                    {sortOrder === "asc" ? <ArrowUp className="w-4 h-4" /> : <ArrowDown className="w-4 h-4" />}
                  </Button>
                </div>
              </div>
              
              {/* Clear Filters */}
              {hasActiveFilters && (
                <ClearFiltersButton
                  className="w-full"
                  onClick={clearAllFilters}
                />
              )}
            </div>
          </SheetContent>
        </Sheet>
      </div>

      {/* Active filter chips — mobile */}
      {(filterType !== "all" || filterStatus !== "all" || effectivePropertyFilter !== "all" || effectiveBlockFilter !== "all") && (
        <div className="flex md:hidden flex-wrap gap-2 items-center">
          {filterType !== "all" && (
            <Badge variant="secondary" className="gap-1">
              Type: {filterType}
              <button
                onClick={() => setFilterType("all")}
                className="ml-1 hover:bg-destructive/20 rounded-full p-0.5"
              >
                <X className="w-3 h-3" />
              </button>
            </Badge>
          )}
          {filterStatus !== "all" && (
            <Badge variant="secondary" className="gap-1">
              Status: {STATUS_LABELS[filterStatus]}
              <button
                onClick={() => setFilterStatus("all")}
                className="ml-1 hover:bg-destructive/20 rounded-full p-0.5"
              >
                <X className="w-3 h-3" />
              </button>
            </Badge>
          )}
        {effectivePropertyFilter !== "all" && (
          <Badge variant="secondary" className="gap-1">
            Property: {getPropertyName(effectivePropertyFilter) || effectivePropertyFilter}
            <button
              onClick={clearPropertyFilter}
              className="ml-1 hover:bg-destructive/20 rounded-full p-0.5"
            >
              <X className="w-3 h-3" />
            </button>
          </Badge>
        )}
        {effectiveBlockFilter !== "all" && (
          <Badge variant="secondary" className="gap-1">
            Block: {getBlockName(effectiveBlockFilter) || effectiveBlockFilter}
            <button
              onClick={clearBlockFilter}
              className="ml-1 hover:bg-destructive/20 rounded-full p-0.5"
            >
              <X className="w-3 h-3" />
            </button>
          </Badge>
        )}
        </div>
      )}
      </FiltersSection>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
        <MetricSummaryCard
          value={complianceCounts.expired}
          valueTestId="stat-overdue"
          label="Overdue"
          subLabel="Expired documents"
          tone="critical"
          icon={AlertTriangle}
        />
        <MetricSummaryCard
          value={complianceCounts.dueSoon}
          valueTestId="stat-due-soon"
          label="Due Soon"
          subLabel="Within 30 days"
          tone="warning"
          icon={Calendar}
        />
        <MetricSummaryCard
          value={complianceCounts.valid}
          valueTestId="stat-valid"
          label="Valid"
          subLabel="Currently compliant"
          tone="success"
          icon={Check}
        />
        <MetricSummaryCard
          value={complianceCounts.total}
          valueTestId="stat-total"
          label="Total Documents"
          subLabel="In current view"
          tone="primary"
          icon={FileText}
        />
      </div>

      {(complianceCounts.noExpiry ?? 0) > 0 && filterStatus !== "no_expiry" && (
        <Alert>
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {complianceCounts.noExpiry === 1
              ? "1 certificate has no expiry date, so nobody gets a reminder for it."
              : `${complianceCounts.noExpiry} certificates have no expiry date, so nobody gets reminders for them.`}
            <Button variant="outline" size="sm" onClick={() => setFilterStatus("no_expiry")} data-testid="button-show-no-expiry">
              Show {complianceCounts.noExpiry === 1 ? "it" : "them"}
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {complianceCounts.expiring > 0 && (
        <Alert className="border-[color:var(--brand-warning)]/40 bg-[color:var(--brand-warning)]/10">
          <AlertTriangle className="h-4 w-4 text-[color:var(--brand-warning)]" />
          <AlertDescription className="text-[color:var(--brand-slate)]">
            <span className="font-semibold">{complianceCounts.expiring} document(s)</span> expiring within 90 days. Please renew them soon.
          </AlertDescription>
        </Alert>
      )}

      {/* Annual Compliance Summary - Hidden on mobile */}
      <div className="hidden md:block">
        <ComplianceDocumentCalendar
          documents={(compliancePage?.calendar ?? []).map(doc => ({
            id: String(doc.id),
            documentType: doc.documentType,
            validFrom: doc.validFrom
              ? new Date(doc.validFrom).toISOString()
              : doc.createdAt
                ? new Date(doc.createdAt).toISOString()
                : null,
            expiryDate: doc.expiryDate
              ? new Date(doc.expiryDate).toISOString()
              : null,
            documentUrl: doc.documentUrl || '',
            createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
          }))}
          isLoading={isLoading}
        />
      </div>

      <div className="space-y-4">
        {missingTypeFromUrl ? (
          <Card
            id="compliance-missing"
            className={cn("border-amber-300", IVY_FOCUS_CLASS)}
            data-testid="card-missing-compliance"
          >
            <CardContent className="p-4 md:p-6 space-y-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div className="min-w-0 space-y-1">
                  <p className="font-semibold">Missing {missingTypeFromUrl}</p>
                  <p className="text-sm text-muted-foreground">
                    {propertyIdFromUrl
                      ? `${getPropertyName(propertyIdFromUrl) || "This property"} has no ${missingTypeFromUrl} on file.`
                      : blockIdFromUrl
                        ? `${getBlockName(blockIdFromUrl) || "This block"} has no ${missingTypeFromUrl} on file.`
                        : `No ${missingTypeFromUrl} is on file for this record.`}
                  </p>
                </div>
              </div>
              <Link
                href={`${newComplianceHref}${newComplianceHref.includes("?") ? "&" : "?"}documentType=${encodeURIComponent(missingTypeFromUrl)}`}
              >
                <Button size="sm" data-testid="button-upload-missing-document">
                  <Upload className="w-4 h-4 mr-2" />
                  Upload {missingTypeFromUrl}
                </Button>
              </Link>
            </CardContent>
          </Card>
        ) : null}
        <h2 className="text-lg md:text-xl font-semibold" data-testid="heading-current">
          Documents ({complianceCounts.total})
        </h2>
        
        {isLoading ? (
          <Card>
            <CardContent className="p-8 text-center text-muted-foreground">
              Loading documents...
            </CardContent>
          </Card>
        ) : filteredAndSortedDocs.length === 0 ? (
          <Card>
            <CardContent className="p-8 text-center">
              <FileText className="w-12 h-12 mx-auto mb-4 text-muted-foreground" />
              <p className="text-muted-foreground">No compliance documents match this view.</p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4">
            {filteredAndSortedDocs.map((doc) => (
              <ComplianceDocumentCard
                key={doc.id}
                doc={doc}
                propertyName={getPropertyName(doc.propertyId)}
                blockName={getBlockName(doc.blockId)}
                allTags={allTags}
                docTags={selectedDoc === doc.id ? docTags : []}
                tagsExpanded={selectedDoc === doc.id}
                onExpandTags={setSelectedDoc}
                onAddTag={(docId, tagId) => addTagMutation.mutate({ docId, tagId })}
                onRemoveTag={(docId, tagId) => removeTagMutation.mutate({ docId, tagId })}
                onEdit={openComplianceEdit}
                highlighted={documentIdFromUrl === doc.id}
              />
            ))}
          </div>
        )}
        <ListPagination
          page={page}
          pageSize={LIST_PAGE_SIZE}
          total={complianceCounts.total}
          isFetching={isFetching}
          onPageChange={setPage}
          noun="documents"
        />
              </div>

                </div>
  );
}

