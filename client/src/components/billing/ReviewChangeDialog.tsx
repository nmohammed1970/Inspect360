import { useEffect, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  checkoutUrls,
  cycleName,
  formatCount,
  formatDate,
  formatGbp,
  perCycle,
  plural,
  postJson,
  refreshBilling,
  type BillingCycle,
  type SubscriptionPrice,
} from "@/lib/billing";
import type { ApiError } from "@/lib/queryClient";
import { dialogContentBase, dialogFooterSticky } from "@/lib/responsive";

type Review = {
  quoteId: string;
  effect: "checkout" | "now" | "renewal";
  effectiveAt: string | null;
  expiresAt: string;
  current: { capacity: number; cycle: BillingCycle; amountMinor: number } | null;
  proposed: SubscriptionPrice;
  renewal: { cycle: BillingCycle; amountMinor: number } | null;
  due: { netMinor: number; taxMinor: number | null; totalMinor: number; creditMinor: number };
  addedCredits: { inspection: number; sms: number };
  activeUnits: number;
  shortfall: number;
  replacesScheduledChange: boolean;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  units: number;
  cycle: BillingCycle;
};

const price = (minor: number, cycle: BillingCycle) => `${formatGbp(minor)} / ${perCycle(cycle)} + VAT`;

/** Shows exactly what a change costs and when it starts. Nothing happens until it is confirmed. */
export function ReviewChangeDialog({ open, onOpenChange, units, cycle }: Props) {
  const { toast } = useToast();
  const review = useMutation<Review, ApiError>({
    mutationFn: () => postJson("/api/billing/managed-unit/review", { units, cycle }),
  });
  const confirm = useMutation<{ status?: string; url?: string; effectiveAt?: string | null }, ApiError, Review>({
    mutationFn: (quote) =>
      quote.effect === "checkout"
        ? postJson("/api/billing/managed-unit/checkout", { quoteId: quote.quoteId, ...checkoutUrls("checkout") })
        : postJson("/api/billing/managed-unit/confirm", { quoteId: quote.quoteId }),
    onSuccess: async (result) => {
      if (result.url) {
        window.location.href = result.url;
        return;
      }
      await refreshBilling();
      onOpenChange(false);
      toast(
        result.status === "scheduled"
          ? { title: "Change booked", description: `It starts on ${formatDate(result.effectiveAt)}. Your current plan stays as it is until then.` }
          : result.status === "applied"
            ? { title: "Plan updated", description: "Your new capacity and credits are ready to use." }
            : { title: "Waiting for payment", description: "Your new capacity starts once the payment goes through." },
      );
    },
  });

  function load() {
    confirm.reset();
    review.mutate();
  }
  useEffect(() => {
    if (open) load();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const quote = review.data;
  const stale = confirm.error?.code === "QUOTE_STALE";
  const busy = confirm.isPending || confirm.isSuccess;
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className={dialogContentBase} data-testid="dialog-review">
        <DialogHeader>
          <DialogTitle>Review your {quote?.current ? "change" : "subscription"}</DialogTitle>
          <DialogDescription>Nothing changes until you confirm.</DialogDescription>
        </DialogHeader>
        {review.isPending ? (
          <p role="status" className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Preparing your quote…
          </p>
        ) : review.isError ? (
          <p role="alert" className="py-4 text-sm text-destructive" data-testid="review-error">{review.error.message}</p>
        ) : quote ? (
          <ReviewDetails quote={quote} />
        ) : null}
        {confirm.isError ? (
          <p role="alert" className="text-sm text-destructive">{confirm.error.message}</p>
        ) : null}
        <DialogFooter className={dialogFooterSticky}>
          <Button variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>Go back</Button>
          {review.isError || stale ? (
            <Button onClick={load} data-testid="button-review-again">Review again</Button>
          ) : (
            <Button disabled={!quote || busy} onClick={() => quote && confirm.mutate(quote)} data-testid="button-confirm-change">
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
              {quote?.effect === "checkout" ? "Continue to payment" : quote?.effect === "renewal" ? "Book this change" : "Confirm and pay"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Row({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium tabular-nums" data-testid={testId}>{children}</dd>
    </div>
  );
}

function ReviewDetails({ quote }: { quote: Review }) {
  const { current, proposed, due, addedCredits, effect } = quote;
  const added = [
    addedCredits.inspection ? plural(addedCredits.inspection, "AI inspection credit") : null,
    addedCredits.sms ? plural(addedCredits.sms, "SMS credit") : null,
  ].filter(Boolean);
  return (
    <div className="space-y-4 text-sm">
      <dl className="divide-y">
        {current ? (
          <Row label="Now">
            {plural(current.capacity, "unit")}, {price(current.amountMinor, current.cycle)}
          </Row>
        ) : null}
        <Row label={current ? "New plan" : "Your plan"} testId="review-proposed">
          {plural(proposed.units, "unit")}, {price(proposed.netMinor, proposed.cycle)}
        </Row>
        <Row label="Billing">{cycleName(proposed.cycle)}</Row>
        <Row label="Starts" testId="review-starts">
          {effect === "checkout" ? "When you pay" : effect === "now" ? "When the payment goes through" : `At renewal, ${formatDate(quote.effectiveAt)}`}
        </Row>
        {quote.renewal ? (
          <Row label="From your next renewal">
            {cycleName(quote.renewal.cycle)}, {price(quote.renewal.amountMinor, quote.renewal.cycle)}
          </Row>
        ) : null}
        {due.taxMinor === null ? (
          <Row label="VAT">Worked out at payment</Row>
        ) : due.totalMinor > 0 ? (
          <Row label="VAT">{formatGbp(due.taxMinor)}</Row>
        ) : null}
        <Row label="To pay now" testId="review-due">
          <span className="text-base font-bold">{formatGbp(due.totalMinor)}</span>
          {due.taxMinor === null ? " + VAT" : ""}
        </Row>
        <Row label="Credits added now" testId="review-credits">{added.length ? added.join(", ") : "None"}</Row>
      </dl>
      {effect === "now" && due.totalMinor > 0 ? (
        <p className="text-muted-foreground">You pay only for the rest of your current period. Your renewal date stays the same.</p>
      ) : null}
      {due.creditMinor > 0 ? (
        <p className="text-muted-foreground">
          Your new price is lower for the rest of this period, so {formatGbp(due.creditMinor)} is taken off your next invoice.
        </p>
      ) : null}
      {effect === "renewal" ? (
        <p className="text-muted-foreground">Your current plan and credits stay as they are until then. There is no refund for the period you have paid for.</p>
      ) : null}
      {quote.replacesScheduledChange ? <p className="text-muted-foreground">This replaces the change you already booked.</p> : null}
      <p
        className={quote.shortfall ? "rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2" : "rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2"}
        data-testid="review-capacity"
      >
        {quote.shortfall
          ? `You have ${plural(quote.activeUnits, "active unit")}, ${formatCount(quote.shortfall)} more than this covers.`
          : `This covers your ${plural(quote.activeUnits, "active unit")}, with room for ${formatCount(proposed.units - quote.activeUnits)} more.`}
      </p>
    </div>
  );
}
