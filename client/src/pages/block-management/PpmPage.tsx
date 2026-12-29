import { SHORT_DATE } from "@/lib/dates";
import { useEffect, useMemo, useState } from "react";
import { scrollToIvyRecord } from "@/lib/ivyRecordFocus";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Repeat,
  ShieldAlert,
  UserRound,
  Wrench,
} from "lucide-react";
import { ApiError, apiRequest } from "@/lib/queryClient";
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
  useBmContactLabelMap,
  useBmContacts,
  useBmStaffUsers,
  useBmUserLabelMap,
} from "./BmBlockSelect";
import { ContextualLink } from "@/navigation";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import { PlanMaterials } from "./inventory/StockEmbeds";
import { useSearch } from "wouter";

const RECURRENCE_OPTIONS = [
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
  { value: "quarterly", label: "Quarterly" },
  { value: "yearly", label: "Yearly" },
] as const;

function formatDateTime(value?: string | null) {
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

function vettingTone(status?: string): SemanticTone {
  const s = (status || "").toLowerCase();
  if (s === "approved") return "success";
  if (s === "rejected" || s === "expired") return "critical";
  if (s === "pending") return "warning";
  return "muted";
}

export default function PpmPage() {
  const { organization } = useCompanyModules();
  const [materialsFor, setMaterialsFor] = useState<{ id: string; title: string } | null>(null);
  const { toast } = useToast();
  const search = useSearch();
  const urlBlockId = new URLSearchParams(search).get("blockId") || "";
  const urlPlanId = new URLSearchParams(search).get("planId") || "";

  const [blockId, setBlockId] = useState(urlBlockId);
  const [title, setTitle] = useState("");
  const [taskTemplate, setTaskTemplate] = useState("");
  const [recurrence, setRecurrence] = useState<string>("monthly");
  const [startAt, setStartAt] = useState("");
  const [ownerUserId, setOwnerUserId] = useState("");
  const [leadTimeDays, setLeadTimeDays] = useState("7");
  const [dueToleranceDays, setDueToleranceDays] = useState("3");
  const [assetId, setAssetId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [contractorContactId, setContractorContactId] = useState("");
  const [requiredCompetencies, setRequiredCompetencies] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const [evidenceItems, setEvidenceItems] = useState("");
  const [performanceContactId, setPerformanceContactId] = useState("");

  const { data: blocks = [] } = useBmBlocks();
  const blockLabels = useBmBlockLabelMap(blocks);
  const { data: users = [] } = useBmStaffUsers();
  const userLabels = useBmUserLabelMap(users);
  const { data: contacts = [] } = useBmContacts();
  const contactLabels = useBmContactLabelMap(contacts);

  const { data: locations = [] } = useQuery<Array<{ id: string; name: string }>>({
    queryKey: ["/api/block-management/blocks", blockId, "locations", "ppm"],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/blocks/${blockId}/locations`)).json(),
    enabled: !!blockId,
  });

  const { data: assets = [] } = useQuery<Array<{ id: string; name: string; locationId?: string | null }>>({
    queryKey: ["/api/asset-inventory", "ppm", blockId],
    queryFn: async () => {
      const q = blockId ? `?blockId=${encodeURIComponent(blockId)}` : "";
      const res = await fetch(`/api/asset-inventory${q}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load assets");
      return res.json();
    },
    enabled: !!blockId,
  });

  const requiredList = useMemo(
    () =>
      requiredCompetencies
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    [requiredCompetencies],
  );

  const { data: qualification } = useQuery<{
    qualified: boolean;
    reasons: string[];
    vettingStatus: string;
    insuranceExpired: boolean;
    competencies: string[];
  } | null>({
    queryKey: [
      "/api/block-management/contractors",
      contractorContactId,
      "qualification",
      requiredList.join(","),
    ],
    queryFn: async () => {
      if (!contractorContactId) return null;
      const q = requiredList.length
        ? `?required=${encodeURIComponent(requiredList.join(","))}`
        : "";
      return (
        await apiRequest(
          "GET",
          `/api/block-management/contractors/${contractorContactId}/qualification${q}`,
        )
      ).json();
    },
    enabled: !!contractorContactId,
  });

  const { data: preview } = useQuery<{ occurrences: Array<{ scheduledWindowStart: string; index: number }> }>({
    queryKey: ["/api/block-management/ppm/preview", startAt, recurrence],
    queryFn: async () =>
      (
        await apiRequest("POST", "/api/block-management/ppm/preview", {
          startAt: new Date(startAt).toISOString(),
          recurrence,
          count: 6,
        })
      ).json(),
    enabled: !!startAt && !!recurrence,
  });

  const performanceId = performanceContactId || contractorContactId;
  const { data: performance } = useQuery<any>({
    queryKey: ["/api/block-management/contractors", performanceId, "performance"],
    queryFn: async () =>
      (
        await apiRequest(
          "GET",
          `/api/block-management/contractors/${performanceId}/performance`,
        )
      ).json(),
    enabled: !!performanceId,
  });

  const { data: plans = [], refetch } = useQuery<any[]>({
    queryKey: ["/api/block-management/ppm", blockId],
    queryFn: async () => {
      const q = blockId ? `?blockId=${encodeURIComponent(blockId)}` : "";
      return (await apiRequest("GET", `/api/block-management/ppm${q}`)).json();
    },
  });

  useEffect(() => {
    if (urlBlockId) setBlockId(urlBlockId);
  }, [urlBlockId]);

  useEffect(() => {
    if (!urlPlanId) return;
    const timer = window.setTimeout(() => scrollToIvyRecord(`ppm-plan-${urlPlanId}`), 80);
    return () => window.clearTimeout(timer);
  }, [urlPlanId, plans.length]);

  const softBlocked = Boolean(contractorContactId && qualification && !qualification.qualified);
  const canCreate =
    !!blockId &&
    !!title &&
    !!taskTemplate &&
    !!startAt &&
    !!ownerUserId &&
    !!(assetId || locationId) &&
    (!softBlocked || !!overrideReason.trim());

  const createMutation = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/ppm", {
        blockId,
        title,
        taskTemplate,
        startAt: new Date(startAt).toISOString(),
        recurrence,
        ownerUserId,
        leadTimeDays: Number(leadTimeDays) || 7,
        dueToleranceDays: Number(dueToleranceDays) || 3,
        assetId: assetId || null,
        locationId: locationId || null,
        contractorContactId: contractorContactId || null,
        requiredCompetencies: requiredList,
        contractorOverrideReason: softBlocked ? overrideReason.trim() : null,
        evidenceChecklistJson: evidenceItems
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
      }),
    onSuccess: () => {
      refetch();
      setTitle("");
      setTaskTemplate("");
      setOverrideReason("");
      setEvidenceItems("");
      toast({ title: "PPM plan created" });
    },
    onError: (e: Error) => {
      const message =
        e instanceof ApiError && e.code === "CONTRACTOR_UNQUALIFIED"
          ? e.message
          : e.message || "Failed to create plan";
      toast({ title: "Error", description: message, variant: "destructive" });
    },
  });

  const runMutation = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/block-management/ppm/run", {})).json(),
    onSuccess: (r) => {
      const emitted = r.emitted?.length || 0;
      const skipped = r.skippedExisting || 0;
      toast({
        title: `Emitted ${emitted} job(s)`,
        description:
          r.message ||
          (skipped
            ? `Skipped ${skipped} job(s) already created.`
            : "Occurrence uniqueness enforced — safe to retry."),
      });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  return (
    <BmSection
      icon={Wrench}
      title="PPM plans"
      description="Jobs that repeat on a schedule. Each one is created in Maintenance when it’s due."
      testId="page-bm-ppm"
      actions={
        <div className="flex flex-wrap gap-2">
          <ContextualLink
            href="/block-management/maintenance"
            fromLabel="PPM plans"
            trail={[
              { href: "/block-management", label: "Block Management" },
              { href: "/block-management/ppm", label: "PPM plans" },
            ]}
          >
            <Button variant="outline">Jobs board</Button>
          </ContextualLink>
          <Button variant="outline" onClick={() => runMutation.mutate()} disabled={runMutation.isPending}>
            Create due jobs
          </Button>
        </div>
      }
    >
      <BmPanel
        title="New plan"
        description="Asset or location, task, schedule, start date and owner are required. To use a contractor who isn’t qualified, you must record a reason."
      >
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <BmBlockSelect
              value={blockId}
              onValueChange={(v) => {
                setBlockId(v);
                setAssetId("");
                setLocationId("");
              }}
            />
            <div className="space-y-2">
              <Label>Asset *</Label>
              <Select
                value={assetId || "__none"}
                onValueChange={(v) => setAssetId(v === "__none" ? "" : v)}
                disabled={!blockId}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select asset" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none">None</SelectItem>
                  {assets.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Location *</Label>
              <Select
                value={locationId || "__none"}
                onValueChange={(v) => setLocationId(v === "__none" ? "" : v)}
                disabled={!blockId}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select location" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none">None</SelectItem>
                  {locations.map((l) => (
                    <SelectItem key={l.id} value={l.id}>
                      {l.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">Provide asset and/or location.</p>
            </div>
            <div className="space-y-2 sm:col-span-2 lg:col-span-3">
              <Label>Title</Label>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Boiler service" />
            </div>
            <div className="space-y-2 sm:col-span-2 lg:col-span-3">
              <Label>Task / template *</Label>
              <Textarea
                value={taskTemplate}
                onChange={(e) => setTaskTemplate(e.target.value)}
                rows={3}
                placeholder="Service steps, parts, safety checks…"
              />
            </div>
            <div className="space-y-2">
              <Label>Recurrence *</Label>
              <Select value={recurrence} onValueChange={setRecurrence}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RECURRENCE_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Start *</Label>
              <Input
                type="datetime-local"
                value={startAt}
                onChange={(e) => setStartAt(e.target.value)}
              />
            </div>
            <BmUserSelect value={ownerUserId} onValueChange={setOwnerUserId} label="Owner *" />
            <div className="space-y-2">
              <Label>Lead time (days)</Label>
              <Input
                type="number"
                min={0}
                value={leadTimeDays}
                onChange={(e) => setLeadTimeDays(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Due tolerance (days)</Label>
              <Input
                type="number"
                min={0}
                value={dueToleranceDays}
                onChange={(e) => setDueToleranceDays(e.target.value)}
              />
            </div>
            <BmContactSelect
              value={contractorContactId}
              onValueChange={(v) => {
                setContractorContactId(v);
                setOverrideReason("");
                if (v) setPerformanceContactId(v);
              }}
              label="Contractor"
              optional
            />
            <div className="space-y-2">
              <Label>Required competencies</Label>
              <Input
                value={requiredCompetencies}
                onChange={(e) => setRequiredCompetencies(e.target.value)}
                placeholder="Gas Safe, Working at height"
              />
              <p className="text-[11px] text-muted-foreground">Comma-separated codes checked against the contractor.</p>
            </div>
            <div className="space-y-2 sm:col-span-2 lg:col-span-3">
              <Label>Evidence checklist</Label>
              <Textarea
                value={evidenceItems}
                onChange={(e) => setEvidenceItems(e.target.value)}
                rows={2}
                placeholder={"Photo of plant label\nSigned worksheet\nCertificate upload"}
              />
              <p className="text-[11px] text-muted-foreground">One item per line.</p>
            </div>
          </div>

          {softBlocked ? (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 space-y-2">
              <div className="flex items-start gap-2 text-sm">
                <ShieldAlert className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
                <div>
                  <div className="font-medium">Contractor soft-blocked</div>
                  <ul className="mt-1 list-disc pl-4 text-muted-foreground">
                    {(qualification?.reasons || []).map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                </div>
              </div>
              <div className="space-y-2">
                <Label>Override reason *</Label>
                <Textarea
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  rows={2}
                  placeholder="Urgent coverage; documented exception…"
                />
              </div>
            </div>
          ) : null}

          {preview?.occurrences?.length ? (
            <div className="rounded-lg border border-border/80 p-3">
              <div className="text-xs font-semibold text-muted-foreground mb-2">
                Occurrence preview
              </div>
              <div className="flex flex-wrap gap-2">
                {preview.occurrences.map((o) => (
                  <BmMetaChip key={o.index}>
                    <CalendarClock className="mr-1 h-3 w-3" />
                    #{o.index} {formatDateTime(o.scheduledWindowStart)}
                  </BmMetaChip>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">
                One job is created for each date, never twice.
              </p>
            </div>
          ) : null}

          <div className="flex justify-end">
            <Button disabled={!canCreate || createMutation.isPending} onClick={() => createMutation.mutate()}>
              Create plan
            </Button>
          </div>
        </div>
      </BmPanel>

      {performanceId ? (
        <BmPanel
          title="Contractor performance"
          description="Vetting, insurance, jobs done on time and customer ratings."
        >
          <div className="flex flex-wrap items-end gap-2 mb-3">
            <BmContactSelect
              className="w-[280px]"
              label="Performance contact"
              value={performanceId}
              onValueChange={setPerformanceContactId}
            />
            {performance ? (
              <StatusBadge tone={vettingTone(performance.contact?.vettingStatus)}>
                {performance.contact?.vettingStatus || "unverified"}
              </StatusBadge>
            ) : null}
          </div>
          {performance ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <PerfStat
                label="Insurance expiry"
                value={
                  performance.contact?.insuranceExpiryDate
                    ? new Date(performance.contact.insuranceExpiryDate).toLocaleDateString("en-GB", SHORT_DATE)
                    : "Missing"
                }
                warn={
                  !performance.contact?.insuranceExpiryDate ||
                  performance.qualification?.insuranceExpired
                }
              />
              <PerfStat
                label="On-time rate"
                value={
                  performance.onTimeRate != null ? `${performance.onTimeRate}%` : "No completions"
                }
              />
              <PerfStat
                label="Quality (avg)"
                value={
                  performance.avgQualityRating != null
                    ? `${performance.avgQualityRating} / 5`
                    : "No ratings"
                }
              />
              <PerfStat
                label="Assigned jobs"
                value={String(performance.assignedJobs ?? 0)}
              />
              <div className="sm:col-span-2 lg:col-span-4">
                <div className="text-xs text-muted-foreground mb-1">Competencies</div>
                <div className="flex flex-wrap gap-1.5">
                  {(performance.contact?.competencies || []).length === 0 ? (
                    <span className="text-sm text-muted-foreground">None recorded</span>
                  ) : (
                    (performance.contact.competencies as string[]).map((c: string) => (
                      <Badge key={c} variant="secondary">
                        {c}
                      </Badge>
                    ))
                  )}
                </div>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Select a contractor to load performance.</p>
          )}
        </BmPanel>
      ) : null}

      {plans.length === 0 ? (
        <BmEmptyState
          icon={Wrench}
          title="No PPM plans"
          description="Create a plan for a block. Then press “Create due jobs” to add them to Maintenance."
        />
      ) : (
        <BmListSection title="Active plans" count={plans.length}>
          {plans.map((p) => {
            const startLabel = formatDateTime(p.startAt);
            return (
              <div id={`ppm-plan-${p.id}`}>
              <BmListCard
                key={p.id}
                className={urlPlanId === p.id ? "ring-2 ring-amber-300" : undefined}
                icon={Wrench}
                title={p.title}
                subtitle={blockLabels.get(p.blockId) || "Block"}
                meta={
                  <>
                    <BmMetaChip>
                      <Repeat className="mr-1 h-3 w-3" />
                      <span className="capitalize">{p.recurrence || "monthly"}</span>
                    </BmMetaChip>
                    {startLabel ? (
                      <BmMetaChip>
                        <CalendarClock className="mr-1 h-3 w-3" />
                        Starts {startLabel}
                      </BmMetaChip>
                    ) : null}
                    <BmMetaChip>
                      <UserRound className="mr-1 h-3 w-3" />
                      {p.ownerUserId
                        ? userLabels.get(p.ownerUserId) || "Owner assigned"
                        : "No owner"}
                    </BmMetaChip>
                    {p.contractorContactId ? (
                      <BmMetaChip>
                        {contactLabels.get(p.contractorContactId) || "Contractor"}
                      </BmMetaChip>
                    ) : null}
                    {p.leadTimeDays != null ? (
                      <BmMetaChip>Lead {p.leadTimeDays}d</BmMetaChip>
                    ) : null}
                    {p.dueToleranceDays != null ? (
                      <BmMetaChip>Tolerance {p.dueToleranceDays}d</BmMetaChip>
                    ) : null}
                    {p.contractorOverrideReason ? (
                      <BmMetaChip>
                        <AlertTriangle className="mr-1 h-3 w-3" />
                        Override recorded
                      </BmMetaChip>
                    ) : null}
                    {(p.evidenceChecklistJson || []).length > 0 ? (
                      <BmMetaChip>
                        <CheckCircle2 className="mr-1 h-3 w-3" />
                        {(p.evidenceChecklistJson as string[]).length} evidence item(s)
                      </BmMetaChip>
                    ) : null}
                  </>
                }
                badges={
                  <Badge variant={p.isActive === false ? "secondary" : "default"} className="capitalize">
                    {p.isActive === false ? "Paused" : "Active"}
                  </Badge>
                }
                actions={
                  <div className="flex flex-wrap gap-2">
                    {p.contractorContactId ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setPerformanceContactId(p.contractorContactId)}
                      >
                        Performance
                      </Button>
                    ) : null}
                    {organization?.bmInventoryEnabled ? (
                      <Button size="sm" variant="outline" onClick={() => setMaterialsFor(p)} data-testid={`button-plan-materials-${p.id}`}>
                        Materials
                      </Button>
                    ) : null}
                    <ContextualLink
                      href={`/block-management/maintenance?blockId=${encodeURIComponent(p.blockId)}&source=routine`}
                      fromLabel="PPM plans"
                      trail={[
                        { href: "/block-management", label: "Block Management" },
                        { href: "/block-management/ppm", label: "PPM plans" },
                      ]}
                    >
                      <Button size="sm" variant="outline">
                        Board
                      </Button>
                    </ContextualLink>
                    <ContextualLink
                      href={`/maintenance?blockId=${encodeURIComponent(p.blockId)}`}
                      fromLabel="PPM plans"
                      trail={[
                        { href: "/block-management", label: "Block Management" },
                        { href: "/block-management/ppm", label: "PPM plans" },
                      ]}
                    >
                      <Button size="sm">
                        <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
                        Open jobs
                      </Button>
                    </ContextualLink>
                  </div>
                }
              />
              </div>
            );
          })}
        </BmListSection>
      )}
      {materialsFor ? <PlanMaterials key={materialsFor.id} planId={materialsFor.id} title={materialsFor.title} onClose={() => setMaterialsFor(null)} /> : null}
    </BmSection>
  );
}

function PerfStat({
  label,
  value,
  warn,
}: {
  label: string;
  value: string;
  warn?: boolean;
}) {
  return (
    <div className="rounded-lg border border-border/70 px-3 py-2">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`mt-0.5 text-sm font-medium ${warn ? "text-amber-700 dark:text-amber-400" : ""}`}>
        {value}
      </div>
    </div>
  );
}
