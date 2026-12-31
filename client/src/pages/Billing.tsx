import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearch } from "wouter";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Loader2,
  AlertCircle,
  ExternalLink,
  Building2,
  Users,
  Receipt,
  CreditCard,
  MessageSquare,
  Check,
} from "lucide-react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { pagePad } from "@/lib/responsive";
import { PageHeader } from "@/components/PageHeader";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
  COMPANY_MODULE_META,
  companyModuleAccessFromPlan,
  isAiInspectionsPlanCode,
  type CatalogModuleFlag,
  type CompanyModuleKey,
} from "@shared/companyModules";
import { ManagedUnitBillingPanel, useManagedOverview } from "@/components/ManagedUnitBillingPanel";
import { formatBillingDateUtcLocale } from "@shared/billingClock";
import { AutoTopupCard } from "@/components/billing/AutoTopupCard";
import { formatGbp, refreshBilling, usePublicPricing } from "@/lib/billing";
import { useAuth } from "@/hooks/useAuth";

const PLAN_LABELS: Record<string, string> = {
  pm_essentials: "Essentials",
  pm_professional: "Professional",
  pm_business: "Business",
  pm_enterprise: "Enterprise",
  ai_payg: "Pay as you go",
  ai_inspector: "Inspector",
  ai_team: "Team",
  ai_high_volume: "High volume",
};

/** Operators are priced by managed unit; only inspection companies choose a plan here. */
const PLAN_TAB = "ai_inspections";
const PAYG_PLAN = "ai_payg";

/** Same order as Settings → Internal Modules. */
const PLAN_CARD_MODULE_ORDER: CompanyModuleKey[] = [
  "tenancies",
  "rentals",
  "compliance",
  "maintenance",
  "hmo_compliance",
];

/** Internal Modules included on a plan (excludes add-ons until purchased). */
function planIncludedModuleLines(
  modulesJson?: Record<string, CatalogModuleFlag> | null,
): Array<{ key: string; label: string }> {
  const access = companyModuleAccessFromPlan(modulesJson, { hmoAddon: false });
  if (!access) return [];
  return PLAN_CARD_MODULE_ORDER.filter((key) => access[key].reason === "included").map((key) => ({
    key,
    label: COMPANY_MODULE_META[key].label,
  }));
}

function perCreditLabel(amountMinor: number, quantity: number) {
  if (!quantity) return null;
  const per = amountMinor / quantity / 100;
  return `£${per % 1 === 0 ? per.toFixed(0) : per.toFixed(2)} / credit`;
}

type CatalogPlan = {
  code: string;
  tab: string;
  name: string;
  description?: string | null;
  popular?: boolean;
  enquireOnly?: boolean;
  maxProperties?: number | null;
  maxUsers?: number | null;
  monthlyInspections?: number | null;
  yearlyInspections?: number | null;
  smsPerYear?: number | null;
  modulesJson?: Record<string, CatalogModuleFlag> | null;
  prices?: Array<{ cycle: string; amountMinor: number }>;
};

type CatalogAddon = {
  code: string;
  name: string;
  description?: string | null;
  kind?: string;
  monthlyAmountMinor?: number | null;
  yearlyAmountMinor?: number | null;
  availableOnPlansJson?: string[] | null;
  includedFreeOnPlansJson?: string[] | null;
};

type TopupPack = {
  code: string;
  kind: string;
  name: string;
  quantity: number;
  amountMinor: number;
};

function planLabel(code?: string | null, fallbackName?: string | null) {
  if (fallbackName) return fallbackName;
  if (!code) return "No plan";
  return PLAN_LABELS[code] || code.replace(/^pm_|^ai_/, "").replace(/_/g, " ");
}

const PAYMENT_ISSUE_STATUSES = new Set(["past_due", "unpaid", "grace", "grace_expired", "read_only"]);

/** Billing periods are exact instants, so show the same calendar day to everyone. */
const billingDate = (value?: string | null) =>
  value ? formatBillingDateUtcLocale(value, "en-GB").replace(" UTC", "") : null;

function statusMeta(status?: string | null) {
  const s = (status || "unknown").toLowerCase();
  // Legacy "trialing" (purchase trial removed) is shown as Active.
  if (s === "active" || s === "trialing") {
    return {
      label: "Active",
      className: "bg-emerald-500/15 text-emerald-700 border-emerald-500/25 dark:text-emerald-400",
    };
  }
  if (s === "incomplete" || s === "incomplete_expired") {
    return {
      label: "Setup incomplete",
      className: "bg-amber-500/15 text-amber-800 border-amber-500/30 dark:text-amber-400",
    };
  }
  if (PAYMENT_ISSUE_STATUSES.has(s)) {
    return {
      label: s === "read_only" || s === "grace_expired" ? "Read-only" : "Payment issue",
      className: "bg-destructive/15 text-destructive border-destructive/30",
    };
  }
  if (s === "canceled" || s === "cancelled") {
    return {
      label: "Cancelled",
      className: "bg-muted text-muted-foreground border-border",
    };
  }
  return {
    label: status || "Unknown",
    className: "bg-secondary text-secondary-foreground border-border",
  };
}

