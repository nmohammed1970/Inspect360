import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  AlertTriangle,
  CalendarDays,
  ClipboardList,
  ExternalLink,
  Filter,
  List,
  Plus,
  Wrench,
} from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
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
  useBmUserLabelMap,
} from "./BmBlockSelect";
import { ContextualLink } from "@/navigation";
import { useSearch } from "wouter";

type BmJob = {
  id: string;
  title: string;
  status: string;
  priority: string;
  source: string;
  dueDate?: string | null;
  assignedTo?: string | null;
  blockId?: string | null;
  assetId?: string | null;
  locationId?: string | null;
  blockName?: string | null;
  propertyName?: string | null;
  assetName?: string | null;
  locationName?: string | null;
  workOrderId?: string | null;
  workOrderStatus?: string | null;
  slaDue?: string | null;
  scheduledAt?: string | null;
  slaState?: "overdue" | "due_soon" | "ok" | "none";
  createdAt?: string;
};

type BoardResponse = {
  items: BmJob[];
  counts: { open: number; urgent: number; ppmDue: number; awaitingQuote: number };
  view: string;
};

function statusTone(status: string): SemanticTone {
  const s = (status || "").toLowerCase();
  if (s === "completed" || s === "closed") return "success";
  if (s === "in_progress") return "info";
  if (s === "open") return "warning";
  return "muted";
}

function priorityTone(priority: string): SemanticTone {
  const p = (priority || "").toLowerCase();
  if (p === "urgent" || p === "high") return "critical";
  if (p === "medium") return "warning";
  return "muted";
}

function slaTone(sla?: string): SemanticTone {
  if (sla === "overdue") return "critical";
  if (sla === "due_soon") return "warning";
  if (sla === "ok") return "success";
  return "muted";
}

