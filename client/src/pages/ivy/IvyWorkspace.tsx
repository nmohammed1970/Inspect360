import { useQuery } from "@tanstack/react-query";
import { Link, Redirect, useSearch } from "wouter";
import { Eye, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/queryClient";
import { IvyCharacter } from "@/components/ivy/IvyCharacter";
import { IvyWatchPanel } from "@/pages/ivy/IvyWatch";
import { ivyShellCard, ivyShellHeader } from "@/components/ivy/ivyChrome";
import { pagePad } from "@/lib/responsive";
import { cn } from "@/lib/utils";

/**
 * The IVY page. Opening IVY goes to the Decision Centre; this page itself only
 * shows Portfolio Watch (/ivy?view=watch). Asking IVY is done from the IVY button
 * shown on every page.
 */
export default function IvyWorkspace() {
  const view = new URLSearchParams(useSearch()).get("view");

  const { data: status } = useQuery<{ enabled: boolean; policy?: { pauseAutomation?: boolean } | null }>({
    queryKey: ["/api/ivy/status"],
    queryFn: async () => (await apiRequest("GET", "/api/ivy/status")).json(),
  });

  if (view !== "watch") return <Redirect to="/ivy/decisions" replace />;

  if (status && !status.enabled) {
    return (
      <div className={cn("container mx-auto space-y-4", pagePad)}>
        <PageHeader icon={Sparkles} title="IVY" description="AI operations workspace" />
        <Card>
          <CardContent className="py-10 text-center space-y-3">
            <IvyCharacter state="paused" size="xl" showStatusText />
            <p className="text-muted-foreground">IVY is not enabled for this organisation.</p>
            <p className="text-sm text-muted-foreground">An owner can enable it under Manage IVY.</p>
            <Button asChild>
              <Link href="/settings?tab=ivy">Open Manage IVY</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className={cn("container mx-auto space-y-5", pagePad)} data-testid="ivy-workspace">
      <div className={cn(ivyShellCard)}>
        <div className={cn(ivyShellHeader, "flex flex-wrap items-start justify-between gap-3 px-4 py-3.5")}>
          <div className="flex min-w-0 items-start gap-3 lg:min-w-[380px] lg:flex-1">
            <IvyCharacter state={status?.policy?.pauseAutomation ? "paused" : "idle"} size="lg" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-primary">
                Digital Employee
              </p>
              <PageHeader
                icon={Eye}
                title="Portfolio Watch"
                description="Expiries · Unassigned · Defects · Workload"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              className="border-teal-400 bg-teal-50 text-teal-700 hover:bg-teal-100"
              asChild
            >
              <Link href="/ivy/decisions">Decision Centre</Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/ivy/activity">Activity</Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/settings?tab=ivy">Manage IVY</Link>
            </Button>
          </div>
        </div>
      </div>

      <IvyWatchPanel />
    </div>
  );
}
