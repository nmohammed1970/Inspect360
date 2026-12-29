import { useMutation, useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/StatusBadge";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";

type Offer = {
  id: string;
  name: string;
  status: string;
  note: string | null;
  askedAt: string | null;
  replyBy: string | null;
  answeredAt: string | null;
};

const OUTCOME = {
  offered: ["info", "Waiting"],
  accepted: ["success", "Accepted"],
  rejected: ["critical", "Said no"],
  expired: ["warning", "No answer"],
  undelivered: ["critical", "Not reached"],
  closed: ["muted", "Not needed"],
} as const;

const at = (value: string) => new Date(value).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Who has been offered the job, what they said, and a button to ask again when nobody is left to wait for. */
export function JobOffers({ workOrderId }: { workOrderId: string }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const url = `/api/work-orders/${workOrderId}/offers`;
  const { data } = useQuery<{ canAskAgain: boolean; offers: Offer[] }>({
    queryKey: [url],
    enabled: ["owner", "clerk", "maintenance_admin"].includes(user?.role ?? ""),
    refetchInterval: 60_000,
    retry: false,
  });
  const askAgain = useMutation({
    mutationFn: () => apiRequest("POST", `${url}/ask-again`),
    onSuccess: () => toast({ title: "Offer sent" }),
    onError: (error: Error) => toast({ variant: "destructive", title: "Could not ask again", description: error.message }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: [url] }),
  });
  if (!Array.isArray(data?.offers) || (!data.offers.length && !data.canAskAgain)) return null;

  return (
    <div className="space-y-2 border-t pt-3" data-testid="job-offers">
      <h3 className="text-sm font-medium">Who has been asked</h3>
      {data.offers.length ? (
        <ul className="space-y-2">
          {data.offers.map((offer) => {
            const [tone, label] = OUTCOME[offer.status as keyof typeof OUTCOME] ?? OUTCOME.closed;
            return (
              <li key={offer.id} className="text-sm" data-testid={`job-offer-${offer.id}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 break-words font-medium">{offer.name}</span>
                  <StatusBadge tone={tone}>{label}</StatusBadge>
                </div>
                <p className="text-xs text-muted-foreground">
                  {offer.askedAt ? `Asked ${at(offer.askedAt)}` : ""}
                  {offer.status === "offered" && offer.replyBy ? `, reply by ${at(offer.replyBy)}` : ""}
                  {["accepted", "rejected"].includes(offer.status) && offer.answeredAt ? `, answered ${at(offer.answeredAt)}` : ""}
                </p>
                {offer.note ? <p className="break-words text-xs text-muted-foreground">{offer.note}</p> : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Nobody yet.</p>
      )}
      {data.canAskAgain ? (
        <Button size="sm" variant="outline" disabled={askAgain.isPending} onClick={() => askAgain.mutate()} data-testid="button-ask-again">
          {askAgain.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          {data.offers.length ? "Ask again" : "Ask the team"}
        </Button>
      ) : null}
    </div>
  );
}
