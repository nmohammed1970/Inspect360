import { DATE_TIME } from "@/lib/dates";
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Loader2, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/PageHeader";
import { useToast } from "@/hooks/use-toast";
import { formatCount, formatDate, formatGbp, plural, postJson, readable } from "@/lib/billing";
import { queryClient, type ApiError } from "@/lib/queryClient";
import { pagePad, tabsListScroll } from "@/lib/responsive";
import { cn } from "@/lib/utils";
import { BillingInvoicesTab } from "./BillingInvoicesTab";

const BASE = "/api/admin/billing";

export default function AdminBillingOperations() {
  const { data: me } = useQuery<{ canManagePricing: boolean }>({ queryKey: ["/api/admin/me"] });
  if (!me) return null;
  return (
    <div className={cn("min-w-0 space-y-6", pagePad)}>
      <PageHeader icon={ShieldCheck} title="Billing operations" description="Problems to review, what customers cost to serve, and who changed what." />
      {me.canManagePricing ? (
        <Tabs defaultValue="exceptions">
          <TabsList className={tabsListScroll}>
            <TabsTrigger value="exceptions">To review</TabsTrigger>
            <TabsTrigger value="invoices">Invoices</TabsTrigger>
            <TabsTrigger value="margin">Margin</TabsTrigger>
            <TabsTrigger value="reconcile">Reconcile</TabsTrigger>
            <TabsTrigger value="costs">Costs</TabsTrigger>
            <TabsTrigger value="ai-limits">AI limits</TabsTrigger>
            <TabsTrigger value="audit">Audit</TabsTrigger>
          </TabsList>
          <TabsContent value="exceptions" className="mt-4"><Exceptions /></TabsContent>
          <TabsContent value="invoices" className="mt-4"><BillingInvoicesTab /></TabsContent>
          <TabsContent value="margin" className="mt-4"><Margin /></TabsContent>
          <TabsContent value="reconcile" className="mt-4"><Reconcile /></TabsContent>
          <TabsContent value="costs" className="mt-4"><CostEvents /></TabsContent>
          <TabsContent value="ai-limits" className="mt-4"><AiLimitsTab /></TabsContent>
          <TabsContent value="audit" className="mt-4"><Audit /></TabsContent>
        </Tabs>
      ) : (
        <p className="text-sm text-muted-foreground">You need pricing access to see this page. Ask an admin who has it to add it on the Team page.</p>
      )}
    </div>
  );
}

/** Shows loading, failure and empty results the same way in every tab. */
function useList<T>(url: string) {
  const { data, error } = useQuery<T, ApiError>({ queryKey: [url] });
  const notice = error ? (
    <p role="alert" className="text-sm text-destructive">{error.message}</p>
  ) : !data ? (
    <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading" />
  ) : null;
  return { data, notice };
}

const Empty = ({ children }: { children: string }) => <p className="py-8 text-center text-sm text-muted-foreground">{children}</p>;

type Exception = { id: string; organizationId: string | null; type: string; message: string; status: string; resolutionNote: string | null; createdAt: string; resolvedAt: string | null };

function Exceptions() {
  const [status, setStatus] = useState<"open" | "resolved">("open");
  const { data, notice } = useList<Exception[]>(`${BASE}/exceptions?status=${status}`);
  return (
    <div className="space-y-4">
      <Button size="sm" variant="outline" onClick={() => setStatus(status === "open" ? "resolved" : "open")}>
        {status === "open" ? "Show resolved" : "Show open"}
      </Button>
      {notice}
      {data?.length === 0 ? <Empty>{status === "open" ? "Nothing needs your review." : "Nothing resolved yet."}</Empty> : null}
      <ul className="space-y-3">{data?.map((item) => <ExceptionItem key={item.id} item={item} />)}</ul>
    </div>
  );
}

function ExceptionItem({ item }: { item: Exception }) {
  const [note, setNote] = useState("");
  const resolve = useMutation<unknown, ApiError>({
    mutationFn: () => postJson(`${BASE}/exceptions/${item.id}/resolve`, { note }),
    onSuccess: () => queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith(`${BASE}/exceptions`) }),
  });
  return (
    <li className="space-y-3 rounded-md border p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">{readable(item.type)}</Badge>
        <span className="text-muted-foreground">{formatDate(item.createdAt)}</span>
        {item.organizationId ? <span className="break-all text-xs text-muted-foreground">Organisation {item.organizationId}</span> : null}
      </div>
      <p>{item.message}</p>
      {item.status === "resolved" ? (
        <p className="text-muted-foreground">Resolved {formatDate(item.resolvedAt)}: {item.resolutionNote}</p>
      ) : (
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); resolve.mutate(); }}>
          <Input className="max-w-md" aria-label="How was this resolved?" placeholder="How was this resolved?" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
          <Button type="submit" size="sm" variant="outline" disabled={!note.trim() || resolve.isPending}>Mark resolved</Button>
          {resolve.isError ? <p role="alert" className="w-full text-destructive">{resolve.error.message}</p> : null}
        </form>
      )}
    </li>
  );
}

