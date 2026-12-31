import { useMutation, useQuery } from "@tanstack/react-query";
import { useRoute } from "wouter";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BarChart3, Download, ExternalLink } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { StatusBadge } from "@/components/StatusBadge";
import type { SemanticTone } from "@shared/statusPriorityStyles";
import { ContextualLink } from "@/navigation";
import {
  BmEmptyState,
  BmMetaChip,
  BmPanel,
  BmSection,
} from "./BmSection";

function packTone(status: string): SemanticTone {
  const s = (status || "").toLowerCase();
  if (s === "published") return "success";
  if (s === "approved") return "info";
  if (s === "review") return "warning";
  if (s === "superseded") return "muted";
  return "muted";
}

function formatWhen(value?: string | Date | null) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const SECTION_META: Array<{ key: string; label: string }> = [
  { key: "executiveSummary", label: "Executive summary" },
  { key: "inspections", label: "Inspections" },
  { key: "safety", label: "Safety" },
  { key: "jobsSla", label: "Jobs / SLA" },
  { key: "cases", label: "Stakeholder cases" },
  { key: "mobilisation", label: "Mobilisation" },
  { key: "capex", label: "CAPEX / major works" },
  { key: "inventory", label: "External Inventory" },
  { key: "finance", label: "Finance" },
  { key: "riskExceptions", label: "Risk & exceptions" },
];

