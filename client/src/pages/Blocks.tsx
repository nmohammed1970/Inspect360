import { useState, useMemo, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { Plus, Building, Pencil, Trash2, Search, Package, ClipboardCheck, FileText, Home, Wrench, Filter, X } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { QuickAddMaintenanceSheet } from "@/components/QuickAddMaintenanceSheet";
import { Link } from "wouter";
import { TagFilter } from "@/components/TagFilter";
import { DeleteConfirmDialog } from "@/components/DeleteConfirmDialog";
import { ClearFiltersButton } from "@/components/ClearFiltersButton";
import { FiltersSection } from "@/components/FiltersSection";
import { CardQuickActions } from "@/components/CardQuickActions";
import type { CardQuickAction } from "@/components/CardQuickActions";
import { PortfolioEntityCard } from "@/components/PortfolioEntityCard";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { Tag } from "@shared/schema";
import { cn } from "@/lib/utils";
import { pagePad, cardGridComfortable } from "@/lib/responsive";
import { PageHeader } from "@/components/PageHeader";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import { LIST_PAGE_SIZE, ListPagination, useDebouncedValue } from "@/components/ListPagination";
import { Redirect } from "wouter";

function getBlockDeleteReason(block: Block): string | null {
  const stats = block.stats;
  const propertyCount = stats?.totalProperties ?? 0;
  const occupied = stats?.occupiedUnits ?? 0;
  const pending =
    stats?.pendingInspections ??
    (stats?.inspectionsDue ?? 0) + (stats?.overdueInspections ?? 0);

  const reasons: string[] = [];
  if (propertyCount > 0) {
    reasons.push(
      `${propertyCount} propert${propertyCount === 1 ? "y" : "ies"}`,
    );
  }
  if (occupied > 0) {
    reasons.push(`${occupied} active tenant${occupied === 1 ? "" : "s"}`);
  }
  if (pending > 0) {
    reasons.push(`${pending} pending inspection${pending === 1 ? "" : "s"}`);
  }
  if (reasons.length === 0) return null;
  return `This block is in use (${reasons.join(", ")}). Remove linked items before deleting.`;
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
  organizationId: string;
  name: string;
  address: string;
  imageUrl?: string | null;
  notes?: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  stats?: BlockStats;
  tags?: Tag[];
}

export default function Blocks() {
  const { blockManagementEnabled } = useCompanyModules();
  return blockManagementEnabled ? <Redirect to="/block-management/overview" /> : <BlocksList />;
}

function BlocksList() {
  const [filterTags, setFilterTags] = useState<Tag[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [maintenanceBlockId, setMaintenanceBlockId] = useState<string | null>(null);
  const [blockToDelete, setBlockToDelete] = useState<Block | null>(null);
  const { toast } = useToast();
  const { complianceEnabled, maintenanceEnabled } = useCompanyModules();
  const debouncedSearch = useDebouncedValue(searchQuery);

  const tagIds = filterTags.map((tag) => tag.id).join(",");

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, tagIds]);

  const { data: blockPage, isLoading, isFetching } = useQuery<{
    items: Block[];
    total: number;
    page: number;
    pageSize: number;
  }>({
    queryKey: ["/api/blocks", "page", page, debouncedSearch, tagIds],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(LIST_PAGE_SIZE),
      });
      if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
      if (tagIds) params.set("tagIds", tagIds);
      const res = await fetch(`/api/blocks?${params}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load blocks");
      return res.json();
    },
    placeholderData: (previous) => previous,
  });
  const blocks = blockPage?.items ?? [];
  const blockTotal = blockPage?.total ?? 0;

  // Fetch tags for all blocks
  const blockIds = useMemo(() => blocks.map(b => b.id).sort().join(','), [blocks]);
  const { data: blockTagsMap = {} } = useQuery<Record<string, Tag[]>>({
    queryKey: ["/api/blocks/tags", blockIds],
    enabled: blocks.length > 0,
    queryFn: async () => {
      const tagPromises = blocks.map(async (block) => {
        try {
          const res = await fetch(`/api/blocks/${block.id}/tags`, { credentials: "include" });
          if (res.ok) {
            const tags = await res.json();
            return { blockId: block.id, tags };
          }
        } catch (error) {
          console.error(`Error fetching tags for block ${block.id}:`, error);
        }
        return { blockId: block.id, tags: [] };
      });
      
      const results = await Promise.all(tagPromises);
      return results.reduce((acc, { blockId, tags }) => {
        acc[blockId] = tags;
        return acc;
      }, {} as Record<string, Tag[]>);
    },
  });

  // Merge tags into blocks
  const blocksWithTags = useMemo(() => {
    return blocks.map(block => ({
      ...block,
      tags: blockTagsMap[block.id] || [],
    }));
  }, [blocks, blockTagsMap]);

  const filteredBlocks = blocksWithTags;
  const hasBlockFilters = Boolean(debouncedSearch.trim() || filterTags.length > 0);

  const deleteBlockMutation = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest("DELETE", `/api/blocks/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/blocks"] });
      queryClient.invalidateQueries({ queryKey: ["/api/blocks/tags"] });
      toast({ title: "Block deleted successfully" });
      setBlockToDelete(null);
    },
    onError: (error: Error) => {
      toast({
        title: "Cannot delete block",
        description: error.message || "Failed to delete block",
        variant: "destructive",
      });
    },
  });

  const handleDelete = (block: Block) => {
    setBlockToDelete(block);
  };

  return (
    <div className={cn("container mx-auto min-w-0 space-y-4 md:space-y-6", pagePad)}>
      <PageHeader
        icon={Building}
        title="Blocks & Buildings"
        description="Manage your property complexes and building blocks"
        actions={
          <Link href="/blocks/new"><Button data-testid="button-create-block">
            <Plus className="mr-2 h-5 w-5" />
            New Block
          </Button></Link>
        }
      />

      {blocks.length > 0 && (
        <FiltersSection headingId="blocks-filters-heading">
          <div className="hidden md:flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-0 max-w-md">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground h-4 w-4" />
              <Input
                placeholder="Search blocks by name or address..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10 h-8"
                data-testid="input-search-blocks"
              />
            </div>
            <TagFilter
              selectedTags={filterTags}
              onTagsChange={setFilterTags}
              placeholder="Filter by tags..."
            />
          </div>

          <div className="flex md:hidden gap-2 items-center">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground h-4 w-4" />
              <Input
                placeholder="Search blocks..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10 h-8"
                data-testid="input-search-blocks-mobile"
              />
            </div>
            <Sheet>
              <SheetTrigger asChild>
                <Button variant="outline" size="sm" className="relative shrink-0 h-8">
                  <Filter className="w-4 h-4 mr-2" />
                  Filters
                  {filterTags.length > 0 && (
                    <span className="absolute -top-1 -right-1 w-2 h-2 bg-primary rounded-full" />
                  )}
                </Button>
              </SheetTrigger>
              <SheetContent side="bottom" className="h-[85vh] overflow-y-auto">
                <SheetHeader>
                  <SheetTitle>Filters</SheetTitle>
                  <SheetDescription>
                    Filter blocks by tags
                  </SheetDescription>
                </SheetHeader>
                <div className="space-y-4 mt-6">
                  <div className="space-y-2">
                    <label className="text-sm font-medium">Tags</label>
                    <TagFilter
                      selectedTags={filterTags}
                      onTagsChange={setFilterTags}
                      placeholder="Filter by tags..."
                    />
                  </div>

                  {filterTags.length > 0 && (
                    <ClearFiltersButton
                      className="w-full"
                      onClick={() => setFilterTags([])}
                    />
                  )}
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </FiltersSection>
      )}

      {/* Content Area */}
      {isLoading ? (
        <div className="flex items-center justify-center py-24">
          <div className="flex flex-col items-center gap-4">
            <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin" />
            <p className="text-muted-foreground">Loading blocks...</p>
          </div>
        </div>
      ) : blockTotal === 0 && !hasBlockFilters ? (
        <Card className="surface-glass-panel">
          <CardContent className="flex flex-col items-center justify-center py-16 md:py-24">
            <div className="w-20 h-20 rounded-full bg-primary/10 flex items-center justify-center mb-6">
              <Building className="h-10 w-10 text-primary" />
            </div>
            <h3 className="text-2xl font-semibold mb-3">No blocks yet</h3>
            <p className="text-muted-foreground text-center mb-6 max-w-md">
              Create your first building block to organize properties and streamline management
            </p>
            <Link href="/blocks/new"><Button size="lg" className="transition-smooth" data-testid="button-create-first-block">
              <Plus className="mr-2 h-5 w-5" />
              Create Block
            </Button></Link>
          </CardContent>
        </Card>
      ) : filteredBlocks.length === 0 ? (
        <Card className="surface-glass-panel">
          <CardContent className="flex flex-col items-center justify-center py-16">
            <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-4">
              <Search className="h-8 w-8 text-muted-foreground" />
            </div>
            <h3 className="text-xl font-semibold mb-2">No blocks found</h3>
            <p className="text-muted-foreground text-center mb-6">
              Try adjusting your search query
            </p>
            <Button variant="outline" onClick={() => setSearchQuery("")} className="transition-smooth">
              Clear Search
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className={cardGridComfortable}>
          {filteredBlocks.map((block) => {
            const occupied = block.stats?.occupiedUnits || 0;
            const total = block.stats?.totalUnits || 0;
            const due = block.stats?.inspectionsDue || 0;
            const overdue = block.stats?.overdueInspections || 0;
            const compliance = block.stats?.complianceRate ?? 0;
            const occupancyLabel =
              block.stats?.occupancyStatus ??
              (total > 0 && occupied === total ? "Occupied" : occupied > 0 ? "Partial" : "Vacant");
            const occupancyPct = total > 0 ? Math.round((occupied / total) * 100) : 0;
            const ringPct = complianceEnabled ? compliance : occupancyPct;
            const deleteBlockedReason = getBlockDeleteReason(block);
            const deleteDisabled = !!deleteBlockedReason;

            return (
              <PortfolioEntityCard
                key={block.id}
                id={block.id}
                kind="block"
                title={block.name}
                subtitle={block.address}
                href={`/blocks/${block.id}`}
                fromLabel="Blocks"
                imageUrl={block.imageUrl}
                progressPercent={ringPct}
                progressLabel={complianceEnabled ? "Compliance" : "Occupied"}
                rating={occupancyLabel}
                metrics={[
                  {
                    label: "Due",
                    value: String(due),
                    emphasize: due > 0,
                  },
                  {
                    label: "Units",
                    value: `${occupied}/${total}`,
                  },
                  {
                    label: "Overdue",
                    value: String(overdue),
                    emphasize: overdue > 0,
                  },
                ]}
                tags={block.tags || []}
                testId={`card-block-${block.id}`}
                headerActions={
                  <div className="flex gap-0.5">
                    {maintenanceEnabled ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={(e) => {
                          e.preventDefault();
                          setMaintenanceBlockId(block.id);
                        }}
                        className="h-8 w-8 bg-white/60 hover:bg-white"
                        data-testid={`button-maintenance-block-${block.id}`}
                        title="Log Maintenance"
                      >
                        <Wrench className="h-4 w-4" />
                      </Button>
                    ) : null}
                    <Link href={`/blocks/${block.id}/edit`} aria-label={`Edit ${block.name}`} onClick={(e) => e.stopPropagation()}>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 bg-white/60 hover:bg-white"
                        aria-label={`Edit ${block.name}`}
                        title="Edit"
                        data-testid={`button-edit-block-${block.id}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                    </Link>
                    <TooltipProvider delayDuration={200}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="inline-flex">
                            <Button
                              variant="ghost"
                              size="icon"
                              disabled={deleteDisabled}
                              onClick={(e) => {
                                e.preventDefault();
                                if (!deleteDisabled) handleDelete(block);
                              }}
                              className="h-8 w-8 bg-white/60 hover:bg-white"
                              aria-label={`Delete ${block.name}`}
                              title={deleteDisabled ? undefined : "Delete"}
                              data-testid={`button-delete-block-${block.id}`}
                            >
                              <Trash2
                                className={`h-4 w-4 ${deleteDisabled ? "text-muted-foreground" : "text-destructive"}`}
                              />
                            </Button>
                          </span>
                        </TooltipTrigger>
                        {deleteBlockedReason ? (
                          <TooltipContent className="max-w-xs">
                            <p>{deleteBlockedReason}</p>
                          </TooltipContent>
                        ) : null}
                      </Tooltip>
                    </TooltipProvider>
                  </div>
                }
                footer={
                  <CardQuickActions
                    actions={
                      (
                        [
                          {
                            id: "properties",
                            label: "Properties",
                            icon: Home,
                            href: `/properties?blockId=${block.id}`,
                            testId: `button-properties-${block.id}`,
                          },
                          {
                            id: "inspect",
                            label: "Inspect",
                            icon: ClipboardCheck,
                            href: `/inspections?blockId=${block.id}&create=true`,
                            testId: `button-inspect-${block.id}`,
                          },
                          complianceEnabled && {
                            id: "compliance",
                            label: "Compliance",
                            icon: FileText,
                            href: `/compliance?blockId=${block.id}`,
                            testId: `button-compliance-${block.id}`,
                          },
                          maintenanceEnabled && {
                            id: "maintenance",
                            label: "Maintenance",
                            icon: Wrench,
                            onClick: () => setMaintenanceBlockId(block.id),
                            testId: `button-maintenance-${block.id}`,
                          },
                          {
                            id: "inventory",
                            label: "Inventory",
                            icon: Package,
                            href: `/asset-inventory?blockId=${block.id}`,
                            testId: `button-inventory-${block.id}`,
                          },
                        ] as (CardQuickAction | false)[]
                      ).filter(Boolean) as CardQuickAction[]
                    }
                  />
                }
              />
            );
          })}
        </div>
      )}

      <ListPagination
        page={page}
        pageSize={LIST_PAGE_SIZE}
        total={blockTotal}
        isFetching={isFetching}
        onPageChange={setPage}
        noun="blocks"
      />

            {maintenanceEnabled && (
      <QuickAddMaintenanceSheet
        open={!!maintenanceBlockId}
        onOpenChange={(open) => !open && setMaintenanceBlockId(null)}
        blockId={maintenanceBlockId || undefined}
      />
      )}

      <DeleteConfirmDialog
        open={!!blockToDelete}
        onOpenChange={(open) => {
          if (!open) setBlockToDelete(null);
        }}
        title="Delete block?"
        description="This cannot be undone. You are about to delete"
        itemName={blockToDelete?.name}
        isPending={deleteBlockMutation.isPending}
        onConfirm={() => {
          if (blockToDelete) deleteBlockMutation.mutate(blockToDelete.id);
        }}
      />
    </div>
  );
}
