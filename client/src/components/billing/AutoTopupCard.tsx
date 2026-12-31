import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Loader2, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { formatGbp, minorToPounds, plural, postJson, poundsToMinor } from "@/lib/billing";
import { queryClient, type ApiError } from "@/lib/queryClient";
import { SectionHeading } from "./SectionHeading";

type AutoTopup = {
  enabled: boolean;
  packCode: string | null;
  threshold: number;
  monthlyCapMinor: number | null;
  pausedReason: string | null;
  spentThisMonthMinor: number;
  purchasesThisMonth: number;
  maxPurchasesPerMonth: number;
  packs: Array<{ code: string; quantity: number; amountMinor: number }>;
  canEnable: boolean;
};

const KEY = "/api/billing/v2/auto-topup";

/** Automatic AI inspection top-up. Off until an owner agrees to a pack, a trigger and a monthly limit. */
export function AutoTopupCard() {
  const { toast } = useToast();
  const { data, error } = useQuery<AutoTopup, ApiError>({ queryKey: [KEY] });
  const [packCode, setPackCode] = useState("");
  const [threshold, setThreshold] = useState("5");
  const [cap, setCap] = useState("");
  const [consent, setConsent] = useState(false);

  useEffect(() => {
    if (!data) return;
    setPackCode(data.packs.some((p) => p.code === data.packCode) ? data.packCode! : "");
    setThreshold(String(data.threshold));
    setCap(data.monthlyCapMinor === null ? "" : minorToPounds(data.monthlyCapMinor));
    setConsent(false);
  }, [data]);
  // Agreement covers these exact settings.
  useEffect(() => setConsent(false), [packCode, threshold, cap]);

  const save = useMutation<AutoTopup, ApiError, boolean>({
    mutationFn: (enabled) =>
      postJson(
        KEY,
        enabled ? { enabled, packCode, threshold: Number(threshold), monthlyCapMinor: poundsToMinor(cap), consent } : { enabled },
        "PUT",
      ),
    onSuccess: (next) => {
      queryClient.setQueryData([KEY], next);
      toast({ title: next.enabled ? "Automatic top-up is on" : "Automatic top-up is off" });
    },
  });

  if (error) return <p className="billing-glass-card p-5 text-sm text-destructive">{error.message}</p>;
  if (!data) return null;
  const pack = data.packs.find((p) => p.code === packCode);
  const thresholdOk = /^\d{1,5}$/.test(threshold.trim()) && Number(threshold) <= 10_000;
  const capMinor = poundsToMinor(cap);
  const capOk = capMinor !== null && pack !== undefined && capMinor >= pack.amountMinor;

  return (
    <section className="billing-glass-card p-5 md:p-6" data-testid="auto-topup">
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <SectionHeading icon={Zap} title="Automatic top-up">
            Buy AI inspection credits when your balance runs low. It stays off unless you turn it on.
          </SectionHeading>
          <Badge variant="outline" data-testid="auto-topup-status">{data.enabled ? "On" : "Off"}</Badge>
        </div>
        {data.enabled ? (
          <p className="text-sm text-muted-foreground">
            {formatGbp(data.spentThisMonthMinor)} spent this month in {plural(data.purchasesThisMonth, "purchase")}. At most {plural(data.maxPurchasesPerMonth, "purchase")} a month.
          </p>
        ) : null}
        {data.enabled && data.pausedReason ? <p role="alert" className="text-sm text-destructive">{data.pausedReason}</p> : null}
        {!data.canEnable ? (
          <p className="text-sm text-muted-foreground">You can turn this on once you have a paid subscription.</p>
        ) : data.packs.length === 0 ? (
          <p className="text-sm text-muted-foreground">There are no packs available for automatic top-up.</p>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="auto-pack">Pack to buy</Label>
                <Select value={packCode} onValueChange={setPackCode}>
                  <SelectTrigger id="auto-pack" className="billing-glass-input" data-testid="auto-pack">
                    <SelectValue placeholder="Choose a pack" />
                  </SelectTrigger>
                  <SelectContent>
                    {data.packs.map((p) => (
                      <SelectItem key={p.code} value={p.code}>{plural(p.quantity, "credit")}, {formatGbp(p.amountMinor)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="auto-threshold">When credits fall to</Label>
                <Input id="auto-threshold" className="billing-glass-input" inputMode="numeric" value={threshold} aria-invalid={!thresholdOk} onChange={(e) => setThreshold(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="auto-cap">Monthly limit (£, before VAT)</Label>
                <Input id="auto-cap" className="billing-glass-input" inputMode="decimal" value={cap} aria-invalid={cap !== "" && !capOk} onChange={(e) => setCap(e.target.value)} />
              </div>
            </div>
            {pack && cap !== "" && !capOk ? (
              <p className="text-sm text-destructive">The monthly limit must cover at least one pack ({formatGbp(pack.amountMinor)}).</p>
            ) : null}
            {pack && capOk && thresholdOk ? (
              <div className="flex items-start gap-2">
                <Checkbox id="auto-consent" className="mt-0.5" checked={consent} onCheckedChange={(v) => setConsent(v === true)} />
                <Label htmlFor="auto-consent" className="font-normal leading-snug">
                  I authorise Inspect360 to charge my saved payment method {formatGbp(pack.amountMinor)} + VAT for {plural(pack.quantity, "credit")} whenever my balance falls to {threshold.trim()}, up to {formatGbp(capMinor!)} a month. I can turn this off at any time.
                </Label>
              </div>
            ) : null}
          </>
        )}
        {save.isError ? <p role="alert" className="text-sm text-destructive">{save.error.message}</p> : null}
        <div className="flex flex-wrap gap-2">
          {data.canEnable && data.packs.length ? (
            <Button disabled={!pack || !capOk || !thresholdOk || !consent || save.isPending} onClick={() => save.mutate(true)} data-testid="auto-save">
              {save.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
              {data.enabled ? "Save changes" : "Turn on"}
            </Button>
          ) : null}
          {data.enabled ? (
            <Button variant="outline" disabled={save.isPending} onClick={() => save.mutate(false)} data-testid="auto-off">Turn off</Button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
