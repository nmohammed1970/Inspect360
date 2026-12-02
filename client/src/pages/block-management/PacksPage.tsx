import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { BarChart3 } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { BmEmptyState, BmPanel, BmSection } from "./BmSection";
import { BmBlockSelect } from "./BmBlockSelect";

export default function PacksPage() {
  const { toast } = useToast();
  const [title, setTitle] = useState("Monthly board pack");
  const [blockId, setBlockId] = useState("");

  const { data: packs = [], refetch } = useQuery<any[]>({
    queryKey: ["/api/block-management/packs"],
    queryFn: async () => (await apiRequest("GET", "/api/block-management/packs")).json(),
  });

  const createMutation = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/packs", {
        title,
        blockId: blockId || null,
        audience: "directors",
      }),
    onSuccess: () => {
      refetch();
      toast({ title: "Draft pack created" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const act = useMutation({
    mutationFn: async ({ id, action }: { id: string; action: "approve" | "publish" }) =>
      apiRequest("POST", `/api/block-management/packs/${id}/${action}`, {}),
    onSuccess: () => {
      refetch();
      toast({ title: "Pack updated" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  return (
    <BmSection
      icon={BarChart3}
      title="Client packs"
      description="Draft snapshots from portfolio KPIs. Publish freezes the snapshot so later job changes do not rewrite it."
      testId="page-bm-packs"
    >
      <BmPanel title="New draft">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 items-end">
          <div className="space-y-2">
            <Label>Title</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <BmBlockSelect
            value={blockId}
            onValueChange={setBlockId}
            label="Block (optional)"
            optional
          />
          <Button onClick={() => createMutation.mutate()} className="w-full sm:w-auto">
            Generate draft
          </Button>
        </div>
      </BmPanel>

      {packs.length === 0 ? (
        <BmEmptyState
          icon={BarChart3}
          title="No packs yet"
          description="Generate a draft board pack, then approve and publish when ready."
        />
      ) : (
        <div className="space-y-2">
          {packs.map((p) => (
            <Card key={p.id} className="rounded-lg border-border/80 shadow-sm">
              <CardContent className="py-3.5 px-4 space-y-3 text-sm">
                <div className="flex justify-between gap-2 items-start">
                  <span className="font-medium">{p.title}</span>
                  <Badge className="capitalize shrink-0">{p.status}</Badge>
                </div>
                <div className="flex flex-wrap gap-2">
                  {p.status === "draft" || p.status === "review" ? (
                    <Button size="sm" variant="outline" onClick={() => act.mutate({ id: p.id, action: "approve" })}>
                      Approve
                    </Button>
                  ) : null}
                  {p.status === "approved" ? (
                    <Button size="sm" onClick={() => act.mutate({ id: p.id, action: "publish" })}>
                      Publish
                    </Button>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </BmSection>
  );
}
