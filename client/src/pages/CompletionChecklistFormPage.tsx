import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation, useRoute } from "wouter";
import { GripVertical, ListChecks, Plus, Trash2 } from "lucide-react";
import type {
  CompletionChecklist,
  CompletionChecklistItem,
  CompletionChecklistPhotoEvidence,
} from "@shared/schema";
import { normalizeCompletionChecklistItems } from "@shared/completionChecklist";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FormPageLayout } from "@/components/FormPageLayout";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";

const CHECKLISTS_LIST_HREF = "/settings?tab=completion-checklists";

function newItem(partial?: Partial<CompletionChecklistItem>): CompletionChecklistItem {
  const id = `item_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  return {
    id,
    label: partial?.label || "New step",
    type: partial?.type || "checkbox",
    required: partial?.required ?? false,
    helpText: partial?.helpText,
    photoEvidence: partial?.photoEvidence ?? "none",
  };
}

export default function CompletionChecklistFormPage() {
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const [isNew] = useRoute("/completion-checklists/new");
  const [isEdit, editParams] = useRoute("/completion-checklists/:id/edit");
  const checklistId = isEdit ? editParams?.id : undefined;
  const backHref = CHECKLISTS_LIST_HREF;

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [items, setItems] = useState<CompletionChecklistItem[]>([
    newItem({ label: "Clean kitchen", type: "checkbox" }),
  ]);

  const { data: existing, isLoading } = useQuery<CompletionChecklist>({
    queryKey: ["/api/completion-checklists", checklistId],
    queryFn: async () => {
      const res = await fetch(`/api/completion-checklists/${checklistId}`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to load checklist");
      return res.json();
    },
    enabled: Boolean(checklistId),
  });

  useEffect(() => {
    if (!existing) return;
    setName(existing.name);
    setDescription(existing.description || "");
    setIsActive(existing.isActive);
    setItems(normalizeCompletionChecklistItems(existing.itemsJson));
  }, [existing]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        name: name.trim(),
        description: description.trim() || null,
        isActive,
        itemsJson: normalizeCompletionChecklistItems(
          items.map((item, index) => ({
            ...item,
            label: item.label.trim() || `Step ${index + 1}`,
          })),
        ),
      };
      if (!payload.name) throw new Error("Name is required");
      if (checklistId) {
        return apiRequest("PUT", `/api/completion-checklists/${checklistId}`, payload);
      }
      return apiRequest("POST", "/api/completion-checklists", payload);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["/api/completion-checklists"] });
      toast({
        title: "Saved",
        description: checklistId ? "Checklist updated" : "Checklist created",
      });
      navigate(backHref);
    },
    onError: (err: Error) => {
      toast({
        variant: "destructive",
        title: "Error",
        description: err.message || "Failed to save checklist",
      });
    },
  });

  const updateItem = (id: string, patch: Partial<CompletionChecklistItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const removeItem = (id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
  };

  const moveItem = (index: number, dir: -1 | 1) => {
    setItems((prev) => {
      const next = [...prev];
      const j = index + dir;
      if (j < 0 || j >= next.length) return prev;
      const tmp = next[index]!;
      next[index] = next[j]!;
      next[j] = tmp;
      return next;
    });
  };

  if (isEdit && isLoading) {
    return (
      <FormPageLayout
        icon={ListChecks}
        title="Edit checklist"
        description="Loading…"
        backHref={backHref}
      >
        <p className="text-sm text-muted-foreground">Loading checklist…</p>
      </FormPageLayout>
    );
  }

  if (isEdit && !existing && !isLoading) {
    return (
      <FormPageLayout
        icon={ListChecks}
        title="Edit checklist"
        description="Checklist not found"
        backHref={backHref}
      >
        <p className="text-sm text-muted-foreground">This checklist could not be found.</p>
      </FormPageLayout>
    );
  }

  return (
    <FormPageLayout
      icon={ListChecks}
      title={isNew ? "New checklist" : "Edit checklist"}
      description="Steps can be checkboxes, short answers, or photo proof. Required steps are prompted at complete (soft — crew can still finish)."
      backHref={backHref}
      actions={
        <>
          <Button type="button" variant="outline" onClick={() => navigate(backHref)}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => saveMutation.mutate()}
            disabled={saveMutation.isPending || !name.trim() || items.length === 0}
            data-testid="button-save-completion-checklist"
          >
            {saveMutation.isPending ? "Saving…" : "Save"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="cc-name">Name</Label>
          <Input
            id="cc-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. End of visit"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="cc-desc">Description</Label>
          <Textarea
            id="cc-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
          />
        </div>
        <div className="flex items-center justify-between gap-2">
          <Label>Active</Label>
          <Switch checked={isActive} onCheckedChange={setIsActive} />
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <Label>Steps</Label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setItems((prev) => [...prev, newItem()])}
            >
              <Plus className="h-3.5 w-3.5 mr-1" />
              Add step
            </Button>
          </div>
          {items.map((item, index) => (
            <div key={item.id} className="rounded-md border p-3 space-y-2 bg-muted/20">
              <div className="flex items-center gap-2">
                <GripVertical className="h-4 w-4 text-muted-foreground shrink-0" />
                <Input
                  value={item.label}
                  onChange={(e) => updateItem(item.id, { label: e.target.value })}
                  placeholder="Step label"
                  className="flex-1"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={index === 0}
                  onClick={() => moveItem(index, -1)}
                >
                  ↑
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={index === items.length - 1}
                  onClick={() => moveItem(index, 1)}
                >
                  ↓
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-destructive"
                  onClick={() => removeItem(item.id)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="space-y-1">
                  <Label className="text-xs">Type</Label>
                  <Select
                    value={item.type}
                    onValueChange={(v) => {
                      const type = v as CompletionChecklistItem["type"];
                      updateItem(item.id, {
                        type,
                        photoEvidence: type === "photo" ? "none" : item.photoEvidence ?? "none",
                      });
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="checkbox">Checkbox</SelectItem>
                      <SelectItem value="text">Short text</SelectItem>
                      <SelectItem value="photo">Photo</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-xs">Help text</Label>
                  <Input
                    value={item.helpText || ""}
                    onChange={(e) => updateItem(item.id, { helpText: e.target.value })}
                    placeholder="Optional hint for crew"
                  />
                </div>
              </div>
              {(item.type === "checkbox" || item.type === "text") && (
                <div className="space-y-1">
                  <Label className="text-xs">Photo evidence</Label>
                  <Select
                    value={item.photoEvidence || "none"}
                    onValueChange={(v) =>
                      updateItem(item.id, {
                        photoEvidence: v as CompletionChecklistPhotoEvidence,
                      })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">None</SelectItem>
                      <SelectItem value="optional">Optional</SelectItem>
                      <SelectItem value="required">Required</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="flex items-center gap-2">
                <Switch
                  checked={!!item.required}
                  onCheckedChange={(v) => updateItem(item.id, { required: v })}
                />
                <Label className="text-sm">Required (soft warning at complete)</Label>
              </div>
            </div>
          ))}
        </div>
      </div>
    </FormPageLayout>
  );
}
