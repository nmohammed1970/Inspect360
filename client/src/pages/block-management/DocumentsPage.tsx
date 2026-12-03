import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Building2, FileText, Upload, X } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import {
  COMPLIANCE_DOCUMENT_ACCEPT,
  ObjectUploader,
} from "@/components/ObjectUploader";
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
  BmUserSelect,
  useBmBlockLabelMap,
  useBmBlocks,
  useBmStaffUsers,
} from "./BmBlockSelect";

function docTone(status: string): SemanticTone {
  const s = (status || "").toLowerCase();
  if (s === "approved") return "success";
  if (s === "rejected" || s === "superseded") return "critical";
  if (s === "review") return "warning";
  return "muted";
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

const CATEGORIES = [
  "general",
  "building_safety",
  "asset_information",
  "legal",
  "handover",
  "fire",
  "om_manual",
];

const CLASSIFICATIONS = ["public", "internal", "restricted", "golden_thread"];

export default function DocumentsPage() {
  const { toast } = useToast();
  const [blockId, setBlockId] = useState("");
  const [tab, setTab] = useState("all");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("building_safety");
  const [classification, setClassification] = useState("internal");
  const [ownerUserId, setOwnerUserId] = useState("");
  const [effectiveAt, setEffectiveAt] = useState("");
  const [reviewDueAt, setReviewDueAt] = useState("");
  const [complianceDocumentId, setComplianceDocumentId] = useState("");
  const [assetId, setAssetId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [isRequired, setIsRequired] = useState(false);
  const [fileUrl, setFileUrl] = useState("");
  const [fileName, setFileName] = useState("");
  const [evidenceTitle, setEvidenceTitle] = useState("");
  const [evidenceNote, setEvidenceNote] = useState("");
  const [packTitle, setPackTitle] = useState("Evidence pack");
  const [packRecipient, setPackRecipient] = useState("");
  const [packApprovedOnly, setPackApprovedOnly] = useState(true);
  const [packMissing, setPackMissing] = useState("");
  const { data: blocks = [] } = useBmBlocks();
  const blockLabels = useBmBlockLabelMap(blocks);
  const { data: users = [] } = useBmStaffUsers();
  const userLabels = useMemo(() => {
    const m = new Map<string, string>();
    for (const u of users) {
      m.set(u.id, [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email || u.id);
    }
    return m;
  }, [users]);

  const selectedBlock = blocks.find((b: any) => b.id === blockId) as any;
  const assessedClassification =
    selectedBlock?.assessedBuildingClassification ||
    (selectedBlock as any)?.assessed_building_classification ||
    null;

  const { data: allDocs = [], refetch } = useQuery<any[]>({
    queryKey: ["/api/block-management/documents", blockId || "all"],
    queryFn: async () => {
      const q = blockId ? `?blockId=${encodeURIComponent(blockId)}` : "";
      return (await apiRequest("GET", `/api/block-management/documents${q}`)).json();
    },
  });

  const linkQ = blockId ? `?blockId=${encodeURIComponent(blockId)}` : "";

  const { data: linkAssets = [] } = useQuery<any[]>({
    queryKey: ["/api/asset-inventory", "bm-doc-link", blockId || "all"],
    queryFn: async () => {
      const res = await apiRequest(
        "GET",
        `/api/asset-inventory${blockId ? `?blockId=${encodeURIComponent(blockId)}` : ""}`,
      );
      const body = await res.json();
      return Array.isArray(body) ? body : body?.items || [];
    },
  });

  const { data: linkProjects = [] } = useQuery<any[]>({
    queryKey: ["/api/block-management/projects", "bm-doc-link", blockId || "all"],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/projects${linkQ}`)).json(),
  });

  const { data: linkObligations = [] } = useQuery<any[]>({
    queryKey: ["/api/compliance-documents", "bm-doc-link", blockId || "all"],
    queryFn: async () => {
      try {
        const res = await apiRequest(
          "GET",
          `/api/compliance-documents${blockId ? `?blockId=${encodeURIComponent(blockId)}` : ""}`,
        );
        const body = await res.json();
        return Array.isArray(body) ? body : body?.documents || body?.items || [];
      } catch {
        return [];
      }
    },
  });

  const docs = useMemo(() => {
    if (tab === "required") {
      return allDocs.filter((d) => d.isRequired || d.goldenThreadApplicable);
    }
    if (tab === "review") {
      return allDocs.filter((d) => d.status === "review" || d.status === "draft");
    }
    if (tab === "superseded") {
      return allDocs.filter((d) => d.status === "superseded");
    }
    return allDocs;
  }, [allDocs, tab]);

  const { data: evidencePacks = [], refetch: refetchPacks } = useQuery<any[]>({
    queryKey: ["/api/block-management/evidence-packs", blockId || "all"],
    queryFn: async () => {
      const q = blockId ? `?blockId=${encodeURIComponent(blockId)}` : "";
      return (await apiRequest("GET", `/api/block-management/evidence-packs${q}`)).json();
    },
  });

  const createMutation = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/documents", {
        blockId,
        title,
        category,
        classification,
        ownerUserId: ownerUserId || null,
        fileUrl,
        effectiveAt: effectiveAt || null,
        reviewDueAt: reviewDueAt || null,
        complianceDocumentId: complianceDocumentId || null,
        assetId: assetId || null,
        projectId: projectId || null,
        isRequired,
      }),
    onSuccess: () => {
      setTitle("");
      setFileUrl("");
      setFileName("");
      setComplianceDocumentId("");
      setAssetId("");
      setProjectId("");
      refetch();
      toast({ title: "Document registered" });
    },
    onError: (e: Error) =>
      toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const evidenceMutation = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/documents/request-evidence", {
        blockId,
        title: evidenceTitle || title || "Building evidence",
        category,
        note: evidenceNote || null,
        dueAt: reviewDueAt || null,
      }),
    onSuccess: (res) => {
      refetch();
      toast({
        title: "Hub evidence requested",
        description: "A Communications Hub case was opened for this request.",
      });
      void res;
    },
    onError: (e: Error) =>
      toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const exportPackMutation = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/evidence-packs/export", {
        blockId: blockId || null,
        title: packTitle,
        recipient: packRecipient || null,
        approvedOnly: packApprovedOnly,
        missingCategories: packMissing
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        scopeJson: { blockId: blockId || null, tab },
      }),
    onSuccess: async (res) => {
      const data = await res.json();
      refetchPacks();
      toast({
        title: "Evidence pack exported",
        description: `${(data.export?.documents || []).length} documents · ${(data.export?.missing || []).length} missing`,
      });
    },
    onError: (e: Error) =>
      toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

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
      if (!file?.uploadURL) {
        throw new Error("No file was uploaded");
      }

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
      if (!title.trim()) {
        setTitle(file.name.replace(/\.[^.]+$/, "") || file.name);
      }
      toast({ title: "File uploaded", description: "Ready to register against this block." });
    } catch (error: any) {
      toast({
        title: "Upload error",
        description: error.message || "Failed to upload the document.",
        variant: "destructive",
      });
    }
  };

  const counts = {
    all: allDocs.length,
    required: allDocs.filter((d) => d.isRequired || d.goldenThreadApplicable).length,
    review: allDocs.filter((d) => d.status === "review" || d.status === "draft").length,
    superseded: allDocs.filter((d) => d.status === "superseded").length,
  };

  return (
    <BmSection
      icon={FileText}
      title="Documents / golden thread"
      description="Versioned metadata over object storage. Compliance certificates stay in Compliance."
      testId="page-bm-documents"
    >
      <BmPanel
        title="Register document"
        description="Category, classification and owner are required. Golden-thread applicability follows assessed building classification."
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 items-end">
          <BmBlockSelect value={blockId} onValueChange={setBlockId} label="Block *" />
          <div className="space-y-2">
            <Label htmlFor="bm-doc-title">Title *</Label>
            <Input
              id="bm-doc-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Document title"
            />
          </div>
          <div className="space-y-2">
            <Label>Category *</Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CATEGORIES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c.replace(/_/g, " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Classification *</Label>
            <Select value={classification} onValueChange={setClassification}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CLASSIFICATIONS.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c.replace(/_/g, " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <BmUserSelect value={ownerUserId} onValueChange={setOwnerUserId} label="Owner *" />
          <div className="space-y-2">
            <Label>Effective date</Label>
            <Input type="date" value={effectiveAt} onChange={(e) => setEffectiveAt(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Review due</Label>
            <Input type="date" value={reviewDueAt} onChange={(e) => setReviewDueAt(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Linked obligation</Label>
            <Select
              value={complianceDocumentId || "__none"}
              onValueChange={(v) => setComplianceDocumentId(v === "__none" ? "" : v)}
            >
              <SelectTrigger>
                <SelectValue placeholder="Optional compliance document" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none">None</SelectItem>
                {linkObligations.map((d: any) => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.title || d.documentType || d.type || d.id.slice(0, 8)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Linked asset</Label>
            <Select
              value={assetId || "__none"}
              onValueChange={(v) => setAssetId(v === "__none" ? "" : v)}
            >
              <SelectTrigger>
                <SelectValue placeholder="Optional asset" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none">None</SelectItem>
                {linkAssets.map((a: any) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name || a.assetRef || a.id.slice(0, 8)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Linked project</Label>
            <Select
              value={projectId || "__none"}
              onValueChange={(v) => setProjectId(v === "__none" ? "" : v)}
            >
              <SelectTrigger>
                <SelectValue placeholder="Optional BM project" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none">None</SelectItem>
                {linkProjects.map((p: any) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.title || p.id.slice(0, 8)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Document file *</Label>
            {fileUrl ? (
              <div className="flex h-10 items-center gap-2 rounded-md border border-border/80 bg-muted/30 px-3 text-sm">
                <FileText className="h-4 w-4 shrink-0 text-primary" />
                <span className="min-w-0 flex-1 truncate" title={fileName || fileUrl}>
                  {fileName || fileUrl}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 shrink-0"
                  onClick={() => {
                    setFileUrl("");
                    setFileName("");
                  }}
                  aria-label="Remove uploaded file"
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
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
                Upload media
              </ObjectUploader>
            )}
          </div>
          <div className="flex items-center gap-2 pb-2">
            <Checkbox
              id="bm-doc-required"
              checked={isRequired}
              onCheckedChange={(v) => setIsRequired(!!v)}
            />
            <Label htmlFor="bm-doc-required">Mark required</Label>
          </div>
          {assessedClassification ? (
            <BmMetaChip className="border-primary/30 bg-primary/5 text-primary self-center">
              Assessed class: {String(assessedClassification).replace(/_/g, " ")}
            </BmMetaChip>
          ) : null}
          <Button
            className="w-full"
            disabled={
              !blockId ||
              !title.trim() ||
              !category ||
              !classification ||
              !ownerUserId ||
              !fileUrl ||
              createMutation.isPending
            }
            onClick={() => createMutation.mutate()}
          >
            {createMutation.isPending ? "Registering…" : "Register document"}
          </Button>
        </div>
      </BmPanel>

      <div className="grid gap-3 lg:grid-cols-2">
        <BmPanel title="Hub evidence request" description="Opens a Communications Hub case for missing evidence.">
          <div className="grid gap-3 sm:grid-cols-2 items-end">
            <div className="space-y-2 sm:col-span-2">
              <Label>Request title</Label>
              <Input
                value={evidenceTitle}
                onChange={(e) => setEvidenceTitle(e.target.value)}
                placeholder={title || "Evidence needed"}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label>Note</Label>
              <Textarea
                value={evidenceNote}
                onChange={(e) => setEvidenceNote(e.target.value)}
                rows={2}
              />
            </div>
            <Button
              disabled={!blockId || evidenceMutation.isPending}
              onClick={() => evidenceMutation.mutate()}
            >
              {evidenceMutation.isPending ? "Requesting…" : "Request via Hub"}
            </Button>
          </div>
        </BmPanel>

        <BmPanel
          title="Evidence pack builder"
          description="Approved-only by default. Missing index and redactions are logged on export."
        >
          <div className="grid gap-3 sm:grid-cols-2 items-end">
            <div className="space-y-2">
              <Label>Pack title</Label>
              <Input value={packTitle} onChange={(e) => setPackTitle(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Recipient</Label>
              <Input
                value={packRecipient}
                onChange={(e) => setPackRecipient(e.target.value)}
                placeholder="Dutyholder / auditor"
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label>Expected missing categories (comma-separated)</Label>
              <Input
                value={packMissing}
                onChange={(e) => setPackMissing(e.target.value)}
                placeholder="fire, om_manual"
              />
            </div>
            <div className="flex items-center gap-2 pb-2">
              <Checkbox
                id="bm-pack-approved"
                checked={packApprovedOnly}
                onCheckedChange={(v) => setPackApprovedOnly(!!v)}
              />
              <Label htmlFor="bm-pack-approved">Approved-only (default)</Label>
            </div>
            <Button
              disabled={!packTitle.trim() || exportPackMutation.isPending}
              onClick={() => exportPackMutation.mutate()}
            >
              {exportPackMutation.isPending ? "Exporting…" : "Export evidence pack"}
            </Button>
          </div>
          {evidencePacks.length > 0 ? (
            <div className="mt-3 space-y-1 text-xs text-muted-foreground">
              {evidencePacks.slice(0, 5).map((p) => (
                <div key={p.id}>
                  {p.title} · {p.status} · {(p.documentIndexJson || []).length} docs ·{" "}
                  {(p.missingIndexJson || []).length} missing
                </div>
              ))}
            </div>
          ) : null}
        </BmPanel>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="flex h-auto flex-wrap gap-1">
          <TabsTrigger value="all">All ({counts.all})</TabsTrigger>
          <TabsTrigger value="required">Required ({counts.required})</TabsTrigger>
          <TabsTrigger value="review">Review ({counts.review})</TabsTrigger>
          <TabsTrigger value="superseded">Superseded ({counts.superseded})</TabsTrigger>
        </TabsList>
        <TabsContent value={tab} className="mt-3">
          {docs.length === 0 ? (
            <BmEmptyState
              icon={FileText}
              title="No documents yet"
              description={
                blockId
                  ? "Upload a file and register it against this block to start the golden thread."
                  : "No documents across blocks yet. Select a block and register a file to begin."
              }
            />
          ) : (
            <BmListSection title={blockId ? "Block documents" : "All documents"} count={docs.length}>
              {docs.map((d) => (
                <BmListCard
                  key={d.id}
                  icon={FileText}
                  href={`/block-management/documents/${d.id}`}
                  title={d.title}
                  subtitle={
                    <span className="capitalize">
                      {d.category || "general"} ·{" "}
                      {String(d.classification || "internal").replace(/_/g, " ")}
                    </span>
                  }
                  meta={
                    <>
                      <BmMetaChip>
                        <Building2 className="mr-1 h-3 w-3" />
                        {blockLabels.get(d.blockId) || d.blockId}
                      </BmMetaChip>
                      {d.ownerUserId ? (
                        <BmMetaChip>{userLabels.get(d.ownerUserId) || "Owner"}</BmMetaChip>
                      ) : null}
                      {d.goldenThreadApplicable ? (
                        <BmMetaChip className="border-primary/30 bg-primary/5 text-primary">
                          Golden thread
                        </BmMetaChip>
                      ) : (
                        <BmMetaChip>Building register</BmMetaChip>
                      )}
                      {d.isRequired ? <BmMetaChip>Required</BmMetaChip> : null}
                      {d.currentVersionId ? (
                        <BmMetaChip>Versioned</BmMetaChip>
                      ) : (
                        <BmMetaChip>Draft file</BmMetaChip>
                      )}
                    </>
                  }
                  badges={
                    <StatusBadge tone={docTone(d.status)} appearance="soft">
                      <span className="capitalize">{d.status}</span>
                    </StatusBadge>
                  }
                />
              ))}
            </BmListSection>
          )}
        </TabsContent>
      </Tabs>
    </BmSection>
  );
}
