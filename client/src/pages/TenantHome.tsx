import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  ArrowRight,
  Bell,
  Building2,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Home,
  MapPin,
  Plus,
  PoundSterling,
  Wrench,
} from "lucide-react";
import {
  TenantBand,
  TenantEmpty,
  TenantLoading,
  TenantPage,
  TenantPropertyArt,
  TenantQuickLink,
} from "@/components/tenant/tenantUi";
import {
  TenantHomeAlerts,
  type TenantAlertItem,
} from "@/components/tenant/TenantHomeAlerts";
import { useAuth } from "@/hooks/useAuth";
import { useEntitlement } from "@/hooks/useEntitlement";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import { useLocale } from "@/contexts/LocaleContext";
import { apiRequest } from "@/lib/queryClient";
import {
  countOverdueCharges,
  leaseProgress,
  leaseRemainingLabel,
  tenantRentBucket,
} from "@/lib/tenantPortalRent";
import { formatInspectionType } from "@shared/inspectionLabels";
import { formatGbpMinor } from "@shared/rentSchema";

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

function daysLate(dateValue: string | Date | null | undefined): number {
  const days = daysUntil(dateValue);
  if (days == null) return 0;
  return Math.max(0, -days);
}

function chargeOutstanding(charge: { amountMinor?: number; allocatedMinor?: number }) {
  return Math.max(0, (Number(charge.amountMinor) || 0) - (Number(charge.allocatedMinor) || 0));
}

