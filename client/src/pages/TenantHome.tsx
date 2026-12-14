import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  Building2,
  Calendar,
  ClipboardCheck,
  Home,
  MapPin,
  MessageSquarePlus,
  PoundSterling,
  Wrench,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
} from "@/components/ui/breadcrumb";
import { StatusBadge } from "@/components/StatusBadge";
import { MetricSummaryCard } from "@/components/workspace/MetricSummaryCard";
import {
  TenantHomeAlerts,
  type TenantAlertItem,
} from "@/components/tenant/TenantHomeAlerts";
import { useAuth } from "@/hooks/useAuth";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import { useLocale } from "@/contexts/LocaleContext";
import { apiRequest } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { pagePad, textBreak, textTruncate } from "@/lib/responsive";
import { formatInspectionType } from "@shared/inspectionLabels";
import { formatGbpMinor } from "@shared/rentSchema";
import {
  inspectionStatusTone,
  maintenanceRequestStatusTone,
  publicCaseStatusTone,
} from "@shared/statusPriorityStyles";

const CLOSED_CASE_STATUSES = new Set(["resolved", "closed"]);
const OPEN_MAINTENANCE_STATUSES = new Set(["open", "in_progress"]);
const LEASE_ALERT_DAYS = 60;

function daysUntil(dateValue: string | Date | null | undefined): number | null {
  if (!dateValue) return null;
  const end = new Date(dateValue);
  if (Number.isNaN(end.getTime())) return null;
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfEnd = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  return Math.round((startOfEnd.getTime() - startOfToday.getTime()) / 86_400_000);
}

function formatNotes(notes: string): string | null {
  try {
    if (typeof notes === "string" && notes.trim().startsWith("{")) {
      const parsed = JSON.parse(notes);
      const sensitiveFields = [
        "_originalPassword",
        "password",
        "originalPassword",
        "hashedPassword",
      ];
      const filtered: Record<string, unknown> = {};
      Object.keys(parsed).forEach((key) => {
        if (
          !sensitiveFields.some((field) =>
            key.toLowerCase().includes(field.toLowerCase()),
          )
        ) {
          filtered[key] = parsed[key];
        }
      });
      const remainingKeys = Object.keys(filtered);
      if (remainingKeys.length === 0) return null;
      return remainingKeys
        .map((key) => {
          const formattedKey = key
            .replace(/_/g, " ")
            .replace(/([A-Z])/g, " $1")
            .trim()
            .split(" ")
            .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
            .join(" ");
          return `${formattedKey}: ${filtered[key]}`;
        })
        .join("\n");
    }
  } catch {
    // plain text
  }
  return notes;
}

