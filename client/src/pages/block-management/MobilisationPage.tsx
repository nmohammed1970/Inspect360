import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useRoute } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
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
import { useEffect, useMemo, useState } from "react";
import {
  Building2,
  CheckCircle2,
  ClipboardList,
  Download,
  Info,
  MessageSquareWarning,
  Wrench,
} from "lucide-react";
import { apiRequest, queryClient, ApiError } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { StatusBadge } from "@/components/StatusBadge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
  useBmUserLabelMap,
} from "./BmBlockSelect";
import { ContextualLink } from "@/navigation";
import { formGrid2 } from "@/lib/responsive";
import { cn } from "@/lib/utils";

function mobilisationItemTone(status: string): SemanticTone {
  const s = status.toLowerCase();
  if (s === "complete" || s === "completed") return "success";
  if (s === "not_applicable" || s === "waived") return "muted";
  if (s === "in_progress" || s === "pending" || s === "review_required") return "warning";
  return "critical";
}

function mobilisationItemLabel(status: string): string {
  const s = status.toLowerCase();
  if (s === "complete" || s === "completed") return "Complete";
  if (s === "review_required") return "Review required";
  if (s === "missing" || s === "open" || s === "incomplete" || s === "todo") return "Missing";
  return status.replace(/_/g, " ");
}

type PlanItem = {
  id: string;
  title: string;
  status: string;
  severity: string;
  required: boolean;
  workstreamKey: string;
  responsibleUserId?: string | null;
  dueAt?: string | null;
  dependencyItemId?: string | null;
  comments?: string | null;
  reviewReason?: string | null;
  complianceDocumentId?: string | null;
  inspectionId?: string | null;
  maintenanceRequestId?: string | null;
  hubCaseId?: string | null;
  buildingDocumentId?: string | null;
};

type Plan = {
  id: string;
  blockId: string;
  status: string;
  occupancyStage?: string | null;
  targetDate?: string | null;
  instructionDate?: string | null;
  contractScope?: string | null;
  managerUserId?: string | null;
  createdAt?: string | null;
  readinessPercent?: number;
  criticalBlockers?: number;
  itemCount?: number;
  requiredCount?: number;
  completeCount?: number;
  operationalActivatedAt?: string | null;
  exceptionJson?: {
    approverUserId?: string;
    basis?: string;
    mitigation?: string;
    ownerUserId?: string;
    expiry?: string;
  } | null;
  items?: PlanItem[];
};

type Template = {
  id: string;
  name: string;
  version: number;
};

function formatShortDate(value?: string | null) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function toDateInput(value?: string | null) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

function planStatusTone(status: string): SemanticTone {
  const s = status.toLowerCase();
  if (s === "approved" || s === "active" || s === "operational" || s.includes("exception")) {
    return "success";
  }
  if (s === "draft") return "muted";
  if (s.includes("review") || s.includes("pending")) return "warning";
  return "info";
}

