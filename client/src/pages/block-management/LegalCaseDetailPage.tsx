import { DATE_TIME } from "@/lib/dates";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRoute } from "wouter";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Scale } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { StatusBadge } from "@/components/StatusBadge";
import { ContextualLink } from "@/navigation";
import { BmMetaChip, BmPanel, BmSection } from "./BmSection";

const STATUSES = ["new", "evidence", "review", "decision", "communicated", "closed"] as const;

export default function LegalCaseDetailPage() {
  const { toast } = useToast();
  const [, params] = useRoute("/block-management/legal/:caseId");
  const caseId = params?.caseId || "";
  const [decision, setDecision] = useState("");
  const [status, setStatus] = useState("review");
  const [advice, setAdvice] = useState("");
  const [conditions, setConditions] = useState("");

  const { data, refetch, isLoading } = useQuery<any>({
    queryKey: ["/api/block-management/legal-cases", caseId],
    queryFn: async () =>
      (await apiRequest("GET", `/api/block-management/legal-cases/${caseId}`)).json(),
    enabled: !!caseId,
  });

  const save = useMutation({
    mutationFn: async (body: Record<string, unknown>) =>
      apiRequest("PATCH", `/api/block-management/legal-cases/${caseId}`, body),
    onSuccess: () => {
      refetch();
      toast({ title: "Case updated" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const communicate = useMutation({
    mutationFn: async () =>
      apiRequest("POST", `/api/block-management/legal-cases/${caseId}/communicate`, {}),
    onSuccess: () => {
      refetch();
      toast({ title: "Response sent via Hub" });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const c = data?.case;
  if (isLoading || !c) {
    return (
      <BmSection icon={Scale} title="Legal case" description="Loading…">
        <p className="text-sm text-muted-foreground">Loading case…</p>
      </BmSection>
    );
  }

  return (
    <BmSection
      icon={Scale}
      title={<span className="capitalize">{String(c.caseType).replace(/_/g, " ")}</span>}
      description="Record professional advice and approved replies here. The system never gives legal conclusions."
    >
      <div className="flex flex-wrap gap-2 text-sm">
        <ContextualLink
          href="/block-management/legal"
          fromLabel="Legal case"
          trail={[
            { href: "/block-management", label: "Block Management" },
            { href: "/block-management/legal", label: "Lease & legal" },
          ]}
        >
          ← Lease & legal
        </ContextualLink>
        <StatusBadge tone="info" appearance="soft">
          <span className="capitalize">{String(c.status).replace(/_/g, " ")}</span>
        </StatusBadge>
        {c.hubCaseId ? (
          <ContextualLink
            href={`/communications/cases/${c.hubCaseId}`}
            fromLabel="Legal case"
            trail={[
              { href: "/block-management", label: "Block Management" },
              { href: "/block-management/legal", label: "Lease & legal" },
            ]}
          >
            Inbox case
          </ContextualLink>
        ) : null}
      </div>

      <BmPanel title="Checklist">
        {!(c.checklistJson as any[])?.length && <p className="text-sm text-muted-foreground">Nothing here yet.</p>}
        <ul className="space-y-2 text-sm">
          {((c.checklistJson as any[]) || []).map((item, i) => (
            <li key={i} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={!!item.done}
                onChange={(e) => {
                  const next = [...((c.checklistJson as any[]) || [])];
                  next[i] = { ...item, done: e.target.checked };
                  save.mutate({ checklistJson: next });
                }}
              />
              {item.label || item.key}
            </li>
          ))}
        </ul>
      </BmPanel>

      <BmPanel title="Decision workspace">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label>Status</Label>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Conditions</Label>
            <Input
              value={conditions}
              onChange={(e) => setConditions(e.target.value)}
              placeholder="Comma-separated conditions"
            />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label>Professional advice</Label>
            <Textarea value={advice} onChange={(e) => setAdvice(e.target.value)} rows={2} />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label>Decision</Label>
            <Textarea value={decision} onChange={(e) => setDecision(e.target.value)} rows={2} />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            onClick={() =>
              save.mutate({
                status,
                professionalAdvice: advice || null,
                decision: decision || null,
                conditionsJson: conditions
                  ? conditions.split(",").map((t) => ({ text: t.trim() }))
                  : undefined,
              })
            }
          >
            Save
          </Button>
          <Button variant="secondary" onClick={() => communicate.mutate()}>
            Send approved response via Hub
          </Button>
        </div>
        {data?.lease ? (
          <p className="mt-3 text-sm text-muted-foreground">
            Linked lease: {data.lease.unitLabel || data.lease.id} — unverified extraction cannot
            underpin decisions.
          </p>
        ) : null}
      </BmPanel>

      <BmPanel title="Timeline">
        {!(c.timelineJson as any[])?.length && <p className="text-sm text-muted-foreground">Nothing here yet.</p>}
        <div className="space-y-2">
          {((c.timelineJson as any[]) || []).map((t, i) => (
            <BmMetaChip key={i}>
              {t.at ? new Date(t.at).toLocaleString("en-GB", DATE_TIME) : ""} · {t.event || t.status}
            </BmMetaChip>
          ))}
        </div>
      </BmPanel>
    </BmSection>
  );
}
