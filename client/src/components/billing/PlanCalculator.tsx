import { useId, useState, type ReactNode } from "react";
import { Loader2, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import {
  cycleName,
  formatCount,
  formatGbp,
  inspectionAllowance,
  perCycle,
  plural,
  readUnits,
  useLiveQuote,
  type BillingCycle,
  type LiveQuote,
  type SubscriptionPrice,
} from "@/lib/billing";
import type { ManagedUnitPricingConfig } from "@shared/managedUnitPricing";
import { EnterpriseEnquiryDialog } from "./EnterpriseEnquiryDialog";

const SLIDER_MAX = 500;

type Props = {
  pricing: ManagedUnitPricingConfig;
  units: string;
  cycle: BillingCycle;
  onUnitsChange: (units: string) => void;
  onCycleChange: (cycle: BillingCycle) => void;
  /** Shown under the inputs, for example a capacity check or a button. */
  children?: (live: LiveQuote) => ReactNode;
};

/** Unit entry with a live price. Used by the public price page and by Billing. */
export function PlanCalculator({ pricing, units, cycle, onUnitsChange, onCycleChange, children }: Props) {
  const id = useId();
  const live = useLiveQuote(units, cycle, pricing);
  const count = readUnits(units);
  const invalid = live.state === "invalid";
  return (
    <div className="grid min-w-0 gap-x-6 gap-y-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:grid-rows-[auto_1fr]" data-testid="plan-calculator">
      <div className="min-w-0 space-y-5">
        <div className="space-y-2">
          <Label htmlFor={id}>How many units do you manage?</Label>
          <Input
            id={id}
            className="billing-glass-input max-w-[12rem] text-lg tabular-nums"
            value={units}
            onChange={(e) => onUnitsChange(e.target.value)}
            inputMode="numeric"
            autoComplete="off"
            maxLength={9}
            aria-invalid={invalid}
            aria-describedby={`${id}-hint`}
            data-testid="input-units"
          />
          <Slider
            className="max-w-md py-3"
            min={1}
            max={SLIDER_MAX}
            step={1}
            value={[Math.min(SLIDER_MAX, count ?? 1)]}
            onValueChange={([value]) => onUnitsChange(String(value))}
            aria-label="Units, up to 500"
          />
          <p id={`${id}-hint`} className={cn("text-sm", invalid ? "text-destructive" : "text-muted-foreground")} role={invalid ? "alert" : undefined}>
            {invalid
              ? "Enter a whole number of units, 1 or more."
              : "A unit is a home, room or bed you let and manage separately. Include vacant ones."}
          </p>
        </div>
        {pricing.annualEnabled ? (
          <div className="space-y-2">
            <p id={`${id}-cycle`} className="text-sm font-medium">Billing</p>
            <ToggleGroup
              type="single"
              variant="outline"
              className="justify-start"
              value={cycle}
              onValueChange={(value) => value && onCycleChange(value as BillingCycle)}
              aria-labelledby={`${id}-cycle`}
            >
              {(["monthly", "yearly"] as const).map((option) => (
                <ToggleGroupItem
                  key={option}
                  value={option}
                  className="min-w-[6rem] data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                  data-testid={`cycle-${option}`}
                >
                  {cycleName(option)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        ) : null}
      </div>
      <aside className="billing-metric min-w-0 self-start lg:col-start-2 lg:row-span-2 lg:row-start-1" aria-live="polite" aria-busy={live.state === "loading" || live.state === "updating"}>
        <QuotePanel live={live} units={count} pricing={pricing} />
      </aside>
      <div className="min-w-0 lg:col-start-1">{children?.(live)}</div>
    </div>
  );
}

function QuotePanel({ live, units, pricing }: { live: LiveQuote; units: number | null; pricing: ManagedUnitPricingConfig }) {
  const [enquiring, setEnquiring] = useState(false);
  if (live.state === "invalid") {
    return <p className="text-sm text-muted-foreground">Your price appears here once you enter your units.</p>;
  }
  if (live.state === "loading") {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Working out your price…
      </p>
    );
  }
  if (live.state === "error") {
    return (
      <div className="space-y-3 text-sm">
        <p className="text-destructive">We couldn't work out your price. {live.message}</p>
        <Button size="sm" variant="outline" onClick={live.retry}>Try again</Button>
      </div>
    );
  }
  if (live.state === "enterprise") {
    return (
      <div className="space-y-3" data-testid="enterprise-panel">
        <h3 className="text-lg font-semibold tracking-tight">
          Managing more than {formatCount(pricing.selfServeMaxUnits ?? SLIDER_MAX)} units?
        </h3>
        <p className="text-sm text-muted-foreground">
          Larger portfolios get an agreement built around their units, inspections and messaging. Tell us what you manage and our team will be in touch.
        </p>
        <Button className="h-auto min-h-10 w-full whitespace-normal" onClick={() => setEnquiring(true)} data-testid="button-enterprise">
          Request an enterprise consultation
        </Button>
        <EnterpriseEnquiryDialog open={enquiring} onOpenChange={setEnquiring} quantity={units} />
      </div>
    );
  }
  return <QuoteSummary quote={live.quote} updating={live.state === "updating"} pricing={pricing} />;
}

function QuoteSummary({ quote, updating, pricing }: { quote: SubscriptionPrice; updating: boolean; pricing: ManagedUnitPricingConfig }) {
  const firstRate = formatGbp(pricing.bands[0].unitMinor);
  const ai = inspectionAllowance(quote.annualInspections, quote.cycle);
  const included = [
    `${ai.rate} AI inspection${ai.count === 1 ? "" : "s"} ${ai.period}, shared across your workspace${ai.note ? ` (${ai.note})` : ""}`,
    quote.monthlySms > 0 ? `${plural(quote.monthlySms, "UK SMS credit")} a month` : null,
    "IVY, your AI property operations employee",
    "Standard modules, with staff and tenant accounts",
  ].filter(Boolean);
  return (
    <div className={cn("space-y-4 text-sm transition-opacity", updating && "opacity-50")} data-testid="quote-summary">
      <div>
        <p className="text-3xl font-bold tracking-tight tabular-nums" data-testid="quote-total">
          {formatGbp(quote.netMinor)}
          <span className="text-sm font-normal text-muted-foreground"> / {perCycle(quote.cycle)} + VAT</span>
        </p>
        <p className="mt-1 text-muted-foreground">
          {updating ? "Updating…" : `${formatGbp(quote.effectiveUnitMonthlyMinor)} per unit per month, for ${plural(quote.units, "unit")}`}
        </p>
      </div>
      {quote.bands.length > 1 ? (
        <table className="w-full tabular-nums">
          <caption className="sr-only">How the monthly price is made up</caption>
          <tbody>
            {quote.bands.map((band) => (
              <tr key={band.from}>
                <th scope="row" className="py-0.5 text-left font-normal text-muted-foreground">
                  Units {band.from}–{band.to} at {formatGbp(band.unitMinor)}
                </th>
                <td className="py-0.5 text-right">{formatGbp(band.amountMinor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {quote.savingsMonthlyMinor > 0 ? (
        <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2" data-testid="quote-saving">
          Volume pricing saves you <strong>{formatGbp(quote.savingsMonthlyMinor)} a month</strong> (
          {formatGbp(quote.savingsAnnualMinor)} a year) against {firstRate} for every unit.
        </p>
      ) : null}
      <ul className="space-y-1.5">
        {included.map((line) => (
          <li key={line} className="flex gap-2">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
            <span>{line}</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        {quote.minimumApplied ? "This is our minimum price. " : ""}
        Minimum {formatGbp(quote.monthlyMinimumMinor)} a month. Prices exclude VAT. Fair use applies.
      </p>
    </div>
  );
}
