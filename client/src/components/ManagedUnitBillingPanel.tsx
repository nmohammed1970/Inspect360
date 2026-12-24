import { useEffect, useMemo, useState } from "react";
import { DEFAULT_NEW_OPERATOR_CAPACITY } from "@shared/managedUnitPricing";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";
import {
  CreditCard,
  Gauge,
  Loader2,
  Receipt,
  Sparkles,
} from "lucide-react";

function formatGbp(minor: number) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(minor / 100);
}

type Overview = {
  enabled: boolean;
  pricingModel: string;
  status: string | null;
  cycle: string;
  subscribedCapacity: number | null;
  actualActiveUnits: number;
  overCapacity: boolean;
  approachingCapacity: boolean;
  nextInvoiceAt: string | null;
  amountMinor: number | null;
  annualEntitlement: number;
  creditsAvailable: number;
  pendingCapacity: number | null;
  scheduledCycleChange: {
    cycle: "monthly" | "yearly";
    frequency: string;
    amountMinor: number;
    effectiveAt: string | null;
    currentCycle: "monthly" | "yearly";
    currentFrequency: string;
  } | null;
  ivyIncluded: boolean;
  units: Array<{
    sourceType: string;
    sourceId: string;
    label: string;
    billable: boolean;
    exclusionReason: string | null;
  }>;
  rates: {
    monthlyUnitMinor: number;
    monthlyMinimumMinor: number;
    annualUnitMinor: number;
    extraInspectionMinor: number;
    annualEnabled: boolean;
  };
};

