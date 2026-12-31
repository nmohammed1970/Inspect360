import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useSearch } from "wouter";
import { CreditCard, Gauge, Loader2, MessageSquare, Receipt, Sparkles } from "lucide-react";
import { DEFAULT_NEW_OPERATOR_CAPACITY, type CountedUnit, type ManagedUnitPricingConfig } from "@shared/managedUnitPricing";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import {
  cycleName,
  formatCount,
  formatDate,
  formatGbp,
  inspectionAllowance,
  parseCycle,
  perCycle,
  plural,
  postJson,
  readUnits,
  refreshBilling,
  usePublicPricing,
  type BillingCycle,
} from "@/lib/billing";
import type { ApiError } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { AutoTopupCard } from "@/components/billing/AutoTopupCard";
import { CreditBalances, type UpcomingGrant } from "@/components/billing/CreditBalances";
import { CreditPackSelector } from "@/components/billing/CreditPacks";
import { ContractTermsList, EnterpriseOfferCard, type ContractTerms } from "@/components/billing/EnterpriseOfferCard";
import { PlanCalculator } from "@/components/billing/PlanCalculator";
import { ReviewChangeDialog } from "@/components/billing/ReviewChangeDialog";
import { SectionHeading } from "@/components/billing/SectionHeading";

export type ManagedOverview = {
  managed: true;
  status: string;
  live: boolean;
  cycle: BillingCycle;
  subscribedCapacity: number;
  amountMinor: number | null;
  actualActiveUnits: number;
  overCapacity: boolean;
  approachingCapacity: boolean;
  nextInvoiceAt: string | null;
  cancelAtPeriodEnd: boolean;
  graceUntil: string | null;
  onCurrentPricing: boolean;
  allowance: { inspectionsPerYear: number; smsPerMonth: number };
  balances: { inspection: number; sms: number };
  upcomingGrants: UpcomingGrant[];
  scheduledChange: { capacity: number; cycle: BillingCycle; amountMinor: number; effectiveAt: string | null } | null;
  pendingPayment: { quoteId: string; capacity: number; cycle: BillingCycle; totalMinor: number | null; paymentUrl: string | null } | null;
  contract: ContractTerms | null;
  units: CountedUnit[];
  /** Null when the workspace has its own enterprise contract. */
  pricing: ManagedUnitPricingConfig | null;
};

export const useManagedOverview = (enabled = true) =>
  useQuery<ManagedOverview | { managed: false }, ApiError>({ queryKey: ["/api/billing/managed-unit/overview"], enabled });

