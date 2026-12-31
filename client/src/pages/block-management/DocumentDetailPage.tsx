import { useMutation, useQuery } from "@tanstack/react-query";
import { useRoute } from "wouter";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FileText, Upload, X } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { StatusBadge } from "@/components/StatusBadge";
import type { SemanticTone } from "@shared/statusPriorityStyles";
import { ContextualLink } from "@/navigation";
import {
  COMPLIANCE_DOCUMENT_ACCEPT,
  ObjectUploader,
} from "@/components/ObjectUploader";
import {
  BmEmptyState,
  BmFacts,
  BmMetaChip,
  BmPanel,
  BmSection,
} from "./BmSection";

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

export default function DocumentDetailPage() {
  const { toast } = useToast();
  const [, params] = useRoute("/block-management/documents/:documentId");
  const documentId = params?.documentId || "";
  const [fileUrl, setFileUrl] = useState("");
  const [fileName, setFileName] = useState("");
  const [changeReason, setChangeReason] = useState("");
  const [rejectReason, setRejectReason] = useState("");

  const { data, isLoading, refetch } = useQuery<any>({
    queryKey: ["/api/block-management/documents", documentId],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/documents/${documentId}`)).json(),
    enabled: !!documentId,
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
    } catch (error: any) {
      toast({
        title: "Upload error",
        description: error.message || "Failed to upload",
        variant: "destructive",
      });
    }
  };

  if (isLoading || !data?.document) {
    return (
      <BmSection icon={FileText} title="Document" description="Loading…">
        <BmEmptyState icon={FileText} title="Loading document" />
      </BmSection>
    );
  }

  const d = data.document;
  const current = data.currentVersion;
  const previous = data.previousVersion;

  return (
    <BmSection
      icon={FileText}
      title={d.title}
      description="Every version is kept. Uploading a new one never replaces the old file."
      testId="page-bm-document-detail"
    >
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <ContextualLink
          href="/block-management/documents"
          fromLabel={d.title || "Document"}
          trail={[
            { href: "/block-management", label: "Block Management" },
            { href: "/block-management/documents", label: "Documents" },
          ]}
        >
          ← Documents
        </ContextualLink>
        <StatusBadge tone={docTone(d.status)} appearance="soft">
          <span className="capitalize">{d.status}</span>
        </StatusBadge>
        {d.goldenThreadApplicable ? (
          <BmMetaChip className="border-primary/30 bg-primary/5 text-primary">
            Golden thread
          </BmMetaChip>
        ) : null}
        {data.block?.assessedBuildingClassification ? (
          <BmMetaChip>
            Assessed: {String(data.block.assessedBuildingClassification).replace(/_/g, " ")}
          </BmMetaChip>
        ) : null}
        {d.hubCaseId ? (
          <ContextualLink
            href={`/communications/cases/${d.hubCaseId}`}
            fromLabel={d.title || "Document"}
            trail={[
              { href: "/block-management", label: "Block Management" },
              { href: "/block-management/documents", label: "Documents" },
            ]}
          >
            Inbox case
          </ContextualLink>
        ) : null}
        {d.complianceDocumentId ? (
          <ContextualLink
            href={`/block-management/compliance/${d.complianceDocumentId}`}
            fromLabel={d.title || "Document"}
            trail={[
              { href: "/block-management", label: "Block Management" },
              { href: "/block-management/documents", label: "Documents" },
            ]}
          >
            Obligation
          </ContextualLink>
        ) : null}
        {d.assetId ? (
          <ContextualLink
            href={`/block-management/assets/${d.assetId}`}
            fromLabel={d.title || "Document"}
            trail={[
              { href: "/block-management", label: "Block Management" },
              { href: "/block-management/documents", label: "Documents" },
            ]}
          >
            Asset
          </ContextualLink>
        ) : null}
        {d.projectId ? (
          <ContextualLink
            href={`/block-management/projects/${d.projectId}`}
            fromLabel={d.title || "Document"}
            trail={[
              { href: "/block-management", label: "Block Management" },
              { href: "/block-management/documents", label: "Documents" },
            ]}
          >
            Project
          </ContextualLink>
        ) : null}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <BmPanel title="Version detail">
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted-foreground">Version</dt>
              <dd>v{current?.versionNumber ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Checksum</dt>
              <dd className="font-mono text-xs break-all">{current?.checksum || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Previous version</dt>
              <dd>
                {previous
                  ? `v${previous.versionNumber} (${previous.checksum?.slice(0, 8) || previous.id.slice(0, 8)}…)`
                  : "—"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Change reason</dt>
              <dd>{current?.changeReason || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Reviewer</dt>
              <dd>{current?.reviewerUserId || current?.approvedByUserId || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Approved</dt>
              <dd>{formatWhen(current?.approvedAt)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Effective</dt>
              <dd>{formatWhen(current?.effectiveAt || d.effectiveAt)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Review due</dt>
              <dd>{formatWhen(d.reviewDueAt)}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-muted-foreground">Permissions / scope</dt>
              <dd><BmFacts value={current?.permissionsJson ?? d.permissionsJson ?? []} /></dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-muted-foreground">File</dt>
              <dd>
                {current?.fileUrl ? (
                  <a className="text-primary underline" href={current.fileUrl} target="_blank" rel="noreferrer">
                    Preview / download
                  </a>
                ) : (
                  "—"
                )}
              </dd>
            </div>
          </dl>
        </BmPanel>

        <BmPanel title="Workflow">
          {!["draft", "review", "rejected"].includes(d.status) ? (
            <p className="text-sm text-muted-foreground">Nothing to do. Upload a new version to start another review.</p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {["draft", "rejected"].includes(d.status) ? (
              <Button
                size="sm"
                disabled={act.isPending}
                onClick={() =>
                  act.mutate({
                    method: "POST",
                    path: `/api/block-management/documents/${documentId}/submit-review`,
                  })
                }
              >
                Submit for review
              </Button>
            ) : null}
            {["draft", "review"].includes(d.status) ? (
              <Button
                size="sm"
                disabled={act.isPending}
                onClick={() =>
                  act.mutate({
                    method: "POST",
                    path: `/api/block-management/documents/${documentId}/approve`,
                  })
                }
              >
                Approve
              </Button>
            ) : null}
          </div>
          {["draft", "review"].includes(d.status) ? (
            <div className="mt-3 space-y-2">
              <Label>Reject reason</Label>
              <Textarea
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                rows={2}
              />
              <Button
                size="sm"
                variant="destructive"
                disabled={act.isPending || !rejectReason.trim()}
                onClick={() =>
                  act.mutate({
                    method: "POST",
                    path: `/api/block-management/documents/${documentId}/reject`,
                    body: { reason: rejectReason },
                  })
                }
              >
                Reject
              </Button>
            </div>
          ) : null}
        </BmPanel>
      </div>

      <BmPanel
        title="Upload a new version"
        description="The old version is kept. The document goes back to draft until it’s approved again."
      >
        <div className="grid gap-3 sm:grid-cols-2 items-end">
          <div className="space-y-2">
            <Label>New file</Label>
            {fileUrl ? (
              <div className="flex h-10 items-center gap-2 rounded-md border px-3 text-sm">
                <span className="truncate flex-1">{fileName || fileUrl}</span>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7"
                  onClick={() => {
                    setFileUrl("");
                    setFileName("");
                  }}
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
                Upload new version
              </ObjectUploader>
            )}
          </div>
          <div className="space-y-2">
            <Label>Change reason</Label>
            <Input
              value={changeReason}
              onChange={(e) => setChangeReason(e.target.value)}
              placeholder="Why this supersedes the prior version"
            />
          </div>
          <Button
            disabled={!fileUrl || act.isPending}
            onClick={() => {
              act.mutate({
                method: "POST",
                path: `/api/block-management/documents/${documentId}/versions`,
                body: { fileUrl, changeReason: changeReason || null },
              });
              setFileUrl("");
              setFileName("");
              setChangeReason("");
            }}
          >
            Supersede with new version
          </Button>
        </div>
      </BmPanel>

      <BmPanel title="Version history">
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b bg-muted/30 text-left text-muted-foreground">
                <th className="px-2.5 py-1.5">Ver</th>
                <th className="px-2.5 py-1.5">Checksum</th>
                <th className="px-2.5 py-1.5">Reason</th>
                <th className="px-2.5 py-1.5">Approved</th>
                <th className="px-2.5 py-1.5">Created</th>
              </tr>
            </thead>
            <tbody>
              {(data.versions || []).map((v: any) => (
                <tr key={v.id} className="border-b last:border-0">
                  <td className="px-2.5 py-1.5 font-medium">
                    v{v.versionNumber}
                    {v.id === d.currentVersionId ? " · current" : ""}
                  </td>
                  <td className="px-2.5 py-1.5 font-mono">{v.checksum?.slice(0, 12) || "—"}</td>
                  <td className="px-2.5 py-1.5">{v.changeReason || "—"}</td>
                  <td className="px-2.5 py-1.5">{formatWhen(v.approvedAt)}</td>
                  <td className="px-2.5 py-1.5">{formatWhen(v.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </BmPanel>
    </BmSection>
  );
}
