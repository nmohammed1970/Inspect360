import { PreviewableImage } from "@/components/ImagePreview";
import { useState, useMemo, useEffect, useRef } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useSearch, Link, useLocation } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useLocale } from "@/contexts/LocaleContext";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { IVY_FOCUS_CLASS, scrollToIvyRecord } from "@/lib/ivyRecordFocus";
import { Package, Plus, Edit2, Trash2, Building2, Home, Calendar, Wrench, Search, FileText, MapPin, Tag as TagIcon, ArrowLeft, Filter, X, ExternalLink, Download, QrCode, AlertTriangle } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import type { AssetInventory, Property, Block } from "@shared/schema";
import { formatPropertyLocationLabel, formatBlockLocationLabel } from "@shared/locationLabels";
import { Badge } from "@/components/ui/badge";
import { DeleteConfirmDialog } from "@/components/DeleteConfirmDialog";
import { ClearFiltersButton } from "@/components/ClearFiltersButton";
import { SearchableSelect } from "@/components/SearchableSelect";
import { FiltersSection } from "@/components/FiltersSection";
import { pagePad, cardGrid } from "@/lib/responsive";
import { ListPagination } from "@/components/ListPagination";
import { PageHeader } from "@/components/PageHeader";
import {
  ASSET_CATEGORIES,
  ASSET_CONDITION_LABELS,
  ASSET_CLEANLINESS_LABELS,
  ASSET_RISK_LABELS,
  type AssetRiskLevel,
} from "@shared/assetInventory";
const conditionLabels = ASSET_CONDITION_LABELS;
const cleanlinessLabels = ASSET_CLEANLINESS_LABELS;
const assetCategories = [...ASSET_CATEGORIES];

// Same-origin paths for /objects/* so <img> requests use the SPA host and session cookies.
// (Absolute URLs to another host:port often 404 or miss auth after deploy / localhost changes.)
const BARE_OBJECT_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[^/]*$/i;

const normalizePhotoUrl = (url: string | null | undefined): string | null => {
  if (!url) return null;

  const trimmedUrl = url.trim();
  if (!trimmedUrl) return null;

  if (trimmedUrl.startsWith("http://") || trimmedUrl.startsWith("https://")) {
    try {
      const parsedUrl = new URL(trimmedUrl);
      if (parsedUrl.pathname.startsWith("/objects/")) {
        return `${parsedUrl.pathname}${parsedUrl.search}`;
      }
      return trimmedUrl;
    } catch {
      return trimmedUrl;
    }
  }

  if (trimmedUrl.startsWith("/objects/")) {
    return trimmedUrl;
  }

  if (trimmedUrl.startsWith("/")) {
    return trimmedUrl;
  }

  if (trimmedUrl.startsWith("objects/")) {
    return `/${trimmedUrl}`;
  }

  if (trimmedUrl.includes("/objects/")) {
    const objectPathIndex = trimmedUrl.indexOf("/objects/");
    return trimmedUrl.slice(objectPathIndex);
  }

  if (BARE_OBJECT_ID.test(trimmedUrl.replace(/^\.\/+/, ""))) {
    return `/objects/${trimmedUrl.replace(/^\.\/+/, "")}`;
  }

  return `/${trimmedUrl.replace(/^\/+/, "")}`;
};


/** Filename segment of an object path is clearly an image */
const IMAGE_OBJECT_SEGMENT_EXT_RE = /\.(jpe?g|png|gif|webp|svg|bmp|ico|tiff?|heic|avif)$/i;

/**
 * Show the document card (View/Download) for PDFs and for /objects/... files that are not
 * obvious images — legacy PDFs were often stored without a .pdf suffix.
 */
const isAssetDocumentPreviewUrl = (url: string | null | undefined): boolean => {
  if (!url) return false;
  const candidates = [url, normalizePhotoUrl(url) || url];
  for (const u of candidates) {
    const path = u.split("?")[0].toLowerCase();
    if (path.endsWith(".pdf")) return true;
  }
  for (const u of candidates) {
    const path = u.split("?")[0];
    const m = path.match(/\/objects\/([^/]+)$/i);
    if (!m) continue;
    const segment = m[1];
    if (IMAGE_OBJECT_SEGMENT_EXT_RE.test(segment)) continue;
    return true;
  }
  return false;
};