function DrillList({
  items,
}: {
  items?: Array<{ href?: string; title?: string; name?: string; id?: string; [k: string]: any }>;
}) {
  if (!items?.length) {
    return <p className="text-xs text-muted-foreground">No rows in this section.</p>;
  }
  return (
    <ul className="space-y-1.5 text-sm">
      {items.slice(0, 12).map((item, i) => {
        const label =
          item.title ||
          item.name ||
          item.hazard ||
          item.subject ||
          item.id ||
          `Item ${i + 1}`;
        return (
          <li key={item.id || i} className="flex items-center justify-between gap-2">
            <span className="truncate">{label}</span>
            {item.href ? (
              <ContextualLink
                href={item.href}
                fromLabel="Client report"
                trail={[
                  { href: "/block-management", label: "Block Management" },
                  { href: "/block-management/packs", label: "Client reporting" },
                ]}
                className="inline-flex items-center gap-1 text-xs text-primary shrink-0"
              >
                Open <ExternalLink className="h-3 w-3" />
              </ContextualLink>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export default function ReportDetailPage() {
  const { toast } = useToast();
  const [, params] = useRoute("/block-management/reports/:reportId");
  const reportId = params?.reportId || "";
  const [commentary, setCommentary] = useState("");
  const [redactionsText, setRedactionsText] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [correctionTitle, setCorrectionTitle] = useState("");

  const { data, isLoading, refetch } = useQuery<any>({
    queryKey: ["/api/block-management/packs", reportId],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/packs/${reportId}`)).json(),
    enabled: !!reportId,
  });

  const act = useMutation({
    mutationFn: async ({
      method,
      path,
      body,
    }: {
      method: string;
      path: string;
      body?: unknown;
    }) => apiRequest(method, path, body),
    onSuccess: () => {
      refetch();
      toast({ title: "Updated" });
    },
    onError: (e: Error) =>
      toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  if (isLoading || !data?.pack) {
    return (
      <BmSection icon={BarChart3} title="Client report" description="Loading…">
        <BmEmptyState icon={BarChart3} title="Loading report" />
      </BmSection>
    );
  }

  const p = data.pack;
  const sections = (p.sectionsJson || {}) as Record<string, any>;
  /** Packs made without External Inventory don't show an empty section for it. */
  const sectionList = SECTION_META.filter((s) => s.key !== "inventory" || sections.inventory);
  const completeness = (p.completenessJson || {}) as Record<string, any>;
  const freshness = (p.freshnessJson || {}) as Record<string, any>;
  const editable = ["draft", "review"].includes(p.status);

  return (
    <BmSection
      icon={BarChart3}
      title={p.title}
      description="Published reports can’t be changed. A correction makes a new version that replaces this one."
      testId="page-bm-report-detail"
    >
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <ContextualLink
          href="/block-management/packs"
          fromLabel={p.title || "Client report"}
          trail={[
            { href: "/block-management", label: "Block Management" },
            { href: "/block-management/packs", label: "Client reporting" },
          ]}
        >
          ← Client reporting
        </ContextualLink>
        <StatusBadge tone={packTone(p.status)} appearance="soft">
          <span className="capitalize">{p.status}</span>
        </StatusBadge>
        <BmMetaChip>Audience {p.audience}</BmMetaChip>
        <BmMetaChip>
          {String(p.templateKey || "").replace(/_/g, " ")} v{p.templateVersion}
        </BmMetaChip>
        <BmMetaChip>Version {p.versionNumber}</BmMetaChip>
        {p.scheduledDraft ? <BmMetaChip>Scheduled draft (never auto-publishes)</BmMetaChip> : null}
        {p.blockId ? (
          <ContextualLink
            href={`/blocks/${p.blockId}`}
            fromLabel={p.title || "Client report"}
            trail={[
              { href: "/block-management", label: "Block Management" },
              { href: "/block-management/packs", label: "Client reporting" },
            ]}
          >
            Block
          </ContextualLink>
        ) : null}
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <BmPanel title="Completeness">
          <ul className="text-sm space-y-1">
            {sectionList.map((s) => {
              const missingKey =
                s.key === "jobsSla"
                  ? "jobs"
                  : s.key === "riskExceptions"
                    ? "risk"
                    : s.key === "executiveSummary"
                      ? "executive"
                      : s.key;
              const missing = (completeness.missing || []).includes(missingKey);
              return (
                <li key={s.key} className="flex justify-between gap-2">
                  <span>{s.label}</span>
                  <span className="text-xs text-muted-foreground">
                    {missing ? "Missing" : "Present"}
                  </span>
                </li>
              );
            })}
          </ul>
          {(completeness.missing || []).length ? (
            <p className="mt-2 text-xs text-amber-700">
              Missing: {(completeness.missing || []).join(", ")}
            </p>
          ) : (
            <p className="mt-2 text-xs text-muted-foreground">No completeness gaps flagged.</p>
          )}
        </BmPanel>
        <BmPanel title="How up to date it is">
          <dl className="text-sm space-y-1">
            <div className="flex justify-between gap-2">
              <dt>Generated</dt>
              <dd>{formatWhen(freshness.generatedAt || p.snapshotJson?.generatedAt)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Finance as-of</dt>
              <dd>{formatWhen(freshness.financeAsOf || p.financeAsOf)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Finance reconciled</dt>
              <dd>{freshness.financeFresh ? "Yes" : "No — exception required"}</dd>
            </div>
          </dl>
          {(freshness.staleLabels || []).length ? (
            <p className="mt-2 text-xs text-amber-700">
              Stale: {(freshness.staleLabels || []).join(", ")}
            </p>
          ) : null}
        </BmPanel>
        <BmPanel title="Downloads">
          <div className="flex flex-col gap-2">
            <Button size="sm" variant="outline" asChild>
              <a href={`/api/block-management/packs/${p.id}/pdf`} target="_blank" rel="noreferrer">
                <Download className="mr-2 h-4 w-4" />
                Download pack (HTML/PDF)
              </a>
            </Button>
            <Button size="sm" variant="outline" asChild>
              <a
                href={`/api/block-management/packs/${p.id}/evidence-index`}
                target="_blank"
                rel="noreferrer"
              >
                <Download className="mr-2 h-4 w-4" />
                Evidence index
              </a>
            </Button>
          </div>
        </BmPanel>
      </div>

      <Tabs defaultValue="executiveSummary">
        <TabsList className="flex h-auto flex-wrap gap-1">
          {sectionList.map((s) => (
            <TabsTrigger key={s.key} value={s.key}>
              {s.label}
            </TabsTrigger>
          ))}
          <TabsTrigger value="review">Review</TabsTrigger>
          <TabsTrigger value="publish">Publish / history</TabsTrigger>
        </TabsList>

        {sectionList.map((s) => {
          const dataSection = sections[s.key] || {};
          const items =
            dataSection.items ||
            dataSection.blocks ||
            dataSection.compliance ||
            dataSection.requiredDocuments ||
            [];
          return (
            <TabsContent key={s.key} value={s.key} className="space-y-3">
              <BmPanel title={s.label}>
                {dataSection.href ? (
                  <p className="mb-2 text-xs">
                    <ContextualLink
                      href={dataSection.href}
                      fromLabel={p.title || "Client report"}
                      trail={[
                        { href: "/block-management", label: "Block Management" },
                        { href: "/block-management/packs", label: "Client reporting" },
                      ]}
                    >
                      Section drilldown
                    </ContextualLink>
                  </p>
                ) : null}
                {s.key === "finance" ? (
                  <div className="text-sm space-y-1">
                    <p>{dataSection.label || (dataSection.reconciled ? "Reconciled" : "—")}</p>
                    <p className="text-xs text-muted-foreground">
                      As-of {formatWhen(dataSection.asOf)}
                    </p>
                    {dataSection.href ? (
                      <ContextualLink
                        href={dataSection.href}
                        fromLabel={p.title || "Client report"}
                        trail={[
                          { href: "/block-management", label: "Block Management" },
                          { href: "/block-management/packs", label: "Client reporting" },
                        ]}
                      >
                        Open finance
                      </ContextualLink>
                    ) : null}
                  </div>
                ) : s.key === "executiveSummary" ? (
                  <div className="text-sm space-y-2">
                    <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                      <span>{dataSection.blockCount ?? 0} blocks</span>
                      <span>{dataSection.openJobs ?? 0} open jobs</span>
                      <span>{dataSection.openCases ?? 0} open cases</span>
                      <span>{dataSection.openRisks ?? 0} risks</span>
                    </div>
                    <DrillList items={dataSection.blocks} />
                  </div>
                ) : (
                  <DrillList items={items} />
                )}
              </BmPanel>
            </TabsContent>
          );
        })}

        <TabsContent value="review" className="space-y-3">
          <BmPanel title="Commentary & redactions">
            <div className="space-y-3">
              <div className="space-y-2">
                <Label>Commentary / finance exception</Label>
                <Textarea
                  value={commentary || p.commentary || ""}
                  onChange={(e) => setCommentary(e.target.value)}
                  rows={3}
                  disabled={!editable}
                  placeholder="Explain exclusions, stale finance, or residual risk"
                />
              </div>
              <div className="space-y-2">
                <Label>Redactions (one reason per line)</Label>
                <Textarea
                  value={
                    redactionsText ||
                    (p.redactionsJson || [])
                      .map((r: any) => r.reason || JSON.stringify(r))
                      .join("\n")
                  }
                  onChange={(e) => setRedactionsText(e.target.value)}
                  rows={3}
                  disabled={!editable}
                />
              </div>
              {editable ? (
                <Button
                  size="sm"
                  disabled={act.isPending}
                  onClick={() =>
                    act.mutate({
                      method: "PATCH",
                      path: `/api/block-management/packs/${p.id}`,
                      body: {
                        commentary: commentary || p.commentary || null,
                        redactionsJson: (redactionsText || "")
                          .split("\n")
                          .map((line) => line.trim())
                          .filter(Boolean)
                          .map((reason) => ({ reason })),
                      },
                    })
                  }
                >
                  Save review notes
                </Button>
              ) : null}
            </div>
          </BmPanel>

          <BmPanel title="Actions">
            <div className="flex flex-wrap gap-2">
              {p.status === "draft" ? (
                <Button
                  size="sm"
                  disabled={act.isPending}
                  onClick={() =>
                    act.mutate({
                      method: "POST",
                      path: `/api/block-management/packs/${p.id}/submit-review`,
                    })
                  }
                >
                  Submit for review
                </Button>
              ) : null}
              {["draft", "review"].includes(p.status) ? (
                <Button
                  size="sm"
                  disabled={act.isPending}
                  onClick={() =>
                    act.mutate({
                      method: "POST",
                      path: `/api/block-management/packs/${p.id}/approve`,
                    })
                  }
                >
                  Approve
                </Button>
              ) : null}
            </div>
            {["review", "approved"].includes(p.status) ? (
              <div className="mt-3 space-y-2">
                <Label>Reject → draft (reason required)</Label>
                <Input
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Why this returns to draft"
                />
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={act.isPending || !rejectReason.trim()}
                  onClick={() =>
                    act.mutate({
                      method: "POST",
                      path: `/api/block-management/packs/${p.id}/reject`,
                      body: { reason: rejectReason },
                    })
                  }
                >
                  Reject to draft
                </Button>
              </div>
            ) : null}
            {p.rejectionReason ? (
              <p className="mt-2 text-xs text-destructive">Last rejection: {p.rejectionReason}</p>
            ) : null}
          </BmPanel>
        </TabsContent>

        <TabsContent value="publish" className="space-y-3">
          <BmPanel title="Publish">
            <p className="text-sm text-muted-foreground mb-3">
              Publishing locks this report, shares it on the client portal and records the delivery. The
              client portal must be switched on.
            </p>
            {p.status === "approved" ? (
              <Button
                disabled={act.isPending}
                onClick={() =>
                  act.mutate({
                    method: "POST",
                    path: `/api/block-management/packs/${p.id}/publish`,
                  })
                }
              >
                Publish to portal
              </Button>
            ) : (
              <p className="text-sm">Approve the pack before publishing.</p>
            )}
            {p.publishedAt ? (
              <dl className="mt-3 text-sm space-y-1">
                <div className="flex justify-between gap-2">
                  <dt>Published</dt>
                  <dd>{formatWhen(p.publishedAt)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt>Frozen at</dt>
                  <dd>{formatWhen(p.snapshotJson?.frozenAt)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt>Delivery log</dt>
                  <dd>{(p.deliveryLogJson || []).length} recipient(s)</dd>
                </div>
              </dl>
            ) : null}
          </BmPanel>

          {p.status === "published" ? (
            <BmPanel title="Correction (new version)">
              <div className="space-y-2">
                <Label>Correction title</Label>
                <Input
                  value={correctionTitle}
                  onChange={(e) => setCorrectionTitle(e.target.value)}
                  placeholder={`${p.title} (correction)`}
                />
                <Button
                  disabled={act.isPending}
                  onClick={() =>
                    act.mutate({
                      method: "POST",
                      path: `/api/block-management/packs/${p.id}/correct`,
                      body: {
                        title: correctionTitle || undefined,
                        commentary: commentary || p.commentary,
                      },
                    })
                  }
                >
                  Create correction draft & supersede prior
                </Button>
              </div>
            </BmPanel>
          ) : null}

          {(data.history || []).length > 0 ? (
            <BmPanel title="Related versions">
              <ul className="text-sm space-y-1">
                {data.history.map((h: any) => (
                  <li key={h.id}>
                    <ContextualLink
                      href={`/block-management/reports/${h.id}`}
                      fromLabel={p.title || "Client report"}
                      trail={[
                        { href: "/block-management", label: "Block Management" },
                        { href: "/block-management/packs", label: "Client reporting" },
                      ]}
                    >
                      {h.title} · v{h.versionNumber} · {h.status}
                    </ContextualLink>
                  </li>
                ))}
              </ul>
            </BmPanel>
          ) : null}

          {(p.deliveryLogJson || []).length > 0 ? (
            <BmPanel title="Portal delivery log">
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b bg-muted/30 text-left text-muted-foreground">
                      <th className="px-2.5 py-1.5">Role</th>
                      <th className="px-2.5 py-1.5">Scope</th>
                      <th className="px-2.5 py-1.5">Delivered</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(p.deliveryLogJson || []).map((row: any, i: number) => (
                      <tr key={i} className="border-b last:border-0">
                        <td className="px-2.5 py-1.5">{row.role || "—"}</td>
                        <td className="px-2.5 py-1.5">{row.portalScope || "—"}</td>
                        <td className="px-2.5 py-1.5">{formatWhen(row.deliveredAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </BmPanel>
          ) : null}
        </TabsContent>
      </Tabs>
    </BmSection>
  );
}
