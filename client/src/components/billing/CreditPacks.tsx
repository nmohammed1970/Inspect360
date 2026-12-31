import { useEffect, useId, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { ENTERPRISE_MIN_CREDITS } from "@shared/managedUnitPricing";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { cn } from "@/lib/utils";
import {
  checkoutUrls,
  creditName,
  formatCount,
  formatDate,
  formatGbp,
  plural,
  postJson,
  readUnits,
  useDebounced,
  type CreditKind,
  type PackPrice,
  type PublicPricing,
} from "@/lib/billing";
import type { ApiError } from "@/lib/queryClient";
import { EnterpriseEnquiryDialog } from "./EnterpriseEnquiryDialog";

type Packs = PublicPricing["creditPacks"];

/** Credits, total, price each and saving for one pack. */
export function PackDetails({ kind, pack }: { kind: CreditKind; pack: PackPrice }) {
  return (
    <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
      <span className="font-medium">{plural(pack.quantity, "credit")}</span>
      <span className="font-semibold tabular-nums">{formatGbp(pack.amountMinor)}</span>
      <span className="w-full text-xs text-muted-foreground">
        {formatGbp(pack.perCreditMinor)} per {kind === "sms" ? "SMS" : "inspection"}
        {pack.savingMinor > 0
          ? `. Save ${formatGbp(pack.savingMinor)} (${((pack.savingMinor / (pack.amountMinor + pack.savingMinor)) * 100).toFixed(1)}%)`
          : ""}
      </span>
    </span>
  );
}

type TopupQuote = PackPrice & { currentBalance: number; balanceAfter: number; expiresAt: string };

export function CreditPackSelector({ kind, packs }: { kind: CreditKind; packs: Packs }) {
  const id = useId();
  const free = kind === "inspection" && packs.anyInspectionQuantity;
  const list = packs[kind];
  const [choice, setChoice] = useState(free ? "1" : "");
  const [consent, setConsent] = useState(false);
  const [enquiring, setEnquiring] = useState(false);
  const quantity = readUnits(choice);
  const settled = useDebounced(quantity);
  // Agreement covers one amount, so a different choice needs agreeing again.
  useEffect(() => setConsent(false), [quantity]);

  const quote = useQuery<TopupQuote, ApiError>({
    queryKey: ["/api/billing/managed-unit/topup-quote", kind, settled],
    queryFn: () => postJson("/api/billing/managed-unit/topup-quote", { kind, quantity: settled }),
    enabled: settled !== null,
    gcTime: 0,
  });
  const buy = useMutation<{ url: string }, ApiError>({
    mutationFn: () =>
      postJson("/api/billing/managed-unit/topup-checkout", { kind, quantity, consent, ...checkoutUrls("topup") }),
    onSuccess: ({ url }) => {
      window.location.href = url;
    },
  });
  const current = settled === quantity ? quote.data : undefined;

  return (
    <div className="space-y-4" data-testid={`packs-${kind}`}>
      {free ? (
        <div className="space-y-1.5">
          <Label htmlFor={id}>How many {creditName(kind)} credits?</Label>
          <Input
            id={id}
            className="billing-glass-input max-w-[8rem]"
            inputMode="numeric"
            maxLength={7}
            value={choice}
            onChange={(e) => setChoice(e.target.value)}
            aria-invalid={quantity === null}
          />
          <p className="text-xs text-muted-foreground">{formatGbp(packs.singleInspectionMinor)} each + VAT</p>
        </div>
      ) : (
        <RadioGroup value={choice} onValueChange={setChoice} aria-label={`${creditName(kind)} credit packs`} className="gap-2">
          {list.map((pack) => (
            <Label
              key={pack.quantity}
              htmlFor={`${id}-${pack.quantity}`}
              className={cn(
                "surface-glass-row flex cursor-pointer items-center gap-3 px-3 py-2.5 font-normal",
                choice === String(pack.quantity) && "border-primary ring-1 ring-primary/30",
              )}
            >
              <RadioGroupItem id={`${id}-${pack.quantity}`} value={String(pack.quantity)} />
              <PackDetails kind={kind} pack={pack} />
            </Label>
          ))}
        </RadioGroup>
      )}

      {quantity !== null ? (
        <div className="billing-metric space-y-3 text-sm" aria-live="polite">
          {quote.isError ? (
            <p className="text-destructive">{quote.error.message}</p>
          ) : !current ? (
            <p className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Checking the price…
            </p>
          ) : (
            <>
              <p className="text-lg font-semibold tabular-nums" data-testid={`topup-total-${kind}`}>
                {formatGbp(current.amountMinor)} <span className="text-sm font-normal text-muted-foreground">+ VAT, worked out at payment</span>
              </p>
              <p className="text-muted-foreground">
                Your balance goes from {formatCount(current.currentBalance)} to {formatCount(current.balanceAfter)} {creditName(kind)} credits. These credits last until {formatDate(current.expiresAt)}.
              </p>
              <div className="flex items-start gap-2">
                <Checkbox id={`${id}-consent`} className="mt-0.5" checked={consent} onCheckedChange={(v) => setConsent(v === true)} data-testid={`consent-${kind}`} />
                <Label htmlFor={`${id}-consent`} className="font-normal leading-snug">
                  I agree to buy {plural(current.quantity, `${creditName(kind)} credit`)} for {formatGbp(current.amountMinor)} + VAT.
                </Label>
              </div>
              {buy.isError ? <p role="alert" className="text-destructive">{buy.error.message}</p> : null}
              <Button disabled={!consent || buy.isPending || buy.isSuccess} onClick={() => buy.mutate()} data-testid={`buy-${kind}`}>
                {buy.isPending || buy.isSuccess ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
                Continue to payment
              </Button>
            </>
          )}
        </div>
      ) : null}

      {kind === "inspection" && !free ? (
        <p className="text-sm text-muted-foreground">
          Need more than {formatCount(ENTERPRISE_MIN_CREDITS - 1)} credits?{" "}
          <button type="button" className="font-medium text-foreground underline underline-offset-2" onClick={() => setEnquiring(true)}>
            Request a quotation
          </button>
        </p>
      ) : null}
      <EnterpriseEnquiryDialog open={enquiring} onOpenChange={setEnquiring} quantity={null} kind="inspection_credits" />
    </div>
  );
}