/** Filename for Save As: browsers often ignore Content-Disposition when <a download> has no value. */
const getAssetDocumentDownloadName = (url: string): string => {
  const resolved = normalizePhotoUrl(url) || url;
  const path = resolved.split("?")[0];
  const segment = path.split("/").filter(Boolean).pop() || "document";
  const safe = segment.replace(/[<>:"/\\|?*]/g, "_");
  const lower = safe.toLowerCase();
  if (lower.endsWith(".pdf")) return safe;
  if (/\.[a-z0-9]{2,5}$/i.test(safe)) return safe;
  return `${safe}.pdf`;
};

export default function AssetInventory() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const locale = useLocale();
  const searchParams = useSearch();
  const urlParams = new URLSearchParams(searchParams);
  const blockIdFromUrl = urlParams.get("blockId");
  const propertyIdFromUrl = urlParams.get("propertyId");
  const assetIdFromUrl = urlParams.get("assetId");
  const assetFocusAppliedRef = useRef<string | null>(null);
  
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [filterCategory, setFilterCategory] = useState<string>("all");
  const [filterCondition, setFilterCondition] = useState<string>("all");
  /** Scope: single property or block (all assets assigned there) */
  const [filterPropertyBlock, setFilterPropertyBlock] = useState<string>("all");
  /** Internal "Specific location" text saved on assets (not addresses) */
  const [filterSpecificLocation, setFilterSpecificLocation] = useState<string>("all");
  const [assetToDelete, setAssetToDelete] = useState<AssetInventory | null>(null);


  const pageSize = 24;

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, filterCategory, filterCondition, filterPropertyBlock, filterSpecificLocation]);

  // One page of assets. Search and filters are applied on the server.
  const { data: assetPage, isLoading, isFetching } = useQuery<{
    items: AssetInventory[];
    total: number;
    page: number;
    pageSize: number;
    locations: string[];
  }>({
    queryKey: [
      "/api/asset-inventory",
      "page",
      page,
      debouncedSearch,
      filterCategory,
      filterCondition,
      filterPropertyBlock,
      filterSpecificLocation,
      assetIdFromUrl,
    ],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
      });
      if (debouncedSearch) params.set("search", debouncedSearch);
      if (filterCategory !== "all") params.set("category", filterCategory);
      if (filterCondition !== "all") params.set("condition", filterCondition);
      if (filterPropertyBlock !== "all") params.set("scopeId", filterPropertyBlock);
      if (filterSpecificLocation !== "all") params.set("location", filterSpecificLocation);
      if (assetIdFromUrl && assetFocusAppliedRef.current !== assetIdFromUrl) {
        params.set("focusId", assetIdFromUrl);
      }
      const response = await fetch(`/api/asset-inventory?${params.toString()}`, {
        credentials: "include",
      });
      if (!response.ok) {
        throw new Error("Failed to load assets");
      }
      return response.json();
    },
    placeholderData: (previous) => previous,
  });


  // Fetch properties
  const { data: properties } = useQuery<Property[]>({
    queryKey: ["/api/properties"],
  });

  // Fetch blocks
  const { data: blocks } = useQuery<Block[]>({
    queryKey: ["/api/blocks", "summary"],
    queryFn: async () => {
      const res = await fetch("/api/blocks?summary=1", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load blocks");
      return res.json();
    },
  });

  // Auto-filter by block or property if in URL
  useEffect(() => {
    if (blockIdFromUrl) {
      setFilterPropertyBlock(blockIdFromUrl);
    } else if (propertyIdFromUrl) {
      setFilterPropertyBlock(propertyIdFromUrl);
    }
  }, [blockIdFromUrl, propertyIdFromUrl]);

  useEffect(() => {
    if (!assetIdFromUrl) return;
    setSearchTerm("");
    setFilterCategory("all");
    setFilterCondition("all");
    setFilterSpecificLocation("all");
    assetFocusAppliedRef.current = null;
  }, [assetIdFromUrl]);

  useEffect(() => {
    if (assetPage?.page && assetIdFromUrl && assetPage.page !== page) {
      setPage(assetPage.page);
    }
  }, [assetPage?.page, assetIdFromUrl, page]);

  const qrFromUrl = urlParams.get("qr");
  useEffect(() => {
    if (!qrFromUrl) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/block-management/assets/by-qr/${encodeURIComponent(qrFromUrl)}`, {
          credentials: "include",
        });
        if (!res.ok) throw new Error("QR not found");
        const asset = await res.json();
        if (!cancelled && asset?.id) {
          setLocation(`/asset-inventory/${asset.id}/edit`);
        }
      } catch {
        if (!cancelled) {
          toast({
            title: "QR not recognised",
            description: "Token may have been rotated or revoked.",
            variant: "destructive",
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [qrFromUrl, setLocation, toast]);

  const { data: summary } = useQuery<{
    registered: number;
    ppmDue: number;
    highRisk: number;
    qrTagged: number;
  }>({
    queryKey: ["/api/asset-inventory/summary", filterPropertyBlock],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filterPropertyBlock !== "all") params.set("scopeId", filterPropertyBlock);
      const res = await fetch(`/api/asset-inventory/summary?${params.toString()}`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to load summary");
      return res.json();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/asset-inventory/${id}`);
      // DELETE endpoints typically return 204 No Content with empty body
      // Only parse JSON if there's content
      if (res.status === 204 || res.headers.get("content-length") === "0") {
        return null;
      }
      const text = await res.text();
      return text ? JSON.parse(text) : null;
    },
    onSuccess: () => {
      // Invalidate global asset inventory
      queryClient.invalidateQueries({ queryKey: ["/api/asset-inventory"] });
      
      // Invalidate all property and block inventory queries
      queryClient.invalidateQueries({ queryKey: ["/api/properties"], predicate: (query) => 
        query.queryKey[2] === "inventory"
      });
      queryClient.invalidateQueries({ queryKey: ["/api/blocks"], predicate: (query) => 
        query.queryKey[2] === "inventory"
      });
      
      toast({
        title: "Success",
        description: "Asset deleted successfully",
      });
      setAssetToDelete(null);
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Error",
        description: error.message || "Failed to delete asset",
      });
    },
  });

  const renderDocumentCard = (url: string, compact: boolean = true) => {
    const resolvedUrl = normalizePhotoUrl(url) || url;
    const downloadName = getAssetDocumentDownloadName(url);
    return (
      <div className={`flex w-full flex-col items-center justify-center rounded border bg-muted/40 px-2 text-center ${compact ? "h-24" : "h-full"}`}>
        <FileText className={`mb-1 text-primary ${compact ? "h-8 w-8" : "h-10 w-10"}`} />
        <span className={`font-medium ${compact ? "text-xs" : "text-sm"}`}>Document</span>
        <div className={`mt-1 flex items-center gap-2 ${compact ? "text-xs" : "text-sm"}`}>
          <a href={resolvedUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
            <ExternalLink className="h-3.5 w-3.5" />
            View
          </a>
          <a
            href={resolvedUrl}
            download={downloadName}
            className="inline-flex items-center gap-1 text-primary hover:underline"
          >
            <Download className="h-3.5 w-3.5" />
            Download
          </a>
        </div>
      </div>
    );
  };

  const pageAssets = assetPage?.items ?? [];
  const assetTotal = assetPage?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(assetTotal / pageSize));

  useEffect(() => {
    if (!assetIdFromUrl || !pageAssets.length) return;
    if (!pageAssets.some((asset) => asset.id === assetIdFromUrl)) return;
    assetFocusAppliedRef.current = assetIdFromUrl;
    const timer = window.setTimeout(() => scrollToIvyRecord(`asset-${assetIdFromUrl}`), 80);
    return () => window.clearTimeout(timer);
  }, [assetIdFromUrl, pageAssets]);

  const currentBlock = useMemo(
    () => (blockIdFromUrl ? blocks?.find((b) => b.id === blockIdFromUrl) : undefined),
    [blockIdFromUrl, blocks],
  );
  const currentProperty = useMemo(
    () => (propertyIdFromUrl ? properties?.find((p) => p.id === propertyIdFromUrl) : undefined),
    [propertyIdFromUrl, properties],
  );

  // Property / block scope options (for filtering assets to one building or unit)
  const propertyBlockOptions = useMemo(() => {
    const locs: Array<{ id: string; name: string; type: "property" | "block" }> = [];
    properties?.forEach((p) =>
      locs.push({ id: p.id, name: formatPropertyLocationLabel(p), type: "property" }),
    );
    blocks?.forEach((b) => locs.push({ id: b.id, name: formatBlockLocationLabel(b), type: "block" }));
    return locs.sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }),
    );
  }, [properties, blocks]);

  const propertyBlockSelectOptions = useMemo(
    () =>
      propertyBlockOptions.map((loc) => ({
        value: loc.id,
        label: loc.name,
        description: loc.type === "property" ? "Property" : "Block",
        keywords: loc.type,
      })),
    [propertyBlockOptions],
  );

  // Distinct "Specific location" values from assets (room/area text — not property addresses)
  const specificLocationOptions = assetPage?.locations ?? [];

  useEffect(() => {
    if (!assetPage) return;
    if (page > pageCount) setPage(pageCount);
  }, [assetPage, page, pageCount]);

  if (isLoading) {
    return <div className={cn("container mx-auto min-w-0", pagePad)}>Loading...</div>;
  }

  return (
    <div className={cn("container mx-auto min-w-0 space-y-4 md:space-y-6", pagePad)}>
      <PageHeader
        icon={Package}
        leading={
          currentBlock ? (
            <Link href={`/blocks/${currentBlock.id}`}>
              <Button variant="ghost" size="sm" data-testid="button-back-to-block">
                <ArrowLeft className="mr-2 h-4 w-4" />
                Back to {currentBlock.name}
              </Button>
            </Link>
          ) : currentProperty ? (
            <Link href={`/properties/${currentProperty.id}`}>
              <Button variant="ghost" size="sm" data-testid="button-back-to-property">
                <ArrowLeft className="mr-2 h-4 w-4" />
                Back to {currentProperty.name}
              </Button>
            </Link>
          ) : undefined
        }
        title={
          currentBlock
            ? `${currentBlock.name} - Asset Inventory`
            : currentProperty
              ? `${currentProperty.name} - Asset Inventory`
              : "Asset Inventory"
        }
        description={
          currentBlock
            ? `Assets and equipment in ${currentBlock.name}`
            : currentProperty
              ? `Assets and equipment in ${currentProperty.name}`
              : "Manage physical assets and equipment across your properties"
        }
        actions={
          <Link href={`/asset-inventory/new${propertyIdFromUrl ? `?propertyId=${propertyIdFromUrl}` : blockIdFromUrl ? `?blockId=${blockIdFromUrl}` : ""}`}>
            <Button data-testid="button-add-asset">
                <Plus className="w-4 h-4 mr-2" />
                Add Asset
              </Button>
          </Link>
        }
      />

      {summary ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            { label: "Registered", value: summary.registered },
            { label: "PPM due (30d)", value: summary.ppmDue },
            { label: "High risk", value: summary.highRisk },
            { label: "QR tagged", value: summary.qrTagged },
          ].map((kpi) => (
            <Card key={kpi.label} className="surface-glass-panel surface-glass-hover shadow-card">
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">{kpi.label}</p>
                <p className="text-2xl font-semibold tabular-nums">{kpi.value}</p>
              </CardContent>
            </Card>
          ))}
                  </div>
      ) : null}

      <FiltersSection headingId="asset-inventory-filters-heading">
      <div className="hidden md:flex flex-col lg:flex-row gap-3 items-stretch lg:items-center flex-wrap">
        <div className="relative w-full lg:flex-1 lg:min-w-0">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search by asset, description, location, property name, or block name..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-9 h-8"
            data-testid="input-search-assets"
          />
        </div>

        <Select value={filterCategory} onValueChange={setFilterCategory}>
          <SelectTrigger className="w-full sm:w-auto sm:min-w-0 sm:max-w-[12rem] h-8" data-testid="select-filter-category">
            <SelectValue placeholder="All Categories" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Categories</SelectItem>
            {assetCategories.map((cat) => (
              <SelectItem key={cat} value={cat}>{cat}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={filterCondition} onValueChange={setFilterCondition}>
          <SelectTrigger className="w-full sm:w-auto sm:min-w-0 sm:max-w-[12rem] h-8" data-testid="select-filter-condition">
            <SelectValue placeholder="All Conditions" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Conditions</SelectItem>
            {Object.entries(conditionLabels).map(([value, label]) => (
              <SelectItem key={value} value={value}>{label}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <SearchableSelect
          options={propertyBlockSelectOptions}
          value={filterPropertyBlock === "all" ? "" : filterPropertyBlock}
          allowNone
          noneLabel="All properties & blocks"
          placeholder="All properties & blocks"
          searchPlaceholder="Search properties & blocks..."
          emptyText="No locations found."
          size="sm"
          className="w-full sm:w-auto sm:min-w-0 sm:max-w-[16rem]"
          onValueChange={(value) => setFilterPropertyBlock(value || "all")}
          data-testid="select-filter-property-block"
        />

        <Select value={filterSpecificLocation} onValueChange={setFilterSpecificLocation}>
          <SelectTrigger className="w-full sm:w-auto sm:min-w-0 sm:max-w-[12rem] h-8" data-testid="select-filter-specific-location">
            <SelectValue placeholder="All specific locations" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All specific locations</SelectItem>
            {specificLocationOptions.map((locText) => (
              <SelectItem key={locText} value={locText}>
                <MapPin className="w-3 h-3 inline mr-1" />
                {locText}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {(filterCategory !== "all" || filterCondition !== "all" || filterPropertyBlock !== "all" || filterSpecificLocation !== "all") && (
          <ClearFiltersButton
            onClick={() => {
              setFilterCategory("all");
              setFilterCondition("all");
              setFilterPropertyBlock("all");
              setFilterSpecificLocation("all");
            }}
          />
        )}
      </div>

      <div className="flex md:hidden gap-2 items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            placeholder="Search assets, property, or block..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-9 h-8"
            data-testid="input-search-assets-mobile"
          />
        </div>
        <Sheet>
          <SheetTrigger asChild>
            <Button variant="outline" size="sm" className="shrink-0 relative h-8">
              <Filter className="w-4 h-4 mr-2" />
              Filters
              {(filterCategory !== "all" || filterCondition !== "all" || filterPropertyBlock !== "all" || filterSpecificLocation !== "all") && (
                <span className="absolute -top-1 -right-1 w-2 h-2 bg-primary rounded-full" />
              )}
            </Button>
          </SheetTrigger>
          <SheetContent side="bottom" className="h-[85vh] overflow-y-auto">
            <SheetHeader>
              <SheetTitle>Filters</SheetTitle>
              <SheetDescription>
                Filter by category, condition, property/block, or specific on-site location
              </SheetDescription>
            </SheetHeader>
            <div className="space-y-4 mt-6">
              <div className="space-y-2">
                <label className="text-sm font-medium">Category</label>
                <Select value={filterCategory} onValueChange={setFilterCategory}>
                  <SelectTrigger>
                    <SelectValue placeholder="All Categories" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Categories</SelectItem>
                    {assetCategories.map((cat) => (
                      <SelectItem key={cat} value={cat}>{cat}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Condition</label>
                <Select value={filterCondition} onValueChange={setFilterCondition}>
                  <SelectTrigger>
                    <SelectValue placeholder="All Conditions" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Conditions</SelectItem>
                    {Object.entries(conditionLabels).map(([value, label]) => (
                      <SelectItem key={value} value={value}>{label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Property or block</label>
                <SearchableSelect
                  options={propertyBlockSelectOptions}
                  value={filterPropertyBlock === "all" ? "" : filterPropertyBlock}
                  allowNone
                  noneLabel="All properties & blocks"
                  placeholder="All properties & blocks"
                  searchPlaceholder="Search properties & blocks..."
                  emptyText="No locations found."
                  onValueChange={(value) => setFilterPropertyBlock(value || "all")}
                />
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Specific location</label>
                <p className="text-xs text-muted-foreground">Room or area text saved on each asset (not the property address)</p>
                <Select value={filterSpecificLocation} onValueChange={setFilterSpecificLocation}>
                  <SelectTrigger>
                    <SelectValue placeholder="All specific locations" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All specific locations</SelectItem>
                    {specificLocationOptions.map((locText) => (
                      <SelectItem key={locText} value={locText}>
                        <MapPin className="w-3 h-3 inline mr-1" />
                        {locText}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {(filterCategory !== "all" || filterCondition !== "all" || filterPropertyBlock !== "all" || filterSpecificLocation !== "all") && (
                <ClearFiltersButton
                  className="w-full"
                  onClick={() => {
                    setFilterCategory("all");
                    setFilterCondition("all");
                    setFilterPropertyBlock("all");
                    setFilterSpecificLocation("all");
                  }}
                />
              )}
            </div>
          </SheetContent>
        </Sheet>
      </div>
      </FiltersSection>

      {/* Assets Grid */}
      {!isLoading && pageAssets.length === 0 ? (
        <Card>
          <CardContent className="p-12 text-center">
            <Package className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
            <h3 className="text-lg font-semibold mb-2">
              {searchTerm || filterCategory !== "all" || filterCondition !== "all" || filterPropertyBlock !== "all" || filterSpecificLocation !== "all" ? "No Assets Found" : "No Assets Yet"}
            </h3>
            <p className="text-muted-foreground mb-4">
              {searchTerm || filterCategory !== "all" || filterCondition !== "all" || filterPropertyBlock !== "all" || filterSpecificLocation !== "all"
                ? "Try adjusting your search or filters"
                : "Get started by adding your first asset"}
            </p>
            {!searchTerm && filterCategory === "all" && filterCondition === "all" && filterPropertyBlock === "all" && filterSpecificLocation === "all" && (
              <Link href={`/asset-inventory/new${propertyIdFromUrl ? `?propertyId=${propertyIdFromUrl}` : blockIdFromUrl ? `?blockId=${blockIdFromUrl}` : ""}`}>
                <Button data-testid="button-add-first-asset">
                <Plus className="w-4 h-4 mr-2" />
                Add Your First Asset
              </Button>
              </Link>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {pageAssets.map((asset) => (
            <Card
              key={asset.id}
              id={`asset-${asset.id}`}
              className={cn(
                "surface-glass-panel shadow-card",
                assetIdFromUrl === asset.id && IVY_FOCUS_CLASS,
              )}
              data-testid={`card-asset-${asset.id}`}
            >
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <CardTitle className="text-lg truncate">{asset.name}</CardTitle>
                    {asset.assetRef ? (
                      <p className="mt-0.5 font-mono text-xs text-muted-foreground">{asset.assetRef}</p>
                    ) : null}
                    <div className="flex gap-2 mt-2 flex-wrap">
                      {asset.category && (
                        <Badge variant="outline" className="text-xs">
                          <TagIcon className="w-3 h-3 mr-1" />
                          {asset.category}
                        </Badge>
                      )}
                      <Badge variant={
                        asset.condition === "excellent" ? "default" :
                        asset.condition === "good" ? "secondary" :
                        asset.condition === "fair" ? "outline" :
                        "destructive"
                      } className="text-xs">
                        {conditionLabels[asset.condition]}
                      </Badge>
                      {asset.riskLevel && asset.riskLevel in ASSET_RISK_LABELS ? (
                        <Badge
                          variant={
                            asset.riskLevel === "critical" || asset.riskLevel === "high"
                              ? "destructive"
                              : "secondary"
                          }
                          className="text-xs"
                        >
                          <AlertTriangle className="mr-1 h-3 w-3" />
                          {ASSET_RISK_LABELS[asset.riskLevel as AssetRiskLevel]}
                        </Badge>
                      ) : null}
                      {asset.qrToken ? (
                        <Badge variant="outline" className="text-xs">
                          <QrCode className="mr-1 h-3 w-3" />
                          QR
                        </Badge>
                      ) : null}
                      {(asset.assetStatus as string) === "retired" ? (
                        <Badge variant="outline" className="text-xs">
                          Retired
                        </Badge>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      asChild
                      data-testid={`button-edit-${asset.id}`}
                    >
                      <Link href={`/asset-inventory/${asset.id}/edit`}>
                      <Edit2 className="w-4 h-4" />
                      </Link>
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => setAssetToDelete(asset)}
                      data-testid={`button-delete-${asset.id}`}
                    >
                      <Trash2 className="w-4 h-4 text-destructive" />
                    </Button>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="space-y-3">
                {asset.photos && asset.photos.length > 0 && (() => {
                  const firstPhoto = normalizePhotoUrl(asset.photos[0]);
                  return firstPhoto ? (
                    <div className="relative h-32 rounded overflow-hidden">
                      {isAssetDocumentPreviewUrl(asset.photos[0]) ? (
                        renderDocumentCard(firstPhoto, false)
                      ) : (
                        <PreviewableImage
                          src={firstPhoto}
                          alt={asset.name}
                          title={asset.name}
                          showHint={false}
                          gallery={asset.photos
                            .filter((item) => !isAssetDocumentPreviewUrl(item))
                            .map((item) => ({
                              src: normalizePhotoUrl(item) || item,
                              alt: asset.name,
                              title: asset.name,
                            }))}
                          className="w-full h-full object-cover"
                        />
                      )}
                      {asset.photos.length > 1 && (
                        <Badge className="absolute top-2 right-2 text-xs">
                          +{asset.photos.length - 1} more
                        </Badge>
                      )}
                    </div>
                  ) : null;
                })()}

                <div className="space-y-2 text-sm">
                  {(asset.propertyId || asset.blockId) && (
                    <div className="flex items-center gap-2 text-muted-foreground">
                      {asset.propertyId ? (
                        <Home className="w-4 h-4 shrink-0" />
                      ) : (
                        <Building2 className="w-4 h-4 shrink-0" />
                      )}
                      <span className="truncate">
                        {asset.propertyId
                          ? (() => {
                              const p = properties?.find((x) => x.id === asset.propertyId);
                              return p
                                ? formatPropertyLocationLabel(p)
                                : "Property";
                            })()
                          : (() => {
                              const b = blocks?.find((x) => x.id === asset.blockId);
                              return b ? formatBlockLocationLabel(b) : "Block";
                            })()}
                      </span>
                    </div>
                  )}

                  {asset.location && (
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <MapPin className="w-4 h-4 shrink-0" />
                      <span className="truncate">{asset.location}</span>
                    </div>
                  )}

                  {asset.purchasePrice && (
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <span className="w-4 h-4 shrink-0 flex items-center justify-center font-semibold">£</span>
                      <span>Purchase: {locale.formatCurrency(parseFloat(asset.purchasePrice.toString()), false)}</span>
                    </div>
                  )}

                  {asset.datePurchased && (
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Calendar className="w-4 h-4 shrink-0" />
                      <span>Purchased: {locale.formatDate(new Date(asset.datePurchased), "PPP")}</span>
                    </div>
                  )}

                  {asset.lastMaintenanceDate && (
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Wrench className="w-4 h-4 shrink-0" />
                      <span>Last Maintained: {locale.formatDate(new Date(asset.lastMaintenanceDate), "PPP")}</span>
                    </div>
                  )}

                  {asset.description && (
                    <div className="flex items-start gap-2 text-muted-foreground">
                      <FileText className="w-4 h-4 shrink-0 mt-0.5" />
                      <span className="line-clamp-2">{asset.description}</span>
                    </div>
                  )}

                  {asset.cleanliness && asset.cleanliness in cleanlinessLabels && (
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">Cleanliness:</span>
                      <Badge variant="secondary" className="text-xs">
                        {cleanlinessLabels[asset.cleanliness as keyof typeof cleanlinessLabels]}
                      </Badge>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <ListPagination
        page={page}
        pageSize={pageSize}
        total={assetTotal}
        isFetching={isFetching}
        onPageChange={setPage}
        noun="assets"
      />

      <DeleteConfirmDialog
        open={!!assetToDelete}
        onOpenChange={(open) => {
          if (!open) setAssetToDelete(null);
        }}
        title="Delete asset?"
        description="This cannot be undone. You are about to delete"
        itemName={assetToDelete?.name}
        isPending={deleteMutation.isPending}
        onConfirm={() => {
          if (assetToDelete) deleteMutation.mutate(assetToDelete.id);
        }}
      />
    </div>
  );
}
