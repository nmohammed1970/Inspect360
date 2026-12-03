import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Wrench } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { BmEmptyState, BmPanel, BmSection } from "./BmSection";
import { BmBlockSelect, useBmBlockLabelMap, useBmBlocks } from "./BmBlockSelect";
import { Link } from "wouter";

export default function PpmPage() {
  const { toast } = useToast();
  const [blockId, setBlockId] = useState("");
  const [title, setTitle] = useState("");
  const [startAt, setStartAt] = useState("");
  const [ownerUserId, setOwnerUserId] = useState("");
  const { data: blocks = [] } = useBmBlocks();
  const blockLabels = useBmBlockLabelMap(blocks);

  const { data: plans = [], refetch } = useQuery<any[]>({
    queryKey: ["/api/block-management/ppm", blockId],
    queryFn: async () => {
      const q = blockId ? `?blockId=${encodeURIComponent(blockId)}` : "";
      return (await apiRequest("GET", `/api/block-management/ppm${q}`)).json();
    },
  });

  const createMutation = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/ppm", {
        blockId,
        title,
        startAt,
        recurrence: "monthly",
        ownerUserId: ownerUserId || undefined,
      }),
    onSuccess: () => {
      refetch();
      toast({ title: "PPM plan created" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const runMutation = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/block-management/ppm/run", {})).json(),
    onSuccess: (r) => toast({ title: `Emitted ${r.emitted?.length || 0} job(s)` }),
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  return (
    <BmSection
      icon={Wrench}
      title="PPM plans"
      description="Recurring orchestration creates canonical Maintenance requests once per occurrence. Job detail stays in Maintenance."
      testId="page-bm-ppm"
      actions={
        <Button variant="outline" onClick={() => runMutation.mutate()}>
          Run emitter
        </Button>
      }
    >
      <BmPanel title="New plan" description="Owner user ID is required for the emitter to create jobs.">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <BmBlockSelect value={blockId} onValueChange={setBlockId} optional />
          <div className="space-y-2">
            <Label>Title</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Start</Label>
            <Input type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Owner user ID</Label>
            <Input
              value={ownerUserId}
              onChange={(e) => setOwnerUserId(e.target.value)}
              placeholder="Required for emitter"
            />
          </div>
          <div className="flex items-end">
            <Button
              className="w-full"
              disabled={!blockId || !title || !startAt || !ownerUserId}
              onClick={() => createMutation.mutate()}
            >
              Create
            </Button>
          </div>
        </div>
      </BmPanel>

      {plans.length === 0 ? (
        <BmEmptyState
          icon={Wrench}
          title="No PPM plans"
          description="Create a plan for a block, then run the emitter to open Maintenance jobs."
        />
      ) : (
        <div className="space-y-2">
          {plans.map((p) => (
            <Card key={p.id} className="rounded-lg border-border/80 shadow-sm">
              <CardContent className="py-3.5 px-4 text-sm flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="min-w-0">
                  <span className="font-medium">{p.title}</span>
                  <span className="text-muted-foreground">
                    {" "}
                    · {p.recurrence} · {blockLabels.get(p.blockId) || p.blockId}
                  </span>
                </span>
                <Link
                  href={`/maintenance?blockId=${encodeURIComponent(p.blockId)}`}
                  className="text-primary text-sm hover:underline shrink-0"
                >
                  Open jobs
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </BmSection>
  );
}
