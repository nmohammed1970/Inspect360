import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PoundSterling } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { BmEmptyState, BmPanel, BmSection } from "./BmSection";
import { BmBlockSelect, useBmBlockLabelMap, useBmBlocks } from "./BmBlockSelect";

function defaultImportJson(blockId: string) {
  return JSON.stringify(
    [
      {
        blockId: blockId || "SELECT_A_BLOCK",
        periodLabel: "FY2026",
        category: "Cleaning",
        budgetAmount: "18000.00",
        actualAmount: "17600.00",
        sourceId: "sc-1",
        sourceVersion: "1",
      },
    ],
    null,
    2,
  );
}

export default function FinancePage() {
  const { toast } = useToast();
  const [blockId, setBlockId] = useState("");
  const [jsonLines, setJsonLines] = useState(defaultImportJson(""));
  const [lastBatchId, setLastBatchId] = useState<string | null>(null);
  const { data: blocks = [] } = useBmBlocks();
  const blockLabels = useBmBlockLabelMap(blocks);

  const { data: variance } = useQuery<any>({
    queryKey: ["/api/block-management/finance/variance"],
    queryFn: async () => (await apiRequest("GET", "/api/block-management/finance/variance")).json(),
  });

  const { data: budgets = [], refetch } = useQuery<any[]>({
    queryKey: ["/api/block-management/finance/budgets"],
    queryFn: async () => (await apiRequest("GET", "/api/block-management/finance/budgets")).json(),
  });

  const applyBlockToJson = (nextBlockId: string) => {
    setBlockId(nextBlockId);
    try {
      const parsed = JSON.parse(jsonLines);
      if (Array.isArray(parsed)) {
        setJsonLines(
          JSON.stringify(
            parsed.map((line) => ({ ...line, blockId: nextBlockId || line.blockId })),
            null,
            2,
          ),
        );
        return;
      }
    } catch {
      /* fall through */
    }
    setJsonLines(defaultImportJson(nextBlockId));
  };

  const importMutation = useMutation({
    mutationFn: async () => {
      const lines = JSON.parse(jsonLines);
      return (await apiRequest("POST", "/api/block-management/finance/import-budgets", { lines })).json();
    },
    onSuccess: (r) => {
      setLastBatchId(r.batchId);
      refetch();
      toast({ title: `Imported ${r.inserted}, errors ${r.errors?.length || 0}` });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const commitMutation = useMutation({
    mutationFn: async () =>
      apiRequest("POST", `/api/block-management/finance/batches/${lastBatchId}/commit`, {}),
    onSuccess: () => {
      refetch();
      toast({ title: "Batch committed" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  return (
    <BmSection
      icon={PoundSterling}
      title="Service charge finance"
      description="Read-only import and oversight. Never writes Rent Manager. Native demands stay Stage 4 gated."
      testId="page-bm-finance"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="rounded-lg border-border/80 shadow-sm">
          <CardContent className="p-4 sm:p-5">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Portfolio variance
            </p>
            <p className="mt-2 text-lg font-semibold tracking-tight">
              {variance?.budgetVarianceStatus || "Unavailable"}
            </p>
            {variance?.budgetVariance != null ? (
              <p className="mt-1 text-sm text-muted-foreground">Variance {variance.budgetVariance}</p>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">
                Commit an SC import batch to unlock variance.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <BmPanel
        title="Import budget lines"
        description="Pick a block to fill JSON, stage the import, then commit the batch."
      >
        <div className="space-y-3">
          <BmBlockSelect
            value={blockId}
            onValueChange={applyBlockToJson}
            label="Fill block into JSON"
            optional
          />
          <div className="space-y-2">
            <Label>Lines array</Label>
            <Textarea
              rows={8}
              value={jsonLines}
              onChange={(e) => setJsonLines(e.target.value)}
              className="font-mono text-xs md:text-sm"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => importMutation.mutate()}>Stage import</Button>
            <Button variant="outline" disabled={!lastBatchId} onClick={() => commitMutation.mutate()}>
              Commit batch
            </Button>
          </div>
        </div>
      </BmPanel>

      {budgets.length === 0 ? (
        <BmEmptyState
          icon={PoundSterling}
          title="No committed budgets"
          description="Stage and commit an import to see budget lines and unlock portfolio variance."
        />
      ) : (
        <div className="space-y-2">
          {budgets.map((b) => (
            <Card key={b.id} className="rounded-lg border-border/80 shadow-sm">
              <CardContent className="py-3.5 px-4 text-sm flex flex-col gap-1 sm:flex-row sm:justify-between">
                <span>
                  <span className="font-medium">{b.category}</span>
                  <span className="text-muted-foreground">
                    {" "}
                    · {b.periodLabel} · {blockLabels.get(b.blockId) || b.blockId}
                  </span>
                </span>
                <span className="text-muted-foreground text-xs sm:text-sm">
                  budget {b.budgetAmount} / actual {b.actualAmount || "—"} · {b.approvalStatus}
                </span>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </BmSection>
  );
}
