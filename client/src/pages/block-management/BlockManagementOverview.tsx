import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useSearch } from "wouter";
import {
  AlertTriangle,
  Building2,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Home,
  Pencil,
  Plus,
  Wrench,
  PoundSterling,
} from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ContextualLink } from "@/navigation";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import { apiRequest } from "@/lib/queryClient";
import { pagePad } from "@/lib/responsive";
import { cn } from "@/lib/utils";
import { BmBlockSelect, useBmStaffUsers, useBmUserLabelMap } from "./BmBlockSelect";

type PortfolioBlockRow = {
  id: string;
  name: string;
  address: string;
  status: string | null;
  useType: string | null;
  reference: string | null;
  managerUserId?: string | null;
  managerName?: string | null;
  unitCount: number;
  occupancyStatus: string | null;
  complianceRate: number | null;
  riskBand?: "high" | "medium" | "low" | "unknown";
  overdueInspections: number;
  inspectionsDue: number;
  openMaintenance?: number | null;
  nextObligationHint?: string | null;
  sourceFreshness?: string | null;
};

type PortfolioSummary = {
  blockCount: number;
  unitCount: number;
  criticalComplianceActions: number;
  criticalVerified?: number;
  criticalProvisional?: number;
  openMaintenance: number;
  overdueMaintenance: number;
  budgetVariance: number | null;
  budgetVarianceStatus: "Unavailable" | "reconciled" | "draft" | "stale";
  financeFreshness?: string | null;
  blocks: PortfolioBlockRow[];
};

function usePortfolioFilters() {
  const search = useSearch();
  const [location, setLocation] = useLocation();
  const params = useMemo(() => new URLSearchParams(search || ""), [search]);
  const pathname = location.split("?")[0] || "/block-management/overview";
  return {
    blockId: params.get("blockId") || "",
    managerUserId: params.get("managerUserId") || "",
    risk: params.get("risk") || "",
    period: params.get("period") || "",
    status: params.get("status") || "",
    setParam: (key: string, value: string) => {
      const next = new URLSearchParams(params);
      if (!value || value === "all") next.delete(key);
      else next.set(key, value);
      const qs = next.toString();
      setLocation(qs ? `${pathname}?${qs}` : pathname);
    },
    queryString: (() => {
      const q = new URLSearchParams();
      for (const [k, v] of params.entries()) {
        if (v) q.set(k, v);
      }
      const s = q.toString();
      return s ? `?${s}` : "";
    })(),
  };
}

function KpiTile({
  title,
  value,
  hint,
  icon: Icon,
  href,
  tone,
  testId,
}: {
  title: string;
  value: string | number;
  hint?: string;
  icon: typeof Building2;
  href?: string;
  tone?: "default" | "critical" | "muted";
  testId: string;
}) {
  const content = (
    <Card
      className={cn(
        "h-full transition-colors",
        href && "hover:border-primary/40 cursor-pointer",
        tone === "critical" && "border-destructive/40",
      )}
      data-testid={testId}
    >
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
        <Icon
          className={cn(
            "h-4 w-4 text-muted-foreground",
            tone === "critical" && "text-destructive",
          )}
        />
      </CardHeader>
      <CardContent>
        <div
          className={cn(
            "text-2xl font-bold",
            tone === "muted" && "text-muted-foreground",
            tone === "critical" && Number(value) > 0 && "text-destructive",
          )}
        >
          {value}
        </div>
        {hint ? <p className="text-xs text-muted-foreground mt-1">{hint}</p> : null}
      </CardContent>
    </Card>
  );

  if (!href) return content;
  if (href.startsWith("#")) {
    return (
      <a href={href} className="block no-underline text-inherit">
        {content}
      </a>
    );
  }
  return (
    <ContextualLink
      href={href}
      fromLabel="Portfolio overview"
      trail={[
        { href: "/block-management", label: "Block Management" },
        { href: "/block-management/overview", label: "Portfolio overview" },
      ]}
    >
      {content}
    </ContextualLink>
  );
}

function formatMoney(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "—";
  return n.toLocaleString(undefined, {
    style: "currency",
    currency: "GBP",
    maximumFractionDigits: 0,
  });
}

