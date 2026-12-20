import { useQuery } from "@tanstack/react-query";
import { useLocation, Link } from "wouter";
import { navigateWithContext } from "@/navigation";
import { Button } from "@/components/ui/button";
import { Building2, Calendar, ChevronRight, FileText, GitCompare, List, ListChecks, PoundSterling } from "lucide-react";
import { format } from "date-fns";
import { useLocale } from "@/contexts/LocaleContext";
import { StatusBadge } from "@/components/StatusBadge";
import { comparisonReportStatusTone } from "@shared/statusPriorityStyles";
import {
  TenantBand,
  TenantEmpty,
  TenantLoading,
  TenantPage,
  TenantPageHeader,
} from "@/components/tenant/tenantUi";

interface ComparisonReport {
  id: string;
  propertyId: string;
  checkInInspectionId?: string;
  checkOutInspectionId?: string;
  status: string;
  totalEstimatedCost: string;
  tenantSignature: string | null;
  operatorSignature: string | null;
  createdAt: string;
  property: {
    id: string;
    name: string;
    address: string;
  } | null;
}

const statusConfig: Record<string, { label: string }> = {
  draft: { label: "Draft" },
  under_review: { label: "Under Review" },
  awaiting_signatures: { label: "Signature Required" },
  signed: { label: "Signed" },
  filed: { label: "Filed" },
};

export default function TenantComparisonReports() {
  const [location, navigate] = useLocation();
  const locale = useLocale();

  const reportsQuery = useQuery<ComparisonReport[]>({
    queryKey: ["/api/tenant/comparison-reports"],
  });
  const reports = reportsQuery.data || [];

  if (reportsQuery.isLoading) {
    return <TenantLoading variant="list" onRetry={() => reportsQuery.refetch()} />;
  }

  const ordered = [...reports].sort((a, b) => {
    const aNeeds = a.status === "awaiting_signatures" && !a.tenantSignature ? 0 : 1;
    const bNeeds = b.status === "awaiting_signatures" && !b.tenantSignature ? 0 : 1;
    return aNeeds - bNeeds;
  });
  const toSign = ordered.filter((report) => report.status === "awaiting_signatures" && !report.tenantSignature).length;

  return (
    <TenantPage testId="page-tenant-comparison-reports">
      <TenantPageHeader
        title="Comparison Reports"
        subtitle="Review and sign end-of-tenancy comparison reports"
        testId="text-page-title"
        icon={<GitCompare className="h-5 w-5" />}
      />
      <TenantBand
        icon={<FileText className="h-5 w-5" />}
        title="Your reports"
        subtitle="Needs your signature first"
        tone="amber"
        extra={
          toSign > 0 ? (
            <span className="tp-pill tp-pill-amber">{toSign} to sign</span>
          ) : null
        }
      >
        <div className="tp-card">
          <div className="tp-card-head">
            <div className="tp-card-icon tone-teal">
              <List className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="tp-card-title">All reports</p>
              <p className="tp-subtitle">Click a report to review it</p>
            </div>
            <span className="tp-pill tp-pill-navy">
              {ordered.length} report{ordered.length === 1 ? "" : "s"}
            </span>
          </div>
          {ordered.length === 0 ? (
            <TenantEmpty
              icon={<FileText className="h-5 w-5" />}
              title="No Comparison Reports"
              description="You don't have any comparison reports yet. These will appear here when your tenancy ends and a move-out inspection is completed."
            />
          ) : (
            ordered.map((report) => {
                const status = statusConfig[report.status] || statusConfig.draft;
                const needsSignature = report.status === "awaiting_signatures" && !report.tenantSignature;
                const totalCost = parseFloat(report.totalEstimatedCost || "0");
                return (
                  <button
                    key={report.id}
                    type="button"
                    className="tp-rrow"
                    onClick={() =>
                      navigateWithContext(navigate, {
                        href: `/tenant/comparison-reports/${report.id}`,
                        fromPath: location,
                        fromLabel: "Comparison Reports",
                      })
                    }
                    data-testid={`card-report-${report.id}`}
                  >
                    <div className="tp-rrow-icon">
                      <Building2 className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="m-0 text-base font-semibold" data-testid={`text-property-${report.id}`}>
                          {report.property?.name || "Property"}
                        </p>
                        <StatusBadge tone={comparisonReportStatusTone(report.status)} appearance="soft">
                          {status.label}
                        </StatusBadge>
                        {needsSignature ? (
                          <span className="tp-pill tp-pill-pink">Your signature needed</span>
                        ) : null}
                      </div>
                      <p className="tp-subtitle">{report.property?.address}</p>
                      <div className="tp-meta">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5" />
                          {format(new Date(report.createdAt), "d MMM yyyy")}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <PoundSterling className="h-3.5 w-3.5" />
                          Total liability <b style={{ color: "#013765" }}>{locale.formatCurrency(totalCost, false)}</b>
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <ListChecks className="h-3.5 w-3.5" />
                          Report
                        </span>
                      </div>
                    </div>
                    <Button className="pointer-events-none" type="button" tabIndex={-1}>
                      Review and sign
                    </Button>
                    <ChevronRight className="h-5 w-5" style={{ color: "#4B5D75" }} />
                  </button>
                );
              })
          )}
        </div>
      </TenantBand>
    </TenantPage>
  );
}
