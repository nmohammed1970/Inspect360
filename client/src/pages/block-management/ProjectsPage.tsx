import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { FolderKanban } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { BmEmptyState, BmPanel, BmSection } from "./BmSection";
import { BmBlockSelect, useBmBlockLabelMap, useBmBlocks } from "./BmBlockSelect";

export default function ProjectsPage() {
  const { toast } = useToast();
  const [blockId, setBlockId] = useState("");
  const [title, setTitle] = useState("");
  const [scope, setScope] = useState("");
  const [estimatedCost, setEstimatedCost] = useState("");
  const { data: blocks = [] } = useBmBlocks();
  const blockLabels = useBmBlockLabelMap(blocks);

  const { data: projects = [], refetch } = useQuery<any[]>({
    queryKey: ["/api/block-management/projects"],
    queryFn: async () => (await apiRequest("GET", "/api/block-management/projects")).json(),
  });

  const createMutation = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/projects", {
        blockId,
        title,
        scope,
        estimatedCost: estimatedCost || null,
        consultationRequired: true,
      }),
    onSuccess: () => {
      refetch();
      toast({ title: "Project created" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const act = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: string }) =>
      apiRequest("POST", `/api/block-management/projects/${id}/${action}`, {}),
    onSuccess: () => {
      refetch();
      toast({ title: "Updated" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  return (
    <BmSection
      icon={FolderKanban}
      title="Major works & Section 20"
      description="Award is gated on legal + finance approvals. Consultation deadlines are flagged, never auto-approved."
      testId="page-bm-projects"
    >
      <BmPanel title="Create project" description="Not legal advice — gates enforce process only.">
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <BmBlockSelect value={blockId} onValueChange={setBlockId} />
            <div className="space-y-2">
              <Label>Title</Label>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Estimated cost</Label>
              <Input
                value={estimatedCost}
                onChange={(e) => setEstimatedCost(e.target.value)}
                placeholder="96000.00"
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label>Scope</Label>
            <Textarea value={scope} onChange={(e) => setScope(e.target.value)} rows={2} />
          </div>
          <Button disabled={!blockId || !title} onClick={() => createMutation.mutate()}>
            Create
          </Button>
        </div>
      </BmPanel>

      {projects.length === 0 ? (
        <BmEmptyState
          icon={FolderKanban}
          title="No major works yet"
          description="Create a project to track consultation, legal and finance gates before award."
        />
      ) : (
        <div className="space-y-2">
          {projects.map((p) => (
            <Card key={p.id} className="rounded-lg border-border/80 shadow-sm">
              <CardContent className="py-3.5 px-4 space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:justify-between sm:items-start">
                  <div className="min-w-0">
                    <div className="font-medium text-sm">{p.title}</div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      {blockLabels.get(p.blockId) || p.blockId}
                    </div>
                  </div>
                  <Badge className="capitalize w-fit shrink-0">{String(p.stage || "").replace(/_/g, " ")}</Badge>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => act.mutate({ id: p.id, action: "legal-approve" })}>
                    Legal approve
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => act.mutate({ id: p.id, action: "finance-approve" })}>
                    Finance approve
                  </Button>
                  <Button size="sm" onClick={() => act.mutate({ id: p.id, action: "award" })}>
                    Award
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </BmSection>
  );
}