export default function Billing() {
  const { user } = useAuth();
  const search = useSearch();
  const { toast } = useToast();
  const [portalBusy, setPortalBusy] = useState(false);
  const [checkoutBusy, setCheckoutBusy] = useState<string | null>(null);
  const [topupBusy, setTopupBusy] = useState<string | null>(null);
  const [billingCycle, setBillingCycle] = useState<"monthly" | "yearly">("monthly");
  const [cycleTouched, setCycleTouched] = useState(false);
  const [keepPlanBusy, setKeepPlanBusy] = useState(false);

  const {
    data: balance,
    isLoading: balanceLoading,
    isError: balanceError,
    isFetching: balanceFetching,
    refetch: refetchBalance,
  } = useQuery<any>({
    queryKey: ["/api/billing/inspection-balance"],
    retry: false,
  });

  const { data: v2, refetch: refetchV2 } = useQuery<{
    subscription: any;
    settings: any;
    balances: { inspection: number; sms: number; total: number };
    selfServeEnabled: boolean;
    partnerOwnDiscount?: {
      eligible: boolean;
      percentOff: number;
      attached: boolean;
      couponId?: string;
    } | null;
  }>({
    queryKey: ["/api/billing/v2/subscription"],
    queryFn: async () => (await apiRequest("GET", "/api/billing/v2/subscription")).json(),
    retry: false,
  });

  const partnerDiscountPct =
    v2?.partnerOwnDiscount?.eligible && v2.partnerOwnDiscount.percentOff > 0
      ? v2.partnerOwnDiscount.percentOff
      : 0;
  const partnerDiscountActive = partnerDiscountPct > 0;
  const discountedMinor = (amountMinor: number) =>
    Math.round((amountMinor * (100 - partnerDiscountPct)) / 100);

  // Match the toggle to an existing subscription cycle once; keep monthly for new orgs.
  useEffect(() => {
    if (cycleTouched) return;
    const subCycle = v2?.subscription?.cycle;
    if (subCycle === "monthly" || subCycle === "yearly") {
      setBillingCycle(subCycle);
    }
  }, [v2?.subscription?.cycle, cycleTouched]);

  // After Stripe redirect: confirm session server-side (webhooks often missing on localhost)
  useEffect(() => {
    const params = new URLSearchParams(search);
    const sessionId = params.get("session_id");
    const checkoutOk = params.get("checkout") === "success";
    const topupOk = params.get("topup") === "success";
    if (!sessionId || (!checkoutOk && !topupOk)) {
      if (checkoutOk || topupOk) {
        toast({
          title: "Returning from checkout",
          description: "Confirming payment… if status stays incomplete, start checkout again.",
        });
      }
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await apiRequest("POST", "/api/billing/v2/checkout/confirm", { sessionId });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) throw new Error(data.message || "Confirm failed");
        await refreshBilling();
        toast({
          title: topupOk ? "Top-up complete" : "Subscription activated",
          description:
            data?.subscription?.status === "trialing"
              ? "Your trial is active and plan credits have been applied."
              : "Your billing status has been updated.",
        });
        window.history.replaceState({}, "", "/billing");
      } catch (e: any) {
        if (cancelled) return;
        toast({
          title: "Could not confirm checkout",
          description: e.message || "Try Manage billing or start checkout again.",
          variant: "destructive",
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const { data: invoicesData } = useQuery<{
    invoices: Array<{
      id: string;
      number: string | null;
      status: string | null;
      amountPaid: number;
      currency: string;
      created: number;
      hostedInvoiceUrl: string | null;
    }>;
  }>({
    queryKey: ["/api/billing/v2/invoices"],
    queryFn: async () => (await apiRequest("GET", "/api/billing/v2/invoices")).json(),
    retry: false,
  });

  const { data: topupPacks } = useQuery<{ packs: TopupPack[] }>({
    queryKey: ["/api/billing/v2/topup-packs"],
    queryFn: async () => {
      const res = await fetch("/api/billing/v2/topup-packs", { credentials: "include" });
      return res.ok ? res.json() : { packs: [] };
    },
  });

  const { data: limits } = useQuery<{
    propertyMax: number | null;
    userMax: number | null;
    plan: any;
    subscription: any;
  }>({
    queryKey: ["/api/billing/v2/limits"],
    queryFn: async () => (await apiRequest("GET", "/api/billing/v2/limits")).json(),
    retry: false,
  });

  const isManagedUnitBilling =
    v2?.subscription?.pricingModel === "managed_unit" ||
    v2?.subscription?.planCode === "pm_managed_unit" ||
    limits?.subscription?.pricingModel === "managed_unit" ||
    limits?.subscription?.planCode === "pm_managed_unit";
  const isInspectionCompany =
    !isManagedUnitBilling &&
    (isAiInspectionsPlanCode(v2?.subscription?.planCode) ||
      v2?.subscription?.customerSegment === "inspection_company");
  const isOperatorBilling = Boolean(v2 || limits) && !isInspectionCompany;
  const isOwner = user?.role === "owner";
  const { data: overview } = useManagedOverview(isOperatorBilling);
  const managedPricing = overview?.managed ? overview.pricing : null;
  const { data: publicPricing } = usePublicPricing();

  const { data: status } = useQuery<{
    photosPerCredit: number;
    enquireCalendlyUrl?: string;
  }>({
    queryKey: ["/api/billing/self-serve-status"],
    queryFn: async () => (await apiRequest("GET", "/api/billing/self-serve-status")).json(),
  });

  const { data: catalog, isLoading: catalogLoading } = useQuery<{
    plans: CatalogPlan[];
    prices?: Array<{ planCode: string; cycle: string; amountMinor: number }>;
    addons?: CatalogAddon[];
  }>({
    queryKey: ["/api/billing/catalog", PLAN_TAB, billingCycle],
    queryFn: async () => {
      const res = await fetch(
        `/api/billing/catalog?tab=${PLAN_TAB}&cycle=${encodeURIComponent(billingCycle)}`,
        { credentials: "include", cache: "no-store" },
      );
      if (res.status === 404) return { plans: [], addons: [] };
      if (!res.ok) throw new Error("Failed to load catalog");
      return res.json();
    },
  });

  const plans = useMemo(() => {
    const list = catalog?.plans || [];
    const prices = catalog?.prices || [];
    return list
      .filter((p) => p.tab === PLAN_TAB || !p.tab)
      .map((p) => ({
        ...p,
        prices: prices.filter((pr) => pr.planCode === p.code),
      }));
  }, [catalog]);

  const allInspectionPacks = useMemo(
    () => (topupPacks?.packs || []).filter((p) => p.kind === "inspection"),
    [topupPacks],
  );
  const allSmsPacks = useMemo(
    () => (topupPacks?.packs || []).filter((p) => p.kind === "sms"),
    [topupPacks],
  );

  async function openPortal() {
    setPortalBusy(true);
    try {
      const res = await apiRequest("POST", "/api/billing/v2/portal", {
        returnUrl: `${window.location.origin}/billing`,
      });
      const data = await res.json();
      if (data.url) window.location.href = data.url;
    } catch (e: any) {
      toast({
        title: "Billing portal unavailable",
        description: e.message || "Try again later",
        variant: "destructive",
      });
    } finally {
      setPortalBusy(false);
    }
  }

  async function startCheckout(planCode: string) {
    setCheckoutBusy(planCode);
    if (planCode === PAYG_PLAN) {
      // A one-off pack, not a subscription.
      await startTopup("payg_10");
      setCheckoutBusy(null);
      return;
    }
    try {
      // Existing subscribers change in-place (proration). New Checkout would fail / duplicate.
      const canChangeInPlace =
        !!v2?.subscription?.stripeSubscriptionId &&
        !!v2.subscription.planCode &&
        v2.subscription.planCode !== "pending" &&
        (v2.subscription.status === "active" || v2.subscription.status === "trialing");

      if (canChangeInPlace) {
        const res = await apiRequest("POST", "/api/billing/v2/change-plan", {
          planCode,
          cycle: billingCycle,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || "Plan change failed");
        await Promise.all([
          refetchV2(),
          refetchBalance(),
          queryClient.invalidateQueries({ queryKey: ["/api/billing/v2/limits"] }),
          queryClient.invalidateQueries({ queryKey: ["/api/organizations"] }),
          queryClient.invalidateQueries({ queryKey: ["/api/marketplace/my-modules"] }),
          queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] }),
        ]);
        if (data.mode === "upgrade_confirmed") {
          toast({
            title: "Plan upgraded",
            description:
              "Your new plan and its extra credits are active now. The charge is in your invoices below.",
          });
        } else if (data.mode === "downgrade_canceled") {
          toast({ title: "Plan change cancelled", description: "You are staying on your current plan." });
        } else if (data.mode === "upgrade_pending_payment") {
          toast({
            title: "Upgrade payment processing",
            description:
              "Your current plan stays active until the upgrade charge succeeds. If it fails, nothing changes.",
          });
        } else if (data.mode === "downgrade_scheduled") {
          toast({
            title: "Downgrade scheduled",
            description: data.effectiveAt
              ? `Your new plan and price start on ${billingDate(data.effectiveAt)}. Nothing changes before then.`
              : "Your new plan takes effect at the end of the current billing period.",
          });
        } else {
          toast({ title: "Plan updated" });
        }
        return;
      }

      const res = await apiRequest("POST", "/api/billing/v2/checkout", {
        planCode,
        cycle: billingCycle,
        successUrl: `${window.location.origin}/billing?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${window.location.origin}/billing#plans`,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Checkout failed");
      if (data.url) window.location.href = data.url;
    } catch (e: any) {
      toast({
        title: "Plan change failed",
        description: e.message || "Try again later",
        variant: "destructive",
      });
    } finally {
      setCheckoutBusy(null);
    }
  }

  async function keepCurrentPlan() {
    setKeepPlanBusy(true);
    try {
      await apiRequest("POST", "/api/billing/v2/change-plan/cancel-scheduled");
      await refreshBilling();
      toast({ title: "Plan change cancelled", description: "You are staying on your current plan." });
    } catch (e: any) {
      toast({ title: "Could not cancel the change", description: e.message, variant: "destructive" });
    } finally {
      setKeepPlanBusy(false);
    }
  }

  async function startTopup(packCode: string) {
    setTopupBusy(packCode);
    try {
      const res = await apiRequest("POST", "/api/billing/v2/topup-checkout", {
        packCode,
        successUrl: `${window.location.origin}/billing?topup=success&session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${window.location.origin}/billing#topups`,
      });
      const data = await res.json();
      if (data.url) window.location.href = data.url;
    } catch (e: any) {
      toast({
        title: "Top-up failed",
        description: e.message || "Try again later",
        variant: "destructive",
      });
    } finally {
      setTopupBusy(null);
    }
  }

  async function trackEnquire(planCode: string) {
    try {
      await apiRequest("POST", "/api/billing/analytics", {
        eventName: "enquire_click",
        metadata: { planCode, tab: PLAN_TAB, cycle: billingCycle },
      });
    } catch {
      /* non-blocking */
    }
    const url = status?.enquireCalendlyUrl || "https://calendly.com/-nadeemmohammed-/inspect360-demo";
    window.open(url, "_blank", "noopener,noreferrer");
  }

  const isLoading = balanceLoading;

  const inspectionCredits = Number(
    v2?.balances?.inspection ??
    balance?.total ??
    balance?.creditBalance?.total ??
    balance?.totalCredits ??
    balance?.creditsRemaining ??
    balance?.balance ??
      0,
  );
  const smsCredits = Number(v2?.balances?.sms ?? 0);
  const creditsLow = inspectionCredits > 0 && inspectionCredits < 10;
  const creditsEmpty = inspectionCredits < 1;

  const subStatus = v2?.subscription?.status as string | undefined;
  const hasConfirmedPlan =
    !!v2?.subscription &&
    !!v2.subscription.planCode &&
    v2.subscription.planCode !== "pending" &&
    subStatus !== "incomplete" &&
    subStatus !== "incomplete_expired";
  const hasActivePlan =
    hasConfirmedPlan && (subStatus === "active" || subStatus === "trialing");
  const checkoutIncomplete =
    !!v2?.subscription &&
    (subStatus === "incomplete" ||
      subStatus === "incomplete_expired" ||
      v2.subscription.planCode === "pending");
  const planName = hasConfirmedPlan
    ? planLabel(v2?.subscription?.planCode, limits?.plan?.name)
    : "No active plan";
  const statusInfo = statusMeta(subStatus);
  const cycleLabel =
    hasConfirmedPlan && v2?.subscription?.cycle === "monthly"
      ? "Monthly"
      : hasConfirmedPlan && v2?.subscription?.cycle === "yearly"
        ? "Yearly"
        : null;
  const currentPlanCode = hasActivePlan ? v2?.subscription?.planCode : null;
  const pendingPlanCode = (v2?.subscription?.pendingPlanCode as string | undefined) || null;
  const pendingCycle = (v2?.subscription?.pendingCycle as string | undefined) || null;
  const hasPendingUpgrade = Boolean(pendingPlanCode);
  const scheduledPlanCode = (v2?.subscription?.scheduledPlanCode as string | undefined) || null;
  const scheduledCycle = (v2?.subscription?.scheduledCycle as string | undefined) || v2?.subscription?.cycle || null;
  const periodEndDate = billingDate(v2?.subscription?.periodEnd);

  if (isLoading) {
    return (
      <div
        className={cn(
          "billing-page container mx-auto min-w-0 flex items-center justify-center min-h-[50vh]",
          pagePad,
        )}
      >
        <div className="billing-glass-card px-8 py-7 text-center space-y-3">
          <Loader2 className="h-10 w-10 animate-spin mx-auto text-primary" />
          <p className="text-sm text-muted-foreground">Loading billing…</p>
        </div>
      </div>
    );
  }

  return (
    <div className={cn("billing-page container mx-auto min-w-0 space-y-6 md:space-y-8", pagePad)}>
        <PageHeader
          icon={CreditCard}
          title="Billing & subscription"
          titleTestId="text-page-title"
          description={
            isOperatorBilling
              ? "One platform and IVY, your AI property operations employee, priced by the units you manage."
              : "Inspection-company volume pricing. Prices exclude VAT."
          }
          actions={
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {balanceFetching && !balanceLoading ? (
                <span className="text-xs text-muted-foreground flex items-center gap-1.5 mr-1">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Updating
                </span>
              ) : null}
              {isInspectionCompany ? (
                <Button variant="outline" asChild>
                  <a href="#plans">View plans</a>
                </Button>
              ) : isOwner && managedPricing ? (
                <Button variant="outline" asChild>
                  <a href="#capacity">Change plan</a>
                </Button>
              ) : null}
              {isOwner ? (
                <Button onClick={openPortal} disabled={portalBusy}>
                  {portalBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      <ExternalLink className="h-4 w-4 mr-2" />
                      Manage billing
                    </>
                  )}
                </Button>
              ) : null}
            </div>
          }
        />

        {!isOwner ? (
          <p className="billing-glass-banner px-4 py-3 text-sm text-muted-foreground">
            You can see your plan and credits here. Only your organisation's owner can buy credits or change the plan.
          </p>
        ) : null}

        {(creditsLow || creditsEmpty) && (
          <div
            className={cn(
              "billing-glass-banner flex gap-3 px-4 py-3",
              creditsEmpty
                ? "border-destructive/40 bg-destructive/5"
                : "border-amber-500/40 bg-amber-500/5",
            )}
          >
            <AlertCircle
              className={cn(
                "h-5 w-5 shrink-0 mt-0.5",
                creditsEmpty ? "text-destructive" : "text-amber-600",
              )}
            />
            <div className="min-w-0">
                <p
                  className={cn(
                    "font-semibold",
                  creditsEmpty ? "text-destructive" : "text-amber-800 dark:text-amber-400",
                  )}
                >
                {creditsEmpty ? "No inspection credits left" : "Inspection credits running low"}
                </p>
              <p className="text-sm text-muted-foreground mt-0.5">
                  {creditsEmpty
                  ? "AI generation is paused until you top up — offline capture still works."
                  : `${inspectionCredits} credits remaining.`}{" "}
                <a href={isOperatorBilling ? "#extra-inspections" : "#topups"} className="font-medium text-foreground underline underline-offset-2">
                  Buy credits
                </a>
                </p>
            </div>
          </div>
        )}

        {isOperatorBilling ? <ManagedUnitBillingPanel /> : null}

        {partnerDiscountActive && isInspectionCompany ? (
          <div className="billing-glass-banner border-teal-500/30 bg-teal-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-teal-900 dark:text-teal-100">
                Partner licence discount: {partnerDiscountPct}% off
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Your organisation is an active partner. Plan prices below show your partner rate.
                Stripe applies this automatically on checkout, plan changes, and renewals.
              </p>
            </div>
            <Badge className="bg-teal-600/15 text-teal-800 border-teal-600/25 hover:bg-teal-600/15">
              {partnerDiscountPct}% OFF
            </Badge>
          </div>
        ) : null}

        {/* Current plan — inspection companies only */}
        {isInspectionCompany ? (
        <Card className="billing-glass-card">
          <CardContent className="p-4 md:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1.5">
                <p className="text-xs md:text-sm font-medium text-muted-foreground">Current plan</p>
                {hasConfirmedPlan ? (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-xl md:text-2xl font-bold tracking-tight">{planName}</h2>
                      <Badge variant="outline" className={cn("capitalize", statusInfo.className)}>
                        {statusInfo.label}
                      </Badge>
                      {cycleLabel ? (
                        <Badge variant="secondary" className="font-normal">
                          {cycleLabel}
                        </Badge>
                      ) : null}
              </div>
                    {v2?.subscription?.cancelAtPeriodEnd ? (
                      <p className="text-sm text-amber-700 dark:text-amber-400">
                        Cancels {periodEndDate ? `on ${periodEndDate}` : "at the end of the current billing period"}.
                      </p>
                    ) : null}
                    {scheduledPlanCode ? (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5" data-testid="notice-scheduled-plan">
                        <p className="text-sm text-amber-700 dark:text-amber-400">
                          Changes to {planLabel(scheduledPlanCode)}
                          {scheduledCycle ? ` (${scheduledCycle})` : ""}{" "}
                          {periodEndDate ? `on ${periodEndDate}` : "at the end of the current billing period"}. You keep
                          your current plan until then.
                        </p>
                        {isOwner ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={keepCurrentPlan}
                            disabled={keepPlanBusy}
                            data-testid="button-keep-current-plan"
                          >
                            {keepPlanBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Keep my current plan"}
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                    {PAYMENT_ISSUE_STATUSES.has(subStatus || "") && (
                      <p className="text-sm text-destructive font-medium">
                        Payment issue — update your payment method in Manage billing.
                      </p>
                    )}
                    {hasPendingUpgrade ? (
                      <p className="text-sm text-amber-700 dark:text-amber-400">
                        Upgrade to {planLabel(pendingPlanCode)}
                        {pendingCycle ? ` (${pendingCycle})` : ""} is awaiting payment. Your
                        current plan stays active until it succeeds; if payment fails, nothing
                        changes.
                      </p>
                    ) : null}
                  </>
                ) : checkoutIncomplete ? (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-xl md:text-2xl font-bold tracking-tight">
                        Checkout not finished
                      </h2>
                      <Badge variant="outline" className={cn(statusMeta("incomplete").className)}>
                        Setup incomplete
                      </Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      Payment was not completed, so your plan is not active yet. Finish checkout
                      (or start again below) — plan and included credits apply only after Stripe
                      confirms the subscription.
                    </p>
                  </>
                ) : (
                  <>
                    <h2 className="text-xl md:text-2xl font-bold tracking-tight">No active plan</h2>
                    <p className="text-sm text-muted-foreground">
                      Choose a plan below to unlock included credits and limits.
                    </p>
                  </>
                )}
              </div>
              {checkoutIncomplete ? (
                <Button asChild className="shrink-0">
                  <a href="#plans">Complete checkout</a>
                </Button>
              ) : !hasActivePlan ? (
                <Button asChild className="shrink-0">
                  <a href="#plans">Choose a plan</a>
                </Button>
              ) : null}
              </div>
            </CardContent>
          </Card>
        ) : null}

        {/* Summary cards */}
        {isInspectionCompany ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4" data-testid="panel-plan-kpis">
          <Card
            className={cn(
              "billing-glass-card border-l-4",
              creditsEmpty
                ? "border-l-destructive"
                : creditsLow
                  ? "border-l-yellow-500"
                  : "border-l-green-500",
            )}
          >
            <CardContent className="p-3 md:p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs md:text-sm font-medium text-muted-foreground">
                    Inspection credits
                  </p>
                  <p
                    className={cn(
                      "text-xl md:text-2xl font-bold tabular-nums",
                      creditsEmpty
                        ? "text-destructive"
                        : creditsLow
                          ? "text-yellow-600"
                          : "text-green-600",
                    )}
                  >
                    {inspectionCredits}
                  </p>
                  <p className="text-xs text-muted-foreground hidden md:block">For AI inspections</p>
                </div>
              <div
                className={cn(
                    "p-1.5 md:p-2 rounded-full",
                    creditsEmpty
                      ? "bg-destructive/10"
                      : creditsLow
                        ? "bg-yellow-500/10"
                        : "bg-green-500/10",
                )}
              >
                <CreditCard
                  className={cn(
                      "h-4 w-4 md:h-5 md:w-5",
                      creditsEmpty
                        ? "text-destructive"
                        : creditsLow
                          ? "text-yellow-600"
                          : "text-green-600",
                  )}
                />
              </div>
              </div>
            </CardContent>
          </Card>

          <Card className="billing-glass-card border-l-4 border-l-primary">
            <CardContent className="p-3 md:p-4">
              <div className="flex items-center justify-between">
              <div>
                  <p className="text-xs md:text-sm font-medium text-muted-foreground">SMS credits</p>
                  <p className="text-xl md:text-2xl font-bold tabular-nums">{smsCredits}</p>
                  <p className="text-xs text-muted-foreground hidden md:block">For tenant messages</p>
                </div>
                <div className="p-1.5 md:p-2 bg-primary/10 rounded-full">
                  <MessageSquare className="h-4 w-4 md:h-5 md:w-5 text-primary" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="billing-glass-card border-l-4 border-l-primary">
            <CardContent className="p-3 md:p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs md:text-sm font-medium text-muted-foreground">Properties</p>
                  <p className="text-xl md:text-2xl font-bold tabular-nums">
                    {limits?.propertyMax != null ? limits.propertyMax : "—"}
                  </p>
                  <p className="text-xs text-muted-foreground hidden md:block">Plan maximum</p>
                </div>
                <div className="p-1.5 md:p-2 bg-primary/10 rounded-full">
                  <Building2 className="h-4 w-4 md:h-5 md:w-5 text-primary" />
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="billing-glass-card">
            <CardContent className="p-3 md:p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs md:text-sm font-medium text-muted-foreground">Users</p>
                  <p className="text-xl md:text-2xl font-bold tabular-nums">
                    {limits?.userMax != null ? limits.userMax : "—"}
                  </p>
                  <p className="text-xs text-muted-foreground hidden md:block">Plan maximum</p>
                </div>
                <div className="p-1.5 md:p-2 bg-primary/10 rounded-full">
                  <Users className="h-4 w-4 md:h-5 md:w-5 text-primary" />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
        ) : null}

        {balanceError ? (
          <p className="text-sm text-destructive flex items-center gap-1.5">
            <AlertCircle className="h-4 w-4" />
            Could not refresh credit balance
          </p>
        ) : null}

        {/* Plans / pricing — inspection companies only */}
        {isInspectionCompany && !isManagedUnitBilling ? (
        <section id="plans" className="scroll-mt-6 space-y-4">
          <div className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-muted-foreground">
                  Account settings
                </p>
                <h2 className="billing-section-title text-xl md:text-2xl font-bold tracking-tight">
                  Billing &amp; subscription
                </h2>
                <p className="text-sm text-muted-foreground">
                  Inspection-company volume plans. Prices exclude VAT.
                </p>
              </div>
              {hasConfirmedPlan ? (
                <p className="text-sm text-muted-foreground shrink-0">
                  Current subscription:{" "}
                  <span className="font-semibold text-foreground">{planName}</span>
                </p>
              ) : null}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <Tabs value="ai_inspections">
                <TabsList>
                  <TabsTrigger value="ai_inspections">AI Inspections Only</TabsTrigger>
                </TabsList>
              </Tabs>
              <Tabs
                value={billingCycle}
                onValueChange={(v) => {
                  setCycleTouched(true);
                  setBillingCycle(v as typeof billingCycle);
                }}
              >
                <TabsList>
                  <TabsTrigger value="monthly">Monthly</TabsTrigger>
                  <TabsTrigger value="yearly">Yearly</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
          </div>

          {catalogLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          ) : plans.length === 0 ? (
            <Card className="billing-glass-card">
              <CardContent className="py-10 text-center text-muted-foreground text-sm">
                Pricing catalog is not published yet.
              </CardContent>
            </Card>
          ) : (
            <>
              <div
                className="grid gap-3 md:gap-4 md:grid-cols-2 xl:grid-cols-3"
              >
                {plans.map((plan) => {
                  const price =
                    plan.prices?.find((p) => p.cycle === billingCycle) || plan.prices?.[0];
                  const amount = price?.amountMinor ?? 0;
                  const subCycle = (v2?.subscription?.cycle as string | undefined) || null;
                  const isSamePlan =
                    currentPlanCode === plan.code &&
                    (v2?.subscription?.status === "active" ||
                      v2?.subscription?.status === "trialing");
                  const isCurrentCycle = isSamePlan && (subCycle || billingCycle) === billingCycle;
                  const isCycleChange = isSamePlan && !isCurrentCycle;
                  const isPendingTarget = pendingPlanCode === plan.code;
                  const isScheduledTarget = scheduledPlanCode === plan.code && scheduledCycle === billingCycle;
                  const planCta = (() => {
                    if (isCurrentCycle) return "Current plan";
                    if (isScheduledTarget) return periodEndDate ? `Starts ${periodEndDate}` : "Starts next period";
                    if (isPendingTarget || hasPendingUpgrade) {
                      return isPendingTarget ? "Payment pending" : "Upgrade pending";
                    }
                    if (isCycleChange) {
                      return billingCycle === "yearly" ? "Switch to yearly" : "Switch to monthly";
                    }
                    if (plan.enquireOnly) return "Contact sales";
                    return `Choose ${plan.name}`;
                  })();
                  return (
                    <Card
                      key={plan.code}
                      className={cn(
                        "billing-glass-card flex flex-col relative overflow-hidden",
                        plan.popular && "border-primary border-2 shadow-sm",
                        isSamePlan && "ring-2 ring-primary/40",
                        isPendingTarget && "ring-2 ring-amber-500/40",
                      )}
                    >
                      {plan.popular ? (
                        <div className="absolute top-0 right-0">
                          <Badge className="rounded-none rounded-bl-md px-2.5 py-1 text-[10px] tracking-wide uppercase">
                            Recommended
                          </Badge>
                        </div>
                      ) : null}
                      <CardHeader className="pb-3 space-y-2">
                        <div className="flex items-start justify-between gap-2 pr-16">
                          <CardTitle className="text-xl">{plan.name}</CardTitle>
                          <div className="flex flex-wrap gap-1 justify-end">
                            {isSamePlan ? <Badge variant="secondary">Current</Badge> : null}
                            {isPendingTarget ? (
                              <Badge
                                variant="warning"
                              >
                                Pending
                              </Badge>
                            ) : null}
                          </div>
                        </div>
                        <CardDescription>
                          {plan.description || null}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="space-y-4 flex-1">
                        {plan.enquireOnly ? (
                          <p className="text-3xl font-bold tracking-tight">Custom</p>
                        ) : partnerDiscountActive && amount > 0 ? (
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-baseline gap-2">
                              <span className="text-lg text-muted-foreground line-through decoration-2">
                                {formatGbp(amount)}
                              </span>
                              <span className="text-3xl font-bold tracking-tight text-teal-800 dark:text-teal-300">
                                {formatGbp(discountedMinor(amount))}
                              </span>
                              <span className="text-sm font-normal text-muted-foreground">
                                {plan.code === PAYG_PLAN ? " for 10" : billingCycle === "yearly" ? "/year" : "/month"}
                              </span>
                            </div>
                            <p className="text-xs font-medium text-teal-800 dark:text-teal-300">
                              Partner {partnerDiscountPct}% off
                            </p>
                          </div>
                        ) : (
                          <p className="text-3xl font-bold tracking-tight">
                            {formatGbp(amount)}
                            <span className="text-sm font-normal text-muted-foreground">
                              {plan.code === PAYG_PLAN ? " for 10" : billingCycle === "yearly" ? "/year" : "/month"}
                            </span>
                          </p>
                        )}

                          <ul className="space-y-2 text-sm text-muted-foreground">
                            {plan.maxProperties != null && (
                              <li className="flex gap-2">
                                <Check className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                                Up to {plan.maxProperties} properties
                              </li>
                            )}
                            {plan.maxUsers != null && (
                              <li className="flex gap-2">
                                <Check className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                                Up to {plan.maxUsers} users
                              </li>
                            )}
                            {(billingCycle === "yearly"
                              ? plan.yearlyInspections
                              : plan.monthlyInspections) != null && (
                              <li className="flex gap-2">
                                <Check className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                                {billingCycle === "yearly"
                                  ? plan.yearlyInspections
                                  : plan.monthlyInspections}{" "}
                                inspections / {billingCycle === "yearly" ? "year" : "month"}
                              </li>
                            )}
                            {(plan.smsPerYear || 0) > 0 && (
                              <li className="flex gap-2">
                                <Check className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                                {billingCycle === "yearly"
                                  ? plan.smsPerYear
                                  : Math.max(1, Math.floor((plan.smsPerYear || 0) / 12))}{" "}
                                SMS credits / {billingCycle === "yearly" ? "year" : "month"}
                              </li>
                            )}
                          </ul>

                        {(() => {
                            const moduleLines = planIncludedModuleLines(plan.modulesJson);
                            if (moduleLines.length === 0) return null;
                            return (
                              <div className="space-y-2 pt-1 border-t">
                                <p className="text-xs font-medium text-foreground">
                                  Included modules
                                </p>
                                <ul className="space-y-1.5 text-sm text-muted-foreground">
                                  {moduleLines.map((mod) => (
                                    <li key={mod.key} className="flex gap-2 items-start">
                                      <Check className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                                      <span>{mod.label}</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            );
                          })()}
                      </CardContent>
                      <CardFooter className="pt-0">
                        {plan.enquireOnly ? (
                          <Button
                            className="w-full"
                            variant="outline"
                            onClick={() => trackEnquire(plan.code)}
                          >
                            Contact sales
                          </Button>
                        ) : (
                          <Button
                            className="w-full"
                            variant={
                              isCurrentCycle || isPendingTarget
                                ? "default"
                                : plan.popular
                                  ? "default"
                                  : "outline"
                            }
                            disabled={
                              checkoutBusy === plan.code || isCurrentCycle || isScheduledTarget || hasPendingUpgrade
                            }
                            onClick={() => startCheckout(plan.code)}
                          >
                            {checkoutBusy === plan.code ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              planCta
                            )}
                          </Button>
                        )}
                      </CardFooter>
                    </Card>
                  );
                })}
              </div>

            </>
          )}
        </section>
        ) : null}

        {/* General credit packs: inspection companies, and operators whose price list has no SMS packs */}
        {isInspectionCompany || (isOwner && publicPricing?.creditPacks.sms.length === 0) ? (
        <section id="topups" className="scroll-mt-6 space-y-4 pt-2">
          <div className="space-y-1">
            <h2 className="billing-section-title text-xl md:text-2xl font-bold tracking-tight">Additional credits</h2>
            <p className="text-sm text-muted-foreground">
              {isOperatorBilling
                ? "Prepaid SMS packs. Prices exclude VAT."
                : "One-off prepaid packs — inspection or SMS (ex VAT)."}
            </p>
          </div>
          <div className={cn("grid gap-6", isInspectionCompany ? "lg:grid-cols-2" : "lg:grid-cols-1")}>
            {isInspectionCompany ? (
            <Card className="billing-glass-card">
              <CardHeader className="pb-3">
                <div className="flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-primary" />
                  <CardTitle className="text-base">Inspection credits</CardTitle>
                </div>
                <CardDescription>Prepaid packs for extra inspections beyond your plan.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {allInspectionPacks.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-4 text-center">
                    No inspection packs available.
                  </p>
                ) : (
                  allInspectionPacks.map((pack) => (
                    <div
                      key={pack.code}
                      className="surface-glass-row flex items-center justify-between gap-3 px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium">
                          {pack.quantity.toLocaleString()} credits
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {formatGbp(pack.amountMinor)}
                          {perCreditLabel(pack.amountMinor, pack.quantity)
                            ? ` · ${perCreditLabel(pack.amountMinor, pack.quantity)}`
                            : ""}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        disabled={topupBusy === pack.code}
                        onClick={() => startTopup(pack.code)}
                      >
                        {topupBusy === pack.code ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          "Buy pack"
                        )}
                      </Button>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
            ) : null}
            <Card className="billing-glass-card">
              <CardHeader className="pb-3">
                <div className="flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-primary" />
                  <CardTitle className="text-base">SMS credits</CardTitle>
                </div>
                <CardDescription>Prepaid SMS packs for tenant and contractor messaging.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {allSmsPacks.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-4 text-center">
                    No SMS packs available.
                  </p>
                ) : (
                  allSmsPacks.map((pack) => (
                    <div
                      key={pack.code}
                      className="surface-glass-row flex items-center justify-between gap-3 px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium">
                          {pack.quantity.toLocaleString()} credits
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {formatGbp(pack.amountMinor)}
                          {perCreditLabel(pack.amountMinor, pack.quantity)
                            ? ` · ${perCreditLabel(pack.amountMinor, pack.quantity)}`
                            : ""}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        disabled={topupBusy === pack.code}
                        onClick={() => startTopup(pack.code)}
                      >
                        {topupBusy === pack.code ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          "Buy pack"
                        )}
                      </Button>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </section>
        ) : null}

        {isInspectionCompany && isOwner ? <AutoTopupCard /> : null}

        {/* Invoices */}
        <Card className="billing-glass-card">
          <CardHeader className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10">
                <Receipt className="h-4 w-4 text-primary" />
              </span>
              <div>
                <CardTitle className="text-lg">Invoices</CardTitle>
                <CardDescription className="mt-0.5">
                  Hosted Stripe invoices (VAT shown when Tax is enabled).
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {(invoicesData?.invoices?.length || 0) === 0 ? (
              <div className="billing-metric px-4 py-10 text-center">
                <Receipt className="h-8 w-8 mx-auto text-muted-foreground/60 mb-2" />
                <p className="text-sm font-medium">No invoices yet</p>
                <p className="text-sm text-muted-foreground mt-1">
                  Invoices appear here after your first paid invoice.
                </p>
              </div>
            ) : (
              <ul className="space-y-2">
                {invoicesData!.invoices.map((inv) => {
                  const paid = (inv.status || "").toLowerCase() === "paid";
                  return (
                    <li
                      key={inv.id}
                      className="surface-glass-row flex items-center gap-3 px-4 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium text-sm truncate">
                            {inv.number || inv.id.slice(-8).toUpperCase()}
                          </p>
                          <Badge
                            variant="outline"
                            className={cn(
                              "text-[11px] capitalize",
                              paid && "bg-emerald-500/15 text-emerald-700 border-emerald-500/25",
                            )}
                          >
                            {inv.status || "unknown"}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground mt-1">
                          {format(new Date(inv.created * 1000), "d MMM yyyy")}
                        </p>
                      </div>
                      <p className="text-sm font-semibold tabular-nums shrink-0">
                        {formatGbp(inv.amountPaid, inv.currency || "gbp")}
                      </p>
                      {inv.hostedInvoiceUrl ? (
                        <Button size="sm" variant="ghost" asChild className="shrink-0">
                          <a href={inv.hostedInvoiceUrl} target="_blank" rel="noreferrer">
                            View
                            <ExternalLink className="h-3.5 w-3.5 ml-1.5 opacity-70" />
                          </a>
                        </Button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        <p className="text-xs text-muted-foreground leading-relaxed max-w-4xl">
          Prices exclude VAT. VAT is worked out when you pay and shown on your invoice.
        </p>
    </div>
  );
}
