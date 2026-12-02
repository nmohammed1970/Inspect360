import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Users } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { BmEmptyState, BmPanel, BmSection } from "./BmSection";
import { BmBlockSelect } from "./BmBlockSelect";
import { Link } from "wouter";

type Stakeholder = {
  id: string;
  role: string;
  contactId?: string | null;
  userId?: string | null;
  propertyId?: string | null;
  verificationStatus: string;
  portalScope?: string | null;
};

export default function PeopleDirectoryPage() {
  const { toast } = useToast();
  const [blockId, setBlockId] = useState("");
  const [role, setRole] = useState("leaseholder");
  const [contactId, setContactId] = useState("");
  const [portalScope, setPortalScope] = useState("none");

  const { data: stakeholders = [], refetch } = useQuery<Stakeholder[]>({
    queryKey: ["/api/block-management/stakeholders", blockId],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/blocks/${blockId}/stakeholders`)).json(),
    enabled: !!blockId,
  });

  const createMutation = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/stakeholders", {
        blockId,
        role,
        contactId: contactId || null,
        portalScope,
        verificationStatus: "unverified",
      }),
    onSuccess: () => {
      refetch();
      toast({ title: "Stakeholder linked" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  return (
    <BmSection
      icon={Users}
      title="People & stakeholders"
      description="Roles on top of Contacts / tenancies. Cases stay in Communications Hub."
      testId="page-bm-people"
      actions={
        blockId ? (
          <Link href={`/communications?blockId=${encodeURIComponent(blockId)}`}>
            <Button variant="outline">Hub cases for block</Button>
          </Link>
        ) : null
      }
    >
      <BmPanel title="Select block" description="Search by alphanumeric code or name.">
        <BmBlockSelect value={blockId} onValueChange={setBlockId} />
      </BmPanel>

      {blockId ? (
        <BmPanel title="Link stakeholder" description="Attach a contact role to this block.">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-2">
              <Label>Role</Label>
              <Select value={role} onValueChange={setRole}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="leaseholder">Leaseholder</SelectItem>
                  <SelectItem value="occupier">Occupier</SelectItem>
                  <SelectItem value="director">Director</SelectItem>
                  <SelectItem value="freeholder">Freeholder</SelectItem>
                  <SelectItem value="agent">Agent</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Contact ID</Label>
              <Input value={contactId} onChange={(e) => setContactId(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Portal scope</Label>
              <Select value={portalScope} onValueChange={setPortalScope}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  <SelectItem value="unit">Unit</SelectItem>
                  <SelectItem value="block">Block</SelectItem>
                  <SelectItem value="director">Director</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-end">
              <Button
                className="w-full"
                onClick={() => createMutation.mutate()}
                disabled={!contactId}
              >
                Link stakeholder
              </Button>
            </div>
          </div>
        </BmPanel>
      ) : null}

      {!blockId ? (
        <BmEmptyState
          icon={Users}
          title="Choose a block"
          description="Select a block to view and manage stakeholders."
        />
      ) : stakeholders.length === 0 ? (
        <BmEmptyState
          icon={Users}
          title="No stakeholders yet"
          description="Link a contact with a role to start the directory for this block."
        />
      ) : (
        <div className="space-y-2">
          {stakeholders.map((s) => (
            <Card key={s.id} className="rounded-lg border-border/80 shadow-sm">
              <CardContent className="py-3.5 px-4 text-sm flex flex-col gap-1 sm:flex-row sm:justify-between">
                <span className="font-medium capitalize">
                  {s.role} · contact {s.contactId || "—"} · unit {s.propertyId || "block"}
                </span>
                <span className="text-muted-foreground text-xs sm:text-sm">
                  {s.verificationStatus} · portal {s.portalScope || "none"}
                </span>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </BmSection>
  );
}
