import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Building2, FolderKanban, PoundSterling } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { StatusBadge } from "@/components/StatusBadge";
import type { SemanticTone } from "@shared/statusPriorityStyles";
import { useAuth } from "@/hooks/useAuth";
import {
  BmEmptyState,
  BmListCard,
  BmListSection,
  BmMetaChip,
  BmPanel,
  BmSection,
} from "./BmSection";
import { BmBlockSelect, useBmBlockLabelMap, useBmBlocks } from "./BmBlockSelect";

function stageTone(stage: string): SemanticTone {
  const s = (stage || "").toLowerCase();
  if (s.includes("award") || s.includes("complete") || s.includes("closed")) return "success";
  if (s.includes("consult") || s.includes("tender")) return "info";
  if (s.includes("blocked") || s.includes("reject")) return "critical";
  return "warning";
}

function formatMoney(value?: string | null) {
  if (value == null || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return value;
  return n.toLocaleString(undefined, {
    style: "currency",
    currency: "GBP",
    maximumFractionDigits: 0,
  });
}

export default function ProjectsPage() {
  const { toast } = useToast();
  const { user } = useAuth();
  const [blockId, setBlockId] = useState("");
  const [title, setTitle] = useState("");
  const [scope, setScope] = useState("");
  const [estimatedCost, setEstimatedCost] = useState("");
  const [sponsorUserId, setSponsorUserId] = useState("");
  const [procurementStrategy, setProcurementStrategy] = useState("");
  const [fundingBasis, setFundingBasis] = useState("");
  const [riskNotes, setRiskNotes] = useState("");
  const [plannedStartAt, setPlannedStartAt] = useState("");
  const [plannedEndAt, setPlannedEndAt] = useState("");
  const [consultationRequired, setConsultationRequired] = useState(true);
  const [costSchedules, setCostSchedules] = useState("");
  const [affectedUnits, setAffectedUnits] = useState("");
  const [policyThreshold, setPolicyThreshold] = useState("250");
  const [policyQlta, setPolicyQlta] = useState("100");
  const { data: blocks = [] } = useBmBlocks();
  const blockLabels = useBmBlockLabelMap(blocks);

  const { data: projects = [], refetch } = useQuery<any[]>({
    queryKey: ["/api/block-management/projects"],
    queryFn: async () => (await apiRequest("GET", "/api/block-management/projects")).json(),
  });

  const { data: s20Policy, refetch: refetchPolicy } = useQuery<any>({
    queryKey: ["/api/block-management/s20-policy"],
    queryFn: async () => (await apiRequest("GET", "/api/block-management/s20-policy")).json(),
  });

  const createMutation = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/projects", {
        blockId,
        title,
        scope,
        estimatedCost: estimatedCost || null,
        sponsorUserId: sponsorUserId || user?.id,
        consultationRequired,
        procurementStrategy: procurementStrategy || null,
        fundingBasis: fundingBasis || null,
        riskNotes: riskNotes || null,
        plannedStartAt: plannedStartAt || null,
        plannedEndAt: plannedEndAt || null,
        costSchedulesJson: costSchedules
          ? costSchedules.split(",").map((s) => ({ code: s.trim() }))
          : [],
        affectedUnitsJson: affectedUnits
          ? affectedUnits.split(",").map((s) => ({ unit: s.trim() }))
          : [],
      }),
    onSuccess: () => {
      refetch();
      setTitle("");
      setScope("");
      toast({ title: "Project created" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const savePolicy = useMutation({
    mutationFn: async () =>
      apiRequest("PUT", "/api/block-management/s20-policy", {
        worksThresholdPerLeaseholderGbp: Number(policyThreshold),
        longTermAgreementThresholdGbpPerYear: Number(policyQlta),
        requireLegalReview: true,
        requireNamedExceptionBasis: true,
        notes: s20Policy?.notes,
      }),
    onSuccess: () => {
      refetchPolicy();
      toast({ title: "S20 policy saved" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  return (
    <BmSection
      icon={FolderKanban}
      title="Major works & Section 20"
      description="Award is gated on legal + finance approvals. Consultation deadlines are flagged, never auto-approved."
      testId="page-bm-projects"
    >
      <BmPanel title="Org S20 applicability rules" description="Configurable process thresholds — not certified legal advice.">
        <div className="grid gap-3 sm:grid-cols-3 items-end">
          <div className="space-y-2">
            <Label>Works £ / leaseholder</Label>
            <Input
              value={policyThreshold}
              onChange={(e) => setPolicyThreshold(e.target.value)}
              placeholder={String(s20Policy?.worksThresholdPerLeaseholderGbp ?? 250)}
            />
          </div>
          <div className="space-y-2">
            <Label>QLTA £ / year</Label>
            <Input
              value={policyQlta}
              onChange={(e) => setPolicyQlta(e.target.value)}
              placeholder={String(s20Policy?.longTermAgreementThresholdGbpPerYear ?? 100)}
            />
          </div>
          <Button onClick={() => savePolicy.mutate()}>Save policy</Button>
        </div>
      </BmPanel>

      <BmPanel title="Create project" description="Full contract fields. Not legal advice — gates enforce process only.">
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <BmBlockSelect value={blockId} onValueChange={setBlockId} />
            <div className="space-y-2">
              <Label>Title *</Label>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Estimated cost *</Label>
              <Input
                value={estimatedCost}
                onChange={(e) => setEstimatedCost(e.target.value)}
                placeholder="96000.00"
              />
            </div>
            <div className="space-y-2">
              <Label>Sponsor user id *</Label>
              <Input
                value={sponsorUserId || user?.id || ""}
                onChange={(e) => setSponsorUserId(e.target.value)}
                placeholder="Defaults to you"
              />
            </div>
            <div className="space-y-2">
              <Label>Procurement strategy</Label>
              <Input value={procurementStrategy} onChange={(e) => setProcurementStrategy(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Funding basis</Label>
              <Input value={fundingBasis} onChange={(e) => setFundingBasis(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Planned start</Label>
              <Input type="date" value={plannedStartAt} onChange={(e) => setPlannedStartAt(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Planned end</Label>
              <Input type="date" value={plannedEndAt} onChange={(e) => setPlannedEndAt(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Cost schedule codes</Label>
              <Input
                value={costSchedules}
                onChange={(e) => setCostSchedules(e.target.value)}
                placeholder="SC-01, SC-02"
              />
            </div>
            <div className="space-y-2">
              <Label>Affected units</Label>
              <Input
                value={affectedUnits}
                onChange={(e) => setAffectedUnits(e.target.value)}
                placeholder="Flat 1, Flat 2"
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label>Scope *</Label>
            <Textarea value={scope} onChange={(e) => setScope(e.target.value)} rows={2} />
          </div>
          <div className="space-y-2">
            <Label>Risk notes</Label>
            <Textarea value={riskNotes} onChange={(e) => setRiskNotes(e.target.value)} rows={2} />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              checked={consultationRequired}
              onCheckedChange={(v) => setConsultationRequired(!!v)}
              id="consult"
            />
            <Label htmlFor="consult">Consultation required</Label>
          </div>
          <div className="flex justify-end">
            <Button
              disabled={!blockId || !title || !scope || !(sponsorUserId || user?.id)}
              onClick={() => createMutation.mutate()}
            >
              Create
            </Button>
          </div>
        </div>
      </BmPanel>

      {projects.length === 0 ? (
        <BmEmptyState
          icon={FolderKanban}
          title="No major works yet"
          description="Create a project to track consultation, legal and finance gates before award."
        />
      ) : (
        <BmListSection title="Projects" count={projects.length}>
          {projects.map((p) => {
            const cost = formatMoney(p.estimatedCost);
            return (
              <BmListCard
                key={p.id}
                href={`/block-management/projects/${p.id}`}
                icon={FolderKanban}
                title={p.title}
                subtitle={
                  p.scope?.trim() ? (
                    p.scope
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      <Building2 className="h-3 w-3" />
                      {blockLabels.get(p.blockId) || p.blockId}
                    </span>
                  )
                }
                meta={
                  <>
                    <BmMetaChip>
                      <Building2 className="mr-1 h-3 w-3" />
                      {blockLabels.get(p.blockId) || p.blockId}
                    </BmMetaChip>
                    {cost ? (
                      <BmMetaChip>
                        <PoundSterling className="mr-1 h-3 w-3" />
                        {cost}
                      </BmMetaChip>
                    ) : null}
                    <BmMetaChip>
                      {p.consultationRequired ? "Consultation required" : "No consultation flag"}
                    </BmMetaChip>
                  </>
                }
                badges={
                  <StatusBadge tone={stageTone(String(p.stage || ""))} appearance="soft">
                    <span className="capitalize">{String(p.stage || "draft").replace(/_/g, " ")}</span>
                  </StatusBadge>
                }
              />
            );
          })}
        </BmListSection>
      )}
    </BmSection>
  );
}
