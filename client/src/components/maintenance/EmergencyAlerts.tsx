import { useMutation, useQuery } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";

type Emergency = {
  id: string;
  maintenanceRequestId: string;
  title: string;
  place: string;
  description?: string | null;
  reportedBy?: string;
  reporterPhone?: string | null;
  reportedAt: string;
  status: string;
  told: string[];
  notReached: string[];
  acknowledgedBy: string | null;
};

const KEY = ["/api/maintenance/emergencies"];

/** Dangerous reports from tenants, until someone says they are dealing with them. */
export function EmergencyAlerts() {
  const { toast } = useToast();
  const { data } = useQuery<Emergency[]>({ queryKey: KEY, refetchInterval: 30_000, retry: false });
  const take = useMutation({
    mutationFn: (id: string) => apiRequest("POST", `/api/maintenance/emergencies/${id}/acknowledge`),
    onSuccess: () => toast({ title: "Thank you", description: "Nobody else will be alerted about this." }),
    onError: (error: Error) => toast({ title: "Not recorded", description: error.message, variant: "destructive" }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
  if (!Array.isArray(data) || !data.length) return null;

  return (
    <div className="space-y-2" data-testid="emergency-alerts">
      {data.map((e) => {
        const taken = !!e.acknowledgedBy;
        const Icon = taken ? CheckCircle2 : AlertTriangle;
        return (
          <div
            key={e.id}
            role={taken ? undefined : "alert"}
            data-testid={`emergency-${e.maintenanceRequestId}`}
            className={`flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center ${
              taken ? "border-border bg-card/80" : "border-destructive/40 bg-destructive/10"
            }`}
          >
            <Icon className={`h-5 w-5 shrink-0 ${taken ? "text-muted-foreground" : "text-destructive"}`} aria-hidden />
            <div className="min-w-0 flex-1 text-sm">
              <p className="break-words font-semibold text-foreground">{taken ? e.title : `Emergency: ${e.title}`}</p>
              <p className="text-muted-foreground">
                {[e.place, `reported ${formatDistanceToNow(new Date(e.reportedAt), { addSuffix: true })}`].filter(Boolean).join(" · ")}
              </p>
              {e.description ? <p className="line-clamp-3 whitespace-pre-wrap break-words">{e.description}</p> : null}
              {e.reportedBy ? (
                <p>
                  Reported by {e.reportedBy}
                  {e.reporterPhone ? <> · <a className="underline" href={`tel:${e.reporterPhone.replace(/[^+\d]/g, "")}`}>{e.reporterPhone}</a></> : null}
                </p>
              ) : null}
              {taken ? (
                <p>{e.acknowledgedBy} is dealing with this.</p>
              ) : (
                <>
                  {e.status === "unacknowledged" ? <p className="font-medium text-destructive">Everyone has been tried and nobody has confirmed.</p> : null}
                  {e.told.length ? <p>Alerted: {e.told.join(", ")}</p> : null}
                  {e.notReached.length ? <p>Could not reach: {e.notReached.join(", ")}</p> : null}
                </>
              )}
            </div>
            {taken ? null : (
              <Button variant="destructive" size="sm" disabled={take.isPending} onClick={() => take.mutate(e.id)} data-testid={`button-take-emergency-${e.id}`}>
                I'm dealing with this
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}
