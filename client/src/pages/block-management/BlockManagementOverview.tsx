import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  AlertTriangle,
  Building2,
  Boxes,
  CheckCircle2,
  Home,
  Wrench,
  PoundSterling,
} from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ContextualLink } from "@/navigation";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import { apiRequest } from "@/lib/queryClient";
import { pagePad } from "@/lib/responsive";
import { cn } from "@/lib/utils";

type PortfolioBlockRow = {
  id: string;
  name: string;
  address: string;
  status: string | null;
  useType: string | null;
  reference: string | null;
  unitCount: number;
  occupancyStatus: string | null;
  complianceRate: number | null;
  overdueInspections: number;
  inspectionsDue: number;
};

type PortfolioSummary = {
  blockCount: number;
  unitCount: number;
  criticalComplianceActions: number;
  openMaintenance: number;
  overdueMaintenance: number;
  budgetVariance: null;
  budgetVarianceStatus: "Unavailable";
  blocks: PortfolioBlockRow[];
};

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
  return (
    <ContextualLink href={href} fromLabel="Block Management">
      {content}
    </ContextualLink>
  );
}

export default function BlockManagementOverview() {
  const { complianceEnabled, maintenanceEnabled } = useCompanyModules();

  const { data, isLoading, isError, error } = useQuery<PortfolioSummary>({
    queryKey: ["/api/block-management/portfolio-summary"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/block-management/portfolio-summary");
      return res.json();
    },
  });

  return (
    <div
      className={cn("container mx-auto min-w-0 space-y-4 md:space-y-6", pagePad)}
      data-testid="page-block-management-overview"
    >
      <PageHeader
        icon={Boxes}
        title="Portfolio overview"
        description="Health across managed blocks — deep links into Compliance, Maintenance, and Blocks."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/block-management">
              <Button variant="ghost" data-testid="button-bm-hub">
                Hub
              </Button>
            </Link>
            <Link href="/blocks">
              <Button variant="outline" data-testid="button-bm-all-blocks">
                All blocks
              </Button>
            </Link>
            <Link href="/blocks/new">
              <Button data-testid="button-bm-new-block">New block</Button>
            </Link>
          </div>
        }
      />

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
              href="/blocks"
              testId="kpi-bm-blocks"
            />
            <KpiTile
              title="Units"
              value={data.unitCount}
              hint="Properties linked to blocks"
              icon={Home}
              href="/properties"
              testId="kpi-bm-units"
            />
            <KpiTile
              title="Critical compliance"
              value={complianceEnabled ? data.criticalComplianceActions : "—"}
              hint={complianceEnabled ? "Expired docs on block portfolio" : "Compliance module off"}
              icon={AlertTriangle}
              href={complianceEnabled ? "/compliance?status=expired" : undefined}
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
              value={data.budgetVarianceStatus}
              hint="Service charge finance — Phase 3"
              icon={PoundSterling}
              tone="muted"
              testId="kpi-bm-budget"
            />
          </div>

          <Card className="rounded-lg border-border/80 shadow-sm overflow-hidden">
            <CardHeader className="border-b border-border/70 bg-muted/20">
              <CardTitle className="text-base">Blocks in portfolio</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {data.blocks.length === 0 ? (
                <div className="px-6 py-14 text-center">
                  <p className="text-sm font-medium">No blocks yet</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Create a block to start the portfolio.
                  </p>
                  <Link href="/blocks/new" className="inline-block mt-4">
                    <Button size="sm">New block</Button>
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
                        <th className="px-4 py-3 font-medium">Compliance</th>
                        <th className="px-4 py-3 font-medium">Inspections</th>
                        <th className="px-4 py-3 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.blocks.map((block) => (
                        <tr key={block.id} className="border-b last:border-0 hover:bg-muted/40">
                          <td className="px-4 py-3">
                            <ContextualLink
                              href={`/blocks/${block.id}`}
                              fromLabel="Block Management"
                            >
                              <span className="font-medium text-foreground hover:underline inline-flex items-center gap-2">
                                <Building2 className="h-4 w-4 text-primary shrink-0" />
                                <span>
                                  {block.name}
                                  <span className="block text-xs font-normal text-muted-foreground">
                                    {block.address}
                                  </span>
                                </span>
                              </span>
                            </ContextualLink>
                          </td>
                          <td className="px-4 py-3">{block.unitCount}</td>
                          <td className="px-4 py-3">{block.occupancyStatus ?? "—"}</td>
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
                            {(block.overdueInspections ?? 0) > 0 ? (
                              <span className="text-destructive">
                                {block.overdueInspections} overdue
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-muted-foreground">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {block.inspectionsDue} due soon
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 capitalize">{block.status || "—"}</td>
                        </tr>
                      ))}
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