const STATUS: Record<string, string> = {
  active: "Active",
  trialing: "Trial",
  past_due: "Payment overdue",
  grace: "Payment overdue",
  grace_expired: "Restricted",
  read_only: "Restricted",
  incomplete: "Not started",
  canceled: "Ended",
};

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="billing-metric min-w-0">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold tracking-tight tabular-nums">{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** A one-click billing step that reports its result. */
function StepButton({ url, label, done, variant = "outline" }: { url: string; label: string; done: string; variant?: "outline" | "default" }) {
  const { toast } = useToast();
  const step = useMutation<unknown, ApiError>({
    mutationFn: () => postJson(url),
    onSuccess: () => toast({ title: done }),
    onError: (error) => toast({ title: "That didn't work", description: error.message, variant: "destructive" }),
    onSettled: () => void refreshBilling(),
  });
  return (
    <Button size="sm" variant={variant} disabled={step.isPending} onClick={() => step.mutate()}>
      {step.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
      {label}
    </Button>
  );
}

export function ManagedUnitBillingPanel() {
  const { user } = useAuth();
  const canManage = user?.role === "owner";
  const { data: overview, error, isLoading, refetch } = useManagedOverview();
  const { data: publicPricing } = usePublicPricing();
  const ready = Boolean(overview?.managed && publicPricing);

  // Links such as /billing#extra-inspections arrive before these sections exist.
  useEffect(() => {
    if (ready && window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, [ready]);

  if (isLoading) {
    return (
      <p role="status" className="billing-glass-card flex items-center gap-2 px-5 py-6 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading your plan…
      </p>
    );
  }
  if (error) {
    return (
      <div role="alert" className="billing-glass-card space-y-3 px-5 py-6 text-sm">
        <p className="text-destructive">We couldn't load your plan. {error.message}</p>
        <Button size="sm" variant="outline" onClick={() => void refetch()}>Try again</Button>
      </div>
    );
  }
  if (!overview?.managed) return null;
  const packs = publicPricing?.creditPacks;

  return (
    <div className="space-y-5">
      {canManage ? <EnterpriseOfferCard /> : null}
      <CreditBalances upcoming={overview.upcomingGrants} />
      <PlanSummary overview={overview} />
      {canManage ? <Notices overview={overview} /> : null}
      {canManage && overview.pricing ? <ChangePlan key={`${overview.live}-${overview.subscribedCapacity}-${overview.cycle}`} overview={overview} pricing={overview.pricing} /> : null}
      {canManage && packs ? (
        <>
          <section id="extra-inspections" className="billing-glass-card scroll-mt-6 p-5 md:p-6">
            <div className="space-y-4">
              <SectionHeading icon={CreditCard} title="Buy AI inspection credits">
                For when you need more than your plan includes. Bought credits last {packs.expiryMonths} months. Prices exclude VAT.
              </SectionHeading>
              <CreditPackSelector kind="inspection" packs={packs} />
            </div>
          </section>
          {packs.sms.length ? (
            <section id="sms-credits" className="billing-glass-card scroll-mt-6 p-5 md:p-6">
              <div className="space-y-4">
                <SectionHeading icon={MessageSquare} title="Buy SMS credits">
                  One credit sends one standard UK text. Long messages, or ones with emoji, use more. Prices exclude VAT.
                </SectionHeading>
                <CreditPackSelector kind="sms" packs={packs} />
              </div>
            </section>
          ) : null}
          <AutoTopupCard />
        </>
      ) : null}
    </div>
  );
}

function PlanSummary({ overview }: { overview: ManagedOverview }) {
  const { subscribedCapacity: capacity, actualActiveUnits: used, cycle, contract } = overview;
  const ai = inspectionAllowance(overview.allowance.inspectionsPerYear, cycle);
  const usage = capacity > 0 ? Math.min(100, Math.round((used / capacity) * 100)) : 0;
  return (
    <section className="billing-glass-hero" data-testid="plan-summary">
      <div className="space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2 className="text-2xl font-semibold tracking-tight">{contract ? "Your enterprise agreement" : "Your plan"}</h2>
            <p className="text-sm text-muted-foreground">
              {contract ? `Reference ${contract.reference}. ` : ""}IVY and the standard modules are included. Prices exclude VAT.
            </p>
          </div>
          <Badge variant="outline" className={overview.live && overview.status === "active" ? "text-emerald-700 dark:text-emerald-400" : "text-amber-800 dark:text-amber-400"} data-testid="plan-status">
            {STATUS[overview.status] ?? overview.status}
          </Badge>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Metric label="Units you pay for" value={capacity ? formatCount(capacity) : "—"} hint={capacity ? `${formatCount(Math.max(0, capacity - used))} free` : "No paid plan yet"} />
          {overview.amountMinor !== null && overview.live ? (
            <Metric label="Price" value={`${formatGbp(overview.amountMinor)} / ${perCycle(cycle)}`} hint={`${cycleName(cycle)} billing, + VAT`} />
          ) : null}
          {overview.live ? (
            <Metric label={overview.cancelAtPeriodEnd ? "Ends on" : "Renews on"} value={formatDate(overview.nextInvoiceAt)} />
          ) : null}
          <Metric
            label="Included AI inspections"
            value={`${ai.rate} ${ai.period}`}
            hint={[ai.note, overview.allowance.smsPerMonth ? `${plural(overview.allowance.smsPerMonth, "UK SMS credit")} a month` : null].filter(Boolean).join(" · ") || undefined}
          />
        </div>
        <div className="billing-metric space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="inline-flex items-center gap-2 font-medium">
              <Gauge className="h-4 w-4 text-primary" aria-hidden /> Units in use
            </span>
            <span className="tabular-nums text-muted-foreground">
              {formatCount(used)} of {capacity ? formatCount(capacity) : "—"}
            </span>
          </div>
          <div className="billing-capacity-track" aria-hidden>
            <div
              className={cn("billing-capacity-fill", overview.overCapacity ? "is-over" : overview.approachingCapacity && "is-warn")}
              style={{ width: `${usage}%` }}
            />
          </div>
          <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden /> IVY included
          </p>
        </div>
        {contract ? (
          <>
            <ContractTermsList terms={contract} />
            <p className="text-sm text-muted-foreground">Your agreement sets these terms. Contact your account manager to change them.</p>
          </>
        ) : null}
        {overview.overCapacity || overview.approachingCapacity ? (
          <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm">
            {overview.overCapacity
              ? "You manage more units than your plan covers, so you can't add new ones yet. Emergency reports and tenant messages still work."
              : "You're close to your limit. We never raise it automatically, so change your plan before you add more units."}
          </p>
        ) : null}
      </div>
    </section>
  );
}

function Notices({ overview }: { overview: ManagedOverview }) {
  const { scheduledChange: booked, pendingPayment: pending } = overview;
  const box = "billing-glass-banner flex flex-wrap items-center justify-between gap-3 border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm";
  return (
    <>
      {pending ? (
        <div className={box} data-testid="pending-payment">
          <p>
            Waiting for payment{pending.totalMinor ? ` of ${formatGbp(pending.totalMinor)}` : ""} for {plural(pending.capacity, "unit")}. Nothing changes until it goes through.
          </p>
          <div className="flex flex-wrap gap-2">
            {pending.paymentUrl ? (
              <Button size="sm" asChild>
                <a href={pending.paymentUrl}>Pay now</a>
              </Button>
            ) : null}
            <StepButton url="/api/billing/managed-unit/pending-payment/cancel" label="Cancel change" done="Change cancelled" />
          </div>
        </div>
      ) : null}
      {booked ? (
        <div className={box} data-testid="scheduled-change">
          <p>
            Booked for {formatDate(booked.effectiveAt)}: {plural(booked.capacity, "unit")}, {formatGbp(booked.amountMinor)} / {perCycle(booked.cycle)} + VAT.
          </p>
          <StepButton url="/api/billing/managed-unit/scheduled-change/cancel" label="Cancel booked change" done="Booked change cancelled" />
        </div>
      ) : null}
      {overview.cancelAtPeriodEnd ? (
        <div className={box} data-testid="cancelling">
          <p>Your subscription ends on {formatDate(overview.nextInvoiceAt)}. You can use it until then.</p>
          <StepButton url="/api/billing/managed-unit/reactivate" label="Keep my subscription" done="Your subscription will renew" variant="default" />
        </div>
      ) : null}
      {overview.live && overview.status !== "active" ? (
        <p role="alert" className={box}>
          Your last payment didn't go through.{overview.graceUntil ? ` Please pay by ${formatDate(overview.graceUntil)} to keep full access.` : ""} Use Manage billing to update your card.
        </p>
      ) : null}
    </>
  );
}

function ChangePlan({ overview, pricing }: { overview: ManagedOverview; pricing: ManagedUnitPricingConfig }) {
  const search = useSearch();
  const asked = useMemo(() => new URLSearchParams(search), []); // eslint-disable-line react-hooks/exhaustive-deps
  const start = overview.live
    ? overview.subscribedCapacity
    : Math.max(DEFAULT_NEW_OPERATOR_CAPACITY, overview.actualActiveUnits);
  const [units, setUnits] = useState(asked.get("units") || String(start));
  const [cycle, setCycle] = useState<BillingCycle>(asked.has("billing") ? parseCycle(asked.get("billing")) : overview.cycle);
  const [reviewing, setReviewing] = useState(false);
  const count = readUnits(units);
  const used = overview.actualActiveUnits;
  const unchanged = overview.live && count === overview.subscribedCapacity && cycle === overview.cycle;
  const blocked = overview.pendingPayment
    ? "Finish or cancel the payment above before making another change."
    : overview.live && overview.status !== "active"
      ? "Settle the overdue payment before changing your plan."
      : overview.live && overview.cancelAtPeriodEnd
        ? "Keep your subscription before changing your plan."
        : null;
  return (
    <section id="capacity" className="billing-glass-card scroll-mt-6 p-5 md:p-6">
      <div className="space-y-5">
        <SectionHeading icon={Receipt} title={overview.live ? "Change your plan" : "Choose your plan"}>
          {overview.live
            ? "More units start as soon as you pay. Fewer units, or a different billing period, start at your next renewal."
            : "Pick the number of units you want covered. You review everything before you pay."}
        </SectionHeading>
        {overview.live && !overview.onCurrentPricing ? (
          <p className="text-sm text-muted-foreground" data-testid="protected-price">
            You keep your current price until you confirm a change. The prices below are for new plans.
          </p>
        ) : null}
        <PlanCalculator pricing={pricing} units={units} cycle={cycle} onUnitsChange={setUnits} onCycleChange={setCycle}>
          {(live) =>
            live.state === "enterprise" || live.state === "invalid" || count === null ? null : (
              <div className="space-y-3 text-sm">
                <p className={count < used ? "text-destructive" : "text-muted-foreground"} data-testid="capacity-check">
                  {count < used
                    ? `You manage ${plural(used, "active unit")}. Enter ${formatCount(used)} or more.`
                    : `Covers your ${plural(used, "active unit")}, with room for ${formatCount(count - used)} more.`}
                </p>
                {blocked ? <p className="text-muted-foreground">{blocked}</p> : null}
                <Button
                  disabled={live.state !== "ready" || Boolean(blocked) || unchanged || count < used}
                  onClick={() => setReviewing(true)}
                  data-testid="button-review"
                >
                  {unchanged ? "This is your current plan" : overview.live ? "Review change" : "Review and subscribe"}
                </Button>
                <ReviewChangeDialog open={reviewing} onOpenChange={setReviewing} units={count} cycle={cycle} />
              </div>
            )
          }
        </PlanCalculator>
      </div>
    </section>
  );
}
