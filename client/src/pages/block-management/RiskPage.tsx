import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ShieldAlert } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { BmEmptyState, BmPanel, BmSection } from "./BmSection";
import { BmBlockSelect } from "./BmBlockSelect";
import { formGrid2 } from "@/lib/responsive";

export default function RiskPage() {
  const { toast } = useToast();
  const [blockId, setBlockId] = useState("");
  const [policyRef, setPolicyRef] = useState("");
  const [hazard, setHazard] = useState("");

  const { data: policies = [], refetch: refetchPolicies } = useQuery<any[]>({
    queryKey: ["/api/block-management/insurance/policies", blockId],
    queryFn: async () => {
      const q = blockId ? `?blockId=${encodeURIComponent(blockId)}` : "";
      return (await apiRequest("GET", `/api/block-management/insurance/policies${q}`)).json();
    },
  });

  const { data: risks = [], refetch: refetchRisks } = useQuery<any[]>({
    queryKey: ["/api/block-management/risk", blockId],
    queryFn: async () => {
      const q = blockId ? `?blockId=${encodeURIComponent(blockId)}` : "";
      return (await apiRequest("GET", `/api/block-management/risk${q}`)).json();
    },
  });

  const addPolicy = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/insurance/policies", { blockId, policyRef }),
    onSuccess: () => {
      refetchPolicies();
      toast({ title: "Policy added" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const addRisk = useMutation({
    mutationFn: async () =>
      apiRequest("POST", "/api/block-management/risk", { blockId, hazard, likelihood: 2, impact: 3 }),
    onSuccess: () => {
      refetchRisks();
      toast({ title: "Risk logged" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  return (
    <BmSection
      icon={ShieldAlert}
      title="Insurance & risk"
      description="Policies, incidents, claims, and risk register. Claims stay open independently of linked Maintenance jobs."
      testId="page-bm-risk"
    >
      <BmPanel title="Block context">
        <BmBlockSelect value={blockId} onValueChange={setBlockId} optional />
      </BmPanel>

      {!blockId ? (
        <BmEmptyState
          icon={ShieldAlert}
          title="Select a block"
          description="Choose a block to manage policies and the risk register."
        />
      ) : (
        <div className={formGrid2}>
          <BmPanel title="Add policy">
            <div className="space-y-3">
              <Input
                placeholder="Policy ref"
                value={policyRef}
                onChange={(e) => setPolicyRef(e.target.value)}
              />
              <Button disabled={!policyRef} onClick={() => addPolicy.mutate()}>
                Save policy
              </Button>
              <div className="space-y-1.5 text-sm pt-1">
                {policies.length === 0 ? (
                  <p className="text-muted-foreground text-xs">No policies yet.</p>
                ) : (
                  policies.map((p) => (
                    <div key={p.id} className="rounded-md border border-border/70 px-3 py-2">
                      {p.policyRef} · {p.status}
                    </div>
                  ))
                )}
              </div>
            </div>
          </BmPanel>
          <BmPanel title="Risk register">
            <div className="space-y-3">
              <Input placeholder="Hazard" value={hazard} onChange={(e) => setHazard(e.target.value)} />
              <Button disabled={!hazard} onClick={() => addRisk.mutate()}>
                Add risk
              </Button>
              <div className="space-y-1.5 text-sm pt-1">
                {risks.length === 0 ? (
                  <p className="text-muted-foreground text-xs">No risks logged.</p>
                ) : (
                  risks.map((r) => (
                    <div key={r.id} className="rounded-md border border-border/70 px-3 py-2">
                      {r.hazard} · L{r.likelihood}/I{r.impact}
                    </div>
                  ))
                )}
              </div>
            </div>
          </BmPanel>
        </div>
      )}
    </BmSection>
  );
}
