import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useRoute } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useState } from "react";
import { ClipboardList, CheckCircle2, Info } from "lucide-react";
import { apiRequest, queryClient, ApiError } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { StatusBadge } from "@/components/StatusBadge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type { SemanticTone } from "@shared/statusPriorityStyles";
import { BmEmptyState, BmPanel, BmSection } from "./BmSection";
import { BmBlockSelect, useBmBlockLabelMap, useBmBlocks } from "./BmBlockSelect";
import { formGrid2 } from "@/lib/responsive";
import { cn } from "@/lib/utils";

function mobilisationItemTone(status: string): SemanticTone {
  const s = status.toLowerCase();
  if (s === "complete" || s === "completed") return "success";
  if (s === "not_applicable" || s === "waived") return "muted";
  if (s === "in_progress" || s === "pending") return "warning";
  // missing / open / incomplete
  return "critical";
}

function mobilisationItemLabel(status: string): string {
  const s = status.toLowerCase();
  if (s === "complete" || s === "completed") return "Complete";
  if (s === "missing" || s === "open" || s === "incomplete" || s === "todo") return "Missing";
  return status.replace(/_/g, " ");
}

type Plan = {
  id: string;
  blockId: string;
  status: string;
  readinessPercent?: number;
  criticalBlockers?: number;
  items?: Array<{
    id: string;
    title: string;
    status: string;
    severity: string;
    required: boolean;
    workstreamKey: string;
  }>;
};

