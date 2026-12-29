import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { BarChart3 } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { StatusBadge } from "@/components/StatusBadge";
import type { SemanticTone } from "@shared/statusPriorityStyles";
import {
  BmEmptyState,
  BmListCard,
  BmListSection,
  BmMetaChip,
  BmPanel,
  BmSection,
} from "./BmSection";
import { BmBlockSelect, BmUserSelect } from "./BmBlockSelect";

function packTone(status: string): SemanticTone {
  const s = (status || "").toLowerCase();
  if (s === "published") return "success";
  if (s === "approved") return "info";
  if (s === "review") return "warning";
  if (s === "superseded") return "muted";
  return "muted";
}

function formatWhen(value?: string | null) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const TEMPLATES = [
  { value: "monthly_board", label: "Monthly board pack" },
  { value: "safety_action", label: "Safety action summary" },
  { value: "portfolio", label: "Portfolio report" },
  { value: "service_charge", label: "Service charge statement" },
];

const AUDIENCES = [
  { value: "directors", label: "RTM / directors" },
  { value: "dutyholder", label: "Dutyholder" },
  { value: "investor", label: "Investor" },
  { value: "leaseholders", label: "Leaseholders" },
];

export default function PacksPage() {
  const { toast } = useToast();
  const [title, setTitle] = useState("Monthly board pack");
  const [clientLabel, setClientLabel] = useState("");
  const [blockId, setBlockId] = useState("");
  const [scope, setScope] = useState("block");
  const [audience, setAudience] = useState("directors");
  const [templateKey, setTemplateKey] = useState("monthly_board");
  const [ownerUserId, setOwnerUserId] = useState("");
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [financeAsOf, setFinanceAsOf] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const { data: packs = [], refetch } = useQuery<any[]>({
    queryKey: ["/api/block-management/packs", blockId || "all", statusFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (blockId) params.set("blockId", blockId);
      if (statusFilter !== "all") params.set("status", statusFilter);
      const q = params.toString() ? `?${params}` : "";
      return (await apiRequest("GET", `/api/block-management/packs${q}`)).json();
    },
  });

  const createMutation = useMutation({
    mutationFn: async (scheduled?: boolean) =>
      apiRequest(
        "POST",
        scheduled
          ? "/api/block-management/packs/schedule-draft"
          : "/api/block-management/packs",
        {
          title,
          clientLabel: clientLabel || title,
          blockId: blockId || null,
          scope: scope || (blockId ? "block" : "portfolio"),
          audience,
          templateKey,
          ownerUserId: ownerUserId || null,
          periodStart: periodStart || null,
          periodEnd: periodEnd || null,
          dueAt: dueAt || null,
          financeAsOf: financeAsOf || null,
        },
      ),
    onSuccess: (_data, scheduled) => {
      refetch();
      toast({
        title: scheduled ? "Scheduled draft created" : "Draft report created",
        description: scheduled
          ? "Scheduled generation never auto-publishes."
          : "Open the report to review sections.",
      });
    },
    onError: (e: Error) =>
      toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const filtered = packs;

  return (
    <BmSection
      icon={BarChart3}
      title="Client reporting"
      description="Create a report, have it reviewed and approved, then publish it. Published reports can’t be changed; a correction makes a new version."
      testId="page-bm-packs"
    >
      <BmPanel title="Generate report" description="Client, scope, period, template, owner and audience are all required.">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 items-end">
          <div className="space-y-2">
            <Label>Title *</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Client *</Label>
            <Input
              value={clientLabel}
              onChange={(e) => setClientLabel(e.target.value)}
              placeholder="Client / RTM name"
            />
          </div>
          <BmBlockSelect
            value={blockId}
            onValueChange={(v) => {
              setBlockId(v);
              if (v) setScope("block");
            }}
            label="Scope block"
            optional
          />
          <div className="space-y-2">
            <Label>Scope *</Label>
            <Select value={scope} onValueChange={setScope}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="portfolio">Portfolio</SelectItem>
                <SelectItem value="block">Block</SelectItem>
                <SelectItem value="client">Client</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Audience *</Label>
            <Select value={audience} onValueChange={setAudience}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {AUDIENCES.map((a) => (
                  <SelectItem key={a.value} value={a.value}>
                    {a.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Template *</Label>
            <Select value={templateKey} onValueChange={setTemplateKey}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TEMPLATES.map((t) => (
                  <SelectItem key={t.value} value={t.value}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <BmUserSelect value={ownerUserId} onValueChange={setOwnerUserId} label="Owner *" />
          <div className="space-y-2">
            <Label>Period start</Label>
            <Input type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Period end</Label>
            <Input type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Due</Label>
            <Input type="date" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Finance as-of</Label>
            <Input
              type="date"
              value={financeAsOf}
              onChange={(e) => setFinanceAsOf(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={() => createMutation.mutate(false)}
              disabled={
                createMutation.isPending ||
                !title.trim() ||
                !(clientLabel || title).trim() ||
                !audience ||
                !templateKey ||
                !ownerUserId
              }
            >
              {createMutation.isPending ? "Generating…" : "Generate draft"}
            </Button>
            <Button
              variant="outline"
              onClick={() => createMutation.mutate(true)}
              disabled={createMutation.isPending || !title.trim() || !ownerUserId}
            >
              Schedule draft only
            </Button>
          </div>
        </div>
      </BmPanel>

      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-2">
          <Label>Status filter</Label>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-[180px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All</SelectItem>
              <SelectItem value="draft">Draft</SelectItem>
              <SelectItem value="review">Review</SelectItem>
              <SelectItem value="approved">Approved</SelectItem>
              <SelectItem value="published">Published</SelectItem>
              <SelectItem value="superseded">Superseded</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <BmEmptyState
          icon={BarChart3}
          title="No reports yet"
          description="Generate a draft board pack, then review, approve and publish when ready."
        />
      ) : (
        <BmListSection title="Reports" count={filtered.length}>
          {filtered.map((p) => (
            <BmListCard
              key={p.id}
              icon={BarChart3}
              href={`/block-management/reports/${p.id}`}
              fromLabel="Client reporting"
              trail={[
                { href: "/block-management", label: "Block Management" },
                { href: "/block-management/packs", label: "Client reporting" },
              ]}
              title={p.title}
              subtitle={
                <span>
                  {p.clientLabel || "Client"} · Audience {p.audience || "directors"}
                  {p.templateKey ? ` · ${String(p.templateKey).replace(/_/g, " ")}` : ""}
                  {p.versionNumber ? ` · v${p.versionNumber}` : ""}
                </span>
              }
              meta={
                <>
                  {p.periodStart || p.periodEnd ? (
                    <BmMetaChip>
                      Period{" "}
                      {p.periodStart
                        ? new Date(p.periodStart).toLocaleDateString("en-GB", {
                            month: "short",
                            year: "numeric",
                          })
                        : "—"}
                    </BmMetaChip>
                  ) : null}
                  {p.scheduledDraft ? <BmMetaChip>Scheduled draft</BmMetaChip> : null}
                  {p.publishedAt ? (
                    <BmMetaChip>Published {formatWhen(p.publishedAt)}</BmMetaChip>
                  ) : null}
                  {p.approvedAt && !p.publishedAt ? (
                    <BmMetaChip>Approved {formatWhen(p.approvedAt)}</BmMetaChip>
                  ) : null}
                </>
              }
              badges={
                <StatusBadge tone={packTone(p.status)} appearance="soft">
                  <span className="capitalize">{p.status}</span>
                </StatusBadge>
              }
            />
          ))}
        </BmListSection>
      )}
    </BmSection>
  );
}
