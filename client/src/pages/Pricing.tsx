import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useSearch } from "wouter";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Loader2, Check, CreditCard, MessageSquare } from "lucide-react";
import { cn } from "@/lib/utils";
import { pagePad } from "@/lib/responsive";
import { PageHeader } from "@/components/PageHeader";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { DEFAULT_NEW_OPERATOR_CAPACITY } from "@shared/managedUnitPricing";
import { useManagedOverview } from "@/components/ManagedUnitBillingPanel";
import { PackDetails } from "@/components/billing/CreditPacks";
import { PlanCalculator } from "@/components/billing/PlanCalculator";
import { creditName, formatGbp, parseCycle, usePublicPricing, type BillingCycle } from "@/lib/billing";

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
  prices?: Array<{ cycle: string; amountMinor: number; currency?: string }>;
};

type CatalogResponse = {
  version?: { id: string; label: string };
  plans: CatalogPlan[];
  addons?: any[];
  topups?: any[];
};

type TopupPack = {
  code: string;
  kind: string;
  name: string;
  quantity: number;
  amountMinor: number;
};

function parseTab(raw: string | null): "property_management" | "ai_inspections" {
  if (!raw) return "property_management";
  if (raw === "ai" || raw === "ai_inspections") return "ai_inspections";
  return "property_management";
}

function parseTopupKind(raw: string | null): "inspection" | "sms" {
  return raw === "sms" ? "sms" : "inspection";
}

