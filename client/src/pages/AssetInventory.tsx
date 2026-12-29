import { HeaderArt } from "@/components/HeaderArt";
import { useState, useMemo, useEffect, useRef, type ReactNode } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useSearch, Link, useLocation } from "wouter";
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  BadgeCheck,
  Building2,
  CircleAlert,
  FileText,
  FilterX,
  HeartPulse,
  Home,
  Image as ImageIcon,
  List,
  MapPin,
  Minus,
  Package,
  Pencil,
  Plus,
  QrCode,
  Search,
  SlidersHorizontal,
  Sparkles,
  Tag as TagIcon,
  ThumbsUp,
  Trash2,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { AssetInventory, Property, Block } from "@shared/schema";
import {
  ASSET_CATEGORIES,
  ASSET_CLEANLINESS_LABELS,
  ASSET_CONDITIONS,
  ASSET_CONDITION_LABELS,
  ASSET_RISK_LABELS,
  type AssetCleanliness,
  type AssetCondition,
  type AssetRiskLevel,
} from "@shared/assetInventory";
import { EmptyState, FilterSelect, PLAIN_LOOK, Tag, Tiles, plural, type Look, type Tile } from "@/components/portal/PortalPage";
import { DeleteConfirmDialog } from "@/components/DeleteConfirmDialog";
import { PreviewableImage } from "@/components/ImagePreview";
import { ListPagination } from "@/components/ListPagination";
import { useLocale } from "@/contexts/LocaleContext";
import { useToast } from "@/hooks/use-toast";
import { IVY_FOCUS_CLASS, scrollToIvyRecord } from "@/lib/ivyRecordFocus";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";

