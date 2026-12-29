import { DATE_TIME, SHORT_DATE } from "@/lib/dates";
import { Link } from "wouter";
import { Check, Circle, Loader2, Ban } from "lucide-react";
import { cn } from "@/lib/utils";

export type LiveFlowStage = {
  key: string;
  label: string;
  status: "pending" | "active" | "current" | "completed" | "skipped" | "blocked" | "reopened" | "failed";
  route?: string | null;
  owner?: string | null;
  waitingOn?: string | null;
  startedAt?: string | Date | null;
  completedAt?: string | Date | null;
  dueAt?: string | Date | null;
};

function normalizeStatus(
  status: LiveFlowStage["status"],
): Exclude<LiveFlowStage["status"], "current" | "reopened"> | "active" | "blocked" {
  if (status === "current" || status === "reopened") return "active";
  if (status === "failed") return "blocked";
  return status;
}

type Props = {
  stages: LiveFlowStage[];
  className?: string;
  orientation?: "auto" | "horizontal" | "vertical";
};

function StageIcon({ status }: { status: LiveFlowStage["status"] }) {
  if (status === "completed") return <Check className="h-3.5 w-3.5" />;
  if (status === "active") return <Loader2 className="h-3.5 w-3.5 animate-spin" />;
  if (status === "blocked") return <Ban className="h-3.5 w-3.5" />;
  return <Circle className="h-3.5 w-3.5" />;
}

export function LiveFlow({ stages, className, orientation = "auto" }: Props) {
  const dir =
    orientation === "horizontal"
      ? "flex-row"
      : orientation === "vertical"
        ? "flex-col"
        : "flex-col md:flex-row";

  return (
    <ol
      className={cn(
        "flex gap-2 md:gap-0",
        dir,
        "md:items-stretch",
        className,
      )}
      data-testid="ivy-liveflow"
      aria-label="Workflow stages"
    >
      {stages.map((stage, i) => {
        const status = normalizeStatus(stage.status);
        const content = (
          <div
            className={cn(
              "flex items-center gap-2 rounded-md border px-3 py-2 text-sm min-w-0",
              status === "completed" && "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200",
              status === "active" && "border-primary/50 bg-primary/10 text-primary font-medium",
              status === "blocked" && "border-destructive/40 bg-destructive/10 text-destructive",
              status === "pending" && "border-border bg-muted/40 text-muted-foreground",
              status === "skipped" && "border-dashed border-border text-muted-foreground opacity-60",
            )}
          >
            <StageIcon status={status} />
            <div className="min-w-0 flex-1">
              <span className="truncate block">{stage.label}</span>
              {(stage.owner || stage.waitingOn || stage.startedAt || stage.completedAt || stage.dueAt) && (
                <span className="block truncate text-[10px] opacity-80">
                  {[
                    stage.owner ? `Owner: ${stage.owner}` : null,
                    stage.waitingOn ? `Waiting: ${stage.waitingOn}` : null,
                    stage.dueAt && status !== "completed"
                      ? `SLA ${new Date(stage.dueAt).toLocaleString("en-GB", DATE_TIME)}${
                          new Date(stage.dueAt).getTime() < Date.now() ? " overdue" : ""
                        }`
                      : null,
                    stage.completedAt
                      ? `Done ${new Date(stage.completedAt).toLocaleDateString("en-GB", SHORT_DATE)}`
                      : stage.startedAt
                        ? `Started ${new Date(stage.startedAt).toLocaleDateString("en-GB", SHORT_DATE)}`
                        : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              )}
            </div>
          </div>
        );

        return (
          <li key={stage.key} className="flex min-w-0 flex-1 items-center gap-1">
            {stage.route && status !== "pending" ? (
              <Link href={stage.route} className="min-w-0 flex-1 hover:opacity-90">
                {content}
              </Link>
            ) : (
              <div className="min-w-0 flex-1">{content}</div>
            )}
            {i < stages.length - 1 ? (
              <div
                className={cn(
                  "hidden md:block h-px w-3 shrink-0 bg-border",
                  "md:mx-1",
                )}
                aria-hidden
              />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
