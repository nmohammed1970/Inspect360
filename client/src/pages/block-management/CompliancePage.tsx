import { MetricSummaryCard } from "@/components/workspace/MetricSummaryCard";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation, useRoute } from "wouter";
import {
  AlertTriangle,
  Building2,
  ClipboardCheck,
  Download,
  FileWarning,
  Plus,
  ShieldCheck,
  Upload,
  Wrench,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StatusBadge } from "@/components/StatusBadge";
import type { SemanticTone } from "@shared/statusPriorityStyles";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { ContextualLink } from "@/navigation";
import { DEFAULT_COMPLIANCE_DOC_TYPES } from "@shared/complianceDocTypes";
import {
  COMPLIANCE_DOCUMENT_ACCEPT,
  ObjectUploader,
} from "@/components/ObjectUploader";
import {
  BmEmptyState,
  BmListCard,
  BmListSection,
  BmMetaChip,
  BmPanel,
  BmSection,
} from "./BmSection";
import { BmBlockSelect, useBmBlockLabelMap, useBmBlocks } from "./BmBlockSelect";
import type { PortfolioSummary } from "./BlockManagementOverview";
import { formGrid2 } from "@/lib/responsive";

type ComplianceSurface = {
  kpis: {
    applicable: number;
    verifiedCurrent: number;
    overdue: number;
    unverified: number;
    criticalVerified: number;
    criticalProvisional: number;
    criticalComplianceActions: number;
  };
  obligations: any[];
  findings: any[];
  evidenceQueue: any[];
  notApplicable: any[];
  selectedObligation: any | null;
};

function formatShortDate(value?: string | Date | null) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function obligationTone(status: string): SemanticTone {
  const s = (status || "").toLowerCase();
  if (s === "verified_current" || s === "approved") return "success";
  if (s === "not_applicable") return "muted";
  if (s === "due_soon" || s === "review_required" || s === "pending") return "warning";
  if (s === "overdue" || s === "missing" || s === "evidence_missing" || s === "rejected") {
    return "critical";
  }
  return "info";
}

function normalizeUploadedObjectPath(raw: string): string {
  let fileUrl = raw;
  if (fileUrl.startsWith("http://") || fileUrl.startsWith("https://")) {
    fileUrl = new URL(fileUrl).pathname;
  }
  if (!fileUrl.startsWith("/objects/")) {
    throw new Error("Invalid file URL. Expected a path starting with /objects/");
  }
  return fileUrl;
}

function KpiTile({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: number | string;
  hint?: string;
  tone?: "default" | "critical" | "success";
}) {
   return (
    <MetricSummaryCard
      label={label}
      value={value}
      subLabel={hint}
      tone={tone === "critical" && Number(value) > 0 ? "critical" : tone === "success" ? "success" : "muted"}
    />
  );
}

