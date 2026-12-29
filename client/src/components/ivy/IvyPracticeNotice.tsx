import { useQuery } from "@tanstack/react-query";
import { FlaskConical } from "lucide-react";
import { Link } from "wouter";
import { apiRequest } from "@/lib/queryClient";
import { cn } from "@/lib/utils";

/** True while IVY only prepares changes and makes none ("dry-run" in the policy). */
export function useIvyPracticeMode(): boolean {
  const { data } = useQuery<{ enabled: boolean; policy?: { dryRun?: boolean } | null }>({
    queryKey: ["/api/ivy/status"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/status")).json(),
  });
  return !!data?.policy?.dryRun;
}

/** Says plainly that nothing will change while practice mode is on, and where to turn it off. */
export function IvyPracticeNotice({ className }: { className?: string }) {
  if (!useIvyPracticeMode()) return null;
  return (
    <p
      className={cn(
        "flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200",
        className,
      )}
      data-testid="ivy-practice-notice"
    >
      <FlaskConical className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
      <span>
        Practice mode is on, so IVY won&apos;t change anything.{" "}
        <Link href="/ivy/settings" className="font-medium underline underline-offset-2">
          Turn it off in IVY settings
        </Link>{" "}
        to let approved actions run.
      </span>
    </p>
  );
}
