import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Loader2, Sparkles } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";
import { IvyPracticeNotice, useIvyPracticeMode } from "@/components/ivy/IvyPracticeNotice";

type IvyCue = {
  id: string;
  label: string;
  description?: string;
  actionType: string;
  params: Record<string, unknown>;
  risk: string;
  write: boolean;
};

const IVY_ROLES = new Set(["owner", "clerk", "compliance", "maintenance_admin"]);

type Props = {
  contextType: string;
  contextId?: string | null;
  /** Merge extra params into cue before preview (e.g. case version). */
  paramOverlay?: Record<string, unknown>;
  className?: string;
  compact?: boolean;
};

export function IvyCueStrip({
  contextType,
  contextId,
  paramOverlay,
  className,
  compact,
}: Props) {
  const { user } = useAuth();
  const { toast } = useToast();
  const roleOk = !!user?.role && IVY_ROLES.has(user.role);
  const [preview, setPreview] = useState<any>(null);

  const { data: status } = useQuery<{ enabled: boolean }>({
    queryKey: ["/api/ivy/status"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/status")).json(),
    enabled: roleOk,
    retry: false,
  });

  const enabled = roleOk && !!status?.enabled;

  const practiceMode = useIvyPracticeMode();
  const { data } = useQuery<{ cues: IvyCue[] }>({
    queryKey: ["/api/ivy/cues", contextType, contextId],
    queryFn: async () => {
      const qs = new URLSearchParams({ contextType });
      if (contextId) qs.set("contextId", contextId);
      return (await apiRequest("GET", `/api/ivy/cues?${qs}`)).json();
    },
    enabled,
  });

  const cueMut = useMutation({
    mutationFn: async (cue: IvyCue) =>
      (
        await apiRequest("POST", "/api/ivy/proposals/cue", {
          actionType: cue.actionType,
          title: cue.label,
          params: { ...cue.params, ...(paramOverlay || {}) },
        })
      ).json(),
    onSuccess: (data) => setPreview(data),
    onError: (e: any) =>
      toast({ variant: "destructive", title: "IVY cue failed", description: e.message }),
  });

  const confirmMut = useMutation({
    mutationFn: async (proposalId: string) =>
      (await apiRequest("POST", `/api/ivy/proposals/${proposalId}/confirm`, {})).json(),
    onSuccess: (data) => {
      const needsDecision = data.requiresApproval;
      toast({
        title: needsDecision ? "Sent to Decision Centre" : "IVY is doing it",
        description: practiceMode
          ? "Practice mode is on, so nothing has been changed."
          : needsDecision
          ? "High-risk action awaits approval"
          : "Action queued for execution",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/jobs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/ivy/decisions"] });
      setPreview(null);
    },
    onError: (e: any) =>
      toast({ variant: "destructive", title: "Confirm failed", description: e.message }),
  });

  if (!enabled) return null;
  const cues = data?.cues || [];
  if (!cues.length) return null;

  const proposal = preview?.proposal;

  return (
    <div className={cn("space-y-2", className)} data-testid="ivy-cue-strip">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Sparkles className="h-3.5 w-3.5 text-primary" />
        <span>Ask IVY to…</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {cues.map((cue) => (
          <Button
            key={cue.id}
            type="button"
            size="sm"
            variant="outline"
            className={cn(
              "h-8 rounded-full text-xs font-medium shadow-sm transition-colors",
              "border-primary/35 bg-primary/12 text-primary",
              "hover:bg-primary/20 hover:border-primary/50 hover:text-primary",
            )}
            disabled={cueMut.isPending}
            onClick={() => cueMut.mutate(cue)}
          >
            {cueMut.isPending ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : null}
            {cue.label}
            {cue.risk !== "low" ? (
              <Badge
                variant="secondary"
                className="ml-1 rounded-full border-0 bg-primary/20 px-1.5 text-[10px] text-primary"
              >
                {cue.risk}
              </Badge>
            ) : null}
          </Button>
        ))}
      </div>

      <Dialog open={!!proposal} onOpenChange={(o) => !o && setPreview(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{proposal?.title || "IVY preview"}</DialogTitle>
            <DialogDescription>
              {proposal?.rationale || "Review affected records, then confirm once."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 max-h-60 overflow-auto text-sm">
            {(proposal?.affectedRecordsJson || []).map((a: any) => (
              <div key={`${a.type}-${a.id}`} className="rounded border px-2 py-1.5">
                <div className="font-medium">{a.label || a.id}</div>
                <div className="text-xs text-muted-foreground">
                  {a.type} · {a.id}
                </div>
              </div>
            ))}
            {!(proposal?.affectedRecordsJson || []).length ? (
              <p className="text-muted-foreground text-sm">No record list — action runs on organisation context.</p>
            ) : null}
            {proposal?.requiresApproval ? (
              <p className="text-amber-700 dark:text-amber-400 text-xs">
                This action needs Decision Centre approval before IVY executes it.
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Confirm once and IVY will perform this action.
              </p>
            )}
            <IvyPracticeNotice />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPreview(null)}>
              Cancel
            </Button>
            <Button
              disabled={confirmMut.isPending || !proposal?.id}
              onClick={() => confirmMut.mutate(proposal.id)}
            >
              {confirmMut.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              {practiceMode ? "Save for review" : proposal?.requiresApproval ? "Send for approval" : "Do it"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
