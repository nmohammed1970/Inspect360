import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { LiveFlow } from "./LiveFlow";

type Props = {
  caseId?: string | null;
  className?: string;
};

/** Renders LiveFlow for an operational case when one exists. */
export function IvyLinkedLiveFlow({ caseId, className }: Props) {
  const { data } = useQuery<any>({
    queryKey: ["/api/ivy/cases", caseId, "flow"],
    queryFn: async () => (await apiRequest("GET", `/api/ivy/cases/${caseId}/flow`)).json(),
    enabled: !!caseId,
  });

  if (!caseId || !data?.stages?.length) return null;

  return (
    <div className={className} data-testid="ivy-linked-liveflow">
      <p className="text-xs font-medium text-muted-foreground mb-2">LiveFlow</p>
      <LiveFlow
        stages={(data.stages || []).map((s: any) => ({
          key: s.stageKey || s.key,
          label: s.stageLabel || s.label,
          status: s.status === "current" ? "active" : s.status,
          route: s.linkedHref || s.route || s.href,
          owner: s.ownerLabel,
          waitingOn: s.waitingOn,
          startedAt: s.startedAt,
          completedAt: s.completedAt,
        }))}
      />
    </div>
  );
}
