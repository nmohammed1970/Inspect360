import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation, useRoute } from "wouter";
import { Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AddressInput } from "@/components/AddressInput";
import { TagInput } from "@/components/TagInput";
import { FormPageLayout } from "@/components/FormPageLayout";
import { FormSection } from "@/components/FormSection";
import { UnsavedChangesDialog, useUnsavedChangesWarning } from "@/components/UnsavedChangesDialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useBackHref } from "@/navigation/useBackHref";
import type { Block, Tag } from "@shared/schema";

export default function BlockFormPage() {
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const [isNew] = useRoute("/blocks/new");
  const [isEdit, editParams] = useRoute("/blocks/:id/edit");
  const blockId = isEdit ? editParams?.id : undefined;
  const backHref = useBackHref("/blocks");

  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [selectedTags, setSelectedTags] = useState<Tag[]>([]);
  const [baseline, setBaseline] = useState("");
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  const { data: existing, isLoading } = useQuery<Block>({
    queryKey: ["/api/blocks", blockId],
    enabled: Boolean(blockId),
  });

  useEffect(() => {
    if (existing && blockId) {
      setName(existing.name || "");
      setAddress(existing.address || "");
      setNotes(existing.notes || "");
      setBaseline(
        JSON.stringify({
          name: existing.name || "",
          address: existing.address || "",
          notes: existing.notes || "",
        }),
      );
      void (async () => {
        try {
          const res = await fetch(`/api/blocks/${blockId}/tags`, { credentials: "include" });
          if (res.ok) setSelectedTags(await res.json());
        } catch {
          /* ignore */
        }
      })();
      return;
    }
    if (isNew) {
      setName("");
      setAddress("");
      setNotes("");
      setSelectedTags([]);
      setBaseline(JSON.stringify({ name: "", address: "", notes: "" }));
    }
  }, [existing, blockId, isNew]);

  const currentSnapshot = JSON.stringify({ name, address, notes });
  const dirty = baseline !== "" && currentSnapshot !== baseline;
  useUnsavedChangesWarning(dirty);

  const updateBlockTags = async (id: string, tags: Tag[]) => {
    try {
      const res = await fetch(`/api/blocks/${id}/tags`, { credentials: "include" });
      const currentTags = res.ok ? await res.json() : [];
      for (const currentTag of currentTags) {
        if (!tags.find((t) => t.id === currentTag.id)) {
          await apiRequest("DELETE", `/api/blocks/${id}/tags/${currentTag.id}`);
        }
      }
      for (const tag of tags) {
        if (!currentTags.find((t: Tag) => t.id === tag.id)) {
          await apiRequest("POST", `/api/blocks/${id}/tags/${tag.id}`);
        }
      }
      queryClient.setQueriesData<Record<string, Tag[]>>(
        { queryKey: ["/api/blocks/tags"] },
        (old) => ({ ...(old || {}), [id]: tags }),
      );
    } catch (error) {
      console.error("Error updating block tags:", error);
    }
  };

  const createMutation = useMutation({
    mutationFn: async (data: { name: string; address: string; notes?: string }) => {
      const res = await apiRequest("POST", "/api/blocks", data);
      const created = await res.json();
      if (selectedTags.length > 0 && created?.id) {
        await updateBlockTags(created.id, selectedTags);
      }
      return created;
    },
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: ["/api/blocks"] });
      toast({ title: "Block created", description: "Block created successfully" });
      navigate(created?.id ? `/blocks/${created.id}` : backHref);
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message || "Failed to create block",
        variant: "destructive",
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async (data: { id: string; name: string; address: string; notes?: string }) => {
      await apiRequest("PATCH", `/api/blocks/${data.id}`, {
        name: data.name,
        address: data.address,
        notes: data.notes,
      });
      await updateBlockTags(data.id, selectedTags);
      return data.id;
    },
    onSuccess: async (id) => {
      await queryClient.invalidateQueries({ queryKey: ["/api/blocks"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/blocks", id] });
      toast({ title: "Success", description: "Block updated successfully" });
      navigate(`/blocks/${id}`);
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message || "Failed to update block",
        variant: "destructive",
      });
    },
  });

  const requestLeave = (href: string) => {
    if (!dirty) {
      navigate(href);
      return;
    }
    setPendingHref(href);
    setLeaveOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !address) {
      toast({
        title: "Error",
        description: "Please fill in all required fields",
        variant: "destructive",
      });
      return;
    }
    if (blockId) {
      updateMutation.mutate({ id: blockId, name, address, notes: notes || undefined });
    } else {
      createMutation.mutate({ name, address, notes: notes || undefined });
    }
  };

  const pending = createMutation.isPending || updateMutation.isPending;

  if (blockId && isLoading) {
    return <div className="container mx-auto p-6">Loading...</div>;
  }

  return (
    <>
      <FormPageLayout
        icon={Building2}
        title={blockId ? "Edit Block" : "Create New Block"}
        description={
          blockId
            ? "Update the block details below"
            : "Add a new building block to your organization"
        }
        backHref={backHref}
        actions={
          <>
            <Button type="button" variant="outline" onClick={() => requestLeave(backHref)}>
              Cancel
            </Button>
            <Button
              type="submit"
              form="block-form"
              disabled={pending}
              data-testid="button-submit-block"
            >
              {blockId ? (updateMutation.isPending ? "Updating..." : "Update Block") : createMutation.isPending ? "Creating..." : "Create Block"}
            </Button>
          </>
        }
      >
        <form id="block-form" onSubmit={handleSubmit} className="space-y-6">
          <FormSection title="Basics">
            <div className="space-y-2">
              <Label htmlFor="name" required>
                Block Name
              </Label>
              <Input
                id="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Block A, East Wing, Tower 1"
                data-testid="input-block-name"
                required
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="address" required>
                Address
              </Label>
              <AddressInput
                id="address"
                value={address}
                onChange={setAddress}
                placeholder="123 Main Street, City, Postcode"
                data-testid="input-block-address"
                required
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="notes">Notes</Label>
              <Textarea
                id="notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Additional information about this block"
                rows={3}
                data-testid="input-block-notes"
              />
            </div>
          </FormSection>
          <FormSection title="Tags">
            <div className="md:col-span-2">
              <TagInput
                selectedTags={selectedTags}
                onTagsChange={setSelectedTags}
                placeholder="Add tags to organize this block..."
              />
            </div>
          </FormSection>
        </form>
      </FormPageLayout>
      <UnsavedChangesDialog
        open={leaveOpen}
        onOpenChange={setLeaveOpen}
        onDiscard={() => {
          if (pendingHref) navigate(pendingHref);
          setPendingHref(null);
        }}
      />
    </>
  );
}