type Assumptions = { smsSegmentMicros: number; aiReportMicros: number; platformUnitMonthMicros: number; targetMarginPercent: number };
type MarginRow = {
  organizationId: string;
  organizationName: string | null;
  capacity: number | null;
  subscriptionMinor: number;
  topupMinor: number;
  revenueMinor: number;
  aiReports: number;
  smsSegments: number;
  costMinor: number;
  marginPercent: number | null;
  belowTarget: boolean;
};

function Margin() {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const { data, notice } = useList<{ assumptions: Assumptions; rows: MarginRow[] }>(`${BASE}/margin?month=${month}`);
  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <Label htmlFor="margin-month">Month</Label>
        <Input id="margin-month" type="month" className="w-48" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
      </div>
      {notice}
      {data?.rows.length === 0 ? <Empty>No paying unit-priced customers.</Empty> : null}
      {data?.rows.length ? (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Customer</TableHead>
                <TableHead className="text-right">Units</TableHead>
                <TableHead className="text-right">Subscription</TableHead>
                <TableHead className="text-right">Credit packs</TableHead>
                <TableHead className="text-right">AI reports</TableHead>
                <TableHead className="text-right">SMS</TableHead>
                <TableHead className="text-right">Estimated cost</TableHead>
                <TableHead className="text-right">Margin</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.rows.map((r) => (
                <TableRow key={r.organizationId}>
                  <TableCell>{r.organizationName ?? r.organizationId}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCount(r.capacity ?? 0)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatGbp(r.subscriptionMinor)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatGbp(r.topupMinor)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCount(r.aiReports)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatCount(r.smsSegments)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatGbp(r.costMinor)}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", r.belowTarget && "font-medium text-destructive")}>
                    {r.marginPercent === null ? "—" : `${r.marginPercent}%`}{r.belowTarget ? <span className="block text-xs">Below target</span> : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}
      {data ? <AssumptionsForm assumptions={data.assumptions} /> : null}
    </div>
  );
}

/** Pounds with up to six decimals, held as whole millionths. */
const toMicros = (text: string) => (/^\d{1,3}(\.\d{1,6})?$/.test(text.trim()) ? Math.round(Number(text) * 1_000_000) : null);
const COST_FIELDS = [
  ["smsSegmentMicros", "One SMS (£)"],
  ["aiReportMicros", "One AI inspection report (£)"],
  ["platformUnitMonthMicros", "IVY, hosting and support per unit per month (£)"],
] as const;

function AssumptionsForm({ assumptions }: { assumptions: Assumptions }) {
  const { toast } = useToast();
  const [form, setForm] = useState<Record<string, string>>({});
  useEffect(() => {
    setForm({
      ...Object.fromEntries(COST_FIELDS.map(([key]) => [key, String(assumptions[key] / 1_000_000)])),
      targetMarginPercent: String(assumptions.targetMarginPercent),
    });
  }, [assumptions]);
  const values = Object.fromEntries(COST_FIELDS.map(([key]) => [key, toMicros(form[key] ?? "")]));
  const target = /^\d{1,3}$/.test(form.targetMarginPercent ?? "") ? Number(form.targetMarginPercent) : null;
  const valid = Object.values(values).every((v) => v !== null) && target !== null && target <= 100;
  const save = useMutation<unknown, ApiError>({
    mutationFn: () => postJson(`${BASE}/cost-assumptions`, { ...values, targetMarginPercent: target }, "PUT"),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith(`${BASE}/margin`) });
      toast({ title: "Cost assumptions saved" });
    },
  });
  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle className="text-lg">Cost assumptions</CardTitle>
        <CardDescription>Estimates used for margins here and on enterprise contracts. Payment fees, commission and tax are not included.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[...COST_FIELDS, ["targetMarginPercent", "Target margin (%)"] as const].map(([key, label]) => (
            <div key={key} className="space-y-1.5">
              <Label htmlFor={`cost-${key}`}>{label}</Label>
              <Input id={`cost-${key}`} inputMode="decimal" value={form[key] ?? ""} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} />
            </div>
          ))}
        </div>
        {save.isError ? <p role="alert" className="text-sm text-destructive">{save.error.message}</p> : null}
        <Button disabled={!valid || save.isPending} onClick={() => save.mutate()}>Save assumptions</Button>
      </CardContent>
    </Card>
  );
}