export default function MobilisationPage() {
  const { toast } = useToast();
  const [, params] = useRoute("/block-management/mobilisation/:planId");
  const planId = params?.planId;
  const [blockId, setBlockId] = useState("");
  const { data: blocks = [] } = useBmBlocks();
  const blockLabels = useBmBlockLabelMap(blocks);

  const { data: plans = [] } = useQuery<Plan[]>({
    queryKey: ["/api/block-management/mobilisation"],
    queryFn: async () => (await apiRequest("GET", "/api/block-management/mobilisation")).json(),
    enabled: !planId,
  });

  const { data: plan, isLoading } = useQuery<Plan>({
    queryKey: ["/api/block-management/mobilisation", planId],
    queryFn: async () => (await apiRequest("GET", `/api/block-management/mobilisation/${planId}`)).json(),
    enabled: !!planId,
  });

  const createMutation = useMutation({
    mutationFn: async () =>
      (await apiRequest("POST", "/api/block-management/mobilisation", { blockId })).json(),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["/api/block-management/mobilisation"] });
      toast({ title: "Mobilisation plan created" });
      window.location.href = `/block-management/mobilisation/${created.id}`;
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const approveMutation = useMutation({
    mutationFn: async () =>
      (await apiRequest("POST", `/api/block-management/mobilisation/${planId}/approve`, {})).json(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/block-management/mobilisation", planId] });
      toast({ title: "Plan approved" });
    },
    onError: (e: Error) => {
      const code = e instanceof ApiError ? e.code : undefined;
      const pending =
        code === "CRITICAL_ITEMS_PENDING" ||
        /critical item/i.test(e.message) ||
        /critical gaps/i.test(e.message);
      if (pending) {
        toast({
          title: "Finish critical items first",
          description:
            e.message ||
            "Mark remaining critical checklist items complete before approving readiness.",
        });
        return;
      }
      toast({ title: "Could not approve", description: e.message, variant: "destructive" });
    },
  });

  const completeItem = useMutation({
    mutationFn: async (itemId: string) =>
      apiRequest("PATCH", `/api/block-management/mobilisation/items/${itemId}`, { status: "complete" }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["/api/block-management/mobilisation", planId] }),
  });

  if (planId) {
    return (
      <BmSection
        icon={ClipboardList}
        title="Mobilisation plan"
        description="Checklist links evidence in Compliance, Inspections, Maintenance, and Hub — payloads are not copied."
        testId="page-bm-mobilisation-detail"
        actions={
          <Button
            onClick={() => approveMutation.mutate()}
            disabled={
              approveMutation.isPending ||
              isLoading ||
              !plan ||
              (plan.criticalBlockers ?? 0) > 0
            }
            title={
              plan && (plan.criticalBlockers ?? 0) > 0
                ? "Complete critical items before approving"
                : undefined
            }
          >
            Approve readiness
          </Button>
        }
      >
        {isLoading || !plan ? (
          <Card className="rounded-lg border-border/80 shadow-sm">
            <CardContent className="py-10 text-sm text-muted-foreground text-center">
              Loading plan…
            </CardContent>
          </Card>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 md:gap-3 text-sm">
              <Badge className="capitalize">{plan.status.replace(/_/g, " ")}</Badge>
              <span className="rounded-md border border-border/80 bg-card px-2.5 py-1 text-xs md:text-sm">
                Readiness {plan.readinessPercent ?? 0}%
              </span>
              <span
                className={cn(
                  "rounded-md border px-2.5 py-1 text-xs md:text-sm",
                  (plan.criticalBlockers ?? 0) > 0
                    ? "border-amber-300/80 bg-amber-50 text-amber-900"
                    : "border-border/80 bg-card text-muted-foreground",
                )}
              >
                Critical gaps {plan.criticalBlockers ?? 0}
              </span>
              <Link
                href={`/blocks/${plan.blockId}`}
                className="text-primary hover:underline underline-offset-2"
              >
                {blockLabels.get(plan.blockId) || "Open block"}
              </Link>
            </div>
            {(plan.criticalBlockers ?? 0) > 0 ? (
              <Alert className="border-amber-300/70 bg-amber-50 text-amber-950">
                <Info className="h-4 w-4 text-amber-700" />
                <AlertTitle className="text-amber-950">Almost ready</AlertTitle>
                <AlertDescription className="text-amber-900/90">
                  {plan.criticalBlockers} critical item
                  {plan.criticalBlockers === 1 ? "" : "s"} still missing. Mark{" "}
                  <span className="font-medium">Complete</span> on those rows, then approve
                  readiness.
                </AlertDescription>
              </Alert>
            ) : null}
            <div className="space-y-2">
              {(plan.items || []).map((item) => (
                <Card key={item.id} className="rounded-lg border-border/80 shadow-sm">
                  <CardContent className="py-3.5 px-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="font-medium text-sm">{item.title}</div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {item.workstreamKey} · {item.severity}
                        {item.required ? " · required" : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <StatusBadge tone={mobilisationItemTone(item.status)} appearance="soft">
                        {mobilisationItemLabel(item.status)}
                      </StatusBadge>
                      {item.status !== "complete" && item.status !== "completed" && (
                        <Button size="sm" variant="outline" onClick={() => completeItem.mutate(item.id)}>
                          <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
                          Mark complete
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </>
        )}
      </BmSection>
    );
  }

  return (
    <BmSection
      icon={ClipboardList}
      title="Mobilisation"
      description="Template-driven handover. Critical items block normal approval unless an exception is recorded."
      testId="page-bm-mobilisation"
    >
      <BmPanel
        title="Create plan"
        description="Pick a block, then generate the default handover checklist."
      >
        <div className={cn(formGrid2, "items-end")}>
          <BmBlockSelect value={blockId} onValueChange={setBlockId} />
          <div className="flex justify-stretch sm:justify-end">
            <Button
              className="w-full sm:w-auto"
              disabled={!blockId || createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              Create from template
            </Button>
          </div>
        </div>
      </BmPanel>

      {plans.length === 0 ? (
        <BmEmptyState
          icon={ClipboardList}
          title="No mobilisation plans yet"
          description="Select a block above and create a plan to start the handover checklist."
        />
      ) : (
        <div className="space-y-2">
          <h2 className="text-sm font-semibold text-muted-foreground tracking-wide uppercase">
            Plans
          </h2>
          {plans.map((p) => (
            <Link key={p.id} href={`/block-management/mobilisation/${p.id}`} className="block">
              <Card className="rounded-lg border-border/80 shadow-sm transition-colors hover:border-primary/40 hover:bg-muted/20 cursor-pointer">
                <CardContent className="py-3.5 px-4 flex justify-between items-center gap-3 text-sm">
                  <span className="font-medium min-w-0 truncate">
                    {blockLabels.get(p.blockId) || p.blockId}
                  </span>
                  <Badge className="capitalize shrink-0">{p.status.replace(/_/g, " ")}</Badge>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </BmSection>
  );
}
