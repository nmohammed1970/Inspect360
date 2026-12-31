import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Loader2, Plus, Trash2 } from "lucide-react";
import {
  monthlyNetMinor,
  annualNetMinor,
  validatePricingConfig,
  type ManagedUnitPricingConfig,
} from "@shared/managedUnitPricing";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { cycleName, formatCount, formatDate, formatGbp, minorToPounds, postJson, poundsToMinor, readable, type BillingCycle } from "@/lib/billing";
import { queryClient, type ApiError } from "@/lib/queryClient";

type Version = {
  id: string;
  label: string;
  status: "draft" | "active" | "retired";
  configJson: ManagedUnitPricingConfig;
  notes: string | null;
  effectiveFrom: string | null;
  createdAt: string;
};
type Pair = { count: string; pounds: string };
/** What is typed, before it is read as numbers. */
type Form = {
  bands: Pair[];
  packs: Pair[];
  minimum: string;
  extraInspection: string;
  sms: string;
  smsPacks: string;
  inspections: string;
  smsPerUnit: string;
  annualEnabled: boolean;
};

const KEY = "/api/admin/billing/pricing-versions";
const SAMPLES = [1, 26, 27, 100, 101, 200, 300, 301, 500];

const toForm = (c: ManagedUnitPricingConfig): Form => ({
  bands: c.bands.map((b) => ({ count: b.upTo === null ? "" : String(b.upTo), pounds: minorToPounds(b.unitMinor) })),
  packs: c.inspectionPacks.map((p) => ({ count: String(p.quantity), pounds: minorToPounds(p.amountMinor) })),
  minimum: minorToPounds(c.monthlyMinimumMinor),
  extraInspection: minorToPounds(c.extraInspectionMinor),
  sms: minorToPounds(c.smsUnitMinor),
  smsPacks: c.smsPackSizes.join(", "),
  inspections: String(c.inspectionsPerUnitPerYear),
  smsPerUnit: String(c.smsPerUnitPerMonth),
  annualEnabled: c.annualEnabled,
});

const count = (text: string) => (/^\d{1,7}$/.test(text.trim()) ? Number(text) : NaN);
const money = (text: string) => poundsToMinor(text) ?? NaN;

function toConfig(form: Form, base: ManagedUnitPricingConfig): ManagedUnitPricingConfig {
  const bands = form.bands.map((b) => ({ upTo: b.count.trim() ? count(b.count) : null, unitMinor: money(b.pounds) }));
  return {
    ...base,
    bands,
    selfServeMaxUnits: bands[bands.length - 1]?.upTo ?? null,
    monthlyMinimumMinor: money(form.minimum),
    annualEnabled: form.annualEnabled,
    inspectionsPerUnitPerYear: count(form.inspections),
    smsPerUnitPerMonth: count(form.smsPerUnit),
    extraInspectionMinor: money(form.extraInspection),
    inspectionPacks: form.packs.map((p) => ({ quantity: count(p.count), amountMinor: money(p.pounds) })),
    smsUnitMinor: money(form.sms),
    smsPackSizes: form.smsPacks.split(",").map((s) => s.trim()).filter(Boolean).map(count),
  };
}

