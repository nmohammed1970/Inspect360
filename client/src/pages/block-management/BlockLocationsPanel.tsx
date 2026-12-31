import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Layers,
  Pencil,
  Plus,
  ArrowRightLeft,
  ClipboardCheck,
  ExternalLink,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { ContextualLink } from "@/navigation";
import {
  BLOCK_LOCATION_TYPES,
  COMMON_AREA_TEMPLATE_HINTS,
  type BlockLocation,
} from "@shared/blockManagementSchema";
import { BmEmptyState, BmListCard, BmListSection, BmMetaChip } from "./BmSection";

type LocationFormState = {
  name: string;
  locationType: (typeof BLOCK_LOCATION_TYPES)[number];
  parentId: string;
  accessNotes: string;
  responsibility: string;
  inspectionTemplateId: string;
  costScheduleCode: string;
  notes: string;
  propertyId: string;
};

type MovePreview = {
  locationId: string;
  locationName: string;
  currentParentId: string | null;
  newParentId: string | null;
  newParentName: string | null;
  descendantCount: number;
  impactedAssets: number;
  impactedPpmPlans: number;
  impactedDocuments: number;
  warnings: string[];
};

type TemplateRow = { id: string; name: string; scope?: string; isActive?: boolean | null };
type PropertyRow = { id: string; name: string };

const emptyForm = (): LocationFormState => ({
  name: "",
  locationType: "common",
  parentId: "",
  accessNotes: "",
  responsibility: "",
  inspectionTemplateId: "",
  costScheduleCode: "",
  notes: "",
  propertyId: "",
});

function typeLabel(t: string) {
  return t.replace(/_/g, " ");
}

function buildTree(locations: BlockLocation[]) {
  const byParent = new Map<string | null, BlockLocation[]>();
  for (const loc of locations) {
    const key = loc.parentId ?? null;
    const list = byParent.get(key) || [];
    list.push(loc);
    byParent.set(key, list);
  }
  for (const list of byParent.values()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }
  type Node = { loc: BlockLocation; depth: number; children: Node[] };
  function walk(parentId: string | null, depth: number): Node[] {
    return (byParent.get(parentId) || []).map((loc) => ({
      loc,
      depth,
      children: walk(loc.id, depth + 1),
    }));
  }
  return walk(null, 0);
}

function flattenTree(
  nodes: ReturnType<typeof buildTree>,
): Array<{ loc: BlockLocation; depth: number }> {
  const out: Array<{ loc: BlockLocation; depth: number }> = [];
  const visit = (list: typeof nodes) => {
    for (const n of list) {
      out.push({ loc: n.loc, depth: n.depth });
      visit(n.children);
    }
  };
  visit(nodes);
  return out;
}

