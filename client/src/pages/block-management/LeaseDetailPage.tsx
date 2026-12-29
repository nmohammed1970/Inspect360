import { SHORT_DATE } from "@/lib/dates";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRoute } from "wouter";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FileText } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { ContextualLink } from "@/navigation";
import { BmFacts, BmPanel, BmSection } from "./BmSection";

export default function LeaseDetailPage() {
  const { toast } = useToast();
  const [, params] = useRoute("/block-management/legal/leases/:leaseId");
  const leaseId = params?.leaseId || "";
  const [verifiedClause, setVerifiedClause] = useState("");
  const [demise, setDemise] = useState("");

  const { data: lease, refetch, isLoading } = useQuery<any>({
    queryKey: ["/api/block-management/leases", leaseId],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/leases/${leaseId}`)).json(),
    enabled: !!leaseId,
  });

  const save = useMutation({
    mutationFn: async (body: Record<string, unknown>) =>
      apiRequest("PATCH", `/api/block-management/leases/${leaseId}`, body),
    onSuccess: () => {
      refetch();
      toast({ title: "Lease updated" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  if (isLoading || !lease) {
    return (
      <BmSection icon={FileText} title="Lease register" description="Loading…">
        <p className="text-sm text-muted-foreground">Loading lease…</p>
      </BmSection>
    );
  }

  return (
    <BmSection
      icon={FileText}
      title={lease.unitLabel || "Lease detail"}
      description="Only rely on clauses marked as verified. Text read automatically stays unverified until someone checks it."
    >
      <ContextualLink
        href="/block-management/legal"
        fromLabel="Lease"
        trail={[
          { href: "/block-management", label: "Block Management" },
          { href: "/block-management/legal", label: "Lease & legal" },
        ]}
      >
        ← Lease & legal
      </ContextualLink>

      <BmPanel title="Register">
        <div className="grid gap-3 sm:grid-cols-2 text-sm">
          <div>
            <Label>Parties</Label>
            <BmFacts value={lease.partiesJson} />
          </div>
          <div>
            <Label>Term</Label>
            <p>
              {lease.startAt ? new Date(lease.startAt).toLocaleDateString("en-GB", SHORT_DATE) : "—"} ·{" "}
              {lease.termMonths ?? "—"} months
            </p>
          </div>
          <div className="sm:col-span-2">
            <Label>Demise</Label>
            <Textarea
              defaultValue={lease.demiseSummary || ""}
              onChange={(e) => setDemise(e.target.value)}
              rows={2}
            />
          </div>
          <div className="sm:col-span-2">
            <Label>Schedules</Label>
            <BmFacts value={lease.schedulesJson} />
          </div>
          <div className="sm:col-span-2">
            <Label>Restrictions</Label>
            <BmFacts value={lease.restrictionsJson} />
          </div>
          <div className="sm:col-span-2">
            <Label>Extraction draft (unverified)</Label>
            <BmFacts value={lease.extractionDraftJson} />
          </div>
        </div>
        <div className="mt-3 flex justify-end">
          <Button onClick={() => save.mutate({ demiseSummary: demise || lease.demiseSummary })}>
            Save demise
          </Button>
        </div>
      </BmPanel>

      <BmPanel title="Verify clause">
        <div className="flex gap-2">
          <Input
            value={verifiedClause}
            onChange={(e) => setVerifiedClause(e.target.value)}
            placeholder="Clause text to mark verified"
          />
          <Button
            disabled={!verifiedClause}
            onClick={() =>
              save.mutate({
                verifiedClausesJson: [
                  ...((lease.verifiedClausesJson as any[]) || []),
                  { clause: verifiedClause, verified: true, source: "manual_review" },
                ],
              })
            }
          >
            Verify
          </Button>
        </div>
        <ul className="mt-3 space-y-1 text-sm">
          {((lease.verifiedClausesJson as any[]) || []).map((c, i) => (
            <li key={i}>
              ✓ {c.clause} {c.source ? `(${c.source})` : ""}
            </li>
          ))}
        </ul>
      </BmPanel>
    </BmSection>
  );
}
