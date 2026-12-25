import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { FileSignature, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { checkoutUrls, formatCount, formatDate, formatGbp, perCycle, plural, postJson, refreshBilling, type BillingCycle } from "@/lib/billing";
import type { ApiError } from "@/lib/queryClient";
import { SectionHeading } from "./SectionHeading";

export type ContractTerms = {
  reference: string;
  capacity: number;
  cycle: BillingCycle;
  amountMinor: number;
  inspectionsPerUnitPerYear: number;
  smsPerUnitPerMonth: number;
  paymentTerms: "card" | "invoice";
  termMonths: number;
};

type Offer = ContractTerms & {
  id: string;
  version: number;
  status: "sent" | "accepted";
  invoiceDueDays: number | null;
  customerNotes: string | null;
  validUntil: string | null;
};

export function ContractTermsList({ terms, invoiceDueDays }: { terms: ContractTerms; invoiceDueDays?: number | null }) {
  const rows = [
    ["Units", formatCount(terms.capacity)],
    ["Price", `${formatGbp(terms.amountMinor)} / ${perCycle(terms.cycle)} + VAT`],
    ["AI inspections", `${formatCount(terms.capacity * terms.inspectionsPerUnitPerYear)} a year`],
    ["UK SMS credits", `${formatCount(terms.capacity * terms.smsPerUnitPerMonth)} a month`],
    ["Payment", terms.paymentTerms === "card" ? "Card" : invoiceDueDays ? `Invoice, ${plural(invoiceDueDays, "day")} to pay` : "Invoice"],
    ["Minimum term", plural(terms.termMonths, "month")],
  ];
  return (
    <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
      {rows.map(([label, value]) => (
        <div key={label} className="billing-metric">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="mt-0.5 font-semibold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** An enterprise offer waiting for the owner's answer. */
export function EnterpriseOfferCard() {
  const { toast } = useToast();
  const { data } = useQuery<{ offer: Offer | null }>({ queryKey: ["/api/billing/enterprise/offer"] });
  const [consent, setConsent] = useState(false);
  const [declining, setDeclining] = useState(false);
  const offer = data?.offer;
  const answer = useMutation<{ status?: string; url?: string | null }, ApiError, "accept" | "decline">({
    mutationFn: (step) =>
      postJson(`/api/billing/enterprise/offer/${offer!.id}/${step}`, step === "accept" ? { version: offer!.version, consent, ...checkoutUrls("checkout") } : {}),
    onSuccess: async (result, step) => {
      if (result.url) {
        window.location.href = result.url;
        return;
      }
      await refreshBilling();
      toast(
        step === "decline"
          ? { title: "Offer declined", description: "Your current plan has not changed." }
          : result.status === "applied"
            ? { title: "Your enterprise agreement has started" }
            : { title: "Offer accepted", description: "Your new terms start once the payment goes through." },
      );
    },
    onError: () => void refreshBilling(),
  });
  if (!offer) return null;
  const accepted = offer.status === "accepted";
  return (
    <section className="billing-glass-card border-primary/40 p-5 md:p-6" data-testid="enterprise-offer">
      <div className="space-y-4">
        <SectionHeading icon={FileSignature} title={accepted ? "Enterprise offer accepted" : "Your enterprise offer"}>
          {accepted
            ? `Reference ${offer.reference}. Your new terms start once the payment goes through.`
            : `Reference ${offer.reference}, version ${offer.version}.${offer.validUntil ? ` Open until ${formatDate(offer.validUntil)}.` : ""}`}
        </SectionHeading>
        <ContractTermsList terms={offer} invoiceDueDays={offer.invoiceDueDays} />
        {offer.customerNotes ? <p className="whitespace-pre-line text-sm">{offer.customerNotes}</p> : null}
        {answer.isError ? <p role="alert" className="text-sm text-destructive">{answer.error.message}</p> : null}
        {accepted ? null : declining ? (
          <div className="flex flex-wrap items-center gap-2 text-sm" role="group" aria-label="Decline this offer">
            <p>Decline this offer? You would need a new one from our sales team.</p>
            <Button size="sm" variant="destructive" disabled={answer.isPending} onClick={() => answer.mutate("decline")}>Decline offer</Button>
            <Button size="sm" variant="outline" onClick={() => setDeclining(false)}>Keep it</Button>
          </div>
        ) : (
          <>
            <div className="flex items-start gap-2">
              <Checkbox id="offer-consent" className="mt-0.5" checked={consent} onCheckedChange={(v) => setConsent(v === true)} data-testid="offer-consent" />
              <Label htmlFor="offer-consent" className="font-normal leading-snug">
                I accept these terms for my organisation, including {formatGbp(offer.amountMinor)} + VAT every {perCycle(offer.cycle)} for at least {plural(offer.termMonths, "month")}.
              </Label>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button disabled={!consent || answer.isPending || answer.isSuccess} onClick={() => answer.mutate("accept")} data-testid="offer-accept">
                {answer.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
                {offer.paymentTerms === "card" ? "Accept and pay" : "Accept offer"}
              </Button>
              <Button variant="outline" disabled={answer.isPending} onClick={() => setDeclining(true)}>Decline</Button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
