import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation, useRoute } from "wouter";
import { Building2 } from "lucide-react";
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
import { AddressInput } from "@/components/AddressInput";
import { TagInput } from "@/components/TagInput";
import { FormPageLayout } from "@/components/FormPageLayout";
import { FormSection } from "@/components/FormSection";
import { UnsavedChangesDialog, useUnsavedChangesWarning } from "@/components/UnsavedChangesDialog";
import { UserSelect } from "@/components/SearchableSelect";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useBackHref } from "@/navigation/useBackHref";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import type { Block, Tag } from "@shared/schema";

type StaffUser = {
  id: string;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  role?: string | null;
};

type BlockFormPayload = {
  name: string;
  address: string;
  notes?: string | null;
  managerUserId?: string | null;
  useType?: string | null;
  status?: string | null;
  storeys?: number | null;
  heightMetres?: string | null;
  uprn?: string | null;
  reference?: string | null;
  managementStart?: string | null;
  managementEnd?: string | null;
  dutyholderNotes?: string | null;
  emergencyContacts?: Array<{ name?: string; role?: string; phone?: string; email?: string }> | null;
};

function emptyToNull(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function dateInputValue(value: string | Date | null | undefined): string {
  if (!value) return "";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

function emergencyContactsToText(
  contacts: Block["emergencyContacts"] | null | undefined,
): string {
  if (!contacts || !Array.isArray(contacts) || contacts.length === 0) return "";
  return contacts
    .map((c) =>
      [c?.name, c?.role, c?.phone, c?.email].filter(Boolean).join(" | "),
    )
    .filter(Boolean)
    .join("\n");
}

function textToEmergencyContacts(
  text: string,
): Array<{ name?: string; role?: string; phone?: string; email?: string }> | null {
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;
  return lines.map((line) => {
    const parts = line.split("|").map((p) => p.trim());
    return {
      name: parts[0] || undefined,
      role: parts[1] || undefined,
      phone: parts[2] || undefined,
      email: parts[3] || undefined,
    };
  });
}

function buildSnapshot(fields: Record<string, unknown>) {
  return JSON.stringify(fields);
}

export default function BlockFormPage() {
  const { toast } = useToast();
  const [, navigate] = useLocation();
  const [isNew] = useRoute("/blocks/new");
  const [isEdit, editParams] = useRoute("/blocks/:id/edit");
  const blockId = isEdit ? editParams?.id : undefined;
  const { blockManagementEnabled } = useCompanyModules();
  const blocksListHref = blockManagementEnabled
    ? "/block-management/overview"
    : "/blocks";
  const backHref = useBackHref(blocksListHref);

  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [managerUserId, setManagerUserId] = useState("");
  const [useType, setUseType] = useState("");
  const [status, setStatus] = useState("");
  const [storeys, setStoreys] = useState("");
  const [heightMetres, setHeightMetres] = useState("");
  const [uprn, setUprn] = useState("");
  const [reference, setReference] = useState("");
  const [managementStart, setManagementStart] = useState("");
  const [managementEnd, setManagementEnd] = useState("");
  const [dutyholderNotes, setDutyholderNotes] = useState("");
  const [emergencyContactsText, setEmergencyContactsText] = useState("");
  const [selectedTags, setSelectedTags] = useState<Tag[]>([]);
  const [baseline, setBaseline] = useState("");
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  const { data: existing, isLoading } = useQuery<Block>({
    queryKey: ["/api/blocks", blockId],
    enabled: Boolean(blockId),
  });

  const { data: staffUsers = [] } = useQuery<StaffUser[]>({
    queryKey: ["/api/users", "block-manager-picker"],
    queryFn: async () => {
      const res = await fetch("/api/users", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load team");
      const users = (await res.json()) as StaffUser[];
      return users.filter((u) => u.role !== "tenant");
    },
  });

  useEffect(() => {
    if (existing && blockId) {
      setName(existing.name || "");
      setAddress(existing.address || "");
      setNotes(existing.notes || "");
      setManagerUserId(existing.managerUserId || "");
      setUseType(existing.useType || "");
      setStatus(existing.status || "");
      setStoreys(existing.storeys != null ? String(existing.storeys) : "");
      setHeightMetres(
        existing.heightMetres != null && existing.heightMetres !== ""
          ? String(existing.heightMetres)
          : "",
      );
      setUprn(existing.uprn || "");
      setReference(existing.reference || "");
      setManagementStart(dateInputValue(existing.managementStart));
      setManagementEnd(dateInputValue(existing.managementEnd));
      setDutyholderNotes(existing.dutyholderNotes || "");
      setEmergencyContactsText(emergencyContactsToText(existing.emergencyContacts));
      setBaseline(
        buildSnapshot({
          name: existing.name || "",
          address: existing.address || "",
          notes: existing.notes || "",
          managerUserId: existing.managerUserId || "",
          useType: existing.useType || "",
          status: existing.status || "",
          storeys: existing.storeys != null ? String(existing.storeys) : "",
          heightMetres:
            existing.heightMetres != null && existing.heightMetres !== ""
              ? String(existing.heightMetres)
              : "",
          uprn: existing.uprn || "",
          reference: existing.reference || "",
          managementStart: dateInputValue(existing.managementStart),
          managementEnd: dateInputValue(existing.managementEnd),
          dutyholderNotes: existing.dutyholderNotes || "",
          emergencyContactsText: emergencyContactsToText(existing.emergencyContacts),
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
      setManagerUserId("");
      setUseType("");
      setStatus("active");
      setStoreys("");
      setHeightMetres("");
      setUprn("");
      setReference("");
      setManagementStart("");
      setManagementEnd("");
      setDutyholderNotes("");
      setEmergencyContactsText("");
      setSelectedTags([]);
      setBaseline(
        buildSnapshot({
          name: "",
          address: "",
          notes: "",
          managerUserId: "",
          useType: "",
          status: "active",
          storeys: "",
          heightMetres: "",
          uprn: "",
          reference: "",
          managementStart: "",
          managementEnd: "",
          dutyholderNotes: "",
          emergencyContactsText: "",
        }),
      );
    }
  }, [existing, blockId, isNew]);

  const currentSnapshot = buildSnapshot({
    name,
    address,
    notes,
    managerUserId,
    useType,
    status,
    storeys,
    heightMetres,
    uprn,
    reference,
    managementStart,
    managementEnd,
    dutyholderNotes,
    emergencyContactsText,
  });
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

  const buildPayload = (): BlockFormPayload => {
    const storeysNum = storeys.trim() === "" ? null : Number.parseInt(storeys, 10);
    const heightTrim = heightMetres.trim();
    return {
      name,
      address,
      notes: emptyToNull(notes),
      managerUserId: emptyToNull(managerUserId),
      useType: emptyToNull(useType),
      status: emptyToNull(status),
      storeys: Number.isFinite(storeysNum as number) ? (storeysNum as number) : null,
      heightMetres: heightTrim === "" ? null : heightTrim,
      uprn: emptyToNull(uprn),
      reference: emptyToNull(reference),
      managementStart: emptyToNull(managementStart),
      managementEnd: emptyToNull(managementEnd),
      dutyholderNotes: emptyToNull(dutyholderNotes),
      emergencyContacts: textToEmergencyContacts(emergencyContactsText),
    };
  };

  const createMutation = useMutation({
    mutationFn: async (data: BlockFormPayload) => {
      const res = await apiRequest("POST", "/api/blocks", data);
      const created = await res.json();
      if (selectedTags.length > 0 && created?.id) {
        await updateBlockTags(created.id, selectedTags);
      }
      return created;
    },
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: ["/api/blocks"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/block-management/portfolio-summary"] });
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
    mutationFn: async (data: BlockFormPayload & { id: string }) => {
      const { id, ...body } = data;
      await apiRequest("PATCH", `/api/blocks/${id}`, body);
      await updateBlockTags(id, selectedTags);
      return id;
    },
    onSuccess: async (id) => {
      await queryClient.invalidateQueries({ queryKey: ["/api/blocks"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/blocks", id] });
      await queryClient.invalidateQueries({ queryKey: ["/api/block-management/portfolio-summary"] });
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
    const payload = buildPayload();
    if (blockId) {
      updateMutation.mutate({ id: blockId, ...payload });
    } else {
      createMutation.mutate(payload);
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
              {blockId
                ? updateMutation.isPending
                  ? "Updating..."
                  : "Update Block"
                : createMutation.isPending
                  ? "Creating..."
                  : "Create Block"}
            </Button>
          </>
        }
      >
        <form id="block-form" onSubmit={handleSubmit} className="space-y-6">
          <FormSection title="Basics">
            <div className="grid gap-4 md:grid-cols-2">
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
              <div className="space-y-2">
                <Label htmlFor="reference">Reference</Label>
                <Input
                  id="reference"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="Internal reference code"
                  data-testid="input-block-reference"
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
              <div className="space-y-2">
                <Label htmlFor="uprn">UPRN</Label>
                <Input
                  id="uprn"
                  value={uprn}
                  onChange={(e) => setUprn(e.target.value)}
                  placeholder="Unique Property Reference Number"
                  data-testid="input-block-uprn"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="storeys">Storeys</Label>
                <Input
                  id="storeys"
                  type="number"
                  min={0}
                  max={200}
                  value={storeys}
                  onChange={(e) => setStoreys(e.target.value)}
                  placeholder="e.g. 6"
                  data-testid="input-block-storeys"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="heightMetres">Height (metres)</Label>
                <Input
                  id="heightMetres"
                  type="number"
                  min={0}
                  step="0.01"
                  value={heightMetres}
                  onChange={(e) => setHeightMetres(e.target.value)}
                  placeholder="e.g. 18.5"
                  data-testid="input-block-height-metres"
                />
              </div>
              <div className="space-y-2">
                <Label>Use type</Label>
                <Select value={useType || undefined} onValueChange={(v) => setUseType(v || "")}>
                  <SelectTrigger data-testid="select-block-use-type">
                    <SelectValue placeholder="Select use type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="residential">Residential</SelectItem>
                    <SelectItem value="mixed_use">Mixed use</SelectItem>
                    <SelectItem value="commercial">Commercial</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Status</Label>
                <Select value={status || undefined} onValueChange={(v) => setStatus(v || "")}>
                  <SelectTrigger data-testid="select-block-status">
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="mobilising">Mobilising</SelectItem>
                    <SelectItem value="archived">Archived</SelectItem>
                  </SelectContent>
                </Select>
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
            </div>
          </FormSection>

          <FormSection title="Management">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label>Block manager</Label>
                <UserSelect
                  users={staffUsers}
                  value={managerUserId}
                  onValueChange={setManagerUserId}
                  allowNone
                  noneLabel="Unassigned"
                  noneValue=""
                  placeholder="Search or select manager"
                  searchPlaceholder="Search team..."
                  data-testid="select-block-manager"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="managementStart">Management start</Label>
                <Input
                  id="managementStart"
                  type="date"
                  value={managementStart}
                  onChange={(e) => setManagementStart(e.target.value)}
                  data-testid="input-block-management-start"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="managementEnd">Management end</Label>
                <Input
                  id="managementEnd"
                  type="date"
                  value={managementEnd}
                  onChange={(e) => setManagementEnd(e.target.value)}
                  data-testid="input-block-management-end"
                />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="dutyholderNotes">Dutyholder notes</Label>
                <Textarea
                  id="dutyholderNotes"
                  value={dutyholderNotes}
                  onChange={(e) => setDutyholderNotes(e.target.value)}
                  placeholder="Dutyholder responsibilities and notes"
                  rows={3}
                  data-testid="input-block-dutyholder-notes"
                />
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="emergencyContacts">Emergency contacts</Label>
                <Textarea
                  id="emergencyContacts"
                  value={emergencyContactsText}
                  onChange={(e) => setEmergencyContactsText(e.target.value)}
                  placeholder={"One per line: Name | Role | Phone | Email"}
                  rows={3}
                  data-testid="input-block-emergency-contacts"
                />
              </div>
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