function ItemEditor({
  item,
  items,
  userLabels,
  planId,
}: {
  item: PlanItem;
  items: PlanItem[];
  userLabels: Map<string, string>;
  planId: string;
}) {
  const { toast } = useToast();
  const [responsibleUserId, setResponsibleUserId] = useState(item.responsibleUserId || "");
  const [dueAt, setDueAt] = useState(toDateInput(item.dueAt));
  const [severity, setSeverity] = useState(item.severity || "normal");
  const [dependencyItemId, setDependencyItemId] = useState(item.dependencyItemId || "");
  const [comments, setComments] = useState(item.comments || "");
  const [complianceDocumentId, setComplianceDocumentId] = useState(item.complianceDocumentId || "");
  const [inspectionId, setInspectionId] = useState(item.inspectionId || "");
  const [buildingDocumentId, setBuildingDocumentId] = useState(item.buildingDocumentId || "");
  const [reviewReason, setReviewReason] = useState("");
  const [evidenceDue, setEvidenceDue] = useState("");

  useEffect(() => {
    setResponsibleUserId(item.responsibleUserId || "");
    setDueAt(toDateInput(item.dueAt));
    setSeverity(item.severity || "normal");
    setDependencyItemId(item.dependencyItemId || "");
    setComments(item.comments || "");
    setComplianceDocumentId(item.complianceDocumentId || "");
    setInspectionId(item.inspectionId || "");
    setBuildingDocumentId(item.buildingDocumentId || "");
  }, [item]);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["/api/block-management/mobilisation", planId] });

  const saveMutation = useMutation({
    mutationFn: async () =>
      apiRequest("PATCH", `/api/block-management/mobilisation/items/${item.id}`, {
        responsibleUserId: responsibleUserId || null,
        dueAt: dueAt || null,
        severity,
        dependencyItemId: dependencyItemId || null,
        comments: comments || null,
        complianceDocumentId: complianceDocumentId || null,
        inspectionId: inspectionId || null,
        buildingDocumentId: buildingDocumentId || null,
      }),
    onSuccess: () => {
      invalidate();
      toast({ title: "Item saved" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const completeMutation = useMutation({
    mutationFn: async () =>
      apiRequest("PATCH", `/api/block-management/mobilisation/items/${item.id}`, {
        status: "complete",
      }),
    onSuccess: () => invalidate(),
  });

  const evidenceMutation = useMutation({
    mutationFn: async () =>
      (
        await apiRequest(
          "POST",
          `/api/block-management/mobilisation/items/${item.id}/request-evidence`,
          { dueAt: evidenceDue || null, note: comments || null },
        )
      ).json(),
    onSuccess: (r) => {
      invalidate();
      toast({
        title: "Hub evidence request created",
        description: r?.case?.reference ? `Case ${r.case.reference}` : undefined,
      });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const reviewMutation = useMutation({
    mutationFn: async (decision: "accept" | "reject") =>
      apiRequest("POST", `/api/block-management/mobilisation/items/${item.id}/review`, {
        decision,
        reason: reviewReason,
      }),
    onSuccess: () => {
      invalidate();
      setReviewReason("");
      toast({ title: "Evidence reviewed" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const woMutation = useMutation({
    mutationFn: async () =>
      (
        await apiRequest(
          "POST",
          `/api/block-management/mobilisation/items/${item.id}/to-work-order`,
          {},
        )
      ).json(),
    onSuccess: (r) => {
      invalidate();
      toast({
        title: r?.created ? "Work order created" : "Work order already linked",
        description: r?.request?.id ? `Maintenance ${r.request.id.slice(0, 8)}…` : undefined,
      });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  return (
    <Card className="rounded-lg border-border/80 shadow-sm">
      <CardContent className="space-y-4 py-3.5 px-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="font-medium text-sm">{item.title}</div>
            <div className="mt-0.5 text-xs text-muted-foreground">
              {item.workstreamKey} · {item.severity}
              {item.required ? " · required" : ""}
              {item.responsibleUserId
                ? ` · ${userLabels.get(item.responsibleUserId) || "Assigned"}`
                : ""}
              {item.dueAt ? ` · due ${formatShortDate(item.dueAt)}` : ""}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <StatusBadge tone={mobilisationItemTone(item.status)} appearance="soft">
              {mobilisationItemLabel(item.status)}
            </StatusBadge>
            {item.status !== "complete" && item.status !== "completed" && (
              <Button size="sm" onClick={() => completeMutation.mutate()}>
                <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
                Mark complete
              </Button>
            )}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <BmUserSelect
            label="Responsible"
            value={responsibleUserId}
            onValueChange={setResponsibleUserId}
            optional
          />
          <div className="space-y-2">
            <Label>Due</Label>
            <Input type="date" value={dueAt} onChange={(e) => setDueAt(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Severity</Label>
            <Select value={severity} onValueChange={setSeverity}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="critical">Critical</SelectItem>
                <SelectItem value="high">High</SelectItem>
                <SelectItem value="normal">Normal</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Depends on</Label>
            <Select
              value={dependencyItemId || "__none"}
              onValueChange={(v) => setDependencyItemId(v === "__none" ? "" : v)}
            >
              <SelectTrigger>
                <SelectValue placeholder="None" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none">None</SelectItem>
                {items
                  .filter((i) => i.id !== item.id)
                  .map((i) => (
                    <SelectItem key={i.id} value={i.id}>
                      {i.title}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Compliance doc ID</Label>
            <Input
              value={complianceDocumentId}
              onChange={(e) => setComplianceDocumentId(e.target.value)}
              placeholder="Link ID"
            />
          </div>
          <div className="space-y-2">
            <Label>Inspection ID</Label>
            <Input
              value={inspectionId}
              onChange={(e) => setInspectionId(e.target.value)}
              placeholder="Link ID"
            />
          </div>
          <div className="space-y-2">
            <Label>Building document ID</Label>
            <Input
              value={buildingDocumentId}
              onChange={(e) => setBuildingDocumentId(e.target.value)}
              placeholder="Link ID"
            />
          </div>
          <div className="space-y-2 sm:col-span-2 lg:col-span-3">
            <Label>Comments</Label>
            <Textarea
              value={comments}
              onChange={(e) => setComments(e.target.value)}
              rows={2}
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
          {item.hubCaseId ? (
            <ContextualLink
              href={`/communications/cases/${item.hubCaseId}`}
              fromLabel="Mobilisation"
              trail={[
                { href: "/block-management", label: "Block Management" },
                { href: "/block-management/mobilisation", label: "Mobilisation" },
                { href: `/block-management/mobilisation/${planId}`, label: "Plan" },
              ]}
            >
              <span className="text-primary underline-offset-2 hover:underline">
                Hub case linked
              </span>
            </ContextualLink>
          ) : null}
          {item.maintenanceRequestId ? (
            <ContextualLink
              href={`/maintenance?requestId=${encodeURIComponent(item.maintenanceRequestId)}`}
              fromLabel="Mobilisation"
              trail={[
                { href: "/block-management", label: "Block Management" },
                { href: `/block-management/mobilisation/${planId}`, label: "Plan" },
              ]}
            >
              <span className="text-primary underline-offset-2 hover:underline">
                Maintenance linked
              </span>
            </ContextualLink>
          ) : null}
          {item.reviewReason ? <span>Review: {item.reviewReason}</span> : null}
        </div>

        <div className="flex flex-col gap-3 border-t border-border/70 pt-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-2">
              <Label>Evidence due</Label>
              <Input
                type="date"
                value={evidenceDue}
                onChange={(e) => setEvidenceDue(e.target.value)}
              />
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => evidenceMutation.mutate()}
              disabled={evidenceMutation.isPending}
            >
              <MessageSquareWarning className="h-3.5 w-3.5 mr-1.5" />
              Request Hub evidence
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => woMutation.mutate()}
              disabled={woMutation.isPending}
            >
              <Wrench className="h-3.5 w-3.5 mr-1.5" />
              Defect → work order
            </Button>
            <Button
              size="sm"
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending}
            >
              Save item
            </Button>
          </div>
          <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto] items-end">
            <div className="space-y-2">
              <Label>Accept / reject reason</Label>
              <Input
                value={reviewReason}
                onChange={(e) => setReviewReason(e.target.value)}
                placeholder="Required for accept or reject"
              />
            </div>
            <Button
              size="sm"
              variant="secondary"
              disabled={!reviewReason.trim() || reviewMutation.isPending}
              onClick={() => reviewMutation.mutate("accept")}
            >
              Accept evidence
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={!reviewReason.trim() || reviewMutation.isPending}
              onClick={() => reviewMutation.mutate("reject")}
            >
              Reject
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function MobilisationDetail({ planId }: { planId: string }) {
  const { toast } = useToast();
  const { data: blocks = [] } = useBmBlocks();
  const blockLabels = useBmBlockLabelMap(blocks);
  const { data: users = [] } = useBmStaffUsers();
  const userLabels = useBmUserLabelMap(users);

  const [showException, setShowException] = useState(false);
  const [exceptionBasis, setExceptionBasis] = useState("");
  const [exceptionMitigation, setExceptionMitigation] = useState("");
  const [exceptionOwnerUserId, setExceptionOwnerUserId] = useState("");
  const [exceptionExpiry, setExceptionExpiry] = useState("");
  const [exceptionApproverUserId, setExceptionApproverUserId] = useState("");

  const { data: plan, isLoading } = useQuery<Plan>({
    queryKey: ["/api/block-management/mobilisation", planId],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/mobilisation/${planId}`)).json(),
  });

  const items = plan?.items || [];
  const byWorkstream = useMemo(() => {
    const map = new Map<string, PlanItem[]>();
    for (const item of items) {
      const list = map.get(item.workstreamKey) || [];
      list.push(item);
      map.set(item.workstreamKey, list);
    }
    return [...map.entries()];
  }, [items]);

  const approveMutation = useMutation({
    mutationFn: async (exception: Record<string, string> | null) =>
      (
        await apiRequest("POST", `/api/block-management/mobilisation/${planId}/approve`, {
          exception,
        })
      ).json(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/block-management/mobilisation", planId] });
      toast({ title: "Plan approved — operational start + PPM activated" });
      setShowException(false);
    },
    onError: (e: Error) => {
      const code = e instanceof ApiError ? e.code : undefined;
      const pending =
        code === "CRITICAL_ITEMS_PENDING" ||
        /critical item/i.test(e.message) ||
        /critical gaps/i.test(e.message);
      if (pending) {
        toast({
          title: "Finish critical items first",
          description:
            e.message ||
            "Mark remaining critical checklist items complete, or record an exception.",
        });
        setShowException(true);
        return;
      }
      toast({ title: "Could not approve", description: e.message, variant: "destructive" });
    },
  });

  const downloadExport = async (format: "json" | "csv") => {
    try {
      const res = await apiRequest(
        "GET",
        `/api/block-management/mobilisation/${planId}/export?format=${format}`,
      );
      const text = await res.text();
      const blob = new Blob([text], {
        type: format === "csv" ? "text/csv" : "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `mobilisation-${planId}.${format}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      toast({ title: "Export failed", description: e?.message, variant: "destructive" });
    }
  };

  const criticalOpen = (plan?.criticalBlockers ?? 0) > 0;
  const alreadyLive = !!plan?.operationalActivatedAt;

  return (
    <BmSection
      icon={ClipboardList}
      title="Mobilisation plan"
      description="Checklist links evidence in Compliance, Inspections, Maintenance, and Hub — payloads are not copied."
      testId="page-bm-mobilisation-detail"
      actions={
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => downloadExport("json")}>
            <Download className="h-3.5 w-3.5 mr-1.5" />
            Export JSON
          </Button>
          <Button variant="outline" onClick={() => downloadExport("csv")}>
            <Download className="h-3.5 w-3.5 mr-1.5" />
            Export CSV
          </Button>
          <Button
            variant="secondary"
            onClick={() => setShowException((v) => !v)}
            disabled={alreadyLive || isLoading}
          >
            Exception approval
          </Button>
          <Button
            onClick={() => approveMutation.mutate(null)}
            disabled={approveMutation.isPending || isLoading || !plan || alreadyLive || criticalOpen}
            title={
              criticalOpen
                ? "Complete critical items or use exception approval"
                : alreadyLive
                  ? "Already activated"
                  : undefined
            }
          >
            Approve readiness
          </Button>
        </div>
      }
    >
      {isLoading || !plan ? (
        <Card className="rounded-lg border-border/80 shadow-sm">
          <CardContent className="py-10 text-sm text-muted-foreground text-center">
            Loading plan…
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 md:gap-3 text-sm">
            <Badge className="capitalize">{plan.status.replace(/_/g, " ")}</Badge>
            <span className="rounded-md border border-border/80 bg-card px-2.5 py-1 text-xs md:text-sm">
              Readiness {plan.readinessPercent ?? 0}%
            </span>
            <span
              className={cn(
                "rounded-md border px-2.5 py-1 text-xs md:text-sm",
                criticalOpen
                  ? "border-amber-300/80 bg-amber-50 text-amber-900"
                  : "border-border/80 bg-card text-muted-foreground",
              )}
            >
              Critical gaps {plan.criticalBlockers ?? 0}
            </span>
            {plan.targetDate ? (
              <BmMetaChip>Target {formatShortDate(plan.targetDate)}</BmMetaChip>
            ) : null}
            {plan.managerUserId ? (
              <BmMetaChip>
                Manager {userLabels.get(plan.managerUserId) || plan.managerUserId}
              </BmMetaChip>
            ) : null}
            <Link
              href={`/blocks/${plan.blockId}`}
              className="text-primary hover:underline underline-offset-2"
            >
              {blockLabels.get(plan.blockId) || "Open block"}
            </Link>
          </div>

          {criticalOpen ? (
            <Alert className="border-amber-300/70 bg-amber-50 text-amber-950">
              <Info className="h-4 w-4 text-amber-700" />
              <AlertTitle className="text-amber-950">Almost ready</AlertTitle>
              <AlertDescription className="text-amber-900/90">
                {plan.criticalBlockers} critical item
                {plan.criticalBlockers === 1 ? "" : "s"} still missing. Complete them or record a
                mitigated exception with expiry.
              </AlertDescription>
            </Alert>
          ) : null}

          {plan.exceptionJson ? (
            <Alert>
              <AlertTitle>Approved with exception</AlertTitle>
              <AlertDescription className="space-y-1">
                <div>Basis: {plan.exceptionJson.basis}</div>
                <div>Mitigation: {plan.exceptionJson.mitigation}</div>
                <div>
                  Owner:{" "}
                  {userLabels.get(plan.exceptionJson.ownerUserId || "") ||
                    plan.exceptionJson.ownerUserId}
                </div>
                <div>Expiry: {plan.exceptionJson.expiry}</div>
              </AlertDescription>
            </Alert>
          ) : null}

          {showException && !alreadyLive ? (
            <BmPanel
              title="Exception approval"
              description="Named approver, basis, mitigation, owner and expiry are required when critical gaps remain."
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <BmUserSelect
                  label="Approver"
                  value={exceptionApproverUserId}
                  onValueChange={setExceptionApproverUserId}
                />
                <BmUserSelect
                  label="Mitigation owner"
                  value={exceptionOwnerUserId}
                  onValueChange={setExceptionOwnerUserId}
                />
                <div className="space-y-2 sm:col-span-2">
                  <Label>Basis</Label>
                  <Textarea
                    value={exceptionBasis}
                    onChange={(e) => setExceptionBasis(e.target.value)}
                    rows={2}
                  />
                </div>
                <div className="space-y-2 sm:col-span-2">
                  <Label>Risk mitigation</Label>
                  <Textarea
                    value={exceptionMitigation}
                    onChange={(e) => setExceptionMitigation(e.target.value)}
                    rows={2}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Expiry</Label>
                  <Input
                    type="date"
                    value={exceptionExpiry}
                    onChange={(e) => setExceptionExpiry(e.target.value)}
                  />
                </div>
                <div className="flex items-end">
                  <Button
                    className="w-full"
                    disabled={
                      approveMutation.isPending ||
                      !exceptionBasis.trim() ||
                      !exceptionMitigation.trim() ||
                      !exceptionOwnerUserId ||
                      !exceptionExpiry
                    }
                    onClick={() =>
                      approveMutation.mutate({
                        basis: exceptionBasis.trim(),
                        mitigation: exceptionMitigation.trim(),
                        ownerUserId: exceptionOwnerUserId,
                        expiry: exceptionExpiry,
                        ...(exceptionApproverUserId
                          ? { approverUserId: exceptionApproverUserId }
                          : {}),
                      })
                    }
                  >
                    Approve with exception
                  </Button>
                </div>
              </div>
            </BmPanel>
          ) : null}

          <div className="space-y-6">
            {byWorkstream.map(([ws, wsItems]) => (
              <div key={ws} className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {ws.replace(/_/g, " ")}
                </h3>
                {wsItems.map((item) => (
                  <ItemEditor
                    key={item.id}
                    item={item}
                    items={items}
                    userLabels={userLabels}
                    planId={planId}
                  />
                ))}
              </div>
            ))}
          </div>
        </>
      )}
    </BmSection>
  );
}

export default function MobilisationPage() {
  const { toast } = useToast();
  const [, params] = useRoute("/block-management/mobilisation/:planId");
  const planId = params?.planId;
  const [blockId, setBlockId] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [managerUserId, setManagerUserId] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [instructionDate, setInstructionDate] = useState("");
  const [occupancyStage, setOccupancyStage] = useState("");
  const [contractScope, setContractScope] = useState("");
  const { data: blocks = [] } = useBmBlocks();
  const blockLabels = useBmBlockLabelMap(blocks);

  const { data: templates = [] } = useQuery<Template[]>({
    queryKey: ["/api/block-management/mobilisation/templates"],
    queryFn: async () =>
      (await apiRequest("GET", "/api/block-management/mobilisation/templates")).json(),
    enabled: !planId,
  });

  useEffect(() => {
    if (!templateId && templates[0]?.id) setTemplateId(templates[0].id);
  }, [templates, templateId]);

  const { data: plans = [] } = useQuery<Plan[]>({
    queryKey: ["/api/block-management/mobilisation"],
    queryFn: async () => (await apiRequest("GET", "/api/block-management/mobilisation")).json(),
    enabled: !planId,
  });

  const createMutation = useMutation({
    mutationFn: async () =>
      (
        await apiRequest("POST", "/api/block-management/mobilisation", {
          blockId,
          templateId,
          managerUserId,
          targetDate,
          instructionDate: instructionDate || null,
          occupancyStage: occupancyStage || null,
          contractScope: contractScope || null,
        })
      ).json(),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["/api/block-management/mobilisation"] });
      toast({ title: "Mobilisation plan created" });
      window.location.href = `/block-management/mobilisation/${created.id}`;
    },
    onError: (e: Error) =>
      toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  if (planId) return <MobilisationDetail planId={planId} />;

  const canCreate = !!blockId && !!templateId && !!managerUserId && !!targetDate;

  return (
    <BmSection
      icon={ClipboardList}
      title="Mobilisation"
      description="Template-driven handover. Critical items block normal approval unless an exception is recorded."
      testId="page-bm-mobilisation"
    >
      <BmPanel
        title="Create plan"
        description="Block, template, manager and target date are required. Checklist clones the template version, not prior evidence."
      >
        <div className="space-y-4">
          <div className={cn(formGrid2, "items-end")}>
            <BmBlockSelect value={blockId} onValueChange={setBlockId} />
            <div className="space-y-2">
              <Label>Template *</Label>
              <Select value={templateId} onValueChange={setTemplateId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select template" />
                </SelectTrigger>
                <SelectContent>
                  {templates.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name} (v{t.version})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <BmUserSelect
              label="Manager *"
              value={managerUserId}
              onValueChange={setManagerUserId}
            />
            <div className="space-y-2">
              <Label>Target date *</Label>
              <Input
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Instruction date</Label>
              <Input
                type="date"
                value={instructionDate}
                onChange={(e) => setInstructionDate(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Occupancy stage</Label>
              <Select
                value={occupancyStage || "__none"}
                onValueChange={(v) => setOccupancyStage(v === "__none" ? "" : v)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Optional" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none">Not set</SelectItem>
                  <SelectItem value="vacant">Vacant</SelectItem>
                  <SelectItem value="partial">Partial occupation</SelectItem>
                  <SelectItem value="full">Fully occupied</SelectItem>
                  <SelectItem value="phased">Phased handover</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label>Contract scope</Label>
              <Textarea
                value={contractScope}
                onChange={(e) => setContractScope(e.target.value)}
                rows={2}
                placeholder="Optional scope notes"
              />
            </div>
          </div>
          <div className="flex justify-stretch sm:justify-end">
            <Button
              className="w-full sm:w-auto"
              disabled={!canCreate || createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              Create from template
            </Button>
          </div>
        </div>
      </BmPanel>

      {plans.length === 0 ? (
        <BmEmptyState
          icon={ClipboardList}
          title="No mobilisation plans yet"
          description="Complete the form above to start a handover checklist."
        />
      ) : (
        <BmListSection title="Plans" count={plans.length}>
          {plans.map((p) => {
            const target = formatShortDate(p.targetDate);
            const created = formatShortDate(p.createdAt);
            return (
              <BmListCard
                key={p.id}
                href={`/block-management/mobilisation/${p.id}`}
                icon={Building2}
                title={blockLabels.get(p.blockId) || "Block"}
                subtitle={
                  p.occupancyStage
                    ? `Occupancy: ${p.occupancyStage.replace(/_/g, " ")}`
                    : "Handover checklist for this block"
                }
                meta={
                  <>
                    <BmMetaChip>Readiness {p.readinessPercent ?? 0}%</BmMetaChip>
                    <BmMetaChip>
                      {p.completeCount ?? 0}/{p.requiredCount ?? p.itemCount ?? 0} required done
                    </BmMetaChip>
                    {(p.criticalBlockers ?? 0) > 0 ? (
                      <BmMetaChip className="border-amber-300/80 bg-amber-50 text-amber-900">
                        {p.criticalBlockers} critical gap
                        {p.criticalBlockers === 1 ? "" : "s"}
                      </BmMetaChip>
                    ) : (
                      <BmMetaChip>No critical gaps</BmMetaChip>
                    )}
                    {target ? <BmMetaChip>Target {target}</BmMetaChip> : null}
                    {created ? <BmMetaChip>Created {created}</BmMetaChip> : null}
                  </>
                }
                badges={
                  <StatusBadge tone={planStatusTone(p.status)} appearance="soft">
                    {p.status.replace(/_/g, " ")}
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
