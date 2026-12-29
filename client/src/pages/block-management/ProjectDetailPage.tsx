import { DATE_TIME, SHORT_DATE } from "@/lib/dates";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRoute } from "wouter";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FolderKanban, AlertTriangle } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { StatusBadge } from "@/components/StatusBadge";
import { ContextualLink } from "@/navigation";
import {
  BmEmptyState,
  BmListCard,
  BmListSection,
  BmMetaChip,
  BmFacts,
  BmPanel,
  BmSection,
} from "./BmSection";

export default function ProjectDetailPage() {
  const { toast } = useToast();
  const [, params] = useRoute("/block-management/projects/:projectId");
  const projectId = params?.projectId || "";

  const [observation, setObservation] = useState("");
  const [tenderName, setTenderName] = useState("");
  const [tenderAmount, setTenderAmount] = useState("");
  const [tenderRecommend, setTenderRecommend] = useState(false);
  const [milestoneTitle, setMilestoneTitle] = useState("");
  const [variationTitle, setVariationTitle] = useState("");
  const [variationAmount, setVariationAmount] = useState("");
  const [applicability, setApplicability] = useState("pending");
  const [exceptionBasis, setExceptionBasis] = useState("");
  const [deadlineAt, setDeadlineAt] = useState("");
  const [legalBasis, setLegalBasis] = useState("");
  const [route, setRoute] = useState("");

  const { data, isLoading, refetch } = useQuery<any>({
    queryKey: ["/api/block-management/projects", projectId],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/projects/${projectId}`)).json(),
    enabled: !!projectId,
  });

  const mutate = useMutation({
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
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  if (isLoading || !data?.project) {
    return (
      <BmSection icon={FolderKanban} title="Major works project" description="Loading…">
        <BmEmptyState icon={FolderKanban} title="Loading project" />
      </BmSection>
    );
  }

  const p = data.project;
  const c = data.consultation;

  return (
    <BmSection
      icon={FolderKanban}
      title={p.title}
      description="Consultation deadlines are flagged but never approved automatically. Legal and finance must both approve before the contract is awarded."
      testId="page-bm-project-detail"
    >
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <ContextualLink
          href="/block-management/projects"
          fromLabel="Major works"
          trail={[
            { href: "/block-management", label: "Block Management" },
            { href: "/block-management/projects", label: "Major works & S20" },
          ]}
        >
          ← Projects
        </ContextualLink>
        <StatusBadge tone="info" appearance="soft">
          <span className="capitalize">{String(p.stage || "").replace(/_/g, " ")}</span>
        </StatusBadge>
        {data.deadlineFlagged ? (
          <BmMetaChip className="text-destructive border-destructive/40">
            <AlertTriangle className="mr-1 h-3 w-3" />
            Deadline flagged — not auto-approved
          </BmMetaChip>
        ) : null}
      </div>

      <Tabs defaultValue="scope">
        <TabsList className="flex h-auto flex-wrap gap-1">
          <TabsTrigger value="scope">Scope</TabsTrigger>
          <TabsTrigger value="consultation">Consultation</TabsTrigger>
          <TabsTrigger value="tender">Tender</TabsTrigger>
          <TabsTrigger value="approvals">Approvals</TabsTrigger>
          <TabsTrigger value="programme">Programme</TabsTrigger>
          <TabsTrigger value="variations">Cost & Variations</TabsTrigger>
          <TabsTrigger value="completion">Completion</TabsTrigger>
        </TabsList>

        <TabsContent value="scope" className="space-y-3">
          <BmPanel title="Scope">
            <div className="grid gap-3 sm:grid-cols-2 text-sm">
              <div>
                <Label>Estimated cost</Label>
                <p>{p.estimatedCost || "—"} {p.currency}</p>
              </div>
              <div>
                <Label>Sponsor</Label>
                <p className="font-mono text-xs">{p.sponsorUserId || "—"}</p>
              </div>
              <div>
                <Label>Procurement</Label>
                <p>{p.procurementStrategy || "—"}</p>
              </div>
              <div>
                <Label>Funding basis</Label>
                <p>{p.fundingBasis || "—"}</p>
              </div>
              <div className="sm:col-span-2">
                <Label>Scope</Label>
                <p className="whitespace-pre-wrap">{p.scope || "—"}</p>
              </div>
              <div className="sm:col-span-2">
                <Label>Risk notes</Label>
                <p className="whitespace-pre-wrap">{p.riskNotes || "—"}</p>
              </div>
              {p.capexAssetId ? (
                <BmMetaChip>CAPEX asset {p.capexAssetId}</BmMetaChip>
              ) : null}
            </div>
          </BmPanel>
          <BmPanel title="Your Section 20 rules (not legal advice)">
            <BmFacts value={data.policy} />
          </BmPanel>
        </TabsContent>

        <TabsContent value="consultation" className="space-y-3">
          <BmPanel title="Applicability" description="Missed deadlines are flagged, never approved automatically.">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Decision</Label>
                <Select value={applicability} onValueChange={setApplicability}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="pending">Pending</SelectItem>
                    <SelectItem value="required">Required</SelectItem>
                    <SelectItem value="not_required">Not required</SelectItem>
                    <SelectItem value="dispensation">Dispensation</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Deadline</Label>
                <Input type="date" value={deadlineAt} onChange={(e) => setDeadlineAt(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Route</Label>
                <Input value={route} onChange={(e) => setRoute(e.target.value)} placeholder="works / QLTA" />
              </div>
              <div className="space-y-2">
                <Label>Legal basis</Label>
                <Input value={legalBasis} onChange={(e) => setLegalBasis(e.target.value)} />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label>Exception / dispensation basis</Label>
                <Textarea value={exceptionBasis} onChange={(e) => setExceptionBasis(e.target.value)} rows={2} />
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                onClick={() =>
                  mutate.mutate({
                    method: "PATCH",
                    path: `/api/block-management/projects/${projectId}/consultation`,
                    body: {
                      applicabilityDecision: applicability,
                      exceptionBasis: exceptionBasis || null,
                      deadlineAt: deadlineAt || null,
                      route: route || null,
                      legalBasis: legalBasis || null,
                      observationsJson: observation
                        ? [
                            ...((c?.observationsJson as any[]) || []),
                            { at: new Date().toISOString(), text: observation },
                          ]
                        : undefined,
                    },
                  })
                }
              >
                Save consultation
              </Button>
              <Button
                variant="secondary"
                onClick={() =>
                  mutate.mutate({
                    method: "POST",
                    path: `/api/block-management/projects/${projectId}/consultation/deliver`,
                    body: {},
                  })
                }
              >
                Deliver notice via Hub
              </Button>
            </div>
            {c?.hubCaseId ? (
              <p className="mt-2 text-sm">
                Inbox case:{" "}
                <ContextualLink
                  href={`/communications/cases/${c.hubCaseId}`}
                  fromLabel="Major works"
                  trail={[
                    { href: "/block-management", label: "Block Management" },
                    { href: "/block-management/projects", label: "Major works & S20" },
                  ]}
                >
                  {c.hubCaseId}
                </ContextualLink>
              </p>
            ) : null}
          </BmPanel>
          <BmPanel title="Observations / nominations">
            <Textarea
              value={observation}
              onChange={(e) => setObservation(e.target.value)}
              placeholder="Add observation before save"
              rows={2}
            />
            <BmListSection title="Log" count={(c?.observationsJson || []).length}>
              {((c?.observationsJson as any[]) || []).map((o, i) => (
                <BmListCard key={i} title={o.text || "Observation"} subtitle={o.at} />
              ))}
            </BmListSection>
          </BmPanel>
        </TabsContent>

        <TabsContent value="tender" className="space-y-3">
          <BmPanel title="Add tender">
            <div className="grid gap-3 sm:grid-cols-3 items-end">
              <div className="space-y-2">
                <Label>Supplier</Label>
                <Input value={tenderName} onChange={(e) => setTenderName(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Bid amount</Label>
                <Input value={tenderAmount} onChange={(e) => setTenderAmount(e.target.value)} />
              </div>
              <div className="flex items-center gap-2 pb-2">
                <Checkbox
                  checked={tenderRecommend}
                  onCheckedChange={(v) => setTenderRecommend(!!v)}
                  id="rec"
                />
                <Label htmlFor="rec">Recommend</Label>
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <Button
                disabled={!tenderName}
                onClick={() =>
                  mutate.mutate({
                    method: "POST",
                    path: `/api/block-management/projects/${projectId}/tenders`,
                    body: {
                      supplierName: tenderName,
                      bidAmount: tenderAmount || null,
                      recommendation: tenderRecommend,
                    },
                  })
                }
              >
                Add bid
              </Button>
            </div>
          </BmPanel>
          <BmListSection title="Bids" count={(data.tenders || []).length}>
            {(data.tenders || []).map((t: any) => (
              <BmListCard
                key={t.id}
                title={t.supplierName || "Supplier"}
                subtitle={t.exclusions || t.notes}
                meta={<BmMetaChip>{t.bidAmount || "—"}</BmMetaChip>}
                badges={
                  t.recommendation ? (
                    <StatusBadge tone="success" appearance="soft">
                      Recommended
                    </StatusBadge>
                  ) : null
                }
              />
            ))}
          </BmListSection>
        </TabsContent>

        <TabsContent value="approvals" className="space-y-3">
          <BmPanel title="Approvals">
            <div className="flex flex-wrap gap-2">
              <BmMetaChip>Legal {p.legalApprovedAt ? "approved" : "pending"}</BmMetaChip>
              <BmMetaChip>Finance {p.financeApprovedAt ? "approved" : "pending"}</BmMetaChip>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                variant="secondary"
                onClick={() =>
                  mutate.mutate({
                    method: "POST",
                    path: `/api/block-management/projects/${projectId}/legal-approve`,
                    body: {},
                  })
                }
              >
                Legal approve
              </Button>
              <Button
                variant="secondary"
                onClick={() =>
                  mutate.mutate({
                    method: "POST",
                    path: `/api/block-management/projects/${projectId}/finance-approve`,
                    body: {},
                  })
                }
              >
                Finance approve
              </Button>
              <Button
                onClick={() =>
                  mutate.mutate({
                    method: "POST",
                    path: `/api/block-management/projects/${projectId}/award`,
                    body: {},
                  })
                }
              >
                Award contract
              </Button>
            </div>
          </BmPanel>
        </TabsContent>

        <TabsContent value="programme" className="space-y-3">
          <BmPanel title="Add milestone">
            <div className="flex gap-2">
              <Input
                value={milestoneTitle}
                onChange={(e) => setMilestoneTitle(e.target.value)}
                placeholder="Milestone title"
              />
              <Button
                disabled={!milestoneTitle}
                onClick={() =>
                  mutate.mutate({
                    method: "POST",
                    path: `/api/block-management/projects/${projectId}/milestones`,
                    body: { title: milestoneTitle },
                  })
                }
              >
                Add
              </Button>
            </div>
          </BmPanel>
          <BmListSection title="Programme" count={(data.milestones || []).length}>
            {(data.milestones || []).map((m: any) => (
              <BmListCard
                key={m.id}
                title={m.title}
                meta={<BmMetaChip>{m.status}</BmMetaChip>}
                subtitle={m.dueAt ? new Date(m.dueAt).toLocaleDateString("en-GB", SHORT_DATE) : undefined}
              />
            ))}
          </BmListSection>
        </TabsContent>

        <TabsContent value="variations" className="space-y-3">
          <BmPanel title="Variation" description="When approved, the cost is added to finance once.">
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                value={variationTitle}
                onChange={(e) => setVariationTitle(e.target.value)}
                placeholder="Title"
              />
              <Input
                value={variationAmount}
                onChange={(e) => setVariationAmount(e.target.value)}
                placeholder="Amount"
              />
            </div>
            <div className="mt-3 flex justify-end">
              <Button
                disabled={!variationTitle || !variationAmount}
                onClick={() =>
                  mutate.mutate({
                    method: "POST",
                    path: `/api/block-management/projects/${projectId}/variations`,
                    body: { title: variationTitle, amount: variationAmount },
                  })
                }
              >
                Create variation
              </Button>
            </div>
          </BmPanel>
          <BmListSection title="Variations" count={(data.variations || []).length}>
            {(data.variations || []).map((v: any) => (
              <BmListCard
                key={v.id}
                title={v.title}
                subtitle={v.description}
                meta={
                  <>
                    <BmMetaChip>{v.amount}</BmMetaChip>
                    <BmMetaChip>{v.status}</BmMetaChip>
                    {v.commitmentId ? <BmMetaChip>Commitment linked</BmMetaChip> : null}
                  </>
                }
                actions={
                  <div className="flex flex-wrap gap-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        mutate.mutate({
                          method: "POST",
                          path: `/api/block-management/variations/${v.id}/approve`,
                          body: { kind: "legal" },
                        })
                      }
                    >
                      Legal
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        mutate.mutate({
                          method: "POST",
                          path: `/api/block-management/variations/${v.id}/approve`,
                          body: { kind: "finance" },
                        })
                      }
                    >
                      Finance
                    </Button>
                    <Button
                      size="sm"
                      onClick={() =>
                        mutate.mutate({
                          method: "POST",
                          path: `/api/block-management/variations/${v.id}/approve`,
                          body: { kind: "final" },
                        })
                      }
                    >
                      Commit
                    </Button>
                  </div>
                }
              />
            ))}
          </BmListSection>
        </TabsContent>

        <TabsContent value="completion" className="space-y-3">
          <BmPanel title="Close project" description="Also updates the linked asset, if there is one.">
            <Button
              onClick={() =>
                mutate.mutate({
                  method: "POST",
                  path: `/api/block-management/projects/${projectId}/complete`,
                  body: {
                    completionEvidenceJson: [{ at: new Date().toISOString(), note: "Completion recorded" }],
                    warrantiesJson: [],
                    updateAssetLifecycle: true,
                  },
                })
              }
            >
              Mark complete & update asset lifecycle
            </Button>
            {p.closedAt ? (
              <p className="mt-2 text-sm text-muted-foreground">
                Closed {new Date(p.closedAt).toLocaleString("en-GB", DATE_TIME)}
              </p>
            ) : null}
          </BmPanel>
        </TabsContent>
      </Tabs>
    </BmSection>
  );
}
