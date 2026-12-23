import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Save } from "lucide-react";

function pounds(minor: number) {
  return (minor / 100).toFixed(2);
}

function toMinor(value: string) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

export function ManagedUnitAdminRates() {
  const { toast } = useToast();
  const { data, isLoading } = useQuery<{
    rates: {
      monthlyUnitMinor: number;
      monthlyMinimumMinor: number;
      annualUnitMinor: number;
      annualMinimumMinor: number;
      extraInspectionMinor: number;
      annualEnabled: boolean;
    };
    enabled: boolean;
    pilotOrgIds: string;
  }>({
    queryKey: ["/api/admin/billing/managed-unit/rates"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/billing/managed-unit/rates")).json(),
  });

  const [form, setForm] = useState({
    monthly: "3.00",
    monthlyMin: "79.00",
    annual: "36.00",
    annualMin: "0.00",
    extra: "3.00",
    annualEnabled: true,
    enabled: false,
    pilotOrgIds: "",
  });

  useEffect(() => {
    if (!data) return;
    setForm({
      monthly: pounds(data.rates.monthlyUnitMinor),
      monthlyMin: pounds(data.rates.monthlyMinimumMinor),
      annual: pounds(data.rates.annualUnitMinor),
      annualMin: pounds(data.rates.annualMinimumMinor),
      extra: pounds(data.rates.extraInspectionMinor),
      annualEnabled: data.rates.annualEnabled,
      enabled: data.enabled,
      pilotOrgIds: data.pilotOrgIds || "",
    });
  }, [data]);

  const save = useMutation({
    mutationFn: async () => {
      const monthlyUnitMinor = toMinor(form.monthly);
      const monthlyMinimumMinor = toMinor(form.monthlyMin);
      const annualUnitMinor = toMinor(form.annual);
      const annualMinimumMinor = toMinor(form.annualMin);
      const extraInspectionMinor = toMinor(form.extra);
      if (
        monthlyUnitMinor == null ||
        monthlyMinimumMinor == null ||
        annualUnitMinor == null ||
        annualMinimumMinor == null ||
        extraInspectionMinor == null
      ) {
        throw new Error("Enter valid pound amounts");
      }
      return (
        await apiRequest("PUT", "/api/admin/billing/managed-unit/rates", {
          monthlyUnitMinor,
          monthlyMinimumMinor,
          annualUnitMinor,
          annualMinimumMinor,
          extraInspectionMinor,
          annualEnabled: form.annualEnabled,
          enabled: form.enabled,
          pilotOrgIds: form.pilotOrgIds,
        })
      ).json();
    },
    onSuccess: () => {
      toast({ title: "Managed-unit rates published", description: "Existing subscriptions keep frozen amounts." });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/billing/managed-unit/rates"] });
    },
    onError: (e: any) => toast({ title: "Save failed", description: e.message, variant: "destructive" }),
  });

  const dryRun = useMutation({
    mutationFn: async () => (await apiRequest("GET", "/api/admin/billing/managed-unit/migration-dry-run")).json(),
    onError: (e: any) => toast({ title: "Dry-run failed", description: e.message, variant: "destructive" }),
  });

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading managed-unit rates…
      </div>
    );
  }

  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle className="text-lg">Managed-unit rates</CardTitle>
        <CardDescription>
          Operator organisations use managed-unit billing. Publishing new rates does not change existing subscriptions.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {[
            ["monthly", "Monthly £ / unit"],
            ["monthlyMin", "Monthly minimum £"],
            ["annual", "Annual £ / unit"],
            ["annualMin", "Annual minimum £"],
            ["extra", "Extra inspection £"],
          ].map(([key, label]) => (
            <div key={key} className="space-y-1.5">
              <Label htmlFor={key}>{label}</Label>
              <Input
                id={key}
                value={(form as any)[key]}
                onChange={(e) => setForm((prev) => ({ ...prev, [key]: e.target.value }))}
              />
            </div>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.annualEnabled}
            onChange={(e) => setForm((prev) => ({ ...prev, annualEnabled: e.target.checked }))}
          />
          Annual checkout enabled
        </label>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Save className="h-4 w-4 mr-2" />}
            Publish rates
          </Button>
          <Button variant="outline" onClick={() => dryRun.mutate()} disabled={dryRun.isPending}>
            Migration dry-run
          </Button>
        </div>
        {dryRun.data?.rows ? (
          <pre className="text-xs overflow-auto max-h-48 rounded border p-2">
            {JSON.stringify(dryRun.data.rows, null, 2)}
          </pre>
        ) : null}
      </CardContent>
    </Card>
  );
}
