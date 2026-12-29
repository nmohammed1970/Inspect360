import { SHORT_DATE } from "@/lib/dates";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRoute } from "wouter";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ShieldAlert } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { StatusBadge } from "@/components/StatusBadge";
import { ContextualLink } from "@/navigation";
import { BmListCard, BmListSection, BmMetaChip, BmPanel, BmSection } from "./BmSection";

export default function RiskRecordDetailPage() {
  const { toast } = useToast();
  const [, params] = useRoute("/block-management/risk/:recordId");
  const recordId = params?.recordId || "";
  const [kind, id] = recordId.includes(":")
    ? (recordId.split(":") as [string, string])
    : ["risk", recordId];
  const [settlementRef, setSettlementRef] = useState("");
  const [decision, setDecision] = useState("");
  const [fileUrl, setFileUrl] = useState("");

  const { data, refetch, isLoading } = useQuery<any>({
    queryKey: ["/api/block-management/risk/records", kind, id],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/risk/records/${kind}/${id}`)).json(),
    enabled: !!id && !!kind,
  });

  const act = useMutation({
    mutationFn: async ({ method, path, body }: { method: string; path: string; body?: unknown }) =>
      apiRequest(method, path, body),
    onSuccess: () => {
      refetch();
      toast({ title: "Updated" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const record = data?.record;
  if (isLoading || !record) {
    return (
      <BmSection icon={ShieldAlert} title="Insurance / risk record" description="Loading…">
        <p className="text-sm text-muted-foreground">Loading…</p>
      </BmSection>
    );
  }

  return (
    <BmSection
      icon={ShieldAlert}
      title={
        kind === "policy"
          ? record.policyRef
          : kind === "claim"
            ? record.claimReference || "Claim"
            : kind === "incident"
              ? record.incidentType
              : record.hazard
      }
      description="A claim stays open even when its repair job is closed. Restricted files are for staff only."
    >
      <div className="flex flex-wrap gap-2 text-sm">
        <ContextualLink
          href="/block-management/risk"
          fromLabel="Insurance record"
          trail={[
            { href: "/block-management", label: "Block Management" },
            { href: "/block-management/risk", label: "Insurance & risk" },
          ]}
        >
          ← Insurance & risk
        </ContextualLink>
        <StatusBadge tone="info" appearance="soft">
          {kind}
        </StatusBadge>
        {record.status ? (
          <StatusBadge tone="warning" appearance="soft">
            {record.status}
          </StatusBadge>
        ) : null}
      </div>

      {kind === "policy" ? (
        <BmPanel title="Policy">
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            <p>Insurer: {record.insurer || "—"}</p>
            <p>Cover: {record.coverScope || "—"}</p>
            <p>Excess: {record.excess || "—"}</p>
            <p>Ends: {record.endAt ? new Date(record.endAt).toLocaleDateString("en-GB", SHORT_DATE) : "—"}</p>
            <p>Valuation: {record.valuationAmount || "—"}</p>
            <p>Renewal owner: {record.renewalOwnerUserId || "—"}</p>
          </div>
          <div className="mt-3">
            <Button
              onClick={() =>
                act.mutate({
                  method: "POST",
                  path: `/api/block-management/insurance/policies/${id}/remind-renewal`,
                  body: {},
                })
              }
            >
              Send renewal reminder (Hub)
            </Button>
          </div>
        </BmPanel>
      ) : null}

      {kind === "incident" ? (
        <BmPanel title="Incident">
          <p className="text-sm whitespace-pre-wrap">{record.summary}</p>
          <BmMetaChip>Severity {record.severity}</BmMetaChip>
          {record.maintenanceRequestId ? (
            <p className="mt-2 text-sm">
              Linked job:{" "}
              <ContextualLink
                href={`/maintenance/${record.maintenanceRequestId}`}
                fromLabel="Insurance record"
                trail={[
                  { href: "/block-management", label: "Block Management" },
                  { href: "/block-management/risk", label: "Insurance & risk" },
                ]}
              >
                {record.maintenanceRequestId}
              </ContextualLink>
            </p>
          ) : (
            <Button
              className="mt-3"
              onClick={() =>
                act.mutate({
                  method: "POST",
                  path: `/api/block-management/insurance/incidents/${id}/emergency-job`,
                  body: {},
                })
              }
            >
              Create emergency job
            </Button>
          )}
        </BmPanel>
      ) : null}

      {kind === "claim" ? (
        <>
          <BmPanel title="Claim" description="Closing a job does not close this claim.">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Settlement ref</Label>
                <Input value={settlementRef} onChange={(e) => setSettlementRef(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Decision note</Label>
                <Input value={decision} onChange={(e) => setDecision(e.target.value)} />
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                onClick={() =>
                  act.mutate({
                    method: "PATCH",
                    path: `/api/block-management/insurance/claims/${id}`,
                    body: { settlementRef, decision, status: settlementRef ? "settled" : undefined },
                  })
                }
              >
                Save settlement
              </Button>
              <Button
                variant="secondary"
                onClick={() =>
                  act.mutate({
                    method: "POST",
                    path: `/api/block-management/insurance/claims/${id}/notify-broker`,
                    body: {},
                  })
                }
              >
                Notify broker via Hub
              </Button>
            </div>
          </BmPanel>
          <BmPanel title="Restricted attachments">
            <div className="flex gap-2">
              <Input
                value={fileUrl}
                onChange={(e) => setFileUrl(e.target.value)}
                placeholder="/objects/…"
              />
              <Button
                disabled={!fileUrl}
                onClick={() =>
                  act.mutate({
                    method: "POST",
                    path: "/api/block-management/restricted-attachments",
                    body: {
                      blockId: record.blockId,
                      entityType: "insurance_claim",
                      entityId: id,
                      fileUrl,
                      classification: "claim_restricted",
                    },
                  })
                }
              >
                Register
              </Button>
            </div>
            <BmListSection title="Staff download only" count={(data.attachments || []).length}>
              {(data.attachments || []).map((a: any) => (
                <BmListCard
                  key={a.id}
                  title={a.fileName || a.id}
                  subtitle={a.classification}
                  actions={
                    <a
                      className="text-sm text-primary underline"
                      href={`/api/block-management/restricted-attachments/${a.id}/download`}
                    >
                      Download
                    </a>
                  }
                />
              ))}
            </BmListSection>
          </BmPanel>
        </>
      ) : null}

      {kind === "risk" ? (
        <BmPanel title="Risk assessment">
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            <p>Methodology: {String(record.methodology || "5x5_matrix").replace(/_/g, " ")}</p>
            <p>
              Likelihood {record.likelihood} · Impact {record.impact}
            </p>
            <p>
              Residual: {record.residualRisk != null ? `${record.residualRisk} (${record.residualLikelihood}×${record.residualImpact})` : "—"}
            </p>
            <p>Mitigation: {record.mitigation || "—"}</p>
          </div>
        </BmPanel>
      ) : null}
    </BmSection>
  );
}