type Finding = { type: string; organizationId?: string; [key: string]: unknown };

const FINDING_NAMES: Record<string, string> = {
  payment_not_recorded: "Paid in Stripe but not recorded here",
  refund_not_recorded: "Refunded in Stripe but not recorded here",
  several_subscriptions: "More than one running subscription in Stripe",
  check_incomplete: "Too many payments or refunds to check them all",
};

function FindingDetails({ details }: { details: Record<string, unknown> }) {
  if (typeof details.amountMinor !== "number") {
    return <span className="block text-muted-foreground">{Object.entries(details).map(([k, v]) => `${k}: ${String(v)}`).join(", ")}</span>;
  }
  const { amountMinor, currency, date, url, invoice, charge } = details as Record<string, any>;
  return (
    <span className="block text-muted-foreground">
      {formatGbp(amountMinor, currency)} on {formatDate(date)}, {invoice ? `invoice ${invoice}` : `payment ${charge}`}
      {url ? <> · <a href={url} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">{invoice ? "Open invoice" : "Open receipt"}</a></> : null}
    </span>
  );
}

function Reconcile() {
  const run = useMutation<{ checked: number; mismatchCount: number; findings: Finding[] }, ApiError, boolean>({
    mutationFn: (compareWithStripe) => postJson(`${BASE}/reconcile`, { compareWithStripe }),
  });
  return (
    <div className="space-y-4 text-sm">
      <p className="text-muted-foreground">Compares what we hold with what customers use and pay for. It reports differences and never changes anything. Checking against Stripe also looks for payments and refunds of the last 90 days that were not recorded here, and can take a few minutes.</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={run.isPending} onClick={() => run.mutate(false)}>Check our records</Button>
        <Button variant="outline" disabled={run.isPending} onClick={() => run.mutate(true)}>Check against Stripe</Button>
        {run.isPending ? <Loader2 className="h-5 w-5 animate-spin self-center" aria-label="Checking" /> : null}
      </div>
      {run.isError ? <p role="alert" className="text-destructive">{run.error.message}</p> : null}
      {run.data ? (
        <div className="space-y-3" role="status">
          <p>{plural(run.data.checked, "subscription")} checked, {plural(run.data.mismatchCount, "difference")} found.</p>
          <ul className="space-y-2">
            {run.data.findings.map(({ type, organizationId, organizationName, ...details }, i) => (
              <li key={i} className="break-words rounded-md border p-3">
                <span className="font-medium">{FINDING_NAMES[type] ?? readable(type)}</span>
                {organizationId ? <span className="block text-xs text-muted-foreground">{organizationName ? `${organizationName}, ` : ""}organisation {organizationId}</span> : null}
                <FindingDetails details={details} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

type CostEvent = { id: string; organizationId: string; workflowType: string | null; model: string | null; inputTokens: number | null; outputTokens: number | null; smsSegments: number | null; costMicros: number | null; createdAt: string };

function CostEvents() {
  const { data, notice } = useList<CostEvent[]>(`${BASE}/cost-events`);
  return (
    <>
      {notice}
      {data?.length === 0 ? <Empty>No costs recorded yet.</Empty> : null}
      {data?.length ? (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader><TableRow><TableHead>When</TableHead><TableHead>Work</TableHead><TableHead>Organisation</TableHead><TableHead>Usage</TableHead><TableHead className="text-right">Estimated cost</TableHead></TableRow></TableHeader>
            <TableBody>
              {data.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="whitespace-nowrap">{formatDate(c.createdAt)}</TableCell>
                  <TableCell>{c.workflowType === "sms" ? "SMS" : c.workflowType === "ai_inspection" ? "AI inspection" : c.workflowType === "ask" ? "IVY chat" : readable(c.workflowType ?? "other")}</TableCell>
                  <TableCell className="break-all text-xs">{c.organizationId}</TableCell>
                  <TableCell>{c.smsSegments ? plural(c.smsSegments, "SMS credit") : c.inputTokens ? `${formatCount(c.inputTokens + (c.outputTokens ?? 0))} tokens${c.model ? `, ${c.model}` : ""}` : "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{c.costMicros === null ? "In platform cost" : `£${(c.costMicros / 1_000_000).toFixed(3)}`}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}
    </>
  );
}

type AiLimits = { companyDailyRequests: number; overallDailyRequests: number; analysesPerInspection: number };
type AiUsage = { day: string; limits: AiLimits; overallUsed: number; companies: Array<{ organizationId: string; name: string; used: number }> };
const AI_LIMIT_FIELDS = [
  ["companyDailyRequests", "One company, requests per day"],
  ["overallDailyRequests", "All companies together, requests per day"],
  ["analysesPerInspection", "Full AI analyses of one inspection"],
] as const;

function AiLimitsTab() {
  const { data, notice } = useList<AiUsage>(`${BASE}/ai-limits`);
  if (!data) return notice;
  return (
    <div className="space-y-6">
      <AiLimitsForm limits={data.limits} />
      <Card className="shadow-none">
        <CardHeader>
          <CardTitle className="text-lg">Used today</CardTitle>
          <CardDescription>{formatCount(data.overallUsed)} of {formatCount(data.limits.overallDailyRequests)} requests across all companies. The count starts again at midnight (UTC).</CardDescription>
        </CardHeader>
        <CardContent>
          {data.companies.length === 0 ? <Empty>No company has used AI today.</Empty> : (
            <Table>
              <TableHeader><TableRow><TableHead>Company</TableHead><TableHead className="text-right">Requests</TableHead></TableRow></TableHeader>
              <TableBody>
                {data.companies.map((c) => (
                  <TableRow key={c.organizationId}>
                    <TableCell>{c.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCount(c.used)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function AiLimitsForm({ limits }: { limits: AiLimits }) {
  const { toast } = useToast();
  const [form, setForm] = useState<Record<string, string>>({});
  useEffect(() => {
    setForm(Object.fromEntries(AI_LIMIT_FIELDS.map(([key]) => [key, String(limits[key])])));
  }, [limits]);
  const values = Object.fromEntries(AI_LIMIT_FIELDS.map(([key]) => [key, /^\d{1,7}$/.test(form[key] ?? "") ? Number(form[key]) : null]));
  const valid = Object.values(values).every((v) => v !== null);
  const save = useMutation<unknown, ApiError>({
    mutationFn: () => postJson(`${BASE}/ai-limits`, values, "PUT"),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [`${BASE}/ai-limits`] });
      toast({ title: "AI limits saved" });
    },
  });
  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle className="text-lg">AI limits</CardTitle>
        <CardDescription>One request is one inspection point, chat message or document. A generated picture counts as ten. At 80% of a daily limit you get an entry under To review. 0 switches AI off.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid items-end gap-4 sm:grid-cols-3">
          {AI_LIMIT_FIELDS.map(([key, label]) => (
            <div key={key} className="space-y-1.5">
              <Label htmlFor={`ai-${key}`}>{label}</Label>
              <Input id={`ai-${key}`} inputMode="numeric" value={form[key] ?? ""} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} />
            </div>
          ))}
        </div>
        {save.isError ? <p role="alert" className="text-sm text-destructive">{save.error.message}</p> : null}
        <Button disabled={!valid || save.isPending} onClick={() => save.mutate()}>Save limits</Button>
      </CardContent>
    </Card>
  );
}

type AuditEntry = { id: string; actorType: string; actorId: string | null; organizationId: string | null; action: string; beforeJson: unknown; afterJson: unknown; createdAt: string };

function Audit() {
  const { data, notice } = useList<AuditEntry[]>(`${BASE}/audit`);
  return (
    <>
      {notice}
      {data?.length === 0 ? <Empty>No changes recorded yet.</Empty> : null}
      <ul className="space-y-2">
        {data?.map((a) => (
          <li key={a.id} className="rounded-md border p-3 text-sm">
            <div className="flex flex-wrap justify-between gap-2">
              <span className="font-medium">{readable(a.action)}</span>
              <span className="text-muted-foreground">{new Date(a.createdAt).toLocaleString("en-GB", DATE_TIME)}</span>
            </div>
            <p className="break-all text-xs text-muted-foreground">
              {readable(a.actorType)}{a.actorId ? ` ${a.actorId}` : ""}{a.organizationId ? `, organisation ${a.organizationId}` : ""}
            </p>
            {a.beforeJson || a.afterJson ? (
              <details className="mt-2">
                <summary className="cursor-pointer text-xs">Show values</summary>
                <div className="mt-2 grid gap-2 md:grid-cols-2">
                  {([["Before", a.beforeJson], ["After", a.afterJson]] as const).map(([label, value]) =>
                    value ? (
                      <div key={label} className="min-w-0">
                        <p className="text-xs font-medium">{label}</p>
                        <pre className="overflow-x-auto rounded bg-muted p-2 text-xs">{JSON.stringify(value, null, 2)}</pre>
                      </div>
                    ) : null,
                  )}
                </div>
              </details>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}
