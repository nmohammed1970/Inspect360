import { useQueries } from "@tanstack/react-query";
import { Link } from "wouter";
import { MessageSquare } from "lucide-react";
import { StatusBadge } from "@/components/StatusBadge";
import { Skeleton } from "@/components/ui/skeleton";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import { apiRequest } from "@/lib/queryClient";
import {
  communicationCaseStatusTone,
  priorityTone,
} from "@shared/statusPriorityStyles";

type LinkedCase = {
  id: string;
  reference: string;
  subject: string;
  status: string;
  priority: string;
  relationship: string;
};

type LinkedCaseEntity = {
  entityType: "maintenance_request" | "work_order" | "inspection" | "tenancy";
  entityId: string;
};

/**
 * Spec §2: linked case panel on maintenance / inspection / work-order records.
 */
export function LinkedCasesPanel(props: {
  entityType: LinkedCaseEntity["entityType"];
  entityId: string;
  additionalEntities?: LinkedCaseEntity[];
  className?: string;
  hideWhenEmpty?: boolean;
}) {
  const { communicationsEnabled } = useCompanyModules();
  const entities = [
    { entityType: props.entityType, entityId: props.entityId },
    ...(props.additionalEntities || []),
  ].filter((entity) => !!entity.entityId);

  const queries = useQueries({
    queries: entities.map((entity) => ({
      queryKey: ["/api/communications/links", entity.entityType, entity.entityId],
      enabled: !!communicationsEnabled && !!entity.entityId,
      queryFn: async () => {
        const params = new URLSearchParams({
          entityType: entity.entityType,
          entityId: entity.entityId,
        });
        const res = await apiRequest("GET", `/api/communications/links?${params}`);
        return res.json() as Promise<{ items: LinkedCase[] }>;
      },
    })),
  });

  if (!communicationsEnabled) return null;

  const isLoading = queries.some((query) => query.isLoading);
  const items = Array.from(
    new Map(
      queries
        .flatMap((query) => query.data?.items || [])
        .map((item) => [item.id, item]),
    ).values(),
  );

  if (props.hideWhenEmpty && !isLoading && items.length === 0) return null;

  return (
    <div
      className={props.className ?? "rounded-xl border border-border/80 bg-card p-4 space-y-3"}
      data-testid="linked-cases-panel"
    >
      <h2 className="flex items-center gap-2 text-sm font-medium">
        <MessageSquare className="w-4 h-4 text-muted-foreground" />
        Linked communications cases
      </h2>
      {isLoading ? (
        <Skeleton className="h-10 w-full" />
      ) : !items.length ? (
        <p className="text-sm text-muted-foreground">No linked cases.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((c) => (
            <li key={c.id}>
              <Link
                href={`/communications/cases/${c.id}`}
                className="flex flex-col gap-1 rounded-lg border border-border/70 bg-muted/20 px-3 py-2 hover:bg-muted/40"
              >
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-primary tabular-nums">{c.reference}</span>
                  <span className="min-w-0 truncate font-medium">{c.subject}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge tone={communicationCaseStatusTone(c.status)}>
                    {c.status.replace(/_/g, " ")}
                  </StatusBadge>
                  <StatusBadge tone={priorityTone(c.priority)}>{c.priority}</StatusBadge>
                  <span className="text-xs text-muted-foreground">{c.relationship}</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
