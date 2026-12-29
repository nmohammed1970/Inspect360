import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient, type ApiError } from "@/lib/queryClient";

type Sharing = {
  sharedAt: string | null;
  blocker: string | null;
  tenants: Array<{ id: string; name: string; leaseStartDate: string | null; leaseEndDate: string | null; suggested: boolean; shared: boolean }>;
};

const day = (value: string) => new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const lease = ({ leaseStartDate: from, leaseEndDate: to }: Sharing["tenants"][number]) =>
  !from && !to ? "No tenancy dates" : `${from ? day(from) : "Start not set"} to ${to ? day(to) : "ongoing"}`;

/** Staff decide when a tenant can see the report, and which tenants. */
export function ComparisonShareCard({ reportId, tenantSigned }: { reportId: string; tenantSigned: boolean }) {
  const { toast } = useToast();
  const url = `/api/comparison-reports/${reportId}/share`;
  // Under the report's own key, so that saving an item also refreshes this.
  const { data, error } = useQuery<Sharing, ApiError>({ queryKey: ["/api/comparison-reports", reportId, "share"] });
  const [chosen, setChosen] = useState<string[] | null>(null);

  const change = useMutation<Sharing, ApiError, string[] | null>({
    mutationFn: async (tenantIds) =>
      (await (tenantIds ? apiRequest("POST", url, { tenantIds }) : apiRequest("DELETE", url))).json(),
    onSuccess: (_, tenantIds) => {
      void queryClient.invalidateQueries({ queryKey: ["/api/comparison-reports"] });
      setChosen(null);
      toast({
        title: tenantIds ? "Shared with the tenant" : "No longer shared",
        description: tenantIds ? "They can now read the report, ask questions and sign it." : "The tenant can no longer open this report.",
      });
    },
    onError: (e) => toast({ variant: "destructive", title: "That did not work", description: e.message }),
  });

  if (error) return <p role="alert" className="text-sm text-destructive">{error.message}</p>;
  if (!data) return null;
  const sharedWith = data.tenants.filter((t) => t.shared);
  const shared = Boolean(data.sharedAt);
  const open = () => setChosen(data.tenants.filter((t) => (shared ? t.shared : t.suggested)).map((t) => t.id));
  const canShare = !data.blocker || tenantSigned;

  return (
    <Card data-testid="card-share-report">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {shared ? <Eye className="h-5 w-5" /> : <EyeOff className="h-5 w-5" />}
          {shared ? "Shared with the tenant" : "Not shared with the tenant"}
        </CardTitle>
        <CardDescription>
          {shared
            ? `${sharedWith.map((t) => t.name).join(", ") || "The tenant"} can see this report since ${day(data.sharedAt!)}.`
            : "Only your team can see this report until you share it."}
        </CardDescription>
      </CardHeader>
      {shared && tenantSigned ? null : (
        <CardContent className="space-y-3">
          {!shared && !canShare ? <p className="text-sm" data-testid="text-share-blocker">{data.blocker}</p> : null}
          {!data.tenants.length ? <p className="text-sm">No tenant is linked to this property. Add the tenancy first.</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button
              variant={shared ? "outline" : "default"}
              disabled={!canShare || !data.tenants.length || change.isPending}
              onClick={open}
              data-testid="button-share-report"
            >
              {shared ? "Change who can see it" : "Share with tenant"}
            </Button>
            {shared ? (
              <Button variant="outline" disabled={change.isPending} onClick={() => change.mutate(null)} data-testid="button-stop-sharing">
                Stop sharing
              </Button>
            ) : null}
          </div>
        </CardContent>
      )}

      <Dialog open={chosen !== null} onOpenChange={(next) => !next && setChosen(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Who should see this report?</DialogTitle>
            <DialogDescription>
              Choose the tenants who moved out. They get a notification, and a text message if SMS is on.
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-72 space-y-2 overflow-y-auto">
            {data.tenants.map((tenant) => (
              <li key={tenant.id}>
                <label className="flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm">
                  <Checkbox
                    checked={chosen?.includes(tenant.id) ?? false}
                    onCheckedChange={(on) =>
                      setChosen((ids) => (on ? [...(ids ?? []), tenant.id] : (ids ?? []).filter((id) => id !== tenant.id)))
                    }
                  />
                  <span className="min-w-0">
                    <span className="block font-medium">{tenant.name}</span>
                    <span className="block text-muted-foreground">
                      {lease(tenant)}
                      {tenant.suggested ? " · tenant at check-out" : ""}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="outline" onClick={() => setChosen(null)}>Cancel</Button>
            <Button disabled={!chosen?.length || change.isPending} onClick={() => chosen && change.mutate(chosen)} data-testid="button-confirm-share">
              {shared ? "Save" : "Share report"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