/** The unit price list, with the same calculator customers use in Billing. */
function PropertyOperationsPricing({
  units,
  cycle,
  onUnitsChange,
  onCycleChange,
}: {
  units: string;
  cycle: BillingCycle;
  onUnitsChange: (units: string) => void;
  onCycleChange: (cycle: BillingCycle) => void;
}) {
  const { user, isAuthenticated } = useAuth();
  const { data, error, isLoading, refetch } = usePublicPricing();
  const { data: overview } = useManagedOverview(isAuthenticated);

  if (overview?.managed && !overview.pricing) {
    return (
      <section className="billing-glass-card space-y-3 p-5 md:p-6">
        <h2 className="text-xl font-semibold tracking-tight">Your organisation has its own agreement</h2>
        <p className="text-sm text-muted-foreground">Your price and allowances are set by your enterprise agreement.</p>
        <Button asChild>
          <Link href="/billing">See your agreement</Link>
        </Button>
      </section>
    );
  }
  if (isLoading) {
    return (
      <p role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> Loading prices…
      </p>
    );
  }
  if (error || !data) {
    return (
      <div role="alert" className="billing-glass-card space-y-3 p-5 text-sm">
        <p className="text-destructive">We couldn't load our prices.</p>
        <Button size="sm" variant="outline" onClick={() => void refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  const billingPath = `/billing?units=${encodeURIComponent(units)}&billing=${cycle}#capacity`;
  const { pricing, creditPacks } = data;
  return (
    <div className="space-y-6">
      <section className="billing-glass-card p-5 md:p-6">
        <div className="space-y-6">
          <h2 className="max-w-2xl text-xl font-semibold tracking-tight text-balance md:text-2xl">
            One platform. One AI property operations employee.
            {pricing.bands.length > 1 ? " Volume discounts as your portfolio grows." : ""}
          </h2>
          <PlanCalculator pricing={pricing} units={units} cycle={cycle} onUnitsChange={onUnitsChange} onCycleChange={onCycleChange}>
            {(live) =>
              live.state === "enterprise" || live.state === "invalid" ? null : overview?.managed === false ? (
                <p className="text-sm text-muted-foreground">
                  Your workspace is on an inspection plan. Contact us if you want to move to unit pricing.
                </p>
              ) : isAuthenticated && user?.role !== "owner" ? (
                <p className="text-sm text-muted-foreground">Ask your organisation's owner to change the plan in Billing.</p>
              ) : live.state === "ready" ? (
                <Button asChild data-testid="button-continue">
                  <a href={isAuthenticated ? billingPath : `/register?returnUrl=${encodeURIComponent(billingPath)}`}>
                    {isAuthenticated ? "Continue in Billing" : "Create your account"}
                  </a>
                </Button>
              ) : (
                <Button disabled>{isAuthenticated ? "Continue in Billing" : "Create your account"}</Button>
              )
            }
          </PlanCalculator>
        </div>
      </section>
      <section className="billing-glass-card p-5 md:p-6">
        <div className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-xl font-semibold tracking-tight">Extra credits</h2>
            <p className="text-sm text-muted-foreground">
              Buy more only when you need them. Credits last {creditPacks.expiryMonths} months. Prices exclude VAT.
            </p>
          </div>
          <div className="grid gap-6 md:grid-cols-2">
            {(["inspection", "sms"] as const).map((kind) =>
              creditPacks[kind].length ? (
                <div key={kind} className="min-w-0 space-y-2">
                  <h3 className="font-medium">{creditName(kind)} credits</h3>
                  <ul className="space-y-2 text-sm">
                    {creditPacks[kind].map((pack) => (
                      <li key={pack.quantity} className="surface-glass-row flex px-3 py-2.5">
                        <PackDetails kind={kind} pack={pack} />
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null,
            )}
          </div>
          {creditPacks.anyInspectionQuantity ? (
            <p className="text-sm">AI inspection credits are {formatGbp(creditPacks.singleInspectionMinor)} each.</p>
          ) : null}
          {overview?.managed && user?.role === "owner" ? (
            <Button variant="outline" asChild>
              <a href="/billing#extra-inspections">Buy credits in Billing</a>
            </Button>
          ) : null}
        </div>
      </section>
    </div>
  );
}

const PAYG_PLAN = "ai_payg";

export default function Pricing() {
  const search = useSearch();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const [, setLocation] = useLocation();
  const { isAuthenticated } = useAuth();
  const { toast } = useToast();

  const [tab, setTab] = useState<"property_management" | "ai_inspections">(() =>
    parseTab(params.get("tab")),
  );
  const [cycle, setCycle] = useState<"monthly" | "yearly">(() =>
    parseCycle(params.get("billing") || params.get("cycle")),
  );
  const [topupKind, setTopupKind] = useState<"inspection" | "sms">(() =>
    parseTopupKind(params.get("topup")),
  );
  const [checkoutBusy, setCheckoutBusy] = useState<string | null>(null);
  const [units, setUnits] = useState(() => params.get("units") || String(DEFAULT_NEW_OPERATOR_CAPACITY));
  const [topupBusy, setTopupBusy] = useState<string | null>(null);

  useEffect(() => {
    const next = new URLSearchParams();
    next.set("tab", tab === "ai_inspections" ? "ai" : "pm");
    next.set("billing", cycle);
    if (tab === "ai_inspections") next.set("topup", topupKind);
    else next.set("units", units);
    const qs = next.toString();
    if (qs !== search.replace(/^\?/, "")) {
      setLocation(`/pricing?${qs}`, { replace: true });
    }
  }, [tab, cycle, topupKind, units]); // eslint-disable-line react-hooks/exhaustive-deps

  const { data: status } = useQuery<{
    enabled: boolean;
    photosPerCredit: number;
    enquireCalendlyUrl?: string;
  }>({
    queryKey: ["/api/billing/self-serve-status"],
    queryFn: async () => (await apiRequest("GET", "/api/billing/self-serve-status")).json(),
  });

  const { data: catalog, isLoading } = useQuery<CatalogResponse>({
    queryKey: ["/api/billing/catalog", tab, cycle],
    enabled: tab === "ai_inspections",
    queryFn: async () => {
      const res = await fetch(
        `/api/billing/catalog?tab=${encodeURIComponent(tab)}&cycle=${encodeURIComponent(cycle)}`,
        { credentials: "include", cache: "no-store" },
      );
      if (res.status === 404) return { plans: [] };
      if (!res.ok) throw new Error("Failed to load catalog");
      return res.json();
    },
  });

  const plans = useMemo(() => {
    const list = catalog?.plans || [];
    const prices = (catalog as any)?.prices || [];
    return list
      .filter((p) => p.tab === tab || !p.tab)
      .map((p) => ({
        ...p,
        prices: prices.filter((pr: any) => pr.planCode === p.code),
      }));
  }, [catalog, tab]);

  const { data: topupData } = useQuery<{ packs: TopupPack[] }>({
    queryKey: ["/api/billing/v2/topup-packs"],
    queryFn: async () => {
      const res = await fetch("/api/billing/v2/topup-packs", { credentials: "include" });
      if (!res.ok) return { packs: [] };
      return res.json();
    },
  });

  const inspectionPacks = useMemo(
    () => (topupData?.packs || []).filter((p) => p.kind === "inspection"),
    [topupData],
  );
  const smsPacks = useMemo(
    () => (topupData?.packs || []).filter((p) => p.kind === "sms"),
    [topupData],
  );
  const visibleTopups = topupKind === "sms" ? smsPacks : inspectionPacks;
  const hasTopups = tab === "ai_inspections" && (inspectionPacks.length > 0 || smsPacks.length > 0);

  async function trackEnquire(planCode: string) {
    try {
      await apiRequest("POST", "/api/billing/analytics", {
        eventName: "enquire_click",
        metadata: { planCode, tab, cycle },
      });
    } catch {
      /* non-blocking */
    }
    const url = status?.enquireCalendlyUrl || "https://calendly.com/-nadeemmohammed-/inspect360-demo";
    window.open(url, "_blank", "noopener,noreferrer");
  }

  async function startTopup(packCode: string) {
    if (!isAuthenticated) {
      window.location.href = `/auth?returnUrl=${encodeURIComponent("/pricing")}`;
      return;
    }
    setTopupBusy(packCode);
    try {
      const res = await apiRequest("POST", "/api/billing/v2/topup-checkout", {
        packCode,
        successUrl: `${window.location.origin}/billing?topup=success&session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${window.location.origin}/pricing`,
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

  const { data: billingSub } = useQuery<{
    subscription: any;
    partnerOwnDiscount?: {
      eligible: boolean;
      percentOff: number;
      attached: boolean;
    } | null;
  }>({
    queryKey: ["/api/billing/v2/subscription"],
    queryFn: async () => (await apiRequest("GET", "/api/billing/v2/subscription")).json(),
    enabled: isAuthenticated,
    retry: false,
  });

  const partnerDiscountPct =
    billingSub?.partnerOwnDiscount?.eligible && billingSub.partnerOwnDiscount.percentOff > 0
      ? billingSub.partnerOwnDiscount.percentOff
      : 0;
  const partnerDiscountActive = partnerDiscountPct > 0;
  const discountedMinor = (amountMinor: number) =>
    Math.round((amountMinor * (100 - partnerDiscountPct)) / 100);

  async function startCheckout(planCode: string) {
    if (!isAuthenticated) {
      window.location.href = `/auth?returnUrl=${encodeURIComponent(`/pricing?tab=${tab === "ai_inspections" ? "ai" : "pm"}&billing=${cycle}`)}`;
      return;
    }
    setCheckoutBusy(planCode);
    if (planCode === PAYG_PLAN) {
      // A one-off pack, not a subscription.
      await startTopup("payg_10");
      setCheckoutBusy(null);
      return;
    }
    try {
      const sub = billingSub?.subscription;
      const canChangeInPlace =
        !!sub?.stripeSubscriptionId &&
        !!sub.planCode &&
        sub.planCode !== "pending" &&
        (sub.status === "active" || sub.status === "trialing");

      if (canChangeInPlace) {
        const res = await apiRequest("POST", "/api/billing/v2/change-plan", {
          planCode,
          cycle,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || "Plan change failed");
        toast({
          title:
            data.mode === "downgrade_scheduled"
              ? "Downgrade scheduled"
              : data.mode === "downgrade_canceled"
                ? "Plan change cancelled"
                : "Plan upgraded",
          description:
            data.mode === "downgrade_scheduled"
              ? "Takes effect at the end of your billing period."
              : data.mode === "downgrade_canceled"
                ? "You are staying on your current plan."
                : "Your new plan and its extra credits are active now.",
        });
        window.location.href = "/billing";
        return;
      }

      const res = await apiRequest("POST", "/api/billing/v2/checkout", {
        planCode,
        cycle,
        successUrl: `${window.location.origin}/billing?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${window.location.origin}/pricing?tab=${tab === "ai_inspections" ? "ai" : "pm"}&billing=${cycle}`,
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

  return (
    <div className={cn("billing-page container mx-auto min-w-0 space-y-6 md:space-y-8", pagePad)}>
      <PageHeader
        icon={CreditCard}
        title="Pricing"
        description={
          "Pay by the units you manage, or choose a plan for inspections only. Prices exclude VAT."
        }
        actions={
          isAuthenticated ? (
            <Button variant="outline" asChild className="shrink-0 w-fit">
              <Link href="/billing">Manage billing</Link>
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
          <TabsList>
            <TabsTrigger value="property_management">Property Operations</TabsTrigger>
            <TabsTrigger value="ai_inspections">AI Inspections Only</TabsTrigger>
          </TabsList>
        </Tabs>
        {tab === "ai_inspections" ? (
          <Tabs value={cycle} onValueChange={(v) => setCycle(v as typeof cycle)}>
            <TabsList>
              <TabsTrigger value="monthly">Monthly</TabsTrigger>
              <TabsTrigger value="yearly">Yearly</TabsTrigger>
            </TabsList>
          </Tabs>
        ) : null}
      </div>

      {tab === "property_management" ? (
        <PropertyOperationsPricing units={units} cycle={cycle} onUnitsChange={setUnits} onCycleChange={setCycle} />
      ) : null}

      {tab === "ai_inspections" && isLoading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : tab === "ai_inspections" && plans.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground">
            Pricing catalog is not published yet. Please check back soon.
          </CardContent>
        </Card>
      ) : tab === "ai_inspections" ? (
        <div className="grid gap-3 md:gap-4 md:grid-cols-2 xl:grid-cols-3">
          {plans.map((plan) => {
            const price = plan.prices?.find((p: { cycle: string }) => p.cycle === cycle) || plan.prices?.[0];
            const amount = price?.amountMinor ?? 0;
            const sub = billingSub?.subscription;
            const hasLiveSub =
              !!sub?.stripeSubscriptionId &&
              !!sub.planCode &&
              sub.planCode !== "pending" &&
              (sub.status === "active" || sub.status === "trialing");
            const isSamePlan = hasLiveSub && sub.planCode === plan.code;
            const isCurrentCycle = isSamePlan && (sub.cycle || cycle) === cycle;
            const isCycleChange = isSamePlan && !isCurrentCycle;
            return (
              <Card
                key={plan.code}
                className={cn(
                  "flex flex-col surface-glass surface-glass-hover",
                  plan.popular && "border-primary border-2 shadow-card",
                  isSamePlan && "ring-2 ring-primary/40",
                )}
              >
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-xl">{plan.name}</CardTitle>
                    <div className="flex flex-wrap gap-1 justify-end">
                      {isSamePlan ? <Badge variant="secondary">Current</Badge> : null}
                      {plan.popular ? <Badge>Recommended</Badge> : null}
                    </div>
                  </div>
                  {plan.description ? (
                    <CardDescription className="text-sm">{plan.description}</CardDescription>
                  ) : null}
                </CardHeader>
                <CardContent className="space-y-4 flex-1">
                  {plan.enquireOnly ? (
                    <p className="text-2xl font-semibold">Custom</p>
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
                          {plan.code === PAYG_PLAN ? " for 10" : cycle === "yearly" ? "/year" : "/month"}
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
                        {plan.code === PAYG_PLAN ? " for 10" : cycle === "yearly" ? "/year" : "/month"}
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
                    {(cycle === "yearly" ? plan.yearlyInspections : plan.monthlyInspections) !=
                      null && (
                      <li className="flex gap-2">
                        <Check className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                        {cycle === "yearly" ? plan.yearlyInspections : plan.monthlyInspections}{" "}
                        inspections / {cycle === "yearly" ? "year" : "month"}
                      </li>
                    )}
                    {(plan.smsPerYear || 0) > 0 && (
                      <li className="flex gap-2">
                        <Check className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                        {cycle === "yearly"
                          ? plan.smsPerYear
                          : Math.max(1, Math.floor((plan.smsPerYear || 0) / 12))}{" "}
                        SMS credits / {cycle === "yearly" ? "year" : "month"}
                      </li>
                    )}
                  </ul>
                </CardContent>
                <CardFooter className="pt-0">
                  {plan.enquireOnly ? (
                    <Button className="w-full" variant="outline" onClick={() => trackEnquire(plan.code)}>
                      Enquire
                    </Button>
                  ) : (
                    <Button
                      className="w-full"
                      variant={isCurrentCycle ? "outline" : "default"}
                      disabled={
                        checkoutBusy === plan.code ||
                        isCurrentCycle ||
                        Boolean(sub?.pendingPlanCode)
                      }
                      onClick={() => startCheckout(plan.code)}
                    >
                      {checkoutBusy === plan.code ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : !isAuthenticated ? (
                        "Sign in to subscribe"
                      ) : isCurrentCycle ? (
                        "Current plan"
                      ) : isCycleChange ? (
                        cycle === "yearly" ? "Switch to yearly" : "Switch to monthly"
                      ) : hasLiveSub ? (
                        "Switch plan"
                      ) : (
                        "Subscribe"
                      )}
                    </Button>
                  )}
                </CardFooter>
              </Card>
            );
          })}
        </div>
      ) : null}

      {hasTopups ? (
        <section className="space-y-4 md:space-y-5 pt-2 border-t">
          <div className="space-y-3 pt-6">
            <div className="min-w-0 space-y-1">
              <h2 className="text-xl md:text-2xl font-bold tracking-tight">Credit top-ups</h2>
              <p className="text-sm text-muted-foreground">
                Prepaid packs. Prices exclude VAT.
              </p>
            </div>
            <Tabs value={topupKind} onValueChange={(v) => setTopupKind(v as typeof topupKind)}>
              <TabsList>
                <TabsTrigger value="inspection" className="gap-1.5">
                  <CreditCard className="h-3.5 w-3.5" />
                  Inspection
                </TabsTrigger>
                <TabsTrigger value="sms" className="gap-1.5">
                  <MessageSquare className="h-3.5 w-3.5" />
                  SMS
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>

          {visibleTopups.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-muted-foreground text-sm">
                No {topupKind === "sms" ? "SMS" : "inspection"} packs available.
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-3 md:gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {visibleTopups.map((pack) => (
                <Card
                  key={pack.code}
                  className={cn(
                    "flex flex-col border-l-4",
                    pack.kind === "sms" ? "border-l-primary" : "border-l-green-500",
                  )}
                >
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <CardTitle className="text-base md:text-lg leading-snug">{pack.name}</CardTitle>
                      <div
                        className={cn(
                          "p-1.5 rounded-full shrink-0",
                          pack.kind === "sms" ? "bg-primary/10" : "bg-green-500/10",
                        )}
                      >
                        {pack.kind === "sms" ? (
                          <MessageSquare className="h-4 w-4 text-primary" />
                        ) : (
                          <CreditCard className="h-4 w-4 text-green-600" />
                        )}
                      </div>
                    </div>
                    <CardDescription>
                      {pack.quantity.toLocaleString()}{" "}
                      {pack.kind === "sms" ? "SMS" : "inspection"} credits
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pb-3 flex-1">
                    <p className="text-2xl font-bold tracking-tight">{formatGbp(pack.amountMinor)}</p>
                    <p className="text-xs text-muted-foreground mt-1">Ex VAT · one-time</p>
                  </CardContent>
                  <CardFooter className="pt-0">
                    <Button
                      className="w-full"
                      disabled={topupBusy === pack.code}
                      onClick={() => startTopup(pack.code)}
                    >
                      {topupBusy === pack.code ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        "Buy pack"
                      )}
                    </Button>
                  </CardFooter>
                </Card>
              ))}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