const CONDITION: Record<AssetCondition, Look & { note: string }> = {
  excellent: { bg: "#E6F6EC", fg: "#1F6B3A", ac: "#3FA968", icon: BadgeCheck, note: "Top condition" },
  good: { bg: "#CFF4F1", fg: "#027A74", ac: "#2FCBC3", icon: ThumbsUp, note: "Light wear" },
  fair: { bg: "#FFEBC7", fg: "#8F5200", ac: "#F5B13D", icon: CircleAlert, note: "Visible wear" },
  poor: { bg: "#FCDDDF", fg: "#B91C22", ac: "#EC6A6F", icon: AlertTriangle, note: "Needs repair" },
  needs_replacement: { bg: "#FCDDDF", fg: "#B91C22", ac: "#EC6A6F", icon: Wrench, note: "Replace soon" },
};
const NEUTRAL = { bg: "#EEF2F6", fg: "#2E4566", ac: "#A9B8C9" };
const CLEANLINESS: Record<AssetCleanliness, Look> = {
  very_clean: { bg: "#DCE5F0", fg: "#013765", ac: "#5F82B3", icon: Sparkles },
  clean: { ...NEUTRAL, icon: Sparkles },
  acceptable: { ...NEUTRAL, icon: Sparkles },
  needs_cleaning: { ...CONDITION.fair, icon: CircleAlert },
  not_applicable: { bg: "#F4F7FA", fg: "#4B5D75", ac: "#CBD5E0", icon: Minus },
};
function Fact({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={wide ? "is-wide" : undefined}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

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


  const [filtersOpen, setFiltersOpen] = useState(false);
  const pageSize = 24;

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, filterCategory, filterCondition, filterPropertyBlock, filterSpecificLocation]);

  // One page of assets. Search and filters are applied on the server.
  const { data: assetPage, isLoading, isError, isFetching, refetch } = useQuery<{
    items: AssetInventory[];
    total: number;
    page: number;
    pageSize: number;
    locations: string[];
    conditionCounts?: Record<string, number>;
    placeCounts?: Record<string, number>;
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

  const pageAssets = useMemo(() => assetPage?.items ?? [], [assetPage]);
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

  const places = useMemo(() => {
    const byName = (a: { name: string }, b: { name: string }) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });
    const tidy = (list: Array<Property | Block> | undefined) =>
      (list ?? []).map(({ id, name, address }) => ({ id, name: name?.trim() || address?.trim() || "Unnamed", address: address?.trim() ?? "" })).sort(byName);
    return { properties: tidy(properties), blocks: tidy(blocks) };
  }, [properties, blocks]);

  // The server keeps each property's or block's assets together.
  const groups = useMemo(() => {
    const found = new Map([...places.properties, ...places.blocks].map((place) => [place.id, place]));
    const list: Array<{ id: string; name: string; address: string; icon: LucideIcon; assets: AssetInventory[] }> = [];
    for (const asset of pageAssets) {
      const id = asset.propertyId ?? asset.blockId ?? "";
      let group = list.find((g) => g.id === id);
      if (!group) {
        const place = found.get(id);
        group = {
          id,
          name: place?.name ?? (asset.propertyId ? "Property" : asset.blockId ? "Block" : "No property or block"),
          address: place?.address ?? "",
          icon: asset.propertyId ? Home : asset.blockId ? Building2 : Package,
          assets: [],
        };
        list.push(group);
      }
      group.assets.push(asset);
    }
    return list;
  }, [pageAssets, places]);

  const conditionCounts = assetPage?.conditionCounts ?? {};
  const allConditions = Object.values(conditionCounts).reduce((sum, n) => sum + n, 0);
  const placeCount = Object.keys(assetPage?.placeCounts ?? {}).filter(Boolean).length;
  const tiles: Tile[] = [
    { value: "all", label: "All", note: plural(placeCount, "property", "properties"), count: allConditions, look: { bg: "#E3E8EF", fg: "#3E5372", ac: "", icon: List } },
    ...ASSET_CONDITIONS
      // Not in most inventories, so it only takes up space when it is used.
      .filter((c) => c !== "needs_replacement" || conditionCounts[c] || filterCondition === c)
      .map((c) => ({ value: c, label: ASSET_CONDITION_LABELS[c], note: CONDITION[c].note, count: conditionCounts[c] ?? 0, look: CONDITION[c] })),
  ];

  const activeFilters =
    [filterCategory, filterCondition, filterPropertyBlock, filterSpecificLocation].filter((f) => f !== "all").length + (searchTerm.trim() ? 1 : 0);
  const clearFilters = () => {
    setSearchTerm("");
    setFilterCategory("all");
    setFilterCondition("all");
    setFilterPropertyBlock("all");
    setFilterSpecificLocation("all");
  };
  const place = currentBlock ?? currentProperty;
  const addUrl = `/asset-inventory/new${propertyIdFromUrl ? `?propertyId=${propertyIdFromUrl}` : blockIdFromUrl ? `?blockId=${blockIdFromUrl}` : ""}`;

  useEffect(() => {
    if (!assetPage) return;
    if (page > pageCount) setPage(pageCount);
  }, [assetPage, page, pageCount]);

  return (
    <div className="pp">
      <div className="pp-content">
        {place ? (
          <Link
            href={currentBlock ? `/blocks/${place.id}` : `/properties/${place.id}`}
            className="pp-btn pp-back"
            data-testid={currentBlock ? "button-back-to-block" : "button-back-to-property"}
          >
            <ArrowLeft aria-hidden /> Back to {place.name}
          </Link>
        ) : null}
        <header className="pp-head">
          <div className="cs-head">
            <span className="cs-head-icon"><Package aria-hidden /></span>
            <div className="min-w-0">
              <h1 className="pp-title">{place ? `${place.name} - Internal Inventory` : "Internal Inventory"}</h1>
              <p className="pp-sub">
                {place ? `Assets and equipment in ${place.name}` : "Manage physical assets and equipment across your properties"}
              </p>
            </div>
          </div>
          <HeaderArt />
          <Link href={addUrl} className="pp-btn is-primary" data-testid="button-add-asset">
            <Plus aria-hidden /> Add asset
          </Link>
        </header>

        <div id="pp-filters" className={cn("pp-filters", filtersOpen && "is-open")} role="group" aria-label="Filters">
          <label className={cn("pp-search", searchTerm.trim() && "is-set")}>
            <Search aria-hidden />
            <input
              type="search"
              placeholder="Search assets or locations"
              aria-label="Search by asset, description or location"
              autoComplete="off"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              data-testid="input-search-assets"
            />
          </label>
          <button type="button" className="pp-btn pp-filter-toggle" aria-expanded={filtersOpen} aria-controls="pp-filters" onClick={() => setFiltersOpen((open) => !open)}>
            <SlidersHorizontal aria-hidden /> Filters
            {activeFilters ? <span className="pp-filter-count">{activeFilters}</span> : null}
          </button>
          <FilterSelect label="Category" icon={TagIcon} value={filterCategory} allLabel="All categories" onChange={setFilterCategory} testId="select-filter-category">
            {ASSET_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </FilterSelect>
          <FilterSelect label="Condition" icon={HeartPulse} value={filterCondition} allLabel="All conditions" onChange={setFilterCondition} testId="select-filter-condition">
            {ASSET_CONDITIONS.map((c) => <option key={c} value={c}>{ASSET_CONDITION_LABELS[c]}</option>)}
          </FilterSelect>
          <FilterSelect label="Property or block" icon={Building2} value={filterPropertyBlock} allLabel="All properties & blocks" onChange={setFilterPropertyBlock} testId="select-filter-property-block">
            {places.properties.length ? (
              <optgroup label="Properties">{places.properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
            ) : null}
            {places.blocks.length ? (
              <optgroup label="Blocks">{places.blocks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</optgroup>
            ) : null}
          </FilterSelect>
          <FilterSelect label="Specific location" icon={MapPin} value={filterSpecificLocation} allLabel="All specific locations" onChange={setFilterSpecificLocation} testId="select-filter-specific-location">
            {(assetPage?.locations ?? []).map((l) => <option key={l}>{l}</option>)}
          </FilterSelect>
          {activeFilters ? (
            <button type="button" className="pp-clear" onClick={clearFilters} data-testid="button-clear-filters">Clear filters</button>
          ) : null}
        </div>

        <section className="pp-band" aria-labelledby="pp-band-title" aria-busy={isFetching}>
          <div className="pp-band-head">
            <div className="pp-band-icon"><Package aria-hidden /></div>
            <div>
              <h2 id="pp-band-title" className="pp-band-title">Assets</h2>
              <p className="pp-band-sub">Furniture, appliances and equipment, and the condition each one is in</p>
            </div>
          </div>

          <Tiles label="Show assets by condition" tiles={tiles} value={filterCondition} onChange={setFilterCondition} testId="tile-condition" />

          {isLoading ? (
            <div className="pp-group" role="status" aria-label="Loading assets">
              <div className="inv-grid">{[0, 1, 2, 3].map((i) => <div key={i} className="pp-skeleton" />)}</div>
            </div>
          ) : isError && !assetPage ? (
            <EmptyState alert icon={AlertTriangle} title="We couldn't load your assets" text="Check your connection and try again.">
              <button type="button" className="pp-btn is-teal" onClick={() => void refetch()}>Try again</button>
            </EmptyState>
          ) : pageAssets.length === 0 ? (
            <EmptyState
              icon={activeFilters ? FilterX : Package}
              title={activeFilters ? "No assets match these filters" : "No assets yet"}
              text={activeFilters ? "Clear a filter to see more assets." : "Assets you add will appear here."}
            >
              {activeFilters ? (
                <button type="button" className="pp-btn is-teal" onClick={clearFilters}><FilterX aria-hidden /> Clear filters</button>
              ) : (
                <Link href={addUrl} className="pp-btn is-teal" data-testid="button-add-first-asset"><Plus aria-hidden /> Add your first asset</Link>
              )}
            </EmptyState>
          ) : (
            groups.map((group) => (
              <section key={group.id} className="pp-group" aria-label={group.name}>
                <div className="pp-group-head">
                  <div className="pp-group-icon"><group.icon aria-hidden /></div>
                  <div>
                    <h3 className="pp-group-name">{group.name}</h3>
                    {group.address && group.address !== group.name ? <p className="pp-group-address" title={group.address}>{group.address}</p> : null}
                  </div>
                  <span className="pp-pill">{plural(assetPage?.placeCounts?.[group.id] ?? group.assets.length, "asset")}</span>
                </div>
                <div className="inv-grid">
                  {group.assets.map((asset) => (
                    <AssetCard key={asset.id} asset={asset} focused={assetIdFromUrl === asset.id} onDelete={() => setAssetToDelete(asset)} />
                  ))}
                </div>
              </section>
            ))
          )}

          <div className="pp-foot">
            <ListPagination page={page} pageSize={pageSize} total={assetTotal} isFetching={isFetching} onPageChange={setPage} noun="assets" />
          </div>
        </section>
      </div>

      <DeleteConfirmDialog
        open={!!assetToDelete}
        onOpenChange={(open) => {
          if (!open) setAssetToDelete(null);
        }}
        title="Delete this asset?"
        description="This can't be undone. You are about to delete"
        itemName={assetToDelete?.name}
        isPending={deleteMutation.isPending}
        onConfirm={() => {
          if (assetToDelete) deleteMutation.mutate(assetToDelete.id);
        }}
      />
    </div>
  );
}

function AssetCard({ asset, focused, onDelete }: { asset: AssetInventory; focused: boolean; onDelete: () => void }) {
  const locale = useLocale();
  const date = (value: Date | string) => locale.formatDate(new Date(value), "d MMM yyyy");
  const risk = asset.riskLevel && asset.riskLevel in ASSET_RISK_LABELS ? (asset.riskLevel as AssetRiskLevel) : null;
  const clean = asset.cleanliness && asset.cleanliness in CLEANLINESS ? (asset.cleanliness as AssetCleanliness) : null;
  return (
    <article id={`asset-${asset.id}`} className={cn("inv-asset", focused && IVY_FOCUS_CLASS)} data-testid={`card-asset-${asset.id}`}>
      <AssetPhoto asset={asset} />
      <div className="inv-body">
        <div className="inv-asset-head">
          <div>
            <h4 className="inv-asset-name">{asset.name}</h4>
            {asset.assetRef ? <p className="inv-asset-ref">{asset.assetRef}</p> : null}
          </div>
          <Link href={`/asset-inventory/${asset.id}/edit`} className="pp-btn is-icon" aria-label={`Edit ${asset.name}`} title="Edit asset" data-testid={`button-edit-${asset.id}`}>
            <Pencil aria-hidden />
          </Link>
          <button type="button" className="pp-btn is-icon is-delete" aria-label={`Delete ${asset.name}`} title="Delete asset" onClick={onDelete} data-testid={`button-delete-${asset.id}`}>
            <Trash2 aria-hidden />
          </button>
        </div>
        <div className="pp-tags">
          <Tag look={CONDITION[asset.condition]}>{ASSET_CONDITION_LABELS[asset.condition]}</Tag>
          {asset.category ? <Tag look={{ ...PLAIN_LOOK, icon: TagIcon }}>{asset.category}</Tag> : null}
          {risk ? <Tag look={{ ...(risk === "high" || risk === "critical" ? CONDITION.poor : PLAIN_LOOK), icon: AlertTriangle }}>{ASSET_RISK_LABELS[risk]} risk</Tag> : null}
          {asset.qrToken ? <Tag look={{ ...PLAIN_LOOK, icon: QrCode }}>QR</Tag> : null}
          {(asset.assetStatus as string) === "retired" ? <Tag look={{ ...PLAIN_LOOK, icon: Archive }}>Retired</Tag> : null}
        </div>
        {asset.description ? <p className="inv-desc" title={asset.description}>{asset.description}</p> : null}
        <dl className="inv-facts">
          <Fact label="Location" wide><MapPin aria-hidden />{asset.location || "Not set"}</Fact>
          <Fact label="Purchase price">{asset.purchasePrice ? locale.formatCurrency(Number(asset.purchasePrice), false) : "Not set"}</Fact>
          <Fact label="Purchased">{asset.datePurchased ? date(asset.datePurchased) : "Not set"}</Fact>
          {asset.lastMaintenanceDate ? <Fact label="Last maintained">{date(asset.lastMaintenanceDate)}</Fact> : null}
          {clean ? <Fact label="Cleanliness"><Tag look={CLEANLINESS[clean]}>{ASSET_CLEANLINESS_LABELS[clean]}</Tag></Fact> : null}
        </dl>
      </div>
    </article>
  );
}

function AssetPhoto({ asset }: { asset: AssetInventory }) {
  const photos = asset.photos ?? [];
  const first = normalizePhotoUrl(photos[0]);
  if (!first) {
    return <div className="inv-photo"><div className="inv-photo-note"><ImageIcon aria-hidden />No photo yet</div></div>;
  }
  return (
    <div className="inv-photo">
      {isAssetDocumentPreviewUrl(photos[0]) ? (
        <div className="inv-photo-note">
          <FileText aria-hidden />
          <span>
            <a href={first} target="_blank" rel="noreferrer">View document</a>
            {" · "}
            <a href={first} download={getAssetDocumentDownloadName(first)}>Download</a>
          </span>
        </div>
      ) : (
        <PreviewableImage
          src={first}
          alt={asset.name}
          title={asset.location ? `${asset.name} · ${asset.location}` : asset.name}
          showHint={false}
          gallery={photos
            .filter((item) => !isAssetDocumentPreviewUrl(item))
            .map((item) => ({ src: normalizePhotoUrl(item) || item, alt: asset.name, title: asset.name }))}
          className="h-full w-full object-cover"
        />
      )}
      {photos.length > 1 ? <span className="inv-more"><ImageIcon aria-hidden />+{photos.length - 1} more</span> : null}
    </div>
  );
}
