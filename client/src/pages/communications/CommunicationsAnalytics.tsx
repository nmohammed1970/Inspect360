import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
} from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { MetricSummaryCard } from "@/components/workspace";
import { StatusMixChart } from "@/pages/communications/CommunicationsAnalyticsCharts";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { pagePad } from "@/lib/responsive";
import {
  communicationCaseStatusTone,
  priorityTone,
} from "@shared/statusPriorityStyles";

type Analytics = {
  windowDays: number;
  volume: {
    totalCreated: number;
    openNow: number;
    resolved: number;
    unassigned: number;
    overdue: number;
    awaitingApproval?: number;
    reopened?: number;
  };
  slaPercent: number | null;
  reopenedRate?: number | null;
  byCategory: Array<{ key: string | null; label: string; count: number }>;
  byStatus?: Array<{ key: string; count: number }>;
  attentionList: Array<{
    id: string;
    reference: string;
    subject: string;
    status: string;
    priority: string;
  }>;
  denominators: Record<string, string>;
};

function formatLabel(value: string): string {
  return value
    .replace(/_/g, " ")
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export default function CommunicationsAnalytics() {
  const [days, setDays] = useState(30);
  const { toast } = useToast();

  const query = useQuery<Analytics>({
    queryKey: ["/api/communications/analytics", days],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/communications/analytics?days=${days}`);
      return res.json();
    },
  });

  const exportMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/communications/analytics/export", { days });
      return res.json();
    },
    onSuccess: (payload) => {
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `communications-analytics-${days}d.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast({ title: "Export downloaded (logged)" });
    },
    onError: (e: Error) =>
      toast({ variant: "destructive", title: "Export failed", description: e.message }),
  });

  const data = query.data;
  const categoryMax = Math.max(1, ...(data?.byCategory.map((row) => row.count) ?? [1]));

  return (
    <div className={cn("container mx-auto min-w-0 space-y-6", pagePad)}>
      <PageHeader
        icon={BarChart3}
        title="Communications analytics"
        description="Volume, SLA, and attention across the communications hub"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-border/80 bg-background p-0.5">
              {[7, 30, 90].map((d) => (
                <Button
                  key={d}
                  size="sm"
                  variant={days === d ? "brand" : "ghost"}
                  className="h-8 px-3"
                  onClick={() => setDays(d)}
                >
                  {d}d
                </Button>
              ))}
            </div>
            <Button
              variant="outline"
              onClick={() => exportMutation.mutate()}
              disabled={exportMutation.isPending}
            >
              <Download className="w-4 h-4 mr-1" />
              Export
            </Button>
            <Button variant="outline" asChild>
              <Link href="/communications">Inbox</Link>
            </Button>
          </div>
        }
      />

      {query.isLoading || !data ? (
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-[5.5rem] rounded-lg" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <MetricSummaryCard
              label="Created"
              value={data.volume.totalCreated}
              subLabel={`Last ${data.windowDays} days`}
              tone="info"
              icon={BarChart3}
            />
            <MetricSummaryCard
              label="Open now"
              value={data.volume.openNow}
              subLabel="Active"
              tone="warning"
              icon={Clock}
            />
            <MetricSummaryCard
              label="SLA %"
              value={data.slaPercent != null ? `${data.slaPercent}%` : "—"}
              subLabel="First response met"
              tone={data.slaPercent != null && data.slaPercent < 80 ? "critical" : "success"}
              icon={CheckCircle2}
            />
            <MetricSummaryCard
              label="Overdue"
              value={data.volume.overdue}
              subLabel={`Unassigned ${data.volume.unassigned} · Reopen ${data.reopenedRate ?? 0}%`}
              tone={data.volume.overdue > 0 ? "critical" : "muted"}
              icon={AlertTriangle}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <section className="rounded-xl border border-border/80 bg-card p-4 md:p-5">
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <h3 className="font-medium">By status</h3>
                <p className="text-xs text-muted-foreground">Cases in this window</p>
              </div>
              <StatusMixChart
                rows={
                  data.byStatus ?? [
                    { key: "open", count: data.volume.openNow },
                    { key: "resolved", count: data.volume.resolved },
                  ]
                }
              />
            </section>

            <section className="rounded-xl border border-border/80 bg-card p-4 md:p-5">
              <div className="mb-4 flex items-baseline justify-between gap-3">
                <h3 className="font-medium">By category</h3>
                <p className="text-xs text-muted-foreground">Cases in this window</p>
              </div>
              {data.byCategory.length ? (
                <ul className="space-y-3">
                  {data.byCategory.map((row) => (
                    <li key={row.key || row.label} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="min-w-0 truncate">{row.label}</span>
                        <span className="tabular-nums text-muted-foreground">{row.count}</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-[color:var(--brand-teal-deep,#007e86)]"
                          style={{ width: `${Math.max(6, (row.count / categoryMax) * 100)}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">No data in window</p>
              )}
            </section>
          </div>

          <section className="overflow-hidden rounded-xl border border-border/80 bg-card">
            <div className="flex items-baseline justify-between gap-3 border-b border-border/60 px-4 py-3 md:px-5">
              <div className="min-w-0">
                <h3 className="font-medium">Needs attention</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Urgent, overdue, or unassigned open cases
                </p>
              </div>
              <p className="shrink-0 text-xs tabular-nums text-muted-foreground">
                {data.attentionList.length} case{data.attentionList.length === 1 ? "" : "s"}
              </p>
            </div>
            {data.attentionList.length ? (
              <ul className="divide-y divide-border/50">
                {data.attentionList.map((row) => (
                  <li key={row.id}>
                    <Link
                      href={`/communications/cases/${row.id}`}
                      className="flex flex-col gap-2 px-4 py-3 transition-colors hover:bg-muted/40 sm:flex-row sm:items-center sm:gap-4 md:px-5"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-mono text-[11px] tabular-nums text-muted-foreground">
                          {row.reference}
                        </p>
                        <p className="truncate text-sm font-medium text-foreground" title={row.subject}>
                          {row.subject}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <StatusBadge tone={communicationCaseStatusTone(row.status)}>
                          {formatLabel(row.status)}
                        </StatusBadge>
                        <StatusBadge tone={priorityTone(row.priority)}>
                          {formatLabel(row.priority)}
                        </StatusBadge>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-4 py-6 text-sm text-muted-foreground md:px-5">Nothing urgent right now</p>
            )}
            <p className="border-t border-border/60 px-4 py-3 text-xs text-muted-foreground md:px-5">
              SLA is the share of first responses that arrived before their due time.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