export function BlockLocationsPanel({
  blockId,
  blockName,
  fromPath,
}: {
  blockId: string;
  blockName: string;
  fromPath: string;
}) {
  const { toast } = useToast();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<BlockLocation | null>(null);
  const [form, setForm] = useState<LocationFormState>(emptyForm());
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveTarget, setMoveTarget] = useState<BlockLocation | null>(null);
  const [moveParentId, setMoveParentId] = useState("");
  const [movePreview, setMovePreview] = useState<MovePreview | null>(null);

  const trail = [
    { href: "/block-management/overview", label: "Portfolio" },
    { href: fromPath, label: blockName },
  ];

  const { data: locations = [], isLoading } = useQuery<BlockLocation[]>({
    queryKey: ["/api/block-management/blocks", blockId, "locations"],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/blocks/${blockId}/locations`)).json(),
  });

  const { data: templates = [] } = useQuery<TemplateRow[]>({
    queryKey: ["/api/inspection-templates", { scope: "block", active: true }],
    queryFn: async () => {
      const res = await fetch(`/api/inspection-templates?scope=block&active=true`, {
        credentials: "include",
      });
      if (!res.ok) return [];
      return res.json();
    },
  });

  const { data: scheduleCodes = [] } = useQuery<string[]>({
    queryKey: ["/api/block-management/blocks", blockId, "cost-schedule-codes"],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/blocks/${blockId}/cost-schedule-codes`)).json(),
  });

  const { data: properties = [] } = useQuery<PropertyRow[]>({
    queryKey: ["/api/blocks", blockId, "properties"],
    queryFn: async () => {
      const res = await fetch(`/api/blocks/${blockId}/properties`, { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
  });

  const treeRows = useMemo(() => flattenTree(buildTree(locations)), [locations]);

  const suggestedTemplates = useMemo(() => {
    const hints = COMMON_AREA_TEMPLATE_HINTS.map((h) => h.toLowerCase());
    return templates.filter((t) => hints.some((h) => t.name.toLowerCase().includes(h.split(" / ")[0])));
  }, [templates]);

  const invalidate = () => {
    queryClient.invalidateQueries({
      queryKey: ["/api/block-management/blocks", blockId, "locations"],
    });
    queryClient.invalidateQueries({
      queryKey: ["/api/block-management/blocks", blockId, "activity"],
    });
  };

  const openCreate = (parentId?: string) => {
    setEditing(null);
    setForm({ ...emptyForm(), parentId: parentId || "" });
    setFormOpen(true);
  };

  const openEdit = (loc: BlockLocation) => {
    setEditing(loc);
    setForm({
      name: loc.name,
      locationType: (loc.locationType as LocationFormState["locationType"]) || "common",
      parentId: loc.parentId || "",
      accessNotes: loc.accessNotes || "",
      responsibility: loc.responsibility || "",
      inspectionTemplateId: loc.inspectionTemplateId || "",
      costScheduleCode: loc.costScheduleCode || "",
      notes: loc.notes || "",
      propertyId: loc.propertyId || "",
    });
    setFormOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        blockId,
        name: form.name.trim(),
        locationType: form.locationType,
        parentId: form.parentId || null,
        accessNotes: form.accessNotes.trim() || null,
        responsibility: form.responsibility.trim() || null,
        inspectionTemplateId: form.inspectionTemplateId || null,
        costScheduleCode: form.costScheduleCode.trim() || null,
        notes: form.notes.trim() || null,
        propertyId: form.locationType === "unit" ? form.propertyId || null : null,
      };
      if (editing) {
        return apiRequest("PATCH", `/api/block-management/locations/${editing.id}`, payload);
      }
      return apiRequest("POST", "/api/block-management/locations", payload);
    },
    onSuccess: () => {
      invalidate();
      setFormOpen(false);
      toast({ title: editing ? "Location updated" : "Location created" });
    },
    onError: (e: Error) =>
      toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const openMove = (loc: BlockLocation) => {
    setMoveTarget(loc);
    setMoveParentId(loc.parentId || "");
    setMovePreview(null);
    setMoveOpen(true);
  };

  const previewMutation = useMutation({
    mutationFn: async (newParentId: string) => {
      if (!moveTarget) return null;
      const q =
        newParentId === "" || newParentId === "__root__"
          ? "null"
          : encodeURIComponent(newParentId);
      return (
        await apiRequest(
          "GET",
          `/api/block-management/locations/${moveTarget.id}/move-preview?newParentId=${q}`,
        )
      ).json() as Promise<MovePreview>;
    },
    onSuccess: (data) => setMovePreview(data),
    onError: (e: Error) =>
      toast({ title: "Preview failed", description: e.message, variant: "destructive" }),
  });

  const moveMutation = useMutation({
    mutationFn: async () => {
      if (!moveTarget) throw new Error("No location selected");
      const newParentId =
        !moveParentId || moveParentId === "__root__" ? null : moveParentId;
      return (
        await apiRequest("POST", `/api/block-management/locations/${moveTarget.id}/move`, {
          newParentId,
          confirm: true,
        })
      ).json();
    },
    onSuccess: () => {
      invalidate();
      setMoveOpen(false);
      toast({ title: "Location moved" });
    },
    onError: (e: Error) =>
      toast({ title: "Move failed", description: e.message, variant: "destructive" }),
  });

  const parentOptions = locations.filter((l) => !editing || l.id !== editing.id);
  const moveParentOptions = locations.filter((l) => l.id !== moveTarget?.id);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">Locations</h2>
          <p className="text-sm text-muted-foreground">
            Floors, common areas, plant and units. Parent must stay in this block; moves show impact
            before confirm.
          </p>
        </div>
        <Button onClick={() => openCreate()} data-testid="button-add-location">
          <Plus className="mr-2 h-4 w-4" />
          Add location
        </Button>
      </div>

      {suggestedTemplates.length > 0 ? (
        <Card>
          <CardContent className="py-3 text-sm text-muted-foreground">
            Common-area templates available:{" "}
            {suggestedTemplates.map((t) => t.name).join(" · ") || "none matched by name yet."}
          </CardContent>
        </Card>
      ) : null}

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading locations…</p>
      ) : treeRows.length === 0 ? (
        <BmEmptyState
          icon={Layers}
          title="No locations yet"
          description="Add floors, corridors, plant rooms or unit nodes for this building."
          action={
            <Button onClick={() => openCreate()}>
              <Plus className="mr-2 h-4 w-4" />
              Add first location
            </Button>
          }
        />
      ) : (
        <BmListSection title="Hierarchy" count={treeRows.length}>
          {treeRows.map(({ loc, depth }) => {
            const tplName = templates.find((t) => t.id === loc.inspectionTemplateId)?.name;
            return (
              <div key={loc.id} style={{ paddingLeft: Math.min(depth, 6) * 16 }}>
                <BmListCard
                  icon={Layers}
                  title={loc.name}
                  subtitle={
                    [
                      typeLabel(loc.locationType),
                      loc.accessNotes ? `Access: ${loc.accessNotes}` : null,
                      loc.responsibility ? `Responsibility: ${loc.responsibility}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ") || undefined
                  }
                  meta={
                    <>
                      <BmMetaChip>{typeLabel(loc.locationType)}</BmMetaChip>
                      {loc.costScheduleCode ? (
                        <BmMetaChip>Schedule {loc.costScheduleCode}</BmMetaChip>
                      ) : null}
                      {tplName ? <BmMetaChip>{tplName}</BmMetaChip> : null}
                    </>
                  }
                  badges={
                    loc.inspectionTemplateId ? (
                      <Badge variant="outline" className="text-xs">
                        Template bound
                      </Badge>
                    ) : null
                  }
                  actions={
                    <div className="flex flex-wrap gap-2">
                      {loc.inspectionTemplateId ? (
                        <ContextualLink
                          href={`/inspections/new?blockId=${encodeURIComponent(blockId)}&templateId=${encodeURIComponent(loc.inspectionTemplateId)}`}
                          fromLabel={blockName}
                          trail={trail}
                        >
                          <Button size="sm" variant="outline">
                            <ClipboardCheck className="mr-1.5 h-3.5 w-3.5" />
                            Inspect
                          </Button>
                        </ContextualLink>
                      ) : null}
                      <Button size="sm" variant="outline" onClick={() => openCreate(loc.id)}>
                        <Plus className="mr-1.5 h-3.5 w-3.5" />
                        Child
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => openEdit(loc)}>
                        <Pencil className="mr-1.5 h-3.5 w-3.5" />
                        Edit
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => openMove(loc)}>
                        <ArrowRightLeft className="mr-1.5 h-3.5 w-3.5" />
                        Move
                      </Button>
                    </div>
                  }
                />
              </div>
            );
          })}
        </BmListSection>
      )}

      <BmListSection title="Residential units" count={properties.length}>
        {properties.length === 0 ? (
          <p className="text-sm text-muted-foreground px-0.5">
            No properties linked to this block yet.
          </p>
        ) : (
          properties.slice(0, 20).map((p) => (
            <BmListCard
              key={p.id}
              title={p.name}
              subtitle="CRM unit / property"
              actions={
                <ContextualLink
                  href={`/properties/${p.id}`}
                  fromLabel={blockName}
                  trail={trail}
                  className="inline-flex"
                >
                  <Button size="sm" variant="outline">
                    Open
                    <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                  </Button>
                </ContextualLink>
              }
            />
          ))
        )}
        {properties.length > 20 ? (
          <p className="text-xs text-muted-foreground">Showing first 20 of {properties.length}.</p>
        ) : null}
      </BmListSection>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit location" : "Add location"}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 py-2">
            <div className="space-y-2">
              <Label required>Name</Label>
              <Input
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Ground floor corridor"
                data-testid="input-location-name"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Type</Label>
                <Select
                  value={form.locationType}
                  onValueChange={(v) =>
                    setForm((f) => ({
                      ...f,
                      locationType: v as LocationFormState["locationType"],
                    }))
                  }
                >
                  <SelectTrigger data-testid="select-location-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {BLOCK_LOCATION_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {typeLabel(t)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Parent</Label>
                <Select
                  value={form.parentId || "__root__"}
                  onValueChange={(v) =>
                    setForm((f) => ({ ...f, parentId: v === "__root__" ? "" : v }))
                  }
                >
                  <SelectTrigger data-testid="select-location-parent">
                    <SelectValue placeholder="Block root" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__root__">Block root</SelectItem>
                    {parentOptions.map((l) => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {form.locationType === "unit" ? (
              <div className="space-y-2">
                <Label>Linked property (unit)</Label>
                <Select
                  value={form.propertyId || "__none__"}
                  onValueChange={(v) =>
                    setForm((f) => ({ ...f, propertyId: v === "__none__" ? "" : v }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Optional property link" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">None</SelectItem>
                    {properties.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            <div className="space-y-2">
              <Label>Access restrictions</Label>
              <Textarea
                value={form.accessNotes}
                onChange={(e) => setForm((f) => ({ ...f, accessNotes: e.target.value }))}
                rows={2}
                placeholder="Keys, fob zones, contractor access windows"
              />
            </div>
            <div className="space-y-2">
              <Label>Demise / responsibility</Label>
              <Textarea
                value={form.responsibility}
                onChange={(e) => setForm((f) => ({ ...f, responsibility: e.target.value }))}
                rows={2}
                placeholder="Landlord common parts, freeholder, etc."
              />
            </div>
            <div className="space-y-2">
              <Label>Inspection template</Label>
              <Select
                value={form.inspectionTemplateId || "__none__"}
                onValueChange={(v) =>
                  setForm((f) => ({
                    ...f,
                    inspectionTemplateId: v === "__none__" ? "" : v,
                  }))
                }
              >
                <SelectTrigger data-testid="select-location-template">
                  <SelectValue placeholder="None" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">None</SelectItem>
                  {templates.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {COMMON_AREA_TEMPLATE_HINTS.length > 0 ? (
                <p className="text-xs text-muted-foreground">
                  Suggested common-area templates: {COMMON_AREA_TEMPLATE_HINTS.join(", ")}.
                </p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label>Cost schedule</Label>
              {scheduleCodes.length > 0 ? (
                <Select
                  value={form.costScheduleCode || "__none__"}
                  onValueChange={(v) =>
                    setForm((f) => ({
                      ...f,
                      costScheduleCode: v === "__none__" ? "" : v,
                    }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Schedule code" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">None</SelectItem>
                    {scheduleCodes.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  value={form.costScheduleCode}
                  onChange={(e) => setForm((f) => ({ ...f, costScheduleCode: e.target.value }))}
                  placeholder="e.g. SC-A / Estate"
                />
              )}
            </div>
            <div className="space-y-2">
              <Label>Notes</Label>
              <Textarea
                value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                rows={2}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!form.name.trim() || saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
              data-testid="button-save-location"
            >
              {saveMutation.isPending ? "Saving…" : editing ? "Save changes" : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={moveOpen} onOpenChange={setMoveOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Move “{moveTarget?.name}”</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-2">
              <Label>New parent</Label>
              <Select
                value={moveParentId || "__root__"}
                onValueChange={(v) => {
                  const next = v === "__root__" ? "" : v;
                  setMoveParentId(next);
                  setMovePreview(null);
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__root__">Block root</SelectItem>
                  {moveParentOptions.map((l) => (
                    <SelectItem key={l.id} value={l.id}>
                      {l.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button
              variant="secondary"
              size="sm"
              disabled={previewMutation.isPending}
              onClick={() =>
                previewMutation.mutate(
                  !moveParentId || moveParentId === "__root__" ? "" : moveParentId,
                )
              }
            >
              {previewMutation.isPending ? "Loading impact…" : "Preview impact"}
            </Button>
            {movePreview ? (
              <div className="rounded-md border bg-muted/30 p-3 text-sm space-y-1">
                <p>
                  Descendants: <strong>{movePreview.descendantCount}</strong>
                </p>
                <p>
                  Assets: <strong>{movePreview.impactedAssets}</strong> · PPM:{" "}
                  <strong>{movePreview.impactedPpmPlans}</strong> · Docs:{" "}
                  <strong>{movePreview.impactedDocuments}</strong>
                </p>
                {movePreview.warnings.map((w) => (
                  <p key={w} className="text-muted-foreground">
                    {w}
                  </p>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Preview impact before confirming the move (audited).
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMoveOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!movePreview || moveMutation.isPending}
              onClick={() => moveMutation.mutate()}
              data-testid="button-confirm-move-location"
            >
              {moveMutation.isPending ? "Moving…" : "Confirm move"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