function formatShort(value?: string | null) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function MaintenanceBoardPage() {
  const search = useSearch();
  const urlParams = new URLSearchParams(search);
  const urlBlockId = urlParams.get("blockId") || "";
  const urlSource = urlParams.get("source") || "";

  const [view, setView] = useState<"list" | "calendar">("list");
  const [blockId, setBlockId] = useState(urlBlockId);
  const [locationId, setLocationId] = useState("");
  const [assetId, setAssetId] = useState("");
  const [priority, setPriority] = useState("");
  const [assignee, setAssignee] = useState("");
  const [sla, setSla] = useState("");
  const [status, setStatus] = useState("");
  const [source, setSource] = useState(urlSource);

  const { data: blocks = [] } = useBmBlocks();
  const blockLabels = useBmBlockLabelMap(blocks);
  const { data: users = [] } = useBmStaffUsers();
  const userLabels = useBmUserLabelMap(users);

  const { data: locations = [] } = useQuery<Array<{ id: string; name: string }>>({
    queryKey: ["/api/block-management/blocks", blockId, "locations", "board"],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/blocks/${blockId}/locations`)).json(),
    enabled: !!blockId,
  });

  const { data: assets = [] } = useQuery<Array<{ id: string; name: string }>>({
    queryKey: ["/api/asset-inventory", "bm-board", blockId],
    queryFn: async () => {
      const q = blockId ? `?blockId=${encodeURIComponent(blockId)}` : "";
      const res = await fetch(`/api/asset-inventory${q}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load assets");
      return res.json();
    },
  });

  const queryKey = useMemo(
    () => [
      "/api/block-management/maintenance",
      view,
      blockId,
      locationId,
      assetId,
      priority,
      assignee,
      sla,
      status,
      source,
    ],
    [view, blockId, locationId, assetId, priority, assignee, sla, status, source],
  );

  const { data, isLoading } = useQuery<BoardResponse>({
    queryKey,
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("view", view);
      if (blockId) params.set("blockId", blockId);
      if (locationId) params.set("locationId", locationId);
      if (assetId) params.set("assetId", assetId);
      if (priority) params.set("priority", priority);
      if (assignee) params.set("assignee", assignee);
      if (sla) params.set("sla", sla);
      if (status) params.set("status", status);
      if (source) params.set("source", source);
      return (await apiRequest("GET", `/api/block-management/maintenance?${params}`)).json();
    },
  });

  const items = data?.items || [];
  const counts = data?.counts || { open: 0, urgent: 0, ppmDue: 0, awaitingQuote: 0 };

  const calendarGroups = useMemo(() => {
    const map = new Map<string, BmJob[]>();
    for (const job of items) {
      const raw = job.scheduledAt || job.slaDue || job.dueDate || job.createdAt;
      const key = raw ? new Date(raw).toISOString().slice(0, 10) : "Unscheduled";
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(job);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [items]);

  const newJobHref = blockId
    ? `/maintenance/new?blockId=${encodeURIComponent(blockId)}`
    : "/maintenance/new";

  const bmTrail = [
    { href: "/block-management", label: "Block Management" },
    { href: "/block-management/maintenance", label: "Maintenance jobs" },
  ];

  return (
    <BmSection
      icon={Wrench}
      title="Maintenance & PPM jobs"
      description="Projection of canonical Maintenance requests for managed blocks. Job detail, quotes, and completion stay in Maintenance."
      testId="page-bm-maintenance"
      actions={
        <div className="flex flex-wrap gap-2">
          <Button
            variant={view === "list" ? "default" : "outline"}
            size="sm"
            onClick={() => setView("list")}
          >
            <List className="h-4 w-4 mr-1.5" />
            List
          </Button>
          <Button
            variant={view === "calendar" ? "default" : "outline"}
            size="sm"
            onClick={() => setView("calendar")}
          >
            <CalendarDays className="h-4 w-4 mr-1.5" />
            Calendar
          </Button>
          <ContextualLink
            href="/block-management/ppm"
            fromLabel="Maintenance jobs"
            trail={bmTrail}
          >
            <Button variant="outline" size="sm">
              PPM plans
            </Button>
          </ContextualLink>
          <ContextualLink href={newJobHref} fromLabel="Maintenance jobs" trail={bmTrail}>
            <Button size="sm">
              <Plus className="h-4 w-4 mr-1.5" />
              New job
            </Button>
          </ContextualLink>
        </div>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: "Open jobs", value: counts.open },
          { label: "Urgent / high", value: counts.urgent },
          { label: "PPM due", value: counts.ppmDue },
          { label: "Awaiting triage", value: counts.awaitingQuote },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-lg border border-border/80 bg-card px-4 py-3 shadow-sm"
          >
            <div className="text-xs uppercase tracking-wide text-muted-foreground">{kpi.label}</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">{kpi.value}</div>
          </div>
        ))}
      </div>

      <BmPanel title="Filters" description="Block, area, asset, priority, assignee, SLA, status, and source.">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <BmBlockSelect
            value={blockId}
            onValueChange={(v) => {
              setBlockId(v);
              setLocationId("");
              setAssetId("");
            }}
            optional
          />
          <div className="space-y-2">
            <Label>Area / location</Label>
            <Select
              value={locationId || "__all"}
              onValueChange={(v) => setLocationId(v === "__all" ? "" : v)}
              disabled={!blockId}
            >
              <SelectTrigger>
                <SelectValue placeholder={blockId ? "All areas" : "Select block first"} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all">All areas</SelectItem>
                {locations.map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    {l.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Asset</Label>
            <Select
              value={assetId || "__all"}
              onValueChange={(v) => setAssetId(v === "__all" ? "" : v)}
            >
              <SelectTrigger>
                <SelectValue placeholder="All assets" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all">All assets</SelectItem>
                {assets.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Priority</Label>
            <Select value={priority || "__all"} onValueChange={(v) => setPriority(v === "__all" ? "" : v)}>
              <SelectTrigger>
                <SelectValue placeholder="All" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all">All</SelectItem>
                {["urgent", "high", "medium", "low"].map((p) => (
                  <SelectItem key={p} value={p} className="capitalize">
                    {p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <BmUserSelect value={assignee} onValueChange={setAssignee} label="Assignee" optional />
          <div className="space-y-2">
            <Label>SLA</Label>
            <Select value={sla || "__all"} onValueChange={(v) => setSla(v === "__all" ? "" : v)}>
              <SelectTrigger>
                <SelectValue placeholder="All" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all">All</SelectItem>
                <SelectItem value="overdue">Overdue</SelectItem>
                <SelectItem value="due_soon">Due soon</SelectItem>
                <SelectItem value="ok">On track</SelectItem>
                <SelectItem value="none">No SLA</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Status</Label>
            <Select value={status || "__all"} onValueChange={(v) => setStatus(v === "__all" ? "" : v)}>
              <SelectTrigger>
                <SelectValue placeholder="All" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all">All</SelectItem>
                {["open", "in_progress", "completed", "closed"].map((s) => (
                  <SelectItem key={s} value={s}>
                    {s.replace("_", " ")}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Source</Label>
            <Select value={source || "__all"} onValueChange={(v) => setSource(v === "__all" ? "" : v)}>
              <SelectTrigger>
                <SelectValue placeholder="All" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all">All</SelectItem>
                <SelectItem value="manual">Manual</SelectItem>
                <SelectItem value="inspection">Inspection</SelectItem>
                <SelectItem value="tenant_portal">Resident case</SelectItem>
                <SelectItem value="routine">PPM / routine</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      </BmPanel>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading jobs…</p>
      ) : items.length === 0 ? (
        <BmEmptyState
          icon={ClipboardList}
          title="No jobs match"
          description="Adjust filters or create a new Maintenance job. PPM plans emit into this board when due."
        />
      ) : view === "calendar" ? (
        <div className="space-y-4">
          {calendarGroups.map(([day, jobs]) => (
            <BmListSection key={day} title={day === "Unscheduled" ? day : new Date(day).toLocaleDateString()} count={jobs.length}>
              {jobs.map((job) => (
                <JobCard
                  key={job.id}
                  job={job}
                  blockLabels={blockLabels}
                  userLabels={userLabels}
                  bmTrail={bmTrail}
                />
              ))}
            </BmListSection>
          ))}
        </div>
      ) : (
        <BmListSection title="Jobs" count={items.length}>
          {items.map((job) => (
            <JobCard
              key={job.id}
              job={job}
              blockLabels={blockLabels}
              userLabels={userLabels}
              bmTrail={bmTrail}
            />
          ))}
        </BmListSection>
      )}
    </BmSection>
  );
}

function JobCard({
  job,
  blockLabels,
  userLabels,
  bmTrail,
}: {
  job: BmJob;
  blockLabels: Map<string, string>;
  userLabels: Map<string, string>;
  bmTrail: Array<{ href: string; label: string }>;
}) {
  const due = formatShort(job.slaDue || job.dueDate);
  return (
    <BmListCard
      icon={job.source === "routine" ? CalendarDays : Wrench}
      title={job.title}
      subtitle={
        [
          job.blockId ? blockLabels.get(job.blockId) || job.blockName : job.blockName,
          job.locationName,
          job.assetName,
          job.propertyName,
        ]
          .filter(Boolean)
          .join(" · ") || "No location"
      }
      meta={
        <>
          <BmMetaChip className="capitalize">{job.source?.replace("_", " ") || "manual"}</BmMetaChip>
          {job.assignedTo ? (
            <BmMetaChip>{userLabels.get(job.assignedTo) || "Assigned"}</BmMetaChip>
          ) : (
            <BmMetaChip>
              <Filter className="mr-1 h-3 w-3" />
              Unassigned
            </BmMetaChip>
          )}
          {due ? <BmMetaChip>Due {due}</BmMetaChip> : null}
          {job.slaState && job.slaState !== "none" ? (
            <BmMetaChip>
              <AlertTriangle className="mr-1 h-3 w-3" />
              SLA {job.slaState.replace("_", " ")}
            </BmMetaChip>
          ) : null}
        </>
      }
      badges={
        <>
          <StatusBadge tone={priorityTone(job.priority)} className="capitalize">
            {job.priority}
          </StatusBadge>
          <StatusBadge tone={statusTone(job.status)} className="capitalize">
            {job.status.replace("_", " ")}
          </StatusBadge>
          {job.slaState && job.slaState !== "none" ? (
            <Badge variant="outline" className="capitalize">
              <span className={slaTone(job.slaState) === "critical" ? "text-destructive" : ""}>
                {job.slaState.replace("_", " ")}
              </span>
            </Badge>
          ) : null}
        </>
      }
      actions={
        <ContextualLink
          href={`/maintenance/${job.id}`}
          fromLabel="Maintenance jobs"
          trail={bmTrail}
        >
          <Button size="sm" variant="outline">
            <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
            Open
          </Button>
        </ContextualLink>
      }
    />
  );
}
