import { Link } from "wouter";
import {
  ClipboardList,
  Users,
  Package,
  Wrench,
  FolderKanban,
  Scale,
  ShieldAlert,
  ShieldCheck,
  FileText,
  BarChart3,
  PoundSterling,
  Landmark,
  Building2,
  ChevronRight,
  Plus,
} from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { MotionLift, surfaceClass } from "@/components/surface";
import { pagePad, cardGridComfortable } from "@/lib/responsive";
import { cn } from "@/lib/utils";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import { useQuery } from "@tanstack/react-query";
import type { Organization } from "@shared/schema";
import { useAuth } from "@/hooks/useAuth";
import { ContextualLink } from "@/navigation";

const LINKS = [
  {
    href: "/block-management/overview",
    title: "Portfolio overview",
    description: "KPI health across all managed blocks",
    icon: Landmark,
    always: true,
  },
  {
    href: "/block-management/mobilisation",
    title: "Mobilisation",
    description: "Handover checklists and readiness approval",
    icon: ClipboardList,
    always: true,
  },
  {
    href: "/block-management/people",
    title: "People & stakeholders",
    description: "Roles, contacts, and Hub cases by block",
    icon: Users,
    always: true,
  },
  {
    href: "/asset-inventory",
    title: "Assets & plant",
    description: "Inventory, locations, and QR labels",
    icon: Package,
    always: true,
  },
  {
    href: "/block-management/compliance",
    title: "Compliance & Safety",
    description: "Obligations, evidence review, remedial jobs, safety pack",
    icon: ShieldCheck,
    always: true,
  },
  {
    href: "/block-management/maintenance",
    title: "Maintenance & PPM",
    description: "Jobs board projecting Maintenance; PPM plans emit once",
    icon: Wrench,
    flag: "bmPpmEnabled" as const,
  },
  {
    href: "/block-management/ppm",
    title: "PPM plans",
    description: "Recurring schedules into Maintenance jobs",
    icon: Wrench,
    flag: "bmPpmEnabled" as const,
  },
  {
    href: "/block-management/projects",
    title: "Major works & S20",
    description: "Consultation gates before award",
    icon: FolderKanban,
    flag: "bmS20Enabled" as const,
  },
  {
    href: "/block-management/legal",
    title: "Lease & legal",
    description: "Case register and lease metadata",
    icon: Scale,
    always: true,
  },
  {
    href: "/block-management/risk",
    title: "Insurance & risk",
    description: "Policies, hazards, and claims",
    icon: ShieldAlert,
    always: true,
  },
  {
    href: "/block-management/documents",
    title: "Documents / golden thread",
    description: "Versioned building document register",
    icon: FileText,
    always: true,
  },
  {
    href: "/block-management/packs",
    title: "Client reporting",
    description: "Board packs with frozen snapshots and portal delivery",
    icon: BarChart3,
    always: true,
  },
  {
    href: "/block-management/finance",
    title: "Service charge finance",
    description: "Read-only budget import and variance",
    icon: PoundSterling,
    flag: "bmFinanceImportEnabled" as const,
  },
] as const;

export default function BlockManagementHub() {
  const { user } = useAuth();
  const { blockManagementEnabled } = useCompanyModules();
  const { data: organization } = useQuery<Organization>({
    queryKey: ["/api/organizations", user?.organizationId],
    enabled: !!user?.organizationId,
  });

  return (
    <div
      className={cn("container mx-auto min-w-0 space-y-4 md:space-y-6", pagePad)}
      data-testid="page-bm-hub"
    >
      <PageHeader
        icon={Building2}
        title="Block Management"
        description="Orchestration layer over Compliance, Maintenance, Hub, Assets, and Reports — portfolio blocks live here."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/block-management/overview">
              <Button variant="outline">Portfolio</Button>
            </Link>
            <Link href="/blocks/new">
              <Button data-testid="button-bm-hub-new-block">
                <Plus className="w-3 h-3 md:w-4 md:h-4 mr-1 md:mr-2" />
                <span className="hidden sm:inline">Add Block</span>
                <span className="sm:hidden">Add</span>
              </Button>
            </Link>
          </div>
        }
      />

      {!blockManagementEnabled ? (
        <Card className={cn(surfaceClass.panel)}>
          <CardContent className="flex flex-col items-center justify-center py-16 px-6 text-center">
            <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 backdrop-blur-sm">
              <Building2 className="h-8 w-8 text-primary" />
            </div>
            <h3 className="text-xl font-semibold">Block Management is off</h3>
            <p className="mt-2 max-w-md text-sm text-muted-foreground">
              Enable it in Settings → Internal Modules, then open this hub again.
            </p>
            <Link href="/settings" className="mt-6">
              <Button>Open settings</Button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        <div className={cardGridComfortable}>
          {LINKS.map((item) => {
            const flag = "flag" in item ? item.flag : undefined;
            const enabled =
              !flag ||
              (flag === "bmPpmEnabled" && organization?.bmPpmEnabled) ||
              (flag === "bmS20Enabled" && organization?.bmS20Enabled) ||
              (flag === "bmFinanceImportEnabled" && organization?.bmFinanceImportEnabled);
            if (!enabled) return null;
            const Icon = item.icon;
            return (
              <ContextualLink
                key={item.href}
                href={item.href}
                fromLabel="Block Management"
                trail={[{ href: "/block-management", label: "Block Management" }]}
                className="group block h-full min-w-0"
              >
                <MotionLift intensity="entity" className="h-full">
                <Card className={cn("h-full", surfaceClass.entity, "hover:border-primary/40")}>
                  <CardContent className="flex h-full items-start gap-3 p-4 sm:p-5">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/70 dark:bg-white/10 text-primary ring-1 ring-primary/20 backdrop-blur-sm transition-colors group-hover:bg-primary/15">
                      <Icon className="h-5 w-5" aria-hidden />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <h2 className="text-base font-semibold tracking-tight text-foreground">
                          {item.title}
                        </h2>
                        <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                      </div>
                      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                        {item.description}
                      </p>
                    </div>
                  </CardContent>
                </Card>
                </MotionLift>
              </ContextualLink>
            );
          })}
        </div>
      )}
    </div>
  );
}