export default function TenantHome() {
  const locale = useLocale();
  const { user } = useAuth();
  const {
    rentalsEnabled,
    maintenanceEnabled,
    communicationsEnabled,
  } = useCompanyModules();

  const showRequests = communicationsEnabled || maintenanceEnabled;
  const showRent = rentalsEnabled;

  const { data: tenancyData, isLoading } = useQuery<any>({
    queryKey: ["/api/tenant/tenancy"],
  });

  const { data: comparisonReports = [] } = useQuery<any[]>({
    queryKey: ["/api/tenant/comparison-reports"],
  });

  const { data: pendingCheckIns = [] } = useQuery<any[]>({
    queryKey: ["/api/tenant/check-ins"],
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  const { data: assignedInspections = [] } = useQuery<any[]>({
    queryKey: ["/api/inspections/my"],
    staleTime: 0,
  });

  const { data: maintenanceRequests = [] } = useQuery<any[]>({
    queryKey: ["/api/tenant/maintenance-requests"],
    enabled: maintenanceEnabled && !communicationsEnabled,
  });

  const casesQuery = useQuery<{ items: any[] }>({
    queryKey: ["/api/communications/tenant/cases"],
    enabled: communicationsEnabled,
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/communications/tenant/cases");
      return res.json();
    },
  });

  const rentQuery = useQuery<any>({
    queryKey: ["/api/tenant/me/rent"],
    enabled: showRent,
    queryFn: async () => (await apiRequest("GET", "/api/tenant/me/rent")).json(),
  });

  const inspectionAlerts = useMemo<TenantAlertItem[]>(() => {
    const assigned = assignedInspections
      .filter((i) => i.status === "scheduled" || i.status === "in_progress")
      .map((inspection) => {
        const typeLabel =
          inspection.templateName || formatInspectionType(inspection.type);
        return {
          id: `assign-${inspection.id}`,
          title: typeLabel,
          meta: inspection.scheduledDate
            ? `Scheduled ${locale.formatDate(new Date(inspection.scheduledDate))}`
            : "Assigned to you",
          href: `/tenant/inspections/${inspection.id}/capture`,
          badge: inspection.status === "in_progress" ? "In progress" : "Assigned",
          badgeTone: inspectionStatusTone(inspection.status),
        } satisfies TenantAlertItem;
      });

    const reviews = pendingCheckIns
      .filter((inspection) => inspection.tenantApprovalStatus === "pending")
      .map((inspection) => {
        const typeLabel =
          inspection.type === "check_out" ? "Check-out review" : "Check-in review";
        return {
          id: `review-${inspection.id}`,
          title: typeLabel,
          meta: "Needs your review and signature",
          href: `/tenant/inspection-review/${inspection.id}`,
          badge: "Review",
          badgeTone: "action" as const,
        } satisfies TenantAlertItem;
      });

    return [...assigned, ...reviews];
  }, [assignedInspections, pendingCheckIns, locale]);

  const requestAlerts = useMemo<TenantAlertItem[]>(() => {
    if (!showRequests) return [];

    if (communicationsEnabled) {
      return (casesQuery.data?.items || [])
        .filter((c) => {
          const status = String(c.publicStatus || c.status || "").toLowerCase();
          return status && !CLOSED_CASE_STATUSES.has(status);
        })
        .map((c) => ({
          id: `case-${c.id}`,
          title: c.subject || c.reference || "Request",
          meta: c.reference || undefined,
          href: `/tenant/requests/${c.id}`,
          badge: c.publicStatus || c.status,
          badgeTone: publicCaseStatusTone(c.publicStatus || c.status),
        }));
    }

    return maintenanceRequests
      .filter((r) => OPEN_MAINTENANCE_STATUSES.has(String(r.status || "").toLowerCase()))
      .map((r) => ({
        id: `maint-${r.id}`,
        title: r.title || r.description || "Maintenance request",
        meta: r.priority ? `Priority: ${r.priority}` : undefined,
        href: `/tenant/requests`,
        badge: r.status,
        badgeTone: maintenanceRequestStatusTone(r.status),
      }));
  }, [
    showRequests,
    communicationsEnabled,
    casesQuery.data,
    maintenanceRequests,
  ]);

  const rentAlerts = useMemo<TenantAlertItem[]>(() => {
    if (!showRent || !rentQuery.data) return [];
    const balances = rentQuery.data.balances || {};
    const items: TenantAlertItem[] = [];
    const arrears = Number(balances.arrearsMinor) || 0;
    if (arrears > 0) {
      items.push({
        id: "rent-arrears",
        title: "Overdue balance",
        meta: formatGbpMinor(arrears),
        href: "/tenant/rent",
        badge: "Arrears",
        badgeTone: "critical",
      });
    }
    if (balances.nextDueDate) {
      const days = daysUntil(balances.nextDueDate);
      items.push({
        id: "rent-next-due",
        title: "Next rent due",
        meta: locale.formatDate(String(balances.nextDueDate).slice(0, 10)),
        href: "/tenant/rent",
        badge:
          days != null && days <= 7
            ? days < 0
              ? "Overdue"
              : days === 0
                ? "Due today"
                : `${days}d`
            : "Upcoming",
        badgeTone:
          days != null && days <= 0
            ? "critical"
            : days != null && days <= 7
              ? "warning"
              : "info",
      });
    }
    return items;
  }, [showRent, rentQuery.data, locale]);

  const signatureAlerts = useMemo<TenantAlertItem[]>(() => {
    return comparisonReports
      .filter(
        (report) =>
          (report.status === "under_review" ||
            report.status === "awaiting_signatures") &&
          !report.tenantSignature,
      )
      .map((report) => ({
        id: `sig-${report.id}`,
        title: report.title || "Comparison report",
        meta: "Signature required",
        href: `/tenant/comparison-reports/${report.id}`,
        badge: "Sign",
        badgeTone: "action" as const,
      }));
  }, [comparisonReports]);

  const tenancyAlerts = useMemo<TenantAlertItem[]>(() => {
    const tenancy = tenancyData?.tenancy;
    if (!tenancy?.leaseEndDate) return [];
    const days = daysUntil(tenancy.leaseEndDate);
    if (days == null || days < 0 || days > LEASE_ALERT_DAYS) return [];
    return [
      {
        id: "lease-ending",
        title: "Lease ending soon",
        meta: `Ends ${locale.formatDate(tenancy.leaseEndDate)}${
          days === 0 ? " · today" : ` · ${days} day${days === 1 ? "" : "s"} left`
        }`,
        href: "/tenant/home",
        badge: `${days}d`,
        badgeTone: days <= 14 ? "warning" : "info",
      },
    ];
  }, [tenancyData, locale]);

  const totalAlerts =
    inspectionAlerts.length +
    requestAlerts.length +
    rentAlerts.length +
    signatureAlerts.length +
    tenancyAlerts.length;

  const firstName =
    user?.firstName || user?.email?.split("@")[0] || "there";

  if (isLoading) {
    return (
      <div className={cn(pagePad, "space-y-4 md:space-y-6 min-w-0")}>
        <Skeleton className="h-8 md:h-12 w-48 md:w-64" />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
        <Skeleton className="h-64" />
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
          <Skeleton className="h-48" />
          <Skeleton className="h-48" />
        </div>
      </div>
    );
  }

  if (!tenancyData) {
    return (
      <div className={cn(pagePad, "min-w-0")}>
        <Card>
          <CardHeader>
            <CardTitle>No Tenancy Found</CardTitle>
            <CardDescription>
              You don&apos;t have an active tenancy assigned. Please contact your
              property manager.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  const { tenancy, property, block } = tenancyData;
  const rentBalances = rentQuery.data?.balances || {};
  const arrearsMinor = Number(rentBalances.arrearsMinor) || 0;
  const notesDisplay = tenancy.notes ? formatNotes(tenancy.notes) : null;
  const propertySubtitle = [property?.name, property?.address]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className={cn(pagePad, "space-y-4 md:space-y-6 min-w-0")}>
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbPage>Home</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <div>
        <h1
          className="text-xl md:text-2xl lg:text-3xl font-bold"
          data-testid="text-welcome"
        >
          Welcome, {firstName}
        </h1>
        <p className="text-sm md:text-base text-muted-foreground mt-1">
          {propertySubtitle || "Manage your property and requests"}
        </p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
        <MetricSummaryCard
          label="Open alerts"
          value={totalAlerts}
          subLabel={totalAlerts === 0 ? "All clear" : "Needs attention"}
          tone={totalAlerts > 0 ? "action" : "success"}
          icon={ClipboardCheck}
          testId="metric-open-alerts"
        />
        {showRent ? (
          <MetricSummaryCard
            label={arrearsMinor > 0 ? "Arrears" : "Next rent due"}
            value={
              arrearsMinor > 0
                ? formatGbpMinor(arrearsMinor)
                : rentBalances.nextDueDate
                  ? String(rentBalances.nextDueDate).slice(0, 10)
                  : "—"
            }
            subLabel={
              arrearsMinor > 0
                ? "Overdue balance"
                : rentBalances.nextDueDate
                  ? "Upcoming"
                  : "No due date"
            }
            tone={arrearsMinor > 0 ? "critical" : "primary"}
            icon={PoundSterling}
            testId="metric-rent"
          />
        ) : null}
        <MetricSummaryCard
          label="Inspections"
          value={inspectionAlerts.length}
          subLabel={
            inspectionAlerts.length === 0 ? "Nothing pending" : "Pending action"
          }
          tone={inspectionAlerts.length > 0 ? "warning" : "muted"}
          icon={ClipboardCheck}
          testId="metric-inspections"
        />
        {showRequests ? (
          <MetricSummaryCard
            label="Open requests"
            value={requestAlerts.length}
            subLabel={
              requestAlerts.length === 0 ? "No open cases" : "In progress"
            }
            tone={requestAlerts.length > 0 ? "info" : "muted"}
            icon={Wrench}
            testId="metric-requests"
          />
        ) : null}
      </div>

      <TenantHomeAlerts
        inspections={inspectionAlerts}
        requests={requestAlerts}
        rent={rentAlerts}
        signatures={signatureAlerts}
        tenancy={tenancyAlerts}
        showRequests={showRequests}
        showRent={showRent}
        totalAlerts={totalAlerts}
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6 min-w-0">
        <Card className="min-w-0 surface-glass-panel surface-glass-hover">
          <CardHeader className="pb-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2 bg-primary/10 rounded-lg shrink-0">
                <Home className="h-5 w-5 text-primary" />
              </div>
              <CardTitle className={textTruncate}>Your Property</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="min-w-0">
              <div className="text-sm text-muted-foreground">Property Name</div>
              <div
                className={cn("font-semibold text-lg", textBreak)}
                data-testid="text-property-name"
              >
                {property?.name}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-sm text-muted-foreground flex items-center gap-2">
                <MapPin className="h-4 w-4 shrink-0" />
                Address
              </div>
              <div
                className={cn("font-medium", textBreak)}
                data-testid="text-property-address"
              >
                {property?.address}
              </div>
            </div>
            {property?.sqft ? (
              <div>
                <div className="text-sm text-muted-foreground">Square Footage</div>
                <div className="font-medium">
                  {property.sqft.toLocaleString()} sq ft
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>

        {block ? (
          <Card className="min-w-0 surface-glass-panel surface-glass-hover">
            <CardHeader className="pb-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 bg-primary/10 rounded-lg shrink-0">
                  <Building2 className="h-5 w-5 text-primary" />
                </div>
                <CardTitle className={textTruncate}>Building Complex</CardTitle>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <div className="text-sm text-muted-foreground">Block Name</div>
                <div
                  className={cn("font-semibold text-lg", textBreak)}
                  data-testid="text-block-name"
                >
                  {block.name}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-sm text-muted-foreground flex items-center gap-2">
                  <MapPin className="h-4 w-4 shrink-0" />
                  Address
                </div>
                <div
                  className={cn("font-medium", textBreak)}
                  data-testid="text-block-address"
                >
                  {block.address}
                </div>
              </div>
            </CardContent>
          </Card>
        ) : null}

        <Card className={cn("min-w-0 surface-glass-panel surface-glass-hover", block ? "md:col-span-2" : "")}>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-3 min-w-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="p-2 bg-primary/10 rounded-lg shrink-0">
                  <Calendar className="h-5 w-5 text-primary" />
                </div>
                <CardTitle className={textTruncate}>Tenancy Details</CardTitle>
              </div>
              <StatusBadge
                tone={tenancy.isActive ? "success" : "muted"}
                appearance="solid"
                testId="badge-tenancy-status"
              >
                {tenancy.isActive ? "Active" : "Inactive"}
              </StatusBadge>
            </div>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6">
              <div>
                <div className="text-sm text-muted-foreground">Lease Start</div>
                <div className="font-semibold" data-testid="text-lease-start">
                  {tenancy.leaseStartDate
                    ? locale.formatDate(tenancy.leaseStartDate)
                    : "Not specified"}
                </div>
              </div>
              <div>
                <div className="text-sm text-muted-foreground">Lease End</div>
                <div className="font-semibold" data-testid="text-lease-end">
                  {tenancy.leaseEndDate
                    ? locale.formatDate(tenancy.leaseEndDate)
                    : "Not specified"}
                </div>
              </div>
              {tenancy.monthlyRent ? (
                <div>
                  <div className="text-sm text-muted-foreground">Monthly Rent</div>
                  <div className="font-semibold" data-testid="text-monthly-rent">
                    {locale.currencySymbol}
                    {parseFloat(tenancy.monthlyRent).toLocaleString()}
                  </div>
                </div>
              ) : null}
              {tenancy.depositAmount ? (
                <div>
                  <div className="text-sm text-muted-foreground">Deposit</div>
                  <div className="font-semibold">
                    {locale.currencySymbol}
                    {parseFloat(tenancy.depositAmount).toLocaleString()}
                  </div>
                </div>
              ) : null}
            </div>
            {notesDisplay ? (
              <div className={cn("mt-6 p-4 bg-muted rounded-lg", textBreak)}>
                <div className="text-sm text-muted-foreground mb-2">Notes</div>
                <div className="text-sm whitespace-pre-wrap">{notesDisplay}</div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap gap-2" data-testid="tenant-quick-actions">
        {showRent ? (
          <Button variant="outline" size="sm" asChild>
            <Link href="/tenant/rent">
              <PoundSterling className="h-4 w-4 mr-1.5" />
              My Rent
            </Link>
          </Button>
        ) : null}
        {showRequests ? (
          <Button variant="outline" size="sm" asChild>
            <Link
              href={
                communicationsEnabled
                  ? "/tenant/requests/new"
                  : "/tenant/log-request"
              }
            >
              <MessageSquarePlus className="h-4 w-4 mr-1.5" />
              New request
            </Link>
          </Button>
        ) : null}
        <Button variant="outline" size="sm" asChild>
          <Link href="/tenant/inspections">
            <ClipboardCheck className="h-4 w-4 mr-1.5" />
            My Inspections
          </Link>
        </Button>
        {showRequests ? (
          <Button variant="outline" size="sm" asChild>
            <Link href="/tenant/requests">
              <Wrench className="h-4 w-4 mr-1.5" />
              My Requests
            </Link>
          </Button>
        ) : null}
      </div>
    </div>
  );
}
