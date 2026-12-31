import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Loader2, Pencil, Plus, Tags, Trash2 } from "lucide-react";
import type { InspectionCategory } from "@shared/schema";
import { DeleteConfirmDialog } from "@/components/DeleteConfirmDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { dialogContentBase } from "@/lib/responsive";
import { cn } from "@/lib/utils";

const URL = "/api/repair-types";
type Draft = { id?: string; name: string; description: string; sortOrder: string };

/** The repair types tenants choose from. Each one can be given to a team under Maintenance Team. */
export default function RepairTypesSettings() {
  const { user } = useAuth();
  const { toast } = useToast();
  const isOwner = user?.role === "owner";
  const [draft, setDraft] = useState<Draft | null>(null);
  const [toDelete, setToDelete] = useState<InspectionCategory | null>(null);
  const { data, isLoading, isError } = useQuery<InspectionCategory[]>({ queryKey: [URL] });
  const types = Array.isArray(data) ? data : [];

  const change = useMutation({
    mutationFn: ({ method, path = "", body }: { method: string; path?: string; body?: unknown; done: string }) =>
      apiRequest(method, `${URL}${path}`, body),
    onSuccess: (_result, { done }) => {
      queryClient.invalidateQueries({ queryKey: [URL] });
      toast({ title: done });
      setDraft(null);
      setToDelete(null);
    },
    onError: (error: Error) => toast({ variant: "destructive", title: "Could not save", description: error.message }),
  });

  const save = () => {
    if (!draft?.name.trim()) return;
    const body = { name: draft.name, description: draft.description || null, sortOrder: Number(draft.sortOrder) || 0 };
    change.mutate(
      draft.id
        ? { method: "PATCH", path: `/${draft.id}`, body, done: "Repair type saved" }
        : { method: "POST", body, done: "Repair type added" },
    );
  };

  const addCommon = (
    <Button
      variant="outline"
      disabled={change.isPending}
      onClick={() => change.mutate({ method: "POST", path: "/common", done: "Common repair types added" })}
      data-testid="button-add-common-repair-types"
    >
      {change.isPending && !draft && !toDelete ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
      Add common repair types
    </Button>
  );

  return (
    <Card className="surface-glass-panel shadow-card">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="text-2xl">Repair Types</CardTitle>
            <CardDescription className="mt-2">
              Tenants choose one of these when they report a repair. Under Maintenance Team you can say which team handles each type.
            </CardDescription>
          </div>
          {isOwner ? (
            <div className="flex flex-wrap gap-2">
              {types.length ? addCommon : null}
              <Button
                onClick={() => setDraft({ name: "", description: "", sortOrder: String(types.reduce((max, t) => Math.max(max, t.sortOrder ?? 0), 0) + 1) })}
                data-testid="button-add-repair-type"
              >
                <Plus className="mr-2 h-4 w-4" />
                Add repair type
              </Button>
            </div>
          ) : null}
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <p className="py-10 text-center text-muted-foreground">Loading repair types...</p>
        ) : isError ? (
          <p className="py-10 text-center text-muted-foreground">Repair types could not be loaded. Please refresh the page.</p>
        ) : !types.length ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <Tags className="h-10 w-10 text-muted-foreground/40" />
            <p className="text-muted-foreground">
              No repair types yet. {isOwner ? "Start with a ready-made list, then change it to suit you." : "An owner can add them here."}
            </p>
            {isOwner ? addCommon : null}
          </div>
        ) : (
          <ul className="divide-y rounded-lg border">
            {types.map((type) => (
              <li key={type.id} className="flex items-center justify-between gap-3 px-4 py-2.5" data-testid={`repair-type-${type.id}`}>
                <div className="min-w-0">
                  <p className="break-words font-medium">{type.name}</p>
                  {type.description ? <p className="break-words text-sm text-muted-foreground">{type.description}</p> : null}
                </div>
                {isOwner ? (
                  <div className="flex shrink-0 gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Edit ${type.name}`}
                      onClick={() => setDraft({ id: type.id, name: type.name, description: type.description ?? "", sortOrder: String(type.sortOrder ?? 0) })}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" aria-label={`Delete ${type.name}`} onClick={() => setToDelete(type)}>
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <Dialog open={!!draft} onOpenChange={(open) => !open && setDraft(null)}>
        <DialogContent className={cn(dialogContentBase, "max-w-lg")}>
          <DialogHeader>
            <DialogTitle>{draft?.id ? "Edit repair type" : "Add repair type"}</DialogTitle>
            <DialogDescription>
              {draft?.id ? "A new name is also used on your teams and existing repairs." : "Tenants will see this name when they report a repair."}
            </DialogDescription>
          </DialogHeader>
          {draft ? (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                save();
              }}
            >
              <div className="space-y-2">
                <Label htmlFor="repair-type-name">Name</Label>
                <Input id="repair-type-name" value={draft.name} maxLength={80} placeholder="e.g. Plumbing" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="repair-type-description">Description (optional)</Label>
                <Input id="repair-type-description" value={draft.description} maxLength={300} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="repair-type-order">Position in the list</Label>
                <Input id="repair-type-order" type="number" min={0} max={9999} value={draft.sortOrder} onChange={(e) => setDraft({ ...draft, sortOrder: e.target.value })} />
              </div>
              <DialogFooter>
                <Button type="submit" disabled={!draft.name.trim() || change.isPending} data-testid="button-save-repair-type">
                  {change.isPending ? "Saving..." : "Save"}
                </Button>
              </DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      <DeleteConfirmDialog
        open={!!toDelete}
        onOpenChange={(open) => !open && setToDelete(null)}
        title="Delete repair type?"
        description="Tenants will no longer be able to choose it, and it is removed from your teams. Existing repairs keep it. You are about to delete"
        itemName={toDelete?.name}
        isPending={change.isPending}
        onConfirm={() => toDelete && change.mutate({ method: "DELETE", path: `/${toDelete.id}`, done: "Repair type deleted" })}
      />
    </Card>
  );
}
