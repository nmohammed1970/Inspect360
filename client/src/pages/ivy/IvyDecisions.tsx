import { SHORT_DATE } from "@/lib/dates";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { IvyStuckActions } from "@/components/ivy/IvyStuckActions";
import { Link, useSearch } from "wouter";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Scale, Loader2 } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { IvyCharacter } from "@/components/ivy/IvyCharacter";
import { ivyShellCard, ivyShellHeader } from "@/components/ivy/ivyChrome";
import { pagePad } from "@/lib/responsive";
import { cn } from "@/lib/utils";

export default function IvyDecisions() {
  const { toast } = useToast();
  const search = useSearch();
  const urlDecisionId = new URLSearchParams(search).get("decisionId");
  const [reasonById, setReasonById] = useState<Record<string, string>>({});
  const [selectedId, setSelectedId] = useState<string | null>(urlDecisionId);
  const [filter, setFilter] = useState<"open" | "pending" | "info_requested" | "all">("open");
  const [decisionType, setDecisionType] = useState<string>("");
  const [severity, setSeverity] = useState<string>("");
  const [q, setQ] = useState("");
  const [selectedBulk, setSelectedBulk] = useState<Record<string, boolean>>({});

  const { data: status } = useQuery<{ enabled: boolean }>({
    queryKey: ["/api/ivy/status"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/status")).json(),
  });

  const queryString = useMemo(() => {
    const p = new URLSearchParams();
    if (filter !== "all") p.set("status", filter);
    if (decisionType) p.set("decisionType", decisionType);
    if (severity) p.set("severity", severity);
    if (q.trim()) p.set("q", q.trim());
    const s = p.toString();
    return s ? `?${s}` : "";
  }, [filter, decisionType, severity, q]);

  const { data: decisions = [], isLoading, isFetched } = useQuery<any[]>({
    queryKey: ["/api/ivy/decisions", filter, decisionType, severity, q],
    queryFn: async () =>
      (await apiRequest("GET", `/api/ivy/decisions${queryString}`)).json(),
    enabled: !!status?.enabled,
    refetchInterval: 20000,
  });

  const selected = useMemo(
    () => decisions.find((d) => d.id === selectedId) || decisions[0] || null,
    [decisions, selectedId],
  );

  useEffect(() => {
    if (!urlDecisionId) return;
    setSelectedId(urlDecisionId);
  }, [urlDecisionId]);

  useEffect(() => {
    if (!urlDecisionId || !status?.enabled || isLoading || !isFetched) return;
    if (decisions.some((d) => d.id === urlDecisionId)) {
      setSelectedId(urlDecisionId);
      const timer = window.setTimeout(() => {
        document
          .getElementById(`ivy-decision-${urlDecisionId}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 80);
      return () => window.clearTimeout(timer);
    }
    if (filter !== "all") setFilter("all");
  }, [urlDecisionId, decisions, isLoading, isFetched, filter, status?.enabled]);

  const bulkSelectedCount = useMemo(
    () => decisions.filter((d) => selectedBulk[d.id]).length,
    [decisions, selectedBulk],
  );
  const allBulkSelected = decisions.length > 0 && bulkSelectedCount === decisions.length;
  const someBulkSelected = bulkSelectedCount > 0 && !allBulkSelected;

  const toggleSelectAll = () => {
    if (allBulkSelected) {
      setSelectedBulk({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const d of decisions) next[d.id] = true;
    setSelectedBulk(next);
  };

  const resolve = useMutation({
    mutationFn: async (input: { id: string; action: string; reason?: string }) =>
      (
        await apiRequest("POST", `/api/ivy/decisions/${input.id}/resolve`, {
          action: input.action,
          reason: input.reason,
        })
      ).json(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/decisions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/jobs"] });
      toast({ title: "Decision recorded" });
    },
    onError: (e: any) => {
      // The server may have closed the item (e.g. it expired), so reload the queue.
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/decisions"] });
      toast({ variant: "destructive", title: "Resolve failed", description: e.message });
    },
  });

  const bulkMut = useMutation({
    mutationFn: async (input: { action: "approve" | "reject"; reason: string }) => {
      const ids = Object.entries(selectedBulk)
        .filter(([, on]) => on)
        .map(([id]) => id);
      return (
        await apiRequest("POST", "/api/ivy/decisions/bulk", {
          decisionIds: ids,
          action: input.action,
          reason: input.reason,
        })
      ).json();
    },
    onSuccess: (rows: Array<{ id: string; ok: boolean }>) => {
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/decisions"] });
      setSelectedBulk({});
      const ok = rows.filter((r) => r.ok).length;
      toast({ title: `Bulk done · ${ok}/${rows.length} succeeded` });
    },
    onError: (e: any) =>
      toast({ variant: "destructive", title: "Bulk failed", description: e.message }),
  });

  if (status && !status.enabled) {
    return (
      <div className={cn("container mx-auto", pagePad)}>
        <PageHeader icon={Scale} title="Decision Centre" description="IVY is not enabled" />
      </div>
    );
  }

  const evidence = (selected?.evidenceJson || []) as Array<{
    type?: string;
    id?: string;
    label?: string;
    href?: string;
  }>;

  return (
    <div className={cn("container mx-auto space-y-4", pagePad)} data-testid="ivy-decisions">
      <div className={cn(ivyShellCard)}>
        <div className={cn(ivyShellHeader, "flex flex-wrap items-start justify-between gap-3 px-4 py-3")}>
          <div className="flex min-w-0 items-start gap-3 lg:min-w-[380px] lg:flex-1">
            <IvyCharacter state={decisions.length ? "needs_decision" : "idle"} size="lg" />
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-primary">Digital Employee</p>
              <PageHeader
                icon={Scale}
                title="Decision Centre"
                description="Check the evidence and what will happen, then approve or reject"
              />
              <p className="text-[11px] text-muted-foreground -mt-1">Looking at: Decision Centre</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" asChild>
              <Link href="/ivy/activity">Activity</Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/ivy?view=watch">Portfolio Watch</Link>
            </Button>
          </div>
        </div>
      </div>

      <IvyStuckActions enabled={!!status?.enabled} />

      <div className="flex flex-wrap gap-2 items-center">
        {(
          [
            ["open", "Open"],
            ["pending", "Pending"],
            ["info_requested", "Info requested"],
            ["all", "All"],
          ] as const
        ).map(([id, label]) => (
          <Button
            key={id}
            size="sm"
            variant={filter === id ? "default" : "outline"}
            onClick={() => setFilter(id)}
          >
            {label}
          </Button>
        ))}
        <select
          className="h-8 rounded border bg-background px-2 text-xs"
          value={decisionType}
          onChange={(e) => setDecisionType(e.target.value)}
        >
          <option value="">All types</option>
          <option value="manual_review">manual_review</option>
          <option value="maintenance_pilot">maintenance_pilot</option>
          <option value="quote">quote</option>
          <option value="spend">spend</option>
        </select>
        <select
          className="h-8 rounded border bg-background px-2 text-xs"
          value={severity}
          onChange={(e) => setSeverity(e.target.value)}
        >
          <option value="">All severity</option>
          <option value="low">low</option>
          <option value="medium">medium</option>
          <option value="critical">critical</option>
        </select>
        <input
          className="h-8 rounded border bg-background px-2 text-xs min-w-[10rem]"
          placeholder="Search…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Button
          size="sm"
          variant="outline"
          disabled={bulkMut.isPending || !Object.values(selectedBulk).some(Boolean)}
          onClick={() => {
            const reason = window.prompt("Bulk reason (required)") || "";
            if (!reason.trim()) return;
            bulkMut.mutate({ action: "approve", reason: reason.trim() });
          }}
        >
          Bulk approve low-risk
        </Button>
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading decisions…</p>
      ) : decisions.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-muted-foreground">
            No decisions in this filter.
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
          <Card className="min-w-0 lg:col-span-2">
            <CardHeader className="pb-2 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <CardTitle className="text-base">Queue</CardTitle>
                  <CardDescription>
                    {decisions.length} item(s)
                    {bulkSelectedCount > 0 ? ` · ${bulkSelectedCount} selected` : ""}
                  </CardDescription>
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground cursor-pointer select-none">
                <input
                  type="checkbox"
                  className="rounded border-border"
                  checked={allBulkSelected}
                  ref={(el) => {
                    if (el) el.indeterminate = someBulkSelected;
                  }}
                  onChange={toggleSelectAll}
                  aria-label="Select all queue items"
                  data-testid="ivy-decisions-select-all"
                />
                Select all
              </label>
            </CardHeader>
            <CardContent className="space-y-2 max-h-[70vh] overflow-auto">
              {decisions.map((d) => (
                <div
                  key={d.id}
                  id={`ivy-decision-${d.id}`}
                  className={cn(
                    "w-full text-left rounded border p-2 text-sm hover:bg-muted/50 flex gap-2",
                    (selected?.id || "") === d.id && "border-primary bg-primary/5",
                    urlDecisionId === d.id && "ring-2 ring-amber-400 bg-amber-50/80",
                  )}
                >
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={!!selectedBulk[d.id]}
                    onChange={(e) =>
                      setSelectedBulk((prev) => ({ ...prev, [d.id]: e.target.checked }))
                    }
                    aria-label={`Select ${d.title}`}
                  />
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setSelectedId(d.id)}>
                    <div className="flex justify-between gap-2">
                      <span className="font-medium truncate">{d.title}</span>
                      <Badge variant="outline" className="shrink-0 text-[10px] capitalize">
                        {d.status}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {(d.decisionType || "review").replace(/_/g, " ").replace(/^./, (c: string) => c.toUpperCase())} · {d.severity || "medium"}
                      {d.dueAt ? ` · due ${new Date(d.dueAt).toLocaleDateString("en-GB", SHORT_DATE)}` : ""}
                      {d.caseId ? ` · case ${String(d.caseId).slice(0, 8)}…` : ""}
                    </p>
                  </button>
                </div>
              ))}
            </CardContent>
          </Card>

          {selected ? (
            <Card className="lg:col-span-3">
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">{selected.title}</CardTitle>
                    <CardDescription>{(selected.decisionType || "manual_review").replace(/_/g, " ").replace(/^./, (c: string) => c.toUpperCase())}</CardDescription>
                  </div>
                  <Badge className="capitalize">{selected.status?.replace(/_/g, " ")}</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <div className="rounded border bg-muted/30 p-3 space-y-1">
                  <p className="font-medium">IVY recommendation</p>
                  <p className="text-muted-foreground">
                    {selected.rationale || "No recommendation text stored."}
                  </p>
                </div>

                <div className="space-y-1">
                  <p className="font-medium">Evidence</p>
                  {evidence.length === 0 ? (
                    <p className="text-muted-foreground text-xs">No evidence links attached.</p>
                  ) : (
                    <ul className="space-y-1">
                      {evidence.slice(0, 20).map((e, i) => (
                        <li key={`${e.id}-${i}`} className="text-xs">
                          {e.href ? (
                            <Link href={e.href} className="text-primary hover:underline">
                              {e.label || e.id || e.type}
                            </Link>
                          ) : (
                            <span>
                              {e.type}: {e.label || e.id}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="grid gap-2 sm:grid-cols-2 text-xs">
                  <div className="rounded border p-2">
                    <p className="font-medium">Amount</p>
                    <p className="text-muted-foreground">
                      {selected.amountMinor
                        ? `£${(Number(selected.amountMinor) / 100).toFixed(2)}`
                        : "£0.00 / none"}
                    </p>
                  </div>
                  <div className="rounded border p-2">
                    <p className="font-medium">Policy version</p>
                    <p className="text-muted-foreground truncate">
                      {selected.policyVersionId || "—"}
                    </p>
                  </div>
                </div>

                <div className="rounded border p-3 space-y-1 text-xs">
                  <p className="font-medium">Consequences</p>
                  <p>
                    <span className="font-medium">Approve:</span> queues the linked Act job once;
                    domain write runs via allowlisted adapter.
                  </p>
                  <p>
                    <span className="font-medium">Reject:</span> cancels the proposal/job; does{" "}
                    <em>not</em> close any operational case.
                  </p>
                  <p>
                    <span className="font-medium">Request info:</span> keeps the item open until more
                    evidence is provided.
                  </p>
                  <p>
                    <span className="font-medium">Refer:</span> records a referral note for another
                    approver (reason required).
                  </p>
                </div>

                <Textarea
                  placeholder="Reason (required for reject / request info / refer)"
                  value={reasonById[selected.id] || ""}
                  onChange={(e) =>
                    setReasonById((prev) => ({ ...prev, [selected.id]: e.target.value }))
                  }
                  rows={2}
                />
                <div className="flex flex-wrap gap-2">
                  {(["approve", "reject", "request_info", "refer"] as const).map((action) => (
                    <Button
                      key={action}
                      className="capitalize"
                      size="sm"
                      variant={
                        action === "approve"
                          ? "default"
                          : action === "reject"
                            ? "destructive"
                            : "outline"
                      }
                      disabled={resolve.isPending}
                      onClick={() => {
                        const reason = reasonById[selected.id];
                        if (
                          (action === "reject" ||
                            action === "request_info" ||
                            action === "refer") &&
                          !String(reason || "").trim()
                        ) {
                          toast({
                            variant: "destructive",
                            title: "Reason required",
                            description: `Add a reason before ${action.replace("_", " ")}`,
                          });
                          return;
                        }
                        resolve.mutate({ id: selected.id, action, reason });
                      }}
                      data-testid={`button-decision-${action}`}
                    >
                      {resolve.isPending ? (
                        <Loader2 className="h-3 w-3 animate-spin mr-1" />
                      ) : null}
                      {action.replace("_", " ")}
                    </Button>
                  ))}
                </div>
              </CardContent>
            </Card>
          ) : null}
        </div>
      )}
    </div>
  );
}
