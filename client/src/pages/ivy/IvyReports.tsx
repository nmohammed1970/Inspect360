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
  numerator: number;
  denominator: number | null;
  value: number | string | null;
  definition: string;
  exclusions?: string;
  freshness?: string;
  drillHref?: string;
};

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
          <div className="flex items-start gap-3 min-w-0">
            <IvyCharacter state="idle" size="md" />
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-primary">Digital Employee</p>
              <PageHeader
                icon={FileBarChart}
                title="IVY Reporting & ROI"
                description="Every metric documents numerator, denominator, exclusions, and freshness"
              />
              <p className="text-[11px] text-muted-foreground -mt-1">Looking at: IVY Reports</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Button variant="outline" className="rounded-full" asChild>
              <a href="/api/ivy/reports.csv">
                <Download className="h-4 w-4 mr-1" /> CSV
              </a>
            </Button>
            <Button variant="outline" className="rounded-full" asChild>
              <a href="/api/ivy/reports/board.md">
                <Download className="h-4 w-4 mr-1" /> Board MD
              </a>
            </Button>
            <Button variant="outline" className="rounded-full" asChild>
              <a href="/api/ivy/reports/board.pdf" target="_blank" rel="noreferrer">
                Board PDF
              </a>
            </Button>
            <Button variant="outline" className="rounded-full" asChild>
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
                  {m.value == null ? "N/A" : typeof m.value === "number" ? m.value.toLocaleString() : m.value}
                </p>
                <p className="text-xs text-muted-foreground">
                  num {m.numerator}
                  {m.denominator != null ? ` / den ${m.denominator}` : ""}
                </p>
                {m.exclusions ? <p className="text-xs text-muted-foreground">Exclusions: {m.exclusions}</p> : null}
                {m.freshness ? <p className="text-xs text-muted-foreground">Freshness: {m.freshness}</p> : null}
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
      {report?.note ? <p className="text-xs text-muted-foreground">{report.note}</p> : null}
      {report?.generatedAt ? (
        <p className="text-xs text-muted-foreground">
          Snapshot {new Date(report.generatedAt).toLocaleString("en-GB")} · export uses same snapshot
        </p>
      ) : null}
    </div>
  );
}
