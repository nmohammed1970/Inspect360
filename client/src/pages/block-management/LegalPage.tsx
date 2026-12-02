import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Scale } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { BmEmptyState, BmPanel, BmSection } from "./BmSection";
import { BmBlockSelect, useBmBlockLabelMap, useBmBlocks } from "./BmBlockSelect";

export default function LegalPage() {
  const { toast } = useToast();
  const [blockId, setBlockId] = useState("");
  const [caseType, setCaseType] = useState("alteration_consent");
  const { data: blocks = [] } = useBmBlocks();
  const blockLabels = useBmBlockLabelMap(blocks);

  const { data: cases = [], refetch } = useQuery<any[]>({
    queryKey: ["/api/block-management/legal-cases", blockId],
    queryFn: async () => {
      const q = blockId ? `?blockId=${encodeURIComponent(blockId)}` : "";
      return (await apiRequest("GET", `/api/block-management/legal-cases${q}`)).json();
    },
  });

  const createMutation = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/legal-cases", { blockId, caseType }),
    onSuccess: () => {
      refetch();
      toast({ title: "Legal case created" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  return (
    <BmSection
      icon={Scale}
      title="Lease & legal"
      description="Case routing and lease register metadata. No automated legal conclusions."
      testId="page-bm-legal"
    >
      <BmPanel title="New case">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 items-end">
          <BmBlockSelect value={blockId} onValueChange={setBlockId} optional />
          <div className="space-y-2">
            <Label>Type</Label>
            <Input value={caseType} onChange={(e) => setCaseType(e.target.value)} />
          </div>
          <Button disabled={!blockId} onClick={() => createMutation.mutate()} className="w-full sm:w-auto">
            Create case
          </Button>
        </div>
      </BmPanel>

      {cases.length === 0 ? (
        <BmEmptyState
          icon={Scale}
          title="No legal cases"
          description="Create a case against a block to track consent, disputes, or lease matters."
        />
      ) : (
        <div className="space-y-2">
          {cases.map((c) => (
            <Card key={c.id} className="rounded-lg border-border/80 shadow-sm">
              <CardContent className="py-3.5 px-4 text-sm flex flex-col gap-1 sm:flex-row sm:justify-between">
                <span className="font-medium">
                  {c.caseType} · {c.status}
                </span>
                <span className="text-muted-foreground text-xs sm:text-sm">
                  {blockLabels.get(c.blockId) || c.blockId || "—"}
                </span>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </BmSection>
  );
}
