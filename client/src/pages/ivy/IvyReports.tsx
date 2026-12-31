import { DATE_TIME, SHORT_DATE } from "@/lib/dates";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FileBarChart, Download } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { IvyCharacter } from "@/components/ivy/IvyCharacter";
import { ivyShellCard, ivyShellHeader } from "@/components/ivy/ivyChrome";
import { pagePad } from "@/lib/responsive";
import { cn } from "@/lib/utils";

type Metric = {
  key: string;
  label: string;
  numerator: number | null;
  denominator: number | null;
  value: number | string | null;
  definition: string;
  exclusions?: string;
  freshness?: string;
  freshnessState?: "fresh" | "stale" | "unknown";
  window?: { from: string; to: string };
  sourceLinks?: string[];
  drillHref?: string;
};

function formatMetricWindow(window?: { from: string; to: string }) {
  if (!window) return "";
  const from = new Date(window.from);
  const to = new Date(window.to);
  if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime())) return "";
  return `${from.toLocaleDateString("en-GB", SHORT_DATE)}–${to.toLocaleDateString("en-GB", SHORT_DATE)}`;
}

export default function IvyReports() {
  const { data: status } = useQuery<{ enabled: boolean }>({
    queryKey: ["/api/ivy/status"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/status")).json(),
  });

  const { data: report, isLoading } = useQuery<{
    metrics: Metric[];
    generatedAt: string;
    note?: string;
    executiveSummary?: string;
    topRisks?: string[];
    countReconciliation?: Record<
      string,
      { reconciled: boolean; aggregateCount: number; filteredCount: number; delta: number }
    >;
  }>({
    queryKey: ["/api/ivy/reports"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/reports")).json(),
    enabled: !!status?.enabled,
  });

  if (status && !status.enabled) {
    return (
      <div className={cn("container mx-auto", pagePad)}>
        <PageHeader icon={FileBarChart} title="IVY ROI Report" description="Enable IVY to view metrics" />
      </div>
    );
  }

  return (
    <div className={cn("container mx-auto space-y-4", pagePad)} data-testid="ivy-reports">
      <div className={cn(ivyShellCard)}>
        <div className={cn(ivyShellHeader, "flex flex-wrap items-start justify-between gap-3 px-4 py-3")}>
          <div className="flex min-w-0 items-start gap-3 lg:min-w-[380px] lg:flex-1">
            <IvyCharacter state="idle" size="md" />
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-primary">Digital Employee</p>
              <PageHeader
                icon={FileBarChart}
                title="IVY Reporting & ROI"
                description="What IVY has done for you, and how each figure is worked out"
              />
              <p className="text-[11px] text-muted-foreground -mt-1">Looking at: IVY Reports</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Button variant="outline" asChild>
              <a href="/api/ivy/reports.csv">
                <Download className="h-4 w-4 mr-1" /> CSV
              </a>
            </Button>
            <Button variant="outline" asChild>
              <a href="/api/ivy/reports/board.md">
                <Download className="h-4 w-4 mr-1" /> Board MD
              </a>
            </Button>
            <Button variant="outline" asChild>
              <a href="/api/ivy/reports/board.pdf" target="_blank" rel="noreferrer">
                Board PDF
              </a>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/reports">All reports</Link>
            </Button>
          </div>
        </div>
      </div>

      {report?.executiveSummary ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Executive summary</CardTitle>
            <CardDescription>Honest capacity notes — no unverified 50% claims</CardDescription>
          </CardHeader>
          <CardContent className="text-sm space-y-2">
            <p>{report.executiveSummary}</p>
            {(report.topRisks || []).length > 0 ? (
              <ul className="text-xs text-muted-foreground list-disc pl-4">
                {report.topRisks!.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading metrics…</p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {(report?.metrics || []).map((m) => (
            <Card key={m.key}>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">{m.label}</CardTitle>
                <CardDescription>{m.definition}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                <p className="text-2xl font-semibold">
                  {m.value == null ? "Unknown" : typeof m.value === "number" ? m.value.toLocaleString() : m.value}
                </p>
                <p className="text-xs text-muted-foreground">
                  num {m.numerator ?? "unknown"}
                  {m.denominator != null ? ` / den ${m.denominator}` : ""}
                </p>
                {m.exclusions ? <p className="text-xs text-muted-foreground">Exclusions: {m.exclusions}</p> : null}
                {m.freshness ? <p className="text-xs text-muted-foreground">Freshness: {m.freshness}</p> : null}
                {m.freshnessState ? (
                  <p className="text-xs text-muted-foreground">
                    Evidence:{" "}
                    {m.freshnessState === "fresh"
                      ? "Up to date"
                      : m.freshnessState === "stale"
                        ? "May be outdated"
                        : "Unknown"}
                    {formatMetricWindow(m.window) ? ` · ${formatMetricWindow(m.window)}` : ""}
                  </p>
                ) : null}
                {m.sourceLinks?.length ? (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {[...new Set(m.sourceLinks)].map((href) => (
                      <Link key={href} href={href} className="text-xs text-primary underline">
                        View evidence
                      </Link>
                    ))}
                  </div>
                ) : null}
                {m.drillHref ? (
                  <Button size="sm" variant="outline" className="mt-2 h-7 text-xs" asChild>
                    <Link href={m.drillHref}>Drill through</Link>
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      {report?.countReconciliation &&
      Object.values(report.countReconciliation).some((entry) => !entry.reconciled) ? (
        <p
          role="alert"
          className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
        >
          Some headline counts do not match their current filtered records. Refresh the report
          before making operational decisions.
        </p>
      ) : null}
      {report?.note ? <p className="text-xs text-muted-foreground">{report.note}</p> : null}
      {report?.generatedAt ? (
        <p className="text-xs text-muted-foreground">
          Snapshot {new Date(report.generatedAt).toLocaleString("en-GB", DATE_TIME)} · export uses same snapshot
        </p>
      ) : null}
    </div>
  );
}