function chargeLabel(type: string | null | undefined) {
  const value = String(type || "Rent").replace(/_/g, " ").trim();
  return value.charAt(0).toUpperCase() + value.slice(1);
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
  const { data: entitlement } = useEntitlement();
  const {
    rentalsEnabled,
    maintenanceEnabled,
    communicationsEnabled,
  } = useCompanyModules();

  const showRequests = communicationsEnabled || maintenanceEnabled;
  const showRent = rentalsEnabled;

  const tenancyQuery = useQuery<any>({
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
    // Closed while the account is locked; asking anyway would pop up a message on every visit.
    enabled: !!entitlement && !entitlement.locked,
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
          why: "This inspection is waiting for you to complete it.",
          href: `/tenant/inspections/${inspection.id}/capture`,
          badge: inspection.status === "in_progress" ? "In progress" : "Assigned",
          actionLabel: inspection.status === "in_progress" ? "Continue" : "Start",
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
          why: "The report can't be finalised until you review and sign it.",
          href: `/tenant/inspection-review/${inspection.id}`,
          badge: "Review",
          actionLabel: "Review and sign",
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
          actionLabel: "Open",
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
        actionLabel: "Open",
      }));
  }, [
    showRequests,
    communicationsEnabled,
    casesQuery.data,
    maintenanceRequests,
  ]);

  const overdueCharges = useMemo(() => {
    const charges = [...(rentQuery.data?.charges || [])].filter(
      (charge: any) => tenantRentBucket(charge.status, charge.dueDate) === "overdue",
    );
    charges.sort(
      (a: any, b: any) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime(),
    );
    return charges;
  }, [rentQuery.data]);

  const overdueChargeCount = countOverdueCharges(rentQuery.data?.charges || []);

  const rentAlerts = useMemo<TenantAlertItem[]>(() => {
    if (!showRent) return [];
    return overdueCharges.map((charge: any) => {
      const late = daysLate(charge.dueDate);
      const dueLabel = charge.dueDate
        ? locale.formatDate(String(charge.dueDate).slice(0, 10))
        : "Due date not set";
      return {
        id: `rent-${charge.id}`,
        title: `${chargeLabel(charge.type)} · ${formatGbpMinor(chargeOutstanding(charge) || charge.amountMinor)}`,
        meta: `Was due ${dueLabel}`,
        href: "/tenant/rent",
        badge: late === 1 ? "1 day late" : `${late} days late`,
        actionLabel: "View My Rent",
      } satisfies TenantAlertItem;
    });
  }, [showRent, overdueCharges, locale]);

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
        why: "The report can't be finalised until you sign it.",
        href: `/tenant/comparison-reports/${report.id}`,
        badge: "Signature required",
        actionLabel: "Review and sign",
      }));
  }, [comparisonReports]);

  const tenancyAlerts = useMemo<TenantAlertItem[]>(() => {
    const tenancy = tenancyQuery.data?.tenancy;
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
        why: "Your lease end date is coming up.",
        href: "/tenant/home",
        badge: `${days}d`,
        actionLabel: "View tenancy",
      },
    ];
  }, [tenancyQuery.data, locale]);

  const totalAlerts =
    inspectionAlerts.length +
    requestAlerts.length +
    rentAlerts.length +
    signatureAlerts.length +
    tenancyAlerts.length;

  const firstName =
    user?.firstName || user?.email?.split("@")[0] || "there";

  if (tenancyQuery.isLoading) {
    return <TenantLoading variant="home" onRetry={() => tenancyQuery.refetch()} />;
  }

  if (!tenancyQuery.data) {
    return (
      <TenantPage>
        <TenantEmpty
          icon={<Home className="h-5 w-5" />}
          title="No tenancy found"
          description="You don’t have an active tenancy assigned. Please contact your property manager."
        />
      </TenantPage>
    );
  }

  const { tenancy, property, block } = tenancyQuery.data;
  const rentBalances = rentQuery.data?.balances || {};
  const arrearsMinor = Number(rentBalances.arrearsMinor) || 0;
  const notesDisplay = tenancy.notes ? formatNotes(tenancy.notes) : null;
  const progress = leaseProgress(tenancy.leaseStartDate, tenancy.leaseEndDate);
  const newRequestHref = communicationsEnabled
    ? "/tenant/requests/new"
    : "/tenant/log-request";
  const nextDueDate = rentBalances.nextDueDate || rentQuery.data?.nextDueDate;
  const nextCharge = (rentQuery.data?.charges || []).find((charge: any) => {
    if (!nextDueDate) return false;
    return String(charge.dueDate).slice(0, 10) === String(nextDueDate).slice(0, 10);
  });
  const nextAmountMinor =
    nextCharge != null
      ? chargeOutstanding(nextCharge) || nextCharge.amountMinor
      : rentQuery.data?.monthlyRentMinor;
  const money = (value: string | number | null | undefined) => {
    if (value == null || value === "") return "—";
    const amount = typeof value === "number" ? value : parseFloat(String(value));
    if (Number.isNaN(amount)) return "—";
    return `${locale.currencySymbol}${amount.toLocaleString()}`;
  };

  return (
    <TenantPage>
      <section className="tp-hero">
        <div className="flex min-w-0 items-center gap-3.5">
          <div className="tp-hero-icon">
            <Home className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <h1 className="tp-hero-title" data-testid="text-welcome">
              Welcome, {firstName}
            </h1>
            {totalAlerts > 0 ? (
              <button
                type="button"
                className="tp-hal"
                onClick={() => document.getElementById("needs-attention")?.scrollIntoView({ behavior: "smooth" })}
              >
                <Bell className="h-4 w-4" />
                <span>
                  <b>
                    {totalAlerts} open alert{totalAlerts === 1 ? "" : "s"}
                  </b>{" "}
                  need your attention
                </span>
                <ChevronDown className="h-4 w-4" />
              </button>
            ) : (
              <p className="tp-subtitle">{property?.name || "Manage your property and requests"}</p>
            )}
          </div>
        </div>
        {showRequests ? (
          <Link href={newRequestHref} className="tp-btn tp-btn-pri">
            <Plus className="h-4 w-4" />
            New Request
          </Link>
        ) : null}
      </section>

      <TenantBand icon={<Home className="h-5 w-5" />} title="Your home" subtitle="Property, tenancy and shortcuts">
        <div className="yh-g">
          <div className="tp-card yh-p">
            <div className="yh-top">
              <div className="yh-tx">
                <p className="hc-k">Your Property</p>
                <p className="yh-n" data-testid="text-property-name">
                  {property?.name}
                </p>
                <p className="hc-addr" data-testid="text-property-address">
                  <MapPin className="h-4 w-4 shrink-0" />
                  {property?.address}
                </p>
                <span className="yh-a">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {tenancy.isActive ? "Active tenancy" : "Inactive tenancy"}
                </span>
              </div>
              <TenantPropertyArt />
            </div>
            <div className="yh-d">
              <p className="yh-td">Tenancy Details</p>
              <dl className="yh-st">
                <div>
                  <dt>Monthly rent</dt>
                  <dd data-testid="text-monthly-rent">{money(tenancy.monthlyRent)}</dd>
                </div>
                <div>
                  <dt>Deposit</dt>
                  <dd>{money(tenancy.depositAmount)}</dd>
                </div>
                <div>
                  <dt>Lease start</dt>
                  <dd data-testid="text-lease-start">
                    {tenancy.leaseStartDate ? locale.formatDate(tenancy.leaseStartDate) : "Not specified"}
                  </dd>
                </div>
                <div>
                  <dt>Lease end</dt>
                  <dd data-testid="text-lease-end">
                    {tenancy.leaseEndDate ? locale.formatDate(tenancy.leaseEndDate) : "Not specified"}
                  </dd>
                </div>
              </dl>
              {progress ? (
                <div className="yh-lb">
                  <div className="yh-lr">
                    <span>Lease</span>
                    <b>
                      {tenancy.leaseEndDate
                        ? leaseRemainingLabel(
                            tenancy.leaseEndDate,
                            locale.formatDate(tenancy.leaseEndDate),
                          )
                        : "Not specified"}
                    </b>
                  </div>
                  <div
                    className="hc-bar"
                    role="progressbar"
                    aria-label="Lease time used"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(progress.percent)}
                  >
                    <span style={{ width: `${progress.percent}%` }} />
                  </div>
                </div>
              ) : null}
              {block ? (
                <div className="tp-home-extra">
                  <p className="flex items-center gap-2 text-sm font-semibold">
                    <Building2 className="h-4 w-4" />
                    <span data-testid="text-block-name">{block.name}</span>
                  </p>
                  <p className="tp-subtitle" data-testid="text-block-address">
                    {block.address}
                  </p>
                </div>
              ) : null}
              {notesDisplay ? (
                <div className="tp-home-extra whitespace-pre-wrap text-sm">{notesDisplay}</div>
              ) : null}
            </div>
          </div>

          {showRent ? (
            <div className="tp-card yh-r">
              <div className="yh-rh">
                <div className="tp-card-icon" style={{ background: "#FCDDDF", color: "#B91C22" }}>
                  <PoundSterling className="h-4 w-4" />
                </div>
                <p className="tp-card-title">{arrearsMinor > 0 ? "Arrears" : "Rent"}</p>
              </div>
              <div className="yh-am">
                <p className={arrearsMinor > 0 ? "yh-v" : "yh-v is-clear"}>
                  {arrearsMinor > 0 ? formatGbpMinor(arrearsMinor) : formatGbpMinor(0)}
                </p>
                <p className="s">{arrearsMinor > 0 ? "Overdue balance" : "No overdue balance"}</p>
              </div>
              <div className="yh-nx">
                <div>
                  <p className="s">Next payment</p>
                  <p className="t">
                    {nextDueDate ? locale.formatDate(String(nextDueDate).slice(0, 10)) : "—"}
                  </p>
                </div>
                <p className="t">{nextAmountMinor != null ? formatGbpMinor(Number(nextAmountMinor) || 0) : "—"}</p>
              </div>
              <Link href="/tenant/rent" className="tp-btn tp-btn-soft w-full">
                View My Rent
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          ) : null}
        </div>

        <div className="yh-q" data-testid="tenant-quick-actions" role="group" aria-label="Quick links">
          <div className="ptiles">
            {showRent ? (
              <TenantQuickLink
                href="/tenant/rent"
                label="My Rent"
                detail={overdueChargeCount > 0 ? `${overdueChargeCount} overdue` : "Account up to date"}
                icon={<PoundSterling className="h-4 w-4" />}
                bg="#FCDDDF"
                fg="#A81E24"
                ac="#EC6A6F"
              />
            ) : null}
            {showRequests ? (
              <TenantQuickLink
                href={newRequestHref}
                label="New Request"
                detail="Report a repair"
                icon={<Plus className="h-4 w-4" />}
                bg="#CFF4F1"
                fg="#025E59"
                ac="#03B5AD"
              />
            ) : null}
            <TenantQuickLink
              href="/tenant/inspections"
              label="My Inspections"
              detail={inspectionAlerts.length ? `${inspectionAlerts.length} pending` : "Nothing pending"}
              icon={<ClipboardCheck className="h-4 w-4" />}
              bg="#E5E2FC"
              fg="#3F3699"
              ac="#6C63D9"
            />
            {showRequests ? (
              <TenantQuickLink
                href="/tenant/requests"
                label="My Requests"
                detail={requestAlerts.length ? `${requestAlerts.length} open` : "No open cases"}
                icon={<Wrench className="h-4 w-4" />}
                bg="#DCE5F0"
                fg="#013765"
                ac="#013765"
              />
            ) : null}
          </div>
        </div>
      </TenantBand>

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
    </TenantPage>
  );
}