function MetricTile({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="billing-metric">
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{label}</p>
      <p className="mt-1.5 text-lg font-semibold tracking-tight tabular-nums text-foreground">{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export function ManagedUnitBillingPanel() {
  const { user } = useAuth();
  const { toast } = useToast();
  const canManage = user?.role === "owner";
  const [units, setUnits] = useState(String(DEFAULT_NEW_OPERATOR_CAPACITY));
  const [debouncedUnits, setDebouncedUnits] = useState(String(DEFAULT_NEW_OPERATOR_CAPACITY));
  const [cycle, setCycle] = useState<"monthly" | "yearly">("monthly");
  const [topupQty, setTopupQty] = useState("1");
  const [consent, setConsent] = useState(false);

  const { data: overview, isLoading } = useQuery<Overview>({
    queryKey: ["/api/billing/managed-unit/overview"],
    queryFn: async () => (await apiRequest("GET", "/api/billing/managed-unit/overview")).json(),
    retry: false,
  });

  useEffect(() => {
    if (!overview) return;
    const next = Math.max(
      DEFAULT_NEW_OPERATOR_CAPACITY,
      overview.subscribedCapacity || 0,
      overview.actualActiveUnits || 0,
    );
    setUnits(String(next));
    setDebouncedUnits(String(next));
    if (overview.cycle === "yearly" || overview.cycle === "monthly") {
      setCycle(overview.cycle);
    }
  }, [overview?.subscribedCapacity, overview?.actualActiveUnits, overview?.cycle]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedUnits(units), 250);
    return () => window.clearTimeout(timer);
  }, [units]);

  const unitsReady = Number.isInteger(Number(debouncedUnits)) && Number(debouncedUnits) >= 1;

  const quoteQuery = useQuery({
    queryKey: ["/api/billing/managed-unit/quote", debouncedUnits, cycle],
    queryFn: async () =>
      (
        await apiRequest("POST", "/api/billing/managed-unit/quote", {
          units: Number(debouncedUnits),
          cycle,
        })
      ).json(),
    enabled: unitsReady,
    retry: false,
  });

  const previewQuery = useQuery({
    queryKey: ["/api/billing/managed-unit/capacity/preview", debouncedUnits, cycle],
    queryFn: async () =>
      (
        await apiRequest("POST", "/api/billing/managed-unit/capacity/preview", {
          nextCapacity: Number(debouncedUnits),
          cycle,
          persist: false,
        })
      ).json(),
    enabled: canManage && unitsReady,
    retry: false,
  });

  const topupQuote = useQuery({
    queryKey: ["/api/billing/managed-unit/topup-quote", topupQty],
    queryFn: async () =>
      (await apiRequest("POST", "/api/billing/managed-unit/topup-quote", { quantity: Number(topupQty) })).json(),
    enabled: canManage && Number.isInteger(Number(topupQty)) && Number(topupQty) >= 1,
    retry: false,
  });

  const checkout = useMutation({
    mutationFn: async () =>
      (
        await apiRequest("POST", "/api/billing/managed-unit/checkout", {
          units: Number(units),
          cycle,
          successUrl: `${window.location.origin}/billing?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
          cancelUrl: `${window.location.origin}/billing`,
        })
      ).json(),
    onSuccess: (data) => {
      if (data.url) window.location.href = data.url;
    },
    onError: (e: any) => toast({ title: "Checkout failed", description: e.message, variant: "destructive" }),
  });

  const confirmMut = useMutation({
    mutationFn: async () => {
      const quote = await (
        await apiRequest("POST", "/api/billing/managed-unit/capacity/preview", {
          nextCapacity: Number(units),
          cycle,
          persist: true,
        })
      ).json();
      return (
        await apiRequest("POST", "/api/billing/managed-unit/capacity/confirm", {
          quoteId: quote.id,
        })
      ).json();
    },
    onSuccess: (data) => {
      toast({ title: "Capacity change recorded", description: data.status });
      queryClient.invalidateQueries({ queryKey: ["/api/billing/managed-unit/overview"] });
    },
    onError: (e: any) => toast({ title: "Confirm failed", description: e.message, variant: "destructive" }),
  });

  const scheduleCycleMut = useMutation({
    mutationFn: async (nextCycle: "monthly" | "yearly") =>
      (
        await apiRequest("POST", "/api/billing/managed-unit/cycle/schedule", {
          cycle: nextCycle,
        })
      ).json(),
    onSuccess: (data) => {
      toast({
        title: data?.canceled ? "Scheduled cycle change canceled" : "Billing-cycle change scheduled",
        description: data?.canceled
          ? "The current billing cycle stays in place."
          : `${data.frequency} billing starts on the next renewal. The current paid period is unchanged.`,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/billing/managed-unit/overview"] });
    },
    onError: (e: any) =>
      toast({ title: "Could not update billing cycle", description: e.message, variant: "destructive" }),
  });

  const cancelCycleMut = useMutation({
    mutationFn: async () =>
      (await apiRequest("POST", "/api/billing/managed-unit/cycle/cancel", {})).json(),
    onSuccess: () => {
      toast({
        title: "Scheduled cycle change canceled",
        description: "The current billing cycle stays in place.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/billing/managed-unit/overview"] });
    },
    onError: (e: any) =>
      toast({ title: "Could not cancel cycle change", description: e.message, variant: "destructive" }),
  });

  const topupMut = useMutation({
    mutationFn: async () =>
      (
        await apiRequest("POST", "/api/billing/managed-unit/topup-checkout", {
          quantity: Number(topupQty),
          consent,
          successUrl: `${window.location.origin}/billing?topup=success&session_id={CHECKOUT_SESSION_ID}`,
          cancelUrl: `${window.location.origin}/billing`,
        })
      ).json(),
    onSuccess: (data) => {
      if (data.url) window.location.href = data.url;
    },
    onError: (e: any) => toast({ title: "Top-up failed", description: e.message, variant: "destructive" }),
  });

  const counted = useMemo(() => overview?.units?.filter((u) => u.billable) || [], [overview]);
  const excluded = useMemo(() => overview?.units?.filter((u) => !u.billable) || [], [overview]);

  if (isLoading) {
    return (
      <div className="billing-glass-card flex items-center gap-2 px-5 py-6 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading managed-unit billing…
      </div>
    );
  }

  if (!overview) return null;

  const paidStatus = ["active", "trialing", "past_due", "grace"].includes(overview.status || "");
  const showCheckout = canManage && !paidStatus;
  const capacity = overview.subscribedCapacity || 0;
  const used = overview.actualActiveUnits || 0;
  const usagePct = capacity > 0 ? Math.min(100, Math.round((used / capacity) * 100)) : 0;
  const remaining = Math.max(0, capacity - used);
  const requestedUnits = Number(debouncedUnits);
  const preview = previewQuery.data;
  const previewPayload = preview?.payloadJson || {};
  const coversActiveUnits = previewPayload.coversActiveUnits ?? requestedUnits >= used;
  const remainingAfterChange =
    previewPayload.remainingAfterChange ?? Math.max(0, requestedUnits - used);
  const shortfall = previewPayload.shortfall ?? Math.max(0, used - requestedUnits);
  const unitsChanged = Number.isInteger(requestedUnits) && requestedUnits !== capacity;
  const quoteSettled = units === debouncedUnits && unitsReady;

  return (
    <div className="space-y-5" id="capacity">
      <section className="billing-glass-hero">
        <div className="relative z-10 space-y-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">
                Inspect360 + IVY
              </p>
              <h2 className="text-2xl font-semibold tracking-tight text-balance">Managed-unit subscription</h2>
              <p className="text-sm text-muted-foreground text-pretty">
                One subscription for the workspace. Prices exclude VAT.
              </p>
            </div>
            <Badge
              variant="outline"
              className={cn(
                "w-fit capitalize border-white/50 bg-white/40 backdrop-blur-md",
                paidStatus
                  ? "text-emerald-700 dark:text-emerald-400"
                  : "text-amber-800 dark:text-amber-400",
              )}
            >
              {overview.status || "none"}
            </Badge>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MetricTile
              label="Subscribed capacity"
              value={overview.subscribedCapacity != null ? String(overview.subscribedCapacity) : "—"}
              hint="Paid unit allowance"
            />
            <MetricTile
              label="Actual active units"
              value={String(overview.actualActiveUnits)}
              hint={capacity > 0 ? `${remaining} remaining` : undefined}
            />
            <MetricTile
              label="Next invoice"
              value={overview.amountMinor != null ? formatGbp(overview.amountMinor) : "—"}
              hint={
                overview.scheduledCycleChange
                  ? `Current: ${overview.cycle === "yearly" ? "Annual" : "Monthly"}`
                  : overview.cycle === "yearly"
                    ? "Annual"
                    : "Monthly"
              }
            />
            <MetricTile
              label="Credits available"
              value={String(overview.creditsAvailable)}
              hint={`${overview.annualEntitlement} inspections / year`}
            />
          </div>

          <div className="billing-metric space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="inline-flex items-center gap-2 font-medium">
                <Gauge className="h-4 w-4 text-primary" />
                Capacity usage
              </span>
              <span className="tabular-nums text-muted-foreground">
                {used} / {capacity || "—"} units
              </span>
            </div>
            <div className="billing-capacity-track" aria-hidden>
              <div
                className={cn(
                  "billing-capacity-fill",
                  overview.overCapacity && "is-over",
                  !overview.overCapacity && overview.approachingCapacity && "is-warn",
                )}
                style={{ width: `${usagePct}%` }}
              />
            </div>
            <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                IVY {overview.ivyIncluded ? "included" : "not included"}
              </span>
              {overview.pendingCapacity ? <span>Pending capacity: {overview.pendingCapacity}</span> : null}
              {overview.scheduledCycleChange ? (
                <span>
                  Scheduled: {overview.scheduledCycleChange.frequency} from{" "}
                  {overview.scheduledCycleChange.effectiveAt
                    ? new Date(overview.scheduledCycleChange.effectiveAt).toLocaleDateString("en-GB")
                    : "next renewal"}
                </span>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      {(overview.overCapacity || overview.approachingCapacity) && (
        <div className="billing-glass-banner border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm">
          {overview.overCapacity
            ? "Active units exceed subscribed capacity. New onboarding is restricted until capacity is increased. Emergency intake and tenant reporting stay available."
            : "Active units are approaching subscribed capacity. Capacity is not upgraded automatically."}
        </div>
      )}

      {canManage ? (
        <section className="billing-glass-card p-5 md:p-6">
          <div className="relative z-10 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,22rem)]">
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Receipt className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-lg font-semibold tracking-tight">Managed units</h3>
                  <p className="text-sm text-muted-foreground">
                    Monthly {formatGbp(overview.rates.monthlyUnitMinor)} per unit, minimum{" "}
                    {formatGbp(overview.rates.monthlyMinimumMinor)}. Annual{" "}
                    {formatGbp(overview.rates.annualUnitMinor)} per unit. Quotes update as you type.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant={
                    (paidStatus ? overview.cycle : cycle) === "monthly" ? "default" : "outline"
                  }
                  onClick={() => {
                    if (!paidStatus) {
                      setCycle("monthly");
                      return;
                    }
                    scheduleCycleMut.mutate("monthly");
                  }}
                  disabled={scheduleCycleMut.isPending || cancelCycleMut.isPending}
                >
                  Monthly
                  {overview.scheduledCycleChange?.cycle === "monthly" ? " · scheduled" : ""}
                </Button>
                {overview.rates.annualEnabled ? (
                  <Button
                    variant={
                      (paidStatus ? overview.cycle : cycle) === "yearly" ? "default" : "outline"
                    }
                    onClick={() => {
                      if (!paidStatus) {
                        setCycle("yearly");
                        return;
                      }
                      scheduleCycleMut.mutate("yearly");
                    }}
                    disabled={scheduleCycleMut.isPending || cancelCycleMut.isPending}
                  >
                    Annual
                    {overview.scheduledCycleChange?.cycle === "yearly" ? " · scheduled" : ""}
                  </Button>
                ) : null}
              </div>
              {paidStatus ? (
                <p className="text-sm text-muted-foreground">
                  Current cycle: {overview.cycle === "yearly" ? "Annual" : "Monthly"}. A switch
                  applies at the next renewal. The current paid period is not charged, refunded, or
                  prorated.
                </p>
              ) : null}
              {overview.scheduledCycleChange ? (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-3 text-sm space-y-2">
                  <p className="font-medium">Scheduled billing-cycle change</p>
                  <p>
                    Current: {overview.scheduledCycleChange.currentFrequency}. Scheduled:{" "}
                    {overview.scheduledCycleChange.frequency}.
                  </p>
                  <p>
                    New price: {formatGbp(overview.scheduledCycleChange.amountMinor)} ex VAT, billed{" "}
                    {overview.scheduledCycleChange.cycle === "yearly" ? "annually" : "monthly"}.
                  </p>
                  <p>
                    Effective renewal date:{" "}
                    {overview.scheduledCycleChange.effectiveAt
                      ? new Date(overview.scheduledCycleChange.effectiveAt).toLocaleDateString("en-GB")
                      : "next renewal"}
                    .
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => cancelCycleMut.mutate()}
                    disabled={cancelCycleMut.isPending || scheduleCycleMut.isPending}
                  >
                    Cancel scheduled change
                  </Button>
                </div>
              ) : null}
              <div className="max-w-xs">
                <Label htmlFor="mu-units">Managed units</Label>
                <Input
                  id="mu-units"
                  className="billing-glass-input mt-1.5"
                  value={units}
                  onChange={(e) => setUnits(e.target.value)}
                  inputMode="numeric"
                />
              </div>
              {showCheckout ? (
                <Button
                  onClick={() => checkout.mutate()}
                  disabled={checkout.isPending || !quoteSettled || !quoteQuery.data || !coversActiveUnits}
                >
                  Start managed-unit checkout
                </Button>
              ) : (
                <Button
                  onClick={() => confirmMut.mutate()}
                  disabled={confirmMut.isPending || !quoteSettled || !coversActiveUnits || !unitsChanged}
                >
                  Confirm capacity change
                </Button>
              )}
            </div>

            <aside className="billing-metric space-y-3 text-sm">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Live quote
              </p>
              {!unitsReady ? (
                <p className="text-muted-foreground">Enter a whole number of units to see the quote.</p>
              ) : (previewQuery.error || quoteQuery.error) && !preview && !quoteQuery.data ? (
                <p className="text-destructive">
                  {(previewQuery.error as Error)?.message || (quoteQuery.error as Error)?.message || "Quote unavailable"}
                </p>
              ) : (
                <>
                  {previewQuery.isFetching || quoteQuery.isFetching || !quoteSettled ? (
                    <p className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Updating quote…
                    </p>
                  ) : null}
                  <p className="text-2xl font-semibold tracking-tight tabular-nums">
                    {quoteQuery.data ? formatGbp(quoteQuery.data.netMinor) : "—"}
                    <span className="ml-2 text-sm font-normal text-muted-foreground">ex VAT</span>
                  </p>
                  <p>
                    Capacity: {capacity || "—"} → {requestedUnits} units
                  </p>
                  <p>
                    Recurring: {formatGbp(overview.amountMinor || 0)} →{" "}
                    {formatGbp(quoteQuery.data?.netMinor || preview?.afterAmountMinor || 0)} ex VAT
                  </p>
                  {showCheckout ? (
                    <p>Proration applies after the first payment, when you later change capacity.</p>
                  ) : (
                    <>
                      <p>Proration: {formatGbp(preview?.prorationMinor || 0)}</p>
                      <p>Additional credits: {preview?.additionalCredits || 0}</p>
                    </>
                  )}
                  <p>
                    {quoteQuery.data
                      ? `${quoteQuery.data.annualEntitlement} inspections / year`
                      : `${overview.annualEntitlement} inspections / year`}
                  </p>
                  <div
                    className={cn(
                      "rounded-lg border px-3 py-2",
                      coversActiveUnits
                        ? "border-emerald-500/30 bg-emerald-500/10"
                        : "border-amber-500/30 bg-amber-500/10",
                    )}
                  >
                    <p className="font-medium">Capacity check</p>
                    <p className="mt-1 text-muted-foreground">
                      {coversActiveUnits
                        ? `${used} active units fit in ${requestedUnits}. ${remainingAfterChange} remaining.`
                        : `${used} active units need at least ${used} capacity. Short by ${shortfall}.`}
                    </p>
                  </div>
                  {showCheckout ? (
                    <p className="text-muted-foreground">Due at checkout: {formatGbp(quoteQuery.data?.netMinor || 0)} ex VAT.</p>
                  ) : (
                    <p className="text-muted-foreground">
                      {unitsChanged
                        ? "Upgrades apply after payment. Downgrades take effect at period end."
                        : "Change the unit count to preview a capacity update."}
                    </p>
                  )}
                </>
              )}
            </aside>
          </div>
        </section>
      ) : null}

      {canManage ? (
        <section id="extra-inspections" className="billing-glass-card p-5 md:p-6">
          <div className="relative z-10 space-y-4">
            <div className="flex items-start gap-3">
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <CreditCard className="h-4 w-4" />
              </span>
              <div>
                <h3 className="text-lg font-semibold tracking-tight">Buy extra inspections</h3>
                <p className="text-sm text-muted-foreground">
                  £3 each, ex VAT. Auto top-up stays off unless you opt in later.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[8rem]">
                <Label htmlFor="topup-qty">Quantity</Label>
                <Input
                  id="topup-qty"
                  className="billing-glass-input mt-1.5"
                  value={topupQty}
                  onChange={(e) => setTopupQty(e.target.value)}
                />
              </div>
              <p className="pb-2 text-sm font-medium tabular-nums">
                {topupQuote.data ? `${formatGbp(topupQuote.data.netMinor)} ex VAT` : "—"}
              </p>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={consent} onCheckedChange={(v) => setConsent(v === true)} />
              I agree to purchase these extra inspections.
            </label>
            <Button onClick={() => topupMut.mutate()} disabled={!consent || topupMut.isPending}>
              Buy inspections
            </Button>
          </div>
        </section>
      ) : (
        <p className="text-sm text-muted-foreground">Ask the billing owner to buy extra inspections.</p>
      )}

      <section className="billing-glass-card p-5 md:p-6">
        <div className="relative z-10 space-y-3">
          <div>
            <h3 className="text-lg font-semibold tracking-tight">Unit reconciliation</h3>
            <p className="text-sm text-muted-foreground">
              Counted and excluded records from the current portfolio.
            </p>
          </div>
          <p className="text-sm">
            Counted: {counted.length} · Excluded: {excluded.length}
          </p>
          <div className="max-h-56 space-y-2 overflow-auto pr-1">
            {(overview.units || []).map((unit) => (
              <div
                key={`${unit.sourceType}-${unit.sourceId}`}
                className="surface-glass-row flex items-center justify-between gap-2 px-3 py-2 text-sm"
              >
                <span className="truncate">{unit.label}</span>
                <Badge variant={unit.billable ? "secondary" : "outline"}>
                  {unit.billable ? "counted" : unit.exclusionReason || "excluded"}
                </Badge>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
