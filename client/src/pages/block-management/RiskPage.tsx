import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Building2, FileText, ShieldAlert, TriangleAlert } from "lucide-react";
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
import {
  BmBlockSelect,
  BmContactSelect,
  BmUserSelect,
  useBmBlockLabelMap,
  useBmBlocks,
} from "./BmBlockSelect";
import { formGrid2 } from "@/lib/responsive";

function policyTone(status: string): SemanticTone {
  const s = (status || "").toLowerCase();
  if (s === "active" || s === "live") return "success";
  if (s === "expired" || s === "lapsed") return "critical";
  if (s.includes("renew")) return "warning";
  return "info";
}

function riskScoreTone(likelihood?: number, impact?: number): SemanticTone {
  const score = (likelihood || 0) * (impact || 0);
  if (score >= 12) return "critical";
  if (score >= 6) return "warning";
  return "info";
}

function formatShortDate(value?: string | null) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export default function RiskPage() {
  const { toast } = useToast();
  const [blockId, setBlockId] = useState("");
  const [policyRef, setPolicyRef] = useState("");
  const [insurer, setInsurer] = useState("");
  const [coverScope, setCoverScope] = useState("");
  const [excess, setExcess] = useState("");
  const [exclusions, setExclusions] = useState("");
  const [startAt, setStartAt] = useState("");
  const [endAt, setEndAt] = useState("");
  const [valuationAmount, setValuationAmount] = useState("");
  const [brokerContactId, setBrokerContactId] = useState("");
  const [renewalOwnerUserId, setRenewalOwnerUserId] = useState("");
  const [hazard, setHazard] = useState("");
  const [likelihood, setLikelihood] = useState("2");
  const [impact, setImpact] = useState("3");
  const [residualRisk, setResidualRisk] = useState("");
  const [mitigation, setMitigation] = useState("");
  const [incidentType, setIncidentType] = useState("escape_of_water");
  const [severity, setSeverity] = useState("medium");
  const [summary, setSummary] = useState("");
  const [claimRef, setClaimRef] = useState("");
  const [claimIncidentId, setClaimIncidentId] = useState("");
  const [claimPolicyId, setClaimPolicyId] = useState("");
  const { data: blocks = [] } = useBmBlocks();
  const blockLabels = useBmBlockLabelMap(blocks);
  const q = blockId ? `?blockId=${encodeURIComponent(blockId)}` : "";

  const { data: policies = [], refetch: refetchPolicies } = useQuery<any[]>({
    queryKey: ["/api/block-management/insurance/policies", blockId || "all"],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/insurance/policies${q}`)).json(),
  });

  const { data: incidents = [], refetch: refetchIncidents } = useQuery<any[]>({
    queryKey: ["/api/block-management/insurance/incidents", blockId || "all"],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/insurance/incidents${q}`)).json(),
  });

  const { data: claims = [], refetch: refetchClaims } = useQuery<any[]>({
    queryKey: ["/api/block-management/insurance/claims", blockId || "all"],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/insurance/claims${q}`)).json(),
  });

  const { data: risks = [], refetch: refetchRisks } = useQuery<any[]>({
    queryKey: ["/api/block-management/risk", blockId || "all"],
    queryFn: async () => (await apiRequest("GET", `/api/block-management/risk${q}`)).json(),
  });

  const addPolicy = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/insurance/policies", {
        blockId,
        policyRef,
        insurer: insurer || null,
        coverScope: coverScope || null,
        excess: excess || null,
        exclusions: exclusions || null,
        startAt: startAt || null,
        endAt: endAt || null,
        valuationAmount: valuationAmount || null,
        brokerContactId: brokerContactId || null,
        renewalOwnerUserId: renewalOwnerUserId || null,
      }),
    onSuccess: () => {
      refetchPolicies();
      setPolicyRef("");
      setBrokerContactId("");
      setRenewalOwnerUserId("");
      toast({ title: "Policy added" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const addRisk = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/risk", {
        blockId,
        hazard,
        likelihood: Number(likelihood),
        impact: Number(impact),
        methodology: "5x5_matrix",
        mitigation: mitigation || null,
        residualRisk: residualRisk || null,
      }),
    onSuccess: () => {
      refetchRisks();
      setHazard("");
      toast({ title: "Risk logged" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const addIncident = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/insurance/incidents", {
        blockId,
        incidentType,
        severity,
        summary,
        restricted: true,
        occurredAt: new Date().toISOString(),
      }),
    onSuccess: () => {
      refetchIncidents();
      setSummary("");
      toast({ title: "Incident logged" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const addClaim = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/insurance/claims", {
        blockId,
        claimReference: claimRef || null,
        incidentId: claimIncidentId || null,
        policyId: claimPolicyId || null,
      }),
    onSuccess: () => {
      refetchClaims();
      setClaimRef("");
      toast({ title: "Claim opened" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  return (
    <BmSection
      icon={ShieldAlert}
      title="Insurance & risk"
      description="Policies, incidents, claims and hazards. A claim stays open even when its repair job is closed."
      testId="page-bm-risk"
    >
      <BmPanel
        title="Block filter"
        description="All blocks shows every policy and hazard. Select a block to add new records."
      >
        <BmBlockSelect value={blockId} onValueChange={setBlockId} optional />
      </BmPanel>

      <Tabs defaultValue="policies">
        <TabsList className="flex h-auto flex-wrap gap-1">
          <TabsTrigger value="policies">Policies</TabsTrigger>
          <TabsTrigger value="incidents">Incidents</TabsTrigger>
          <TabsTrigger value="claims">Claims</TabsTrigger>
          <TabsTrigger value="risk">Risk register</TabsTrigger>
        </TabsList>

        <TabsContent value="policies" className="space-y-3">
          <BmPanel title="Add policy">
            {blockId ? (
              <div className="space-y-3">
                <div className={formGrid2}>
                  <div className="space-y-2">
                    <Label>Policy ref *</Label>
                    <Input value={policyRef} onChange={(e) => setPolicyRef(e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label>Insurer</Label>
                    <Input value={insurer} onChange={(e) => setInsurer(e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label>Cover scope</Label>
                    <Input value={coverScope} onChange={(e) => setCoverScope(e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label>Excess</Label>
                    <Input value={excess} onChange={(e) => setExcess(e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label>Start</Label>
                    <Input type="date" value={startAt} onChange={(e) => setStartAt(e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label>End</Label>
                    <Input type="date" value={endAt} onChange={(e) => setEndAt(e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label>Valuation</Label>
                    <Input
                      value={valuationAmount}
                      onChange={(e) => setValuationAmount(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Exclusions</Label>
                    <Input value={exclusions} onChange={(e) => setExclusions(e.target.value)} />
                  </div>
                  <BmContactSelect
                    label="Broker contact"
                    value={brokerContactId}
                    onValueChange={setBrokerContactId}
                    optional
                  />
                  <BmUserSelect
                    label="Renewal owner"
                    value={renewalOwnerUserId}
                    onValueChange={setRenewalOwnerUserId}
                    optional
                  />
                </div>
                <div className="flex justify-end">
                  <Button disabled={!policyRef} onClick={() => addPolicy.mutate()}>
                    Save policy
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Select a block to add a policy.</p>
            )}
          </BmPanel>
          {policies.length === 0 ? (
            <BmEmptyState icon={FileText} title="No policies yet" description="Add the first policy." />
          ) : (
            <BmListSection title="Policies" count={policies.length}>
              {policies.map((p) => {
                const end = formatShortDate(p.endAt);
                return (
                  <BmListCard
                    key={p.id}
                    href={`/block-management/risk/policy:${p.id}`}
                    icon={FileText}
                    title={p.policyRef}
                    subtitle={p.insurer || p.coverScope || "Insurance policy"}
                    meta={
                      <>
                        <BmMetaChip>
                          <Building2 className="mr-1 h-3 w-3" />
                          {blockLabels.get(p.blockId) || p.blockId}
                        </BmMetaChip>
                        {end ? <BmMetaChip>Ends {end}</BmMetaChip> : null}
                      </>
                    }
                    badges={
                      <StatusBadge tone={policyTone(p.status)} appearance="soft">
                        <span className="capitalize">
                          {String(p.status || "active").replace(/_/g, " ")}
                        </span>
                      </StatusBadge>
                    }
                  />
                );
              })}
            </BmListSection>
          )}
        </TabsContent>

        <TabsContent value="incidents" className="space-y-3">
          <BmPanel title="Log incident">
            {blockId ? (
              <div className="space-y-3">
                <div className={formGrid2}>
                  <div className="space-y-2">
                    <Label>Type</Label>
                    <Input value={incidentType} onChange={(e) => setIncidentType(e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label>Severity</Label>
                    <Input value={severity} onChange={(e) => setSeverity(e.target.value)} />
                  </div>
                </div>
                <Textarea
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="Summary"
                  rows={2}
                />
                <div className="flex justify-end">
                  <Button onClick={() => addIncident.mutate()}>Log incident</Button>
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Select a block first.</p>
            )}
          </BmPanel>
          <BmListSection title="Incidents" count={incidents.length}>
            {incidents.map((i) => (
              <BmListCard
                key={i.id}
                href={`/block-management/risk/incident:${i.id}`}
                icon={TriangleAlert}
                title={i.incidentType}
                subtitle={i.summary}
                meta={<BmMetaChip>{i.severity}</BmMetaChip>}
              />
            ))}
          </BmListSection>
        </TabsContent>

        <TabsContent value="claims" className="space-y-3">
          <BmPanel title="Open claim" description="A claim stays open even when its repair job is closed.">
            {blockId ? (
              <div className="space-y-3">
                <div className={formGrid2}>
                  <div className="space-y-2">
                    <Label>Claim reference</Label>
                    <Input value={claimRef} onChange={(e) => setClaimRef(e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label>Incident</Label>
                    <Select
                      value={claimIncidentId || "__none"}
                      onValueChange={(v) => setClaimIncidentId(v === "__none" ? "" : v)}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select incident" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none">None</SelectItem>
                        {incidents.map((i) => (
                          <SelectItem key={i.id} value={i.id}>
                            {i.incidentType || "Incident"}
                            {i.summary ? ` — ${String(i.summary).slice(0, 40)}` : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>Policy</Label>
                    <Select
                      value={claimPolicyId || "__none"}
                      onValueChange={(v) => setClaimPolicyId(v === "__none" ? "" : v)}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select policy" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none">None</SelectItem>
                        {policies.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.policyRef || p.id.slice(0, 8)}
                            {p.insurer ? ` · ${p.insurer}` : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="flex justify-end">
                  <Button onClick={() => addClaim.mutate()}>Open claim</Button>
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Select a block first.</p>
            )}
          </BmPanel>
          <BmListSection title="Claims" count={claims.length}>
            {claims.map((c) => (
              <BmListCard
                key={c.id}
                href={`/block-management/risk/claim:${c.id}`}
                icon={ShieldAlert}
                title={c.claimReference || c.id}
                meta={<BmMetaChip>{c.status}</BmMetaChip>}
              />
            ))}
          </BmListSection>
        </TabsContent>

        <TabsContent value="risk" className="space-y-3">
          <BmPanel title="Risk register" description="Score each hazard from 1 to 5 for likelihood and impact, before and after controls.">
            {blockId ? (
              <div className="space-y-3">
                <div className="space-y-2">
                  <Label>Hazard</Label>
                  <Input value={hazard} onChange={(e) => setHazard(e.target.value)} />
                </div>
                <div className={formGrid2}>
                  <div className="space-y-2">
                    <Label>Likelihood 1–5</Label>
                    <Input value={likelihood} onChange={(e) => setLikelihood(e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label>Impact 1–5</Label>
                    <Input value={impact} onChange={(e) => setImpact(e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label>Residual risk</Label>
                    <Input value={residualRisk} onChange={(e) => setResidualRisk(e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label>Mitigation</Label>
                    <Input value={mitigation} onChange={(e) => setMitigation(e.target.value)} />
                  </div>
                </div>
                <div className="flex justify-end">
                  <Button disabled={!hazard} onClick={() => addRisk.mutate()}>
                    Add risk
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Select a block to log a hazard.</p>
            )}
          </BmPanel>
          <BmListSection title="Hazards" count={risks.length}>
            {risks.map((r) => {
              const review = formatShortDate(r.reviewDueAt);
              return (
                <BmListCard
                  key={r.id}
                  href={`/block-management/risk/risk:${r.id}`}
                  icon={TriangleAlert}
                  title={r.hazard}
                  subtitle={r.scope || r.mitigation || "Risk register item"}
                  meta={
                    <>
                      <BmMetaChip>
                        <Building2 className="mr-1 h-3 w-3" />
                        {blockLabels.get(r.blockId) || r.blockId}
                      </BmMetaChip>
                      <BmMetaChip>
                        L{r.likelihood} · I{r.impact} · residual {r.residualRisk || "—"}
                      </BmMetaChip>
                      {review ? <BmMetaChip>Review {review}</BmMetaChip> : null}
                    </>
                  }
                  badges={
                    <StatusBadge tone={riskScoreTone(r.likelihood, r.impact)} appearance="soft">
                      Score {(r.likelihood || 0) * (r.impact || 0)}
                    </StatusBadge>
                  }
                />
              );
            })}
          </BmListSection>
        </TabsContent>
      </Tabs>
    </BmSection>
  );
}
