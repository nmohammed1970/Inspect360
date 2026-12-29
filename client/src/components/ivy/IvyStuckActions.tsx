import { useMutation, useQuery } from "@tanstack/react-query";
import { Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { cn } from "@/lib/utils";

type StuckJob = {
  id: string;
  title: string;
  jobType: string;
  status: string;
  errorMessage?: string | null;
};

/** Approved actions that failed or were held back, with a way to run them again. */
export function IvyStuckActions({ enabled, className }: { enabled: boolean; className?: string }) {
  const { toast } = useToast();
  const { data } = useQuery<StuckJob[]>({
    queryKey: ["/api/ivy/jobs", "stuck"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/jobs?stuck=1")).json(),
    enabled,
    refetchInterval: 20_000,
  });
  const retry = useMutation({
    mutationFn: async (id: string) => (await apiRequest("POST", `/api/ivy/jobs/${id}/retry`, {})).json(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/jobs"] });
      toast({ title: "Running it again", description: "This can take a few seconds." });
    },
    onError: (e: any) =>
      toast({ variant: "destructive", title: "Couldn't run it again", description: e.message }),
  });

  // An older server ignores ?stuck=1 and sends every job.
  const jobs = (Array.isArray(data) ? data : []).filter(
    (job) => job.jobType === "act" && ["failed", "dead_letter", "blocked", "waiting_approval"].includes(job.status),
  );
  if (!jobs.length) return null;

  return (
    <section
      className={cn("rounded-xl border bg-card/80 p-4 backdrop-blur", className)}
      data-testid="ivy-stuck-actions"
    >
      <h2 className="text-sm font-semibold">Actions that didn&apos;t go through</h2>
      <ul className="mt-2 divide-y">
        {jobs.slice(0, 10).map((job) => (
          <li key={job.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{job.title}</p>
              {job.errorMessage ? (
                <p className="text-xs text-muted-foreground">{job.errorMessage}</p>
              ) : null}
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={retry.isPending}
              onClick={() => retry.mutate(job.id)}
            >
              {retry.isPending && retry.variables === job.id ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
              )}
              Try again
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
