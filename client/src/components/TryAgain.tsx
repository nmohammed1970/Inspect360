import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertCircle, Loader2, RotateCcw } from "lucide-react";
import { wasInterrupted } from "@shared/interruptedWork";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";

function TryAgain({ url, refresh, className }: { url: string; refresh: unknown[][]; className?: string }) {
  const { toast } = useToast();
  const retry = useMutation({
    mutationFn: () => apiRequest("POST", url),
    onSuccess: () => {
      toast({ title: "Started again", description: "This runs in the background, so you can carry on working." });
      return Promise.all(refresh.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    },
    onError: (error: Error) =>
      toast({ variant: "destructive", title: "Couldn't start it again", description: error.message }),
  });
  return (
    <Button size="sm" variant="outline" className={className} disabled={retry.isPending} onClick={() => retry.mutate()} data-testid="button-try-again">
      {retry.isPending ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="mr-1.5 h-3.5 w-3.5" />}
      Try again
    </Button>
  );
}

export const TryComparisonAgain = ({ reportId, className }: { reportId: string; className?: string }) => (
  <TryAgain url={`/api/comparison-reports/${reportId}/retry`} refresh={[["/api/comparison-reports"]]} className={className} />
);

/** Shown when the AI analysis of an inspection failed or was interrupted. */
export function AiAnalysisProblem({ inspectionId, compact, className }: { inspectionId: string; compact?: boolean; className?: string }) {
  const url = `/api/ai/analyze-inspection/${inspectionId}`;
  const { data } = useQuery<{ status: string; error: string | null }>({
    queryKey: [`${url}/status`],
    refetchInterval: (query) => (query.state.data?.status === "processing" ? 3000 : false),
  });
  if (data?.status !== "failed") return null;
  return (
    <div className={cn("rounded-md border border-destructive/20 bg-destructive/5 p-2", !compact && "rounded-xl p-4", className)} data-testid="ai-analysis-problem">
      <div className={cn("flex items-center gap-2 font-medium text-destructive", compact ? "text-xs" : "text-sm")}>
        <AlertCircle className="h-4 w-4 shrink-0" />
        {wasInterrupted(data.error) ? "AI analysis was interrupted" : "AI analysis failed"}
      </div>
      {data.error && <p className={cn("mt-1 text-muted-foreground", compact ? "text-xs" : "text-sm")}>{data.error}</p>}
      <TryAgain url={url} refresh={[[`${url}/status`]]} className="mt-2" />
    </div>
  );
}