export default function CompliancePage() {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const [, params] = useRoute("/block-management/compliance/:obligationId");
  const obligationId = params?.obligationId;

  const [blockId, setBlockId] = useState("");
  const [tab, setTab] = useState("obligations");
  const [docType, setDocType] = useState<string>(DEFAULT_COMPLIANCE_DOC_TYPES[0]);
  const [fileUrl, setFileUrl] = useState("");
  const [fileName, setFileName] = useState("");
  const [issuer, setIssuer] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [naType, setNaType] = useState("");
  const [naReason, setNaReason] = useState("");
  const [naRecheck, setNaRecheck] = useState("");
  const [rejectNotes, setRejectNotes] = useState<Record<string, string>>({});

  const { data: blocks = [] } = useBmBlocks();
  const blockLabels = useBmBlockLabelMap(blocks);

  const surfaceKey = [
    "/api/block-management/compliance",
    blockId || "all",
    obligationId || "",
  ] as const;

  const { data, isLoading, refetch } = useQuery<ComplianceSurface>({
    queryKey: surfaceKey,
    queryFn: async () => {
      const q = new URLSearchParams();
      if (blockId) q.set("blockId", blockId);
      if (obligationId) q.set("obligationId", obligationId);
      const suffix = q.toString() ? `?${q}` : "";
      return (await apiRequest("GET", `/api/block-management/compliance${suffix}`)).json();
    },
  });

  useEffect(() => {
    if (data?.selectedObligation?.blockId && !blockId) {
      setBlockId(data.selectedObligation.blockId);
    }
  }, [data?.selectedObligation?.blockId, blockId]);

  useEffect(() => {
    if (obligationId) setTab("obligations");
  }, [obligationId]);

  const { data: inspectionEntry } = useQuery<{ createInspectionHref: string; templateHint: string }>(
    {
      queryKey: ["/api/block-management/blocks", blockId, "inspection-entry"],
      queryFn: async () =>
        (
          await apiRequest(
            "GET",
            `/api/block-management/blocks/${encodeURIComponent(blockId)}/inspection-entry`,
          )
        ).json(),
      enabled: !!blockId,
    },
  );

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/block-management/compliance"] });
    queryClient.invalidateQueries({ queryKey: ["/api/block-management/portfolio-summary"] });
    refetch();
  };

  const createMutation = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/compliance", {
        blockId,
        documentType: docType,
        documentUrl: fileUrl,
        expiryDate: expiryDate || null,
        issuer: issuer || null,
        evidenceReviewStatus: "pending",
      }),
    onSuccess: () => {
      setFileUrl("");
      setFileName("");
      setIssuer("");
      setExpiryDate("");
      invalidate();
      toast({ title: "Obligation evidence uploaded" });
      setTab("evidence");
    },
    onError: (e: Error) =>
      toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const naMutation = useMutation({
    mutationFn: async () => {
      if (!blockId) throw new Error("Select a block");
      const current = data?.notApplicable?.filter((r) => r.blockId === blockId) || [];
      const next = [
        ...current
          .filter((r) => r.documentType !== naType)
          .map((r) => ({
            documentType: r.documentType,
            reason: r.reason,
            recheckAt: r.recheckAt,
          })),
        { documentType: naType, reason: naReason, recheckAt: naRecheck },
      ];
      return apiRequest("PUT", `/api/blocks/${blockId}/compliance-applicability`, {
        notApplicable: next,
      });
    },
    onSuccess: () => {
      setNaType("");
      setNaReason("");
      setNaRecheck("");
      invalidate();
      toast({ title: "Marked not applicable" });
    },
    onError: (e: Error) =>
      toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const reviewMutation = useMutation({
    mutationFn: async (payload: {
      id: string;
      decision: "approve" | "reject" | "submit";
      notes?: string;
    }) =>
      apiRequest("POST", `/api/compliance/${payload.id}/evidence-review`, {
        decision: payload.decision,
        notes: payload.notes,
      }),
    onSuccess: (_d, vars) => {
      invalidate();
      toast({
        title:
          vars.decision === "approve"
            ? "Evidence approved"
            : vars.decision === "reject"
              ? "Evidence rejected"
              : "Submitted for review",
      });
    },
    onError: (e: Error) =>
      toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const toJobMutation = useMutation({
    mutationFn: async (finding: any) => {
      if (!finding.complianceDocumentId) {
        throw new Error("Upload evidence first so the finding has a compliance document id");
      }
      return apiRequest("POST", "/api/block-management/compliance-to-job", {
        blockId: finding.blockId,
        complianceDocumentId: finding.complianceDocumentId,
        title: `Remedial: ${finding.documentType}`,
        description: finding.title,
        severity: finding.severity || "high",
      });
    },
    onSuccess: async (res) => {
      const body = await res.json();
      invalidate();
      toast({
        title: body.created ? "Remedial job created" : "Open job already linked",
      });
      if (body?.request?.id) {
        setLocation(`/maintenance/${body.request.id}`);
      }
    },
    onError: (e: Error) =>
      toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const verifyJobMutation = useMutation({
    mutationFn: async (payload: { requestId: string; action: "verify" | "reject"; notes?: string }) =>
      apiRequest(
        "POST",
        `/api/block-management/compliance-jobs/${payload.requestId}/verify`,
        { action: payload.action, notes: payload.notes },
      ),
    onSuccess: () => {
      invalidate();
      toast({ title: "Remedial verification updated" });
    },
    onError: (e: Error) =>
      toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const exportPack = async () => {
    try {
      const q = blockId ? `?blockId=${encodeURIComponent(blockId)}` : "";
      const res = await apiRequest("GET", `/api/block-management/compliance/safety-pack${q}`);
      const pack = await res.json();
      const blob = new Blob([JSON.stringify(pack, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `safety-pack${blockId ? `-${blockId}` : ""}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast({ title: "Safety pack exported" });
    } catch (e: any) {
      toast({
        title: "Export failed",
        description: e?.message || "Could not export safety pack",
        variant: "destructive",
      });
    }
  };

  const handleUploadComplete = async (result: {
    successful: Array<{ name: string; uploadURL?: string }>;
    failed: Array<{ error: Error }>;
  }) => {
    if (result.failed.length > 0) {
      toast({
        title: "Upload failed",
        description: result.failed[0]?.error?.message || "Please try again.",
        variant: "destructive",
      });
      return;
    }
    try {
      const file = result.successful?.[0];
      if (!file?.uploadURL) throw new Error("No file was uploaded");
      const normalized = normalizeUploadedObjectPath(file.uploadURL);
      const absoluteUrl = `${window.location.origin}${normalized}`;
      const response = await fetch("/api/objects/set-acl", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ photoUrl: absoluteUrl }),
      });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ error: "Unknown error" }));
        throw new Error(errorData.error || "Failed to save the uploaded file");
      }
      const { objectPath } = await response.json();
      setFileUrl(objectPath || normalized);
      setFileName(file.name || "Uploaded file");
      toast({ title: "File uploaded" });
    } catch (error: any) {
      toast({
        title: "Upload error",
        description: error.message || "Failed to upload",
        variant: "destructive",
      });
    }
  };

  const kpis = data?.kpis;
  // The same figure as the Block Management page: block documents plus those of the properties inside.
  const { data: portfolio } = useQuery<PortfolioSummary>({
    queryKey: ["/api/block-management/portfolio-summary", "compliance", blockId],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/portfolio-summary${blockId ? `?blockId=${encodeURIComponent(blockId)}` : ""}`)).json(),
  });
  const obligations = data?.obligations || [];
  const findings = data?.findings || [];
  const evidenceQueue = data?.evidenceQueue || [];
  const selected = data?.selectedObligation;

  const naOptions = useMemo(() => {
    const used = new Set(
      (data?.notApplicable || [])
        .filter((r) => !blockId || r.blockId === blockId)
        .map((r) => r.documentType),
    );
    return DEFAULT_COMPLIANCE_DOC_TYPES.filter((t) => !used.has(t));
  }, [data?.notApplicable, blockId]);

  return (
    <BmSection
      icon={ShieldCheck}
      title="Compliance & Safety"
      description="Certificates and checks for your blocks: what is needed, what has expired and what to do next."
      testId="page-bm-compliance"
      actions={
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => void exportPack()}>
            <Download className="mr-1.5 h-3.5 w-3.5" />
            Export safety pack
          </Button>
          {blockId && inspectionEntry?.createInspectionHref ? (
            <ContextualLink
              href={inspectionEntry.createInspectionHref}
              fromLabel="Compliance & Safety"
              trail={[
                { href: "/block-management", label: "Block Management" },
                { href: "/block-management/compliance", label: "Compliance & Safety" },
              ]}
            >
              <Button variant="outline" size="sm">
                <ClipboardCheck className="mr-1.5 h-3.5 w-3.5" />
                Start inspection
              </Button>
            </ContextualLink>
          ) : null}
          <ContextualLink
            href={blockId ? `/compliance?blockId=${encodeURIComponent(blockId)}` : "/compliance"}
            fromLabel="Compliance & Safety"
            trail={[
              { href: "/block-management", label: "Block Management" },
              { href: "/block-management/compliance", label: "Compliance & Safety" },
            ]}
          >
            <Button variant="ghost" size="sm">
              Open Compliance module
            </Button>
          </ContextualLink>
          {!blockId && portfolio && portfolio.criticalComplianceActions > 0 ? (
            <ContextualLink
              href="/compliance?status=expired"
              fromLabel="Compliance & Safety"
              trail={[
                { href: "/block-management", label: "Block Management" },
                { href: "/block-management/compliance", label: "Compliance & Safety" },
              ]}
            >
              <Button size="sm">View expired documents</Button>
            </ContextualLink>
          ) : null}
        </div>
      }
    >
      <BmPanel title="Overview" description="Expired documents covers your blocks and the properties inside them. The other figures cover the documents each block itself must have.">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
          <BmBlockSelect value={blockId} onValueChange={setBlockId} optional label="Block" />
        </div>
        {kpis ? (
          <div className="mt-4 grid gap-2 grid-cols-2 md:grid-cols-4 lg:grid-cols-6">
            {portfolio ? (
              <KpiTile
                label="Expired documents"
                value={portfolio.criticalComplianceActions}
                hint="Blocks and their properties"
                tone={portfolio.criticalComplianceActions > 0 ? "critical" : "default"}
              />
            ) : null}
            <KpiTile label="Block documents needed" value={kpis.applicable} />
            <KpiTile label="Checked and in date" value={kpis.verifiedCurrent} tone="success" />
            <KpiTile
              label="Expired block documents"
              value={kpis.overdue}
              tone={kpis.overdue > 0 ? "critical" : "default"}
            />
            <KpiTile label="Missing or not checked" value={kpis.unverified} />
          </div>
        ) : null}
      </BmPanel>

      {selected ? (
        <BmPanel title="Selected obligation">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="font-medium">{selected.documentType}</div>
              <div className="text-xs text-muted-foreground">
                {selected.blockName || blockLabels.get(selected.blockId) || selected.blockId}
                {selected.dueAt ? ` · Due ${formatShortDate(selected.dueAt)}` : ""}
              </div>
            </div>
            <StatusBadge tone={obligationTone(selected.status)} appearance="soft">
              <span className="capitalize">{String(selected.status).replace(/_/g, " ")}</span>
            </StatusBadge>
          </div>
        </BmPanel>
      ) : null}

      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="obligations">Obligations</TabsTrigger>
          <TabsTrigger value="findings">Findings</TabsTrigger>
          <TabsTrigger value="evidence">Evidence review</TabsTrigger>
          <TabsTrigger value="safety">Safety pack</TabsTrigger>
        </TabsList>

        <TabsContent value="obligations" className="space-y-4">
          <BmPanel
            title="Add a certificate"
            description="Upload a certificate for the selected block. It also appears in Compliance."
          >
            <div className={`grid gap-3 items-end ${formGrid2}`}>
              <div className="space-y-2">
                <Label>Document type</Label>
                <Select value={docType} onValueChange={setDocType}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DEFAULT_COMPLIANCE_DOC_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Issuer</Label>
                <Input value={issuer} onChange={(e) => setIssuer(e.target.value)} placeholder="Competent person / firm" />
              </div>
              <div className="space-y-2">
                <Label>Expiry</Label>
                <Input type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Evidence file</Label>
                {fileUrl ? (
                  <div className="flex h-10 items-center gap-2 rounded-md border px-3 text-sm">
                    <Upload className="h-4 w-4 text-primary" />
                    <span className="truncate">{fileName || fileUrl}</span>
                  </div>
                ) : (
                  <ObjectUploader
                    maxNumberOfFiles={1}
                    accept={COMPLIANCE_DOCUMENT_ACCEPT}
                    buttonClassName="w-full"
                    onGetUploadParameters={async () => {
                      const response = await fetch("/api/objects/upload", {
                        method: "POST",
                        credentials: "include",
                      });
                      if (!response.ok) throw new Error("Failed to get upload URL");
                      const { uploadURL } = await response.json();
                      return { method: "PUT" as const, url: uploadURL };
                    }}
                    onComplete={(result) => void handleUploadComplete(result)}
                  >
                    <Upload className="w-4 h-4 mr-2" />
                    Upload
                  </ObjectUploader>
                )}
              </div>
              <Button
                disabled={!blockId || !fileUrl || createMutation.isPending}
                onClick={() => createMutation.mutate()}
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                {createMutation.isPending ? "Saving…" : "Add obligation"}
              </Button>
            </div>
          </BmPanel>

          <BmPanel
            title="Mark as not needed"
            description="Say why this block doesn’t need it and when to check again."
          >
            <div className={`grid gap-3 items-end ${formGrid2}`}>
              <div className="space-y-2">
                <Label>Type</Label>
                <Select value={naType} onValueChange={setNaType}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select type" />
                  </SelectTrigger>
                  <SelectContent>
                    {naOptions.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Reason</Label>
                <Input
                  value={naReason}
                  onChange={(e) => setNaReason(e.target.value)}
                  placeholder="Documented basis"
                />
              </div>
              <div className="space-y-2">
                <Label>Recheck date</Label>
                <Input
                  type="date"
                  value={naRecheck}
                  onChange={(e) => setNaRecheck(e.target.value)}
                />
              </div>
              <Button
                variant="secondary"
                disabled={
                  !blockId || !naType || !naReason.trim() || !naRecheck || naMutation.isPending
                }
                onClick={() => naMutation.mutate()}
              >
                Save not applicable
              </Button>
            </div>
          </BmPanel>

          {isLoading ? (
            <p className="text-sm text-muted-foreground">Loading obligations…</p>
          ) : obligations.length === 0 ? (
            <BmEmptyState
              icon={ShieldCheck}
              title="Nothing to show yet"
              description="Choose a block or add a certificate to start."
            />
          ) : (
            <BmListSection title="Required documents" count={obligations.length}>
              {obligations.map((o) => (
                <BmListCard
                  key={o.obligationId}
                  icon={ShieldCheck}
                  href={`/block-management/compliance/${encodeURIComponent(o.obligationId)}`}
                  title={o.documentType}
                  subtitle={
                    <span className="inline-flex items-center gap-1">
                      <Building2 className="h-3 w-3" />
                      {o.blockName || blockLabels.get(o.blockId) || o.blockId}
                    </span>
                  }
                  meta={
                    <>
                      <BmMetaChip className="capitalize">{o.applicability}</BmMetaChip>
                      {o.dueAt ? <BmMetaChip>Due {formatShortDate(o.dueAt)}</BmMetaChip> : null}
                      {o.lastVerifiedAt ? (
                        <BmMetaChip>Verified {formatShortDate(o.lastVerifiedAt)}</BmMetaChip>
                      ) : null}
                      {o.openActions > 0 ? (
                        <BmMetaChip>{o.openActions} open action(s)</BmMetaChip>
                      ) : null}
                      {o.criticalBand === "provisional" ? (
                        <BmMetaChip className="border-destructive/40 text-destructive">
                          Expired, not checked
                        </BmMetaChip>
                      ) : null}
                      {o.criticalBand === "verified" ? (
                        <BmMetaChip className="border-destructive/40 text-destructive">
                          Verified critical
                        </BmMetaChip>
                      ) : null}
                    </>
                  }
                  badges={
                    <StatusBadge tone={obligationTone(o.status)} appearance="soft">
                      <span className="capitalize">{String(o.status).replace(/_/g, " ")}</span>
                    </StatusBadge>
                  }
                />
              ))}
            </BmListSection>
          )}
        </TabsContent>

        <TabsContent value="findings" className="space-y-4">
          {findings.length === 0 ? (
            <BmEmptyState
              icon={FileWarning}
              title="No open findings"
              description="Documents that are expired, missing or waiting for review appear here."
            />
          ) : (
            <BmListSection title="Safety findings" count={findings.length}>
              {findings.map((f) => (
                <BmListCard
                  key={f.id}
                  icon={AlertTriangle}
                  title={f.title}
                  subtitle={
                    <span className="inline-flex items-center gap-1">
                      <Building2 className="h-3 w-3" />
                      {f.blockName || blockLabels.get(f.blockId) || f.blockId}
                    </span>
                  }
                  meta={
                    <>
                      <BmMetaChip className="capitalize">{f.severity} severity</BmMetaChip>
                      {f.criticalBand && f.criticalBand !== "none" ? (
                        <BmMetaChip className="capitalize">{f.criticalBand} critical</BmMetaChip>
                      ) : null}
                      {f.linkedJobId ? <BmMetaChip>Job linked</BmMetaChip> : null}
                      {f.verificationStatus ? (
                        <BmMetaChip className="capitalize">
                          Verify: {String(f.verificationStatus).replace(/_/g, " ")}
                        </BmMetaChip>
                      ) : null}
                    </>
                  }
                  badges={
                    <StatusBadge tone={obligationTone(f.status)} appearance="soft">
                      <span className="capitalize">{String(f.status).replace(/_/g, " ")}</span>
                    </StatusBadge>
                  }
                  actions={
                    <div className="flex flex-wrap gap-2">
                      {!f.linkedJobId && f.complianceDocumentId ? (
                        <Button
                          size="sm"
                          onClick={() => toJobMutation.mutate(f)}
                          disabled={toJobMutation.isPending}
                        >
                          <Wrench className="mr-1 h-3.5 w-3.5" />
                          Assign remedial job
                        </Button>
                      ) : null}
                      {f.linkedJobId ? (
                        <>
                          <ContextualLink
                            href={`/maintenance/${f.linkedJobId}`}
                            fromLabel="Compliance findings"
                            trail={[
                              { href: "/block-management", label: "Block Management" },
                              {
                                href: "/block-management/compliance",
                                label: "Compliance & Safety",
                              },
                            ]}
                          >
                            <Button size="sm" variant="outline">
                              Open job
                            </Button>
                          </ContextualLink>
                          {f.verificationStatus !== "verified" ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                verifyJobMutation.mutate({
                                  requestId: f.linkedJobId,
                                  action: "verify",
                                })
                              }
                            >
                              Verify close
                            </Button>
                          ) : (
                            <BmMetaChip>Closeable</BmMetaChip>
                          )}
                        </>
                      ) : null}
                    </div>
                  }
                />
              ))}
            </BmListSection>
          )}
          <p className="text-xs text-muted-foreground px-0.5">
            Unverified remedial work cannot be closed — the Maintenance update API blocks completed/closed
            until verification is recorded.
          </p>
        </TabsContent>

        <TabsContent value="evidence" className="space-y-4">
          {evidenceQueue.length === 0 ? (
            <BmEmptyState
              icon={Upload}
              title="No evidence awaiting review"
              description="Uploaded certificates appear here until approved or rejected."
            />
          ) : (
            <BmListSection title="Evidence review queue" count={evidenceQueue.length}>
              {evidenceQueue.map((e) => (
                <BmListCard
                  key={e.id}
                  icon={Upload}
                  title={e.documentType}
                  subtitle={
                    <span className="inline-flex items-center gap-1">
                      <Building2 className="h-3 w-3" />
                      {e.blockName || blockLabels.get(e.blockId) || e.blockId}
                      {e.issuer ? ` · ${e.issuer}` : ""}
                    </span>
                  }
                  meta={
                    <>
                      {e.expiryDate ? (
                        <BmMetaChip>Expires {formatShortDate(e.expiryDate)}</BmMetaChip>
                      ) : null}
                      <BmMetaChip className="capitalize">
                        {String(e.evidenceReviewStatus || "none").replace(/_/g, " ")}
                      </BmMetaChip>
                    </>
                  }
                  badges={
                    <StatusBadge
                      tone={obligationTone(e.evidenceReviewStatus || "pending")}
                      appearance="soft"
                    >
                      <span className="capitalize">
                        {String(e.evidenceReviewStatus || "none").replace(/_/g, " ")}
                      </span>
                    </StatusBadge>
                  }
                  actions={
                    <div className="flex flex-col gap-2 items-stretch sm:items-end">
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          onClick={() =>
                            reviewMutation.mutate({ id: e.id, decision: "approve" })
                          }
                          disabled={reviewMutation.isPending}
                        >
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => {
                            const notes = rejectNotes[e.id]?.trim();
                            if (!notes) {
                              toast({
                                title: "Rejection reason required",
                                variant: "destructive",
                              });
                              return;
                            }
                            reviewMutation.mutate({
                              id: e.id,
                              decision: "reject",
                              notes,
                            });
                          }}
                          disabled={reviewMutation.isPending}
                        >
                          Reject
                        </Button>
                        {e.documentUrl ? (
                          <a href={e.documentUrl} target="_blank" rel="noreferrer">
                            <Button size="sm" variant="outline">
                              View
                            </Button>
                          </a>
                        ) : null}
                      </div>
                      <Textarea
                        className="min-h-[60px] w-full sm:w-64 text-xs"
                        placeholder="Reject reason / review notes"
                        value={rejectNotes[e.id] || ""}
                        onChange={(ev) =>
                          setRejectNotes((prev) => ({ ...prev, [e.id]: ev.target.value }))
                        }
                      />
                    </div>
                  }
                />
              ))}
            </BmListSection>
          )}
        </TabsContent>

        <TabsContent value="safety" className="space-y-4">
          <BmPanel
            title="Safety pack"
            description="All approved documents for this selection. Export downloads them as a fixed record (JSON file)."
          >
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void exportPack()}>
                <Download className="mr-1.5 h-3.5 w-3.5" />
                Export approved evidence index
              </Button>
            </div>
          </BmPanel>
          {(() => {
            const approvedObligations = obligations.filter(
              (o) =>
                o.evidenceReviewStatus === "approved" ||
                o.status === "verified_current",
            );
            if (approvedObligations.length === 0) {
              return (
                <BmEmptyState
                  icon={Download}
                  title="No approved evidence yet"
                  description="Approve evidence on the Evidence review tab to include it in the safety pack."
                />
              );
            }
            return (
              <BmListSection title="Approved evidence (preview)" count={approvedObligations.length}>
                {approvedObligations.map((o) => (
                  <BmListCard
                    key={o.obligationId}
                    icon={ShieldCheck}
                    title={o.documentType}
                    subtitle={o.blockName || blockLabels.get(o.blockId) || o.blockId}
                    meta={
                      <>
                        {o.lastVerifiedAt ? (
                          <BmMetaChip>Verified {formatShortDate(o.lastVerifiedAt)}</BmMetaChip>
                        ) : null}
                        {o.dueAt ? <BmMetaChip>Expires {formatShortDate(o.dueAt)}</BmMetaChip> : null}
                      </>
                    }
                    badges={
                      <StatusBadge tone="success" appearance="soft">
                        Approved
                      </StatusBadge>
                    }
                  />
                ))}
              </BmListSection>
            );
          })()}
        </TabsContent>
      </Tabs>
    </BmSection>
  );
}