export function ManagedUnitPricingVersions() {
  const { toast } = useToast();
  const { data: versions, error } = useQuery<Version[], ApiError>({ queryKey: [KEY] });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  const selected = versions?.find((v) => v.id === selectedId) ?? versions?.find((v) => v.status === "active");

  const create = useMutation<Version, ApiError>({
    mutationFn: () => postJson(KEY, { label, copyFromId: selected?.id }),
    onSuccess: async (draft) => {
      await queryClient.invalidateQueries({ queryKey: [KEY] });
      setSelectedId(draft.id);
      setLabel("");
      toast({ title: "Draft created", description: `Copied from ${selected?.label}.` });
    },
  });

  return (
    <Card className="shadow-none" data-testid="unit-pricing-versions">
      <CardHeader>
        <CardTitle className="text-lg">Unit pricing</CardTitle>
        <CardDescription>
          Prices for property operators. New quotes use the active version. Existing customers keep their price until they confirm a change.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {error ? (
          <p className="text-sm text-destructive">{error.message}</p>
        ) : !versions || !selected ? (
          <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading" />
        ) : (
          <>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Pricing versions">
              {versions.map((v) => (
                <Button key={v.id} size="sm" variant={v.id === selected.id ? "default" : "outline"} aria-pressed={v.id === selected.id} onClick={() => setSelectedId(v.id)}>
                  {v.label}
                  <Badge variant="secondary" className="ml-2">{readable(v.status)}</Badge>
                </Button>
              ))}
            </div>
            <VersionEditor key={selected.id} version={selected} activeLabel={versions.find((v) => v.status === "active")?.label ?? ""} />
            <form
              className="flex flex-wrap items-end gap-2 border-t pt-4"
              onSubmit={(e) => {
                e.preventDefault();
                create.mutate();
              }}
            >
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="version-label">New draft, copied from {selected.label}</Label>
                <Input id="version-label" value={label} maxLength={128} placeholder="Name, such as tiered-2027-04" onChange={(e) => setLabel(e.target.value)} />
              </div>
              <Button type="submit" variant="outline" disabled={!label.trim() || create.isPending}>Create draft</Button>
              {create.isError ? <p role="alert" className="w-full text-sm text-destructive">{create.error.message}</p> : null}
            </form>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function VersionEditor({ version, activeLabel }: { version: Version; activeLabel: string }) {
  const { toast } = useToast();
  const [form, setForm] = useState(() => toForm(version.configJson));
  const [notes, setNotes] = useState(version.notes ?? "");
  const [activating, setActivating] = useState(false);
  const [showImpact, setShowImpact] = useState(false);
  useEffect(() => {
    setForm(toForm(version.configJson));
    setNotes(version.notes ?? "");
  }, [version]);

  const editable = version.status === "draft";
  const config = useMemo(() => toConfig(form, version.configJson), [form, version]);
  const problems = useMemo(() => validatePricingConfig(config), [config]);
  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(version.configJson)) || notes !== (version.notes ?? "");
  const refresh = () => queryClient.invalidateQueries({ queryKey: [KEY] });

  const save = useMutation<Version, ApiError>({
    mutationFn: () => postJson(`${KEY}/${version.id}`, { config, notes }, "PUT"),
    onSuccess: async () => {
      await refresh();
      toast({ title: "Draft saved" });
    },
  });
  const activate = useMutation<Version, ApiError>({
    mutationFn: () => postJson(`${KEY}/${version.id}/activate`),
    onSuccess: async () => {
      await refresh();
      toast({ title: `${version.label} is active`, description: "New quotes use these prices now." });
    },
    onError: (e) => toast({ title: "Not activated", description: e.message, variant: "destructive" }),
  });

  const text = (name: Exclude<keyof Form, "bands" | "packs" | "annualEnabled">, title: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={`price-${name}`}>{title}</Label>
      <Input id={`price-${name}`} disabled={!editable} value={form[name]} onChange={(e) => setForm((f) => ({ ...f, [name]: e.target.value }))} />
    </div>
  );
  const rows = (name: "bands" | "packs", title: string, countLabel: string, poundsLabel: string) => (
    <fieldset className="min-w-0 space-y-2" disabled={!editable}>
      <legend className="text-sm font-medium">{title}</legend>
      {form[name].map((row, i) => (
        <div key={i} className="flex items-center gap-2">
          {(["count", "pounds"] as const).map((part) => (
            <Input
              key={part}
              className="min-w-0 tabular-nums"
              aria-label={`${part === "count" ? countLabel : poundsLabel}, row ${i + 1}`}
              placeholder={part === "count" ? countLabel : poundsLabel}
              value={row[part]}
              onChange={(e) =>
                setForm((f) => ({ ...f, [name]: f[name].map((r, n) => (n === i ? { ...r, [part]: e.target.value } : r)) }))
              }
            />
          ))}
          {editable ? (
            <Button type="button" size="icon" variant="ghost" aria-label={`Remove row ${i + 1}`} onClick={() => setForm((f) => ({ ...f, [name]: f[name].filter((_, n) => n !== i) }))}>
              <Trash2 className="h-4 w-4" />
            </Button>
          ) : null}
        </div>
      ))}
      {editable ? (
        <Button type="button" size="sm" variant="outline" onClick={() => setForm((f) => ({ ...f, [name]: [...f[name], { count: "", pounds: "" }] }))}>
          <Plus className="mr-1 h-4 w-4" /> Add
        </Button>
      ) : null}
    </fieldset>
  );

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        {editable
          ? "This draft is not on sale. Prices are in pounds, before VAT."
          : version.status === "active"
            ? `On sale since ${formatDate(version.effectiveFrom)}. To change prices, create a draft.`
            : "No longer on sale. You can activate it again to go back to these prices."}
      </p>
      <div className="grid gap-6 lg:grid-cols-2">
        {rows("bands", "Price per unit per month", "Up to this many units", "Price per unit (£)")}
        {rows("packs", "AI inspection packs", "Credits", "Pack price (£)")}
      </div>
      <p className="text-xs text-muted-foreground">
        The last band sets the largest portfolio that can buy online. Leave its unit limit empty for no limit. With no packs, any number of credits can be bought at the single price.
      </p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {text("minimum", "Monthly minimum (£)")}
        {text("extraInspection", "One AI inspection (£)")}
        {text("sms", "One SMS credit (£)")}
        {text("smsPacks", "SMS pack sizes")}
        {text("inspections", "AI inspections per unit per year")}
        {text("smsPerUnit", "SMS per unit per month")}
        <div className="flex items-center gap-2 pt-6">
          <Switch id="annual-enabled" disabled={!editable} checked={form.annualEnabled} onCheckedChange={(annualEnabled) => setForm((f) => ({ ...f, annualEnabled }))} />
          <Label htmlFor="annual-enabled">Offer annual billing</Label>
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="version-notes">Notes for the team</Label>
        <Textarea id="version-notes" rows={2} maxLength={2000} disabled={!editable} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
      {problems.length ? (
        <ul role="alert" className="list-disc space-y-1 pl-5 text-sm text-destructive">
          {problems.map((p) => <li key={p}>{p}</li>)}
        </ul>
      ) : (
        <PriceCheck config={config} />
      )}
      {save.isError ? <p role="alert" className="text-sm text-destructive">{save.error.message}</p> : null}
      <div className="flex flex-wrap gap-2">
        {editable ? (
          <Button disabled={!dirty || problems.length > 0 || save.isPending} onClick={() => save.mutate()}>Save draft</Button>
        ) : null}
        {version.status !== "active" ? (
          <Button variant={editable ? "outline" : "default"} disabled={dirty || problems.length > 0 || activate.isPending} onClick={() => setActivating(true)} data-testid="button-activate">
            Activate
          </Button>
        ) : null}
        <Button variant="outline" onClick={() => setShowImpact((v) => !v)} aria-expanded={showImpact}>
          {showImpact ? "Hide customer impact" : "Show customer impact"}
        </Button>
      </div>
      {showImpact ? <Impact id={version.id} /> : null}
      <AlertDialog open={activating} onOpenChange={setActivating}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Put {version.label} on sale?</AlertDialogTitle>
            <AlertDialogDescription>
              It replaces {activeLabel} for every new quote straight away. Quotes that customers have open must be reviewed again. Current customers keep their price until they confirm a change.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Not now</AlertDialogCancel>
            <AlertDialogAction onClick={() => activate.mutate()} data-testid="button-activate-confirm">Put on sale</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function PriceCheck({ config }: { config: ManagedUnitPricingConfig }) {
  const samples = SAMPLES.filter((n) => config.selfServeMaxUnits === null || n <= config.selfServeMaxUnits);
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Example units</TableHead>
            {samples.map((n) => <TableHead key={n} className="text-right">{n}</TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>Monthly</TableCell>
            {samples.map((n) => <TableCell key={n} className="text-right tabular-nums">{formatGbp(monthlyNetMinor(n, config))}</TableCell>)}
          </TableRow>
          <TableRow>
            <TableCell>Annual</TableCell>
            {samples.map((n) => <TableCell key={n} className="text-right tabular-nums">{formatGbp(annualNetMinor(n, config))}</TableCell>)}
          </TableRow>
        </TableBody>
      </Table>
    </div>
  );
}

type ImpactRow = {
  organizationId: string;
  organizationName: string | null;
  live: boolean;
  cycle: BillingCycle;
  capacity: number;
  activeUnits: number;
  currentAmountMinor: number | null;
  currentVersion: string | null;
  newAmountMinor: number | null;
  differenceMinor: number | null;
  outcome: string;
};
const OUTCOMES: Record<string, string> = {
  enterprise_contract: "Keeps its contract",
  protected_current_price: "Keeps its current price",
  moves_at_next_confirmed_change: "Moves at its next confirmed change",
};

function Impact({ id }: { id: string }) {
  const { data, error } = useQuery<{ rows: ImpactRow[] }, ApiError>({ queryKey: [KEY, id, "impact"] });
  if (error) return <p className="text-sm text-destructive">{error.message}</p>;
  if (!data) return <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading" />;
  const paying = data.rows.filter((r) => r.live);
  if (!paying.length) return <p className="text-sm text-muted-foreground">No paying unit-priced customers yet.</p>;
  return (
    <div className="overflow-x-auto rounded-md border" data-testid="impact">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Customer</TableHead>
            <TableHead className="text-right">Units used / paid</TableHead>
            <TableHead>Billing</TableHead>
            <TableHead className="text-right">Pays now</TableHead>
            <TableHead className="text-right">Would pay</TableHead>
            <TableHead className="text-right">Difference</TableHead>
            <TableHead>What happens</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {paying.map((r) => (
            <TableRow key={r.organizationId}>
              <TableCell>{r.organizationName ?? r.organizationId}</TableCell>
              <TableCell className="text-right tabular-nums">{formatCount(r.activeUnits)} / {formatCount(r.capacity)}</TableCell>
              <TableCell>{cycleName(r.cycle)}</TableCell>
              <TableCell className="text-right tabular-nums">{r.currentAmountMinor === null ? "—" : formatGbp(r.currentAmountMinor)}</TableCell>
              <TableCell className="text-right tabular-nums">{r.newAmountMinor === null ? "—" : formatGbp(r.newAmountMinor)}</TableCell>
              <TableCell className="text-right tabular-nums">{r.differenceMinor === null ? "—" : formatGbp(r.differenceMinor)}</TableCell>
              <TableCell>{OUTCOMES[r.outcome] ?? r.outcome}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