export default function BlockManagementOverview() {
  const { complianceEnabled, maintenanceEnabled } = useCompanyModules();
  const filters = usePortfolioFilters();
  const { data: staff = [] } = useBmStaffUsers();
  const staffLabels = useBmUserLabelMap(staff);

  const { data, isLoading, isError, error, refetch } = useQuery<PortfolioSummary>({
    queryKey: [
      "/api/block-management/portfolio-summary",
      filters.blockId,
      filters.managerUserId,
      filters.risk,
      filters.period,
      filters.status,
    ],
    queryFn: async () => {
      const res = await apiRequest(
        "GET",
        `/api/block-management/portfolio-summary${filters.queryString}`,
      );
      return res.json();
    },
  });

  const exportHref = `/api/block-management/portfolio-export${filters.queryString}`;

  return (
    <div
      className={cn("container mx-auto min-w-0 space-y-4 md:space-y-6", pagePad)}
      data-testid="page-block-management-overview"
    >
      <PageHeader
        icon={Boxes}
        title="Portfolio overview"
        description="All managed blocks in one place — open a block for locations, people, assets, inspections, compliance, jobs, finance, and documents."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/block-management">
              <Button variant="ghost" data-testid="button-bm-hub">
                Hub
              </Button>
            </Link>
            <a href={exportHref} download>
              <Button variant="outline" data-testid="button-bm-export">
                <Download className="h-4 w-4 mr-1.5" />
                Export
              </Button>
            </a>
            <Link href="/blocks/new">
              <Button data-testid="button-bm-new-block">
                <Plus className="w-3 h-3 md:w-4 md:h-4 mr-1 md:mr-2" />
                <span className="hidden sm:inline">Add Block</span>
                <span className="sm:hidden">Add</span>
              </Button>
            </Link>
          </div>
        }
      />

      <Card className="rounded-lg border-border/80 shadow-sm">
        <CardContent className="p-4 sm:p-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <BmBlockSelect
              value={filters.blockId}
              onValueChange={(v) => {
                filters.setParam("blockId", v);
                refetch();
              }}
              label="Block"
              optional
            />
            <div className="space-y-2">
              <Label>Manager</Label>
              <Select
                value={filters.managerUserId || "all"}
                onValueChange={(v) => {
                  filters.setParam("managerUserId", v === "all" ? "" : v);
                  refetch();
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="All managers" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All managers</SelectItem>
                  {staff.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {staffLabels.get(u.id) || u.email || u.id}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Risk</Label>
              <Select
                value={filters.risk || "all"}
                onValueChange={(v) => {
                  filters.setParam("risk", v === "all" ? "" : v);
                  refetch();
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All risk</SelectItem>
                  <SelectItem value="high">High</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="low">Low</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Status</Label>
              <Select
                value={filters.status || "all"}
                onValueChange={(v) => {
                  filters.setParam("status", v === "all" ? "" : v);
                  refetch();
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="draft">Draft</SelectItem>
                  <SelectItem value="archived">Archived</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>SC period</Label>
              <Input
                value={filters.period}
                placeholder="FY2026"
                onChange={(e) => {
                  filters.setParam("period", e.target.value);
                  refetch();
                }}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="text-sm text-muted-foreground">Loading portfolio…</div>
      ) : isError ? (
        <Card>
          <CardContent className="py-8 text-sm text-destructive">
            {(error as Error)?.message || "Failed to load portfolio summary"}
          </CardContent>
        </Card>
      ) : data ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <KpiTile
              title="Blocks"
              value={data.blockCount}
              icon={Boxes}
              href="#bm-portfolio-blocks"
              testId="kpi-bm-blocks"
            />
            <KpiTile
              title="Properties"
              value={data.unitCount}
              hint="Properties linked to blocks"
              icon={Home}
              href="/properties"
              testId="kpi-bm-units"
            />
            <KpiTile
              title="Critical compliance"
              value={complianceEnabled ? data.criticalComplianceActions : "—"}
              hint={
                complianceEnabled
                  ? `Verified ${data.criticalVerified ?? 0} · Provisional ${data.criticalProvisional ?? 0}`
                  : "Compliance module off"
              }
              icon={AlertTriangle}
              href={complianceEnabled ? "/block-management/compliance" : undefined}
              tone={
                complianceEnabled && data.criticalComplianceActions > 0 ? "critical" : "default"
              }
              testId="kpi-bm-compliance"
            />
            <KpiTile
              title="Open maintenance"
              value={maintenanceEnabled ? data.openMaintenance : "—"}
              hint={maintenanceEnabled ? "Open / in progress" : "Maintenance module off"}
              icon={Wrench}
              href={maintenanceEnabled ? "/maintenance?status=open" : undefined}
              testId="kpi-bm-maintenance-open"
            />
            <KpiTile
              title="Overdue maintenance"
              value={maintenanceEnabled ? data.overdueMaintenance : "—"}
              hint={maintenanceEnabled ? "Past due date" : "Maintenance module off"}
              icon={AlertTriangle}
              href={maintenanceEnabled ? "/maintenance?status=open" : undefined}
              tone={
                maintenanceEnabled && data.overdueMaintenance > 0 ? "critical" : "default"
              }
              testId="kpi-bm-maintenance-overdue"
            />
            <KpiTile
              title="Budget variance"
              value={
                data.budgetVarianceStatus === "Unavailable"
                  ? "Unavailable"
                  : formatMoney(data.budgetVariance)
              }
              hint={
                data.budgetVarianceStatus === "Unavailable"
                  ? "Commit SC import to unlock"
                  : `Status: ${data.financeFreshness || data.budgetVarianceStatus}`
              }
              icon={PoundSterling}
              href="/block-management/finance"
              tone={data.budgetVarianceStatus === "Unavailable" ? "muted" : "default"}
              testId="kpi-bm-budget"
            />
          </div>

          <Card
            id="bm-portfolio-blocks"
            className="rounded-lg border-border/80 shadow-sm overflow-hidden scroll-mt-20"
          >
            <CardHeader className="border-b border-border/70 bg-muted/20">
              <CardTitle className="text-base">Blocks in portfolio</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {data.blocks.length === 0 ? (
                <div className="px-6 py-14 text-center">
                  <p className="text-sm font-medium">No blocks match filters</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Adjust filters or create a block to start the portfolio.
                  </p>
                  <Link href="/blocks/new" className="inline-block mt-4">
                    <Button size="sm" data-testid="button-bm-create-first-block">
                      <Plus className="w-3 h-3 md:w-4 md:h-4 mr-1 md:mr-2" />
                      Add Block
                    </Button>
                  </Link>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm" data-testid="table-bm-blocks">
                    <thead>
                      <tr className="border-b text-left text-muted-foreground">
                        <th className="px-4 py-3 font-medium">Name</th>
                        <th className="px-4 py-3 font-medium">Units</th>
                        <th className="px-4 py-3 font-medium">Occupancy</th>
                        <th className="px-4 py-3 font-medium">Manager</th>
                        <th className="px-4 py-3 font-medium">Risk</th>
                        <th className="px-4 py-3 font-medium">Compliance</th>
                        <th className="px-4 py-3 font-medium">Inspections</th>
                        <th className="px-4 py-3 font-medium">Jobs</th>
                        <th className="px-4 py-3 font-medium">Next obligation</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                        <th className="px-4 py-3 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.blocks.map((block) => {
                        const pendingInspections =
                          (block.overdueInspections || 0) + (block.inspectionsDue || 0);
                        const portfolioTrail = [
                          { href: "/block-management", label: "Block Management" },
                          { href: "/block-management/overview", label: "Portfolio overview" },
                        ];
                        return (
                        <tr key={block.id} className="border-b last:border-0 hover:bg-muted/40">
                          <td className="px-4 py-3">
                            <ContextualLink
                              href={`/blocks/${block.id}?tab=overview`}
                              fromLabel="Portfolio overview"
                              trail={portfolioTrail}
                            >
                              <span className="font-medium text-foreground hover:underline inline-flex items-center gap-2">
                                <Building2 className="h-4 w-4 text-primary shrink-0" />
                                <span>
                                  {block.name}
                                  <span className="block text-xs font-normal text-muted-foreground">
                                    {block.address}
                                    {block.reference ? ` · Ref ${block.reference}` : ""}
                                    {block.useType ? ` · ${block.useType}` : ""}
                                  </span>
                                </span>
                              </span>
                            </ContextualLink>
                          </td>
                          <td className="px-4 py-3">{block.unitCount}</td>
                          <td className="px-4 py-3 capitalize text-muted-foreground">
                            {block.occupancyStatus || "—"}
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">
                            {block.managerName || "—"}
                          </td>
                          <td className="px-4 py-3 capitalize">
                            <Badge
                              variant={
                                block.riskBand === "high"
                                  ? "destructive"
                                  : block.riskBand === "medium"
                                    ? "secondary"
                                    : "outline"
                              }
                            >
                              {block.riskBand || "unknown"}
                            </Badge>
                          </td>
                          <td className="px-4 py-3">
                            {complianceEnabled && block.complianceRate != null ? (
                              <Badge
                                variant={block.complianceRate >= 80 ? "default" : "destructive"}
                              >
                                {block.complianceRate}%
                              </Badge>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <ContextualLink
                              href={`/blocks/${block.id}?tab=inspections`}
                              fromLabel="Portfolio overview"
                              trail={portfolioTrail}
                              className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                            >
                              <ClipboardCheck className="h-3.5 w-3.5" />
                              {pendingInspections > 0 ? (
                                <span>
                                  {block.overdueInspections > 0
                                    ? `${block.overdueInspections} overdue`
                                    : `${block.inspectionsDue} due`}
                                </span>
                              ) : (
                                <span>0</span>
                              )}
                            </ContextualLink>
                          </td>
                          <td className="px-4 py-3 text-muted-foreground">
                            {maintenanceEnabled ? (
                              <ContextualLink
                                href={`/blocks/${block.id}?tab=jobs`}
                                fromLabel="Portfolio overview"
                                trail={portfolioTrail}
                                className="hover:underline"
                              >
                                {block.openMaintenance ?? 0}
                              </ContextualLink>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-4 py-3 text-muted-foreground text-xs">
                            {block.nextObligationHint || (
                              <span className="inline-flex items-center gap-1">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Clear
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 capitalize">{block.status || "—"}</td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1">
                              <Link href={`/blocks/${block.id}/edit`}>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8"
                                  title="Edit block"
                                  data-testid={`button-edit-portfolio-block-${block.id}`}
                                >
                                  <Pencil className="h-4 w-4" />
                                </Button>
                              </Link>
                              <ContextualLink
                                href={`/blocks/${block.id}?tab=overview`}
                                fromLabel="Portfolio overview"
                                trail={portfolioTrail}
                              >
                                <Button variant="outline" size="sm" className="h-8">
                                  Open
                                </Button>
                              </ContextualLink>
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}
