import type { ReactNode } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  BarChart3,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  FileText,
  FolderKanban,
  Landmark,
  Package,
  Plus,
  PoundSterling,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Users,
  Warehouse,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { Organization } from "@shared/schema";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { surfaceClass } from "@/components/surface";
import { useAuth } from "@/hooks/useAuth";
import { useCompanyModules } from "@/hooks/useCompanyModules";
import { apiRequest } from "@/lib/queryClient";
import { pagePad } from "@/lib/responsive";
import { cn } from "@/lib/utils";
import { ContextualLink } from "@/navigation";
import { useBmBlocks } from "./BmBlockSelect";
import type { PortfolioBlockRow, PortfolioSummary } from "./BlockManagementOverview";
import { useStock } from "./inventory/stockUi";

type Tint = { bg: string; text: string; accent: string };
const NAVY: Tint = { bg: "#DCE5F0", text: "#013765", accent: "#5F82B3" };
const TEAL: Tint = { bg: "#CFF4F1", text: "#027A74", accent: "#2FCBC3" };
const VIOLET: Tint = { bg: "#E5E2FC", text: "#433AA8", accent: "#978FE6" };
const AMBER: Tint = { bg: "#FFEBC7", text: "#8F5200", accent: "#F5B13D" };
const RED: Tint = { bg: "#FCDDDF", text: "#B91C22", accent: "#EC6A6F" };
const GREEN: Tint = { bg: "#E6F6EC", text: "#1F6B3A", accent: "#3FA968" };
const GREY: Tint = { bg: "#E3E8EF", text: "#3E5372", accent: "#8496AC" };

type SubFlag = "bmInventoryEnabled" | "bmPpmEnabled" | "bmS20Enabled" | "bmFinanceImportEnabled";
type Count = { text: string; tint?: Tint } | null;
type Section = { href: string; title: string; description: string; icon: LucideIcon; flag?: SubFlag; count?: Count };
type Alert = { key: string; href: string; title: string; detail: string; icon: LucideIcon; tint: Tint };

const BM = "/api/block-management";
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
const money = (n: number) =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 }).format(n);
const isPast = (value?: string | null) => !!value && new Date(value).getTime() < Date.now();

/** One of the sections' own lists. A count is a nicety: if it can't load, the row simply shows none. */
function useList<T>(path: string, enabled: boolean) {
  const { data } = useQuery<T[]>({
    queryKey: [`${BM}/${path}`, "hub"],
    queryFn: async () => (await apiRequest("GET", `${BM}/${path}`)).json(),
    enabled,
  });
  return Array.isArray(data) ? data : undefined;
}

function HubLink({ href, className, children, testId }: { href: string; className?: string; children: ReactNode; testId?: string }) {
  return (
    <ContextualLink
      href={href}
      fromLabel="Block Management"
      trail={[{ href: "/block-management", label: "Block Management" }]}
      className={className}
      data-testid={testId}
    >
      {children}
    </ContextualLink>
  );
}

function BannerTile({ href, label, value, hint, icon: Icon, alert, testId }: {
  href: string;
  label: string;
  value: string | null;
  hint: string;
  icon: LucideIcon;
  alert?: boolean;
  testId: string;
}) {
  return (
    <HubLink
      href={href}
      testId={testId}
      className="group block min-w-0 rounded-card border p-3 hover:border-primary/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary sm:p-4 surface-glass-panel shadow-card"
    >
      <span className="flex items-center justify-between gap-2 text-[13px] font-medium text-foreground">
        <span className="min-w-0">{label}</span>
        <Icon className={cn("h-4 w-4 shrink-0", alert ? "text-[#EC6A6F]" : "text-[#03B5AD]")} aria-hidden />
      </span>
      {value === null ? (
        <Skeleton className="mt-2 h-8 w-16" />
      ) : (
        <span className={cn("mt-1 block text-2xl font-semibold tabular-nums sm:text-[28px] sm:leading-9", alert ? "text-[#B91C22] dark:text-[#FF9EA2]" : "text-foreground")}>
          {value}
        </span>
      )}
      <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>
    </HubLink>
  );
}

function Panel({ title, action, children, testId }: { title: string; action?: ReactNode; children: ReactNode; testId: string }) {
  return (
    <section className={cn("min-w-0 rounded-card border p-4 sm:p-5", surfaceClass.panel)} data-testid={testId}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const rowClass =
  "group flex min-w-0 items-center gap-3 rounded-xl border border-white/70 bg-white/60 p-2.5 transition-colors hover:border-primary/40 hover:bg-white/90 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10";

function Pill({ tint, children }: { tint: Tint; children: ReactNode }) {
  return (
    <span
      className="shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium"
      style={{ background: tint.bg, color: tint.text }}
    >
      {children}
    </span>
  );
}

const HEALTH: Record<string, { label: string; tint: Tint; order: number }> = {
  high: { label: "At risk", tint: RED, order: 0 },
  medium: { label: "Watch", tint: AMBER, order: 1 },
  unknown: { label: "No data", tint: GREY, order: 2 },
  low: { label: "Good", tint: GREEN, order: 3 },
};
const healthOf = (block: PortfolioBlockRow) => HEALTH[block.riskBand ?? "unknown"] ?? HEALTH.unknown;

function BlockRow({ block, imageUrl }: { block: PortfolioBlockRow; imageUrl?: string | null }) {
  const health = healthOf(block);
  const facts = [
    plural(block.unitCount, "property", "properties"),
    block.openMaintenance ? plural(block.openMaintenance, "open job") : null,
    block.complianceRate != null ? `${Math.round(block.complianceRate)}% compliant` : null,
  ].filter(Boolean);
  return (
    <HubLink href={`/blocks/${block.id}?tab=overview`} className={rowClass} testId={`row-hub-block-${block.id}`}>
      <span className="relative flex h-14 w-[72px] shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gradient-to-br from-[#CFF4F1] to-[#DCE5F0] text-[#013765]">
        <Building2 className="h-6 w-6" aria-hidden />
        {imageUrl && (
          <img
            src={imageUrl}
            alt=""
            loading="lazy"
            className="absolute inset-0 h-full w-full object-cover"
            onError={(e) => { e.currentTarget.style.display = "none"; }}
          />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-foreground">{block.name}</span>
        <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{facts.join(" · ")}</span>
      </span>
      <Pill tint={health.tint}>{health.label}</Pill>
    </HubLink>
  );
}

function SectionGroup({ title, tint, sections, testId }: { title: string; tint: Tint; sections: Section[]; testId: string }) {
  if (!sections.length) return null;
  return (
    <section
      className={cn("relative min-w-0 overflow-hidden rounded-card border p-4 sm:p-5", surfaceClass.panel)}
      data-testid={testId}
    >
      <span className="absolute inset-x-0 top-0 h-1" style={{ background: tint.accent }} aria-hidden />
      <h2 className="mb-3 text-base font-semibold text-foreground">{title}</h2>
      <div className="grid gap-2">
        {sections.map(({ href, title: name, description, icon: Icon, count }) => (
          <HubLink key={href} href={href} className={rowClass}>
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
              style={{ background: tint.bg, color: tint.text }}
            >
              <Icon className="h-5 w-5" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-foreground">{name}</span>
              <span className="block text-xs leading-relaxed text-muted-foreground">{description}</span>
            </span>
            {count && <Pill tint={count.tint ?? GREY}>{count.text}</Pill>}
            <ChevronRight className="hidden h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 sm:block" aria-hidden />
          </HubLink>
        ))}
      </div>
    </section>
  );
}

function ControlRoom({ organization }: { organization?: Organization }) {
  const { complianceEnabled, maintenanceEnabled } = useCompanyModules();
  const on = (flag: SubFlag) => !!organization?.[flag];

  const { data: summary, isError } = useQuery<PortfolioSummary>({
    queryKey: [`${BM}/portfolio-summary`, "hub"],
    queryFn: async () => (await apiRequest("GET", `${BM}/portfolio-summary`)).json(),
  });
  const { data: blockRows = [] } = useBmBlocks();
  const photos = new Map(blockRows.map((b) => [b.id, b.imageUrl]));
  const blockName = (id?: string | null) => blockRows.find((b) => b.id === id)?.name ?? "";

  const stakeholders = useList<{ id: string }>("stakeholders", true);
  const handovers = useList<{ id: string; blockId: string; status: string; readinessPercent: number; criticalBlockers: number }>("mobilisation", true);
  const legal = useList<{ id: string; status: string; dueAt?: string | null }>("legal-cases", true);
  const risks = useList<{ id: string; hazard: string; blockId: string; likelihood: number; impact: number; reviewDueAt?: string | null }>("risk", true);
  const documents = useList<{ id: string; status: string }>("documents", true);
  const packs = useList<{ id: string; status: string }>("packs", true);
  const ppm = useList<{ id: string }>("ppm", on("bmPpmEnabled"));
  const projects = useList<{ id: string; stage: string }>("projects", on("bmS20Enabled"));
  const { data: assets } = useQuery<{ registered?: number }>({ queryKey: ["/api/asset-inventory/summary"] });
  const stock = useStock<{ counts?: { skus: number; low: number; out: number } }>(on("bmInventoryEnabled") ? "/overview?" : null).data?.counts;

  const critical = summary?.criticalComplianceActions ?? 0;
  const overdue = summary?.overdueMaintenance ?? 0;
  const openLegal = legal?.filter((c) => !["closed", "communicated"].includes(c.status));
  const lateLegal = openLegal?.filter((c) => isPast(c.dueAt)).length ?? 0;
  const openHandovers = handovers?.filter((p) => p.criticalBlockers > 0 || p.readinessPercent < 100);
  const highRisks = risks?.filter((r) => r.likelihood * r.impact >= 12);
  const lateReviews = risks?.filter((r) => isPast(r.reviewDueAt)).length ?? 0;
  const toReview = documents?.filter((d) => d.status === "review").length ?? 0;
  const liveProjects = projects?.filter((p) => !["closed", "completed"].includes(p.stage));
  const packsWaiting = packs?.filter((p) => ["draft", "review"].includes(p.status)).length ?? 0;

  const jobsHref = "/maintenance?status=open";
  const overdueHref = on("bmPpmEnabled") ? "/block-management/maintenance?sla=overdue" : jobsHref;

  const total = (n: number | undefined, one: string, many?: string): Count => (n ? { text: plural(n, one, many) } : null);
  const urgent = (n: number, text: string, tint: Tint = AMBER): Count => (n ? { text, tint } : null);

  const allGroups: Array<{ title: string; tint: Tint; testId: string; sections: Section[] }> = [
    {
      title: "Safety & upkeep",
      tint: TEAL,
      testId: "group-hub-safety",
      sections: [
        { href: "/block-management/compliance", title: "Compliance & Safety", description: "Certificates, checks and follow-up work", icon: ShieldCheck,
          count: complianceEnabled && summary ? (urgent(critical, `${critical} expired`, RED) ?? { text: "Up to date", tint: GREEN }) : null },
        { href: "/block-management/maintenance", title: "Maintenance jobs", description: "Repairs and planned maintenance jobs", icon: Wrench, flag: "bmPpmEnabled",
          count: maintenanceEnabled ? total(summary?.openMaintenance, "open job") : null },
        { href: "/block-management/ppm", title: "Planned maintenance (PPM)", description: "Regular jobs that repeat on a schedule", icon: CalendarClock, flag: "bmPpmEnabled", count: total(ppm?.length, "plan") },
        { href: "/block-management/projects", title: "Major works & S20", description: "Large projects and leaseholder consultation", icon: FolderKanban, flag: "bmS20Enabled", count: total(liveProjects?.length, "live project") },
        { href: "/block-management/risk", title: "Insurance & risk", description: "Policies, hazards and claims", icon: ShieldAlert,
          count: urgent(highRisks?.length ?? 0, `${highRisks?.length} high risk`, RED) ?? total(risks?.length, "risk") },
      ],
    },
    {
      title: "People & legal",
      tint: VIOLET,
      testId: "group-hub-people",
      sections: [
        { href: "/block-management/people", title: "People & stakeholders", description: "Owners, directors, residents and contacts", icon: Users, count: total(stakeholders?.length, "person", "people") },
        { href: "/block-management/legal", title: "Lease & legal", description: "Legal cases and lease details", icon: Scale,
          count: urgent(lateLegal, `${lateLegal} overdue`, RED) ?? total(openLegal?.length, "open case") },
        { href: "/block-management/mobilisation", title: "Mobilisation", description: "Handover checklists for new blocks", icon: ClipboardList, count: total(openHandovers?.length, "in progress", "in progress") },
      ],
    },
    {
      title: "Stock & assets",
      tint: AMBER,
      testId: "group-hub-stock",
      sections: [
        { href: "/asset-inventory", title: "Internal Inventory", description: "Installed equipment, locations and QR labels", icon: Package, count: total(assets?.registered, "asset") },
        { href: "/block-management/inventory", title: "External Inventory", description: "Spares, supplies and tools kept in stores", icon: Warehouse, flag: "bmInventoryEnabled",
          count: urgent(stock?.out ?? 0, `${stock?.out} out of stock`, RED) ?? urgent(stock?.low ?? 0, `${stock?.low} running low`) ?? total(stock?.skus, "item") },
      ],
    },
    {
      title: "Money & reports",
      tint: NAVY,
      testId: "group-hub-money",
      sections: [
        { href: "/block-management/finance", title: "Service charge finance", description: "Budgets compared with actual spend", icon: PoundSterling, flag: "bmFinanceImportEnabled" },
        { href: "/block-management/packs", title: "Client reporting", description: "Board reports, ready to share with clients", icon: BarChart3,
          count: urgent(packsWaiting, `${packsWaiting} to finish`) ?? total(packs?.length, "report") },
        { href: "/block-management/documents", title: "Documents", description: "Building safety records (golden thread)", icon: FileText,
          count: urgent(toReview, `${toReview} to review`) ?? total(documents?.length, "document") },
      ],
    },
  ];
  const groups = allGroups
    .map((g) => ({ ...g, sections: g.sections.filter((s) => !s.flag || on(s.flag)) }))
    .filter((g) => g.sections.length);

  const blocks = [...(summary?.blocks ?? [])].sort(
    (a, b) => healthOf(a).order - healthOf(b).order || (b.openMaintenance ?? 0) - (a.openMaintenance ?? 0) || a.name.localeCompare(b.name),
  );

  const alerts: Alert[] = [];
  const flagUp = (show: unknown, alert: Alert) => { if (show) alerts.push(alert); };
  flagUp(critical, { key: "compliance", href: "/block-management/compliance", title: `${plural(critical, "compliance document")} expired`, detail: "Renew or upload the new certificate", icon: ShieldCheck, tint: RED });
  flagUp(overdue, { key: "jobs", href: overdueHref, title: `${plural(overdue, "job")} overdue`, detail: "Past the due date and still open", icon: Wrench, tint: RED });
  flagUp(lateLegal, { key: "legal", href: "/block-management/legal", title: `${plural(lateLegal, "legal case")} overdue`, detail: "Past the reply date", icon: Scale, tint: RED });
  flagUp(stock?.out, { key: "stock", href: "/block-management/inventory", title: `${plural(stock?.out ?? 0, "stock item")} out of stock`, detail: "Order more or move from another store", icon: Warehouse, tint: RED });
  for (const p of handovers ?? []) {
    flagUp(p.criticalBlockers, {
      key: `handover-${p.id}`,
      href: "/block-management/mobilisation",
      title: `${blockName(p.blockId) || "Block"} handover not ready`,
      detail: `${plural(p.criticalBlockers, "critical item")} missing · ${p.readinessPercent}% done`,
      icon: ClipboardList,
      tint: AMBER,
    });
  }
  for (const b of blocks) {
    flagUp(b.overdueInspections, {
      key: `inspection-${b.id}`,
      href: `/blocks/${b.id}?tab=overview`,
      title: `${b.name}: ${plural(b.overdueInspections, "overdue inspection")}`,
      detail: "Book or complete the inspection",
      icon: CalendarClock,
      tint: AMBER,
    });
  }
  flagUp(lateReviews, { key: "risk", href: "/block-management/risk", title: `${plural(lateReviews, "risk review")} overdue`, detail: "Check the hazard and update the record", icon: ShieldAlert, tint: AMBER });
  flagUp(toReview, { key: "documents", href: "/block-management/documents", title: `${plural(toReview, "document")} waiting for review`, detail: "Approve or reject", icon: FileText, tint: AMBER });

  /** Null while loading; a dash when the figure can't be shown. */
  const figure = (value: number | undefined, available = true) =>
    !available || isError ? "—" : summary ? (value ?? 0).toLocaleString("en-GB") : null;
  const variance = summary?.budgetVariance;

  return (
    <>
      <section className="space-y-4 md:space-y-6" data-testid="banner-bm-hub">
        <PageHeader
          icon={Building2}
          title="Block Management"
          description={
            summary
              ? `${plural(summary.blockCount, "block")} · ${plural(summary.unitCount, "property", "properties")}`
              : "Everything about your blocks in one place"
          }
          actions={
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <Link href="/block-management/overview">
                  <Landmark className="mr-2 h-4 w-4" aria-hidden />
                  Portfolio
                </Link>
              </Button>
              <Button asChild data-testid="button-bm-hub-new-block">
                <Link href="/blocks/new">
                  <Plus className="mr-2 h-4 w-4" aria-hidden />
                  Add Block
                </Link>
              </Button>
            </div>
          }
        />
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
          <BannerTile href="/block-management/compliance" testId="tile-hub-compliance" label="Expired compliance" icon={AlertTriangle}
            value={figure(critical, complianceEnabled)} alert={critical > 0} hint={complianceEnabled ? "Blocks and their properties" : "Compliance is off"} />
          <BannerTile href={jobsHref} testId="tile-hub-open-jobs" label="Open jobs" icon={Wrench}
            value={figure(summary?.openMaintenance, maintenanceEnabled)} hint={maintenanceEnabled ? "Open or in progress" : "Maintenance is off"} />
          <BannerTile href={overdueHref} testId="tile-hub-overdue-jobs" label="Overdue jobs" icon={CalendarClock}
            value={figure(overdue, maintenanceEnabled)} alert={overdue > 0} hint={maintenanceEnabled ? "Past the due date" : "Maintenance is off"} />
          <BannerTile href={on("bmFinanceImportEnabled") ? "/block-management/finance" : "/block-management/overview"} testId="tile-hub-budget" label="Budget variance" icon={PoundSterling}
            value={isError ? "—" : !summary ? null : variance == null ? "—" : money(Math.abs(variance))} alert={variance != null && variance > 0}
            hint={variance == null ? "No budget imported yet" : `${variance > 0 ? "Over budget" : variance < 0 ? "Under budget" : "On budget"}${summary?.budgetVarianceStatus === "reconciled" ? "" : " (draft)"}`} />
        </div>
      </section>

      <div className="grid gap-4 md:gap-6 lg:grid-cols-2">
        <Panel
          title="Your blocks"
          testId="panel-hub-blocks"
          action={blocks.length > 0 && (
            <HubLink href="/block-management/overview" className="shrink-0 text-sm font-medium text-[#027A74] hover:underline dark:text-[#2FCBC3]">
              {blocks.length > 5 ? `View all ${blocks.length}` : "View portfolio"}
            </HubLink>
          )}
        >
          <div className="grid gap-2">
            {!summary && !isError && [0, 1, 2].map((i) => <Skeleton key={i} className="h-[76px] rounded-xl" />)}
            {isError && <p className="py-6 text-center text-sm text-muted-foreground">Your blocks couldn't be loaded. Please refresh the page.</p>}
            {summary && !blocks.length && (
              <div className="py-8 text-center">
                <Building2 className="mx-auto h-8 w-8 text-primary" aria-hidden />
                <p className="mt-2 text-sm text-muted-foreground">No blocks yet. Add your first one to get started.</p>
              </div>
            )}
            {blocks.slice(0, 5).map((b) => <BlockRow key={b.id} block={b} imageUrl={photos.get(b.id)} />)}
          </div>
        </Panel>

        <Panel title="Needs attention" testId="panel-hub-attention" action={alerts.length > 0 && <Pill tint={RED}>{alerts.length}</Pill>}>
          <div className="grid gap-2">
            {!summary && !isError && [0, 1, 2].map((i) => <Skeleton key={i} className="h-[62px] rounded-xl" />)}
            {summary && !alerts.length && (
              <div className="py-8 text-center">
                <CheckCircle2 className="mx-auto h-8 w-8 text-[#3FA968]" aria-hidden />
                <p className="mt-2 text-sm text-muted-foreground">Nothing urgent right now.</p>
              </div>
            )}
            {isError && !alerts.length && <p className="py-6 text-center text-sm text-muted-foreground">This list couldn't be loaded. Please refresh the page.</p>}
            {(summary || isError) && alerts.slice(0, 6).map(({ key, href, title, detail, icon: Icon, tint }) => (
              <HubLink key={key} href={href} className={rowClass} testId={`row-hub-alert-${key}`}>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ background: tint.bg, color: tint.text }}>
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-foreground">{title}</span>
                  <span className="block text-xs leading-relaxed text-muted-foreground">{detail}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              </HubLink>
            ))}
            {alerts.length > 6 && <p className="pt-1 text-center text-xs text-muted-foreground">Showing the 6 most urgent of {alerts.length}</p>}
          </div>
        </Panel>
      </div>

      <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-2">
        {[[0, 3], [1, 2]].map((column, i) => (
          <div key={i} className="grid min-w-0 gap-4 md:gap-6">
            {column.map((n) => allGroups[n].testId).map((id) => {
              const group = groups.find((g) => g.testId === id);
              return group && <SectionGroup key={id} {...group} />;
            })}
          </div>
        ))}
      </div>
    </>
  );
}

export default function BlockManagementHub() {
  const { user } = useAuth();
  const { blockManagementEnabled } = useCompanyModules();
  const { data: organization } = useQuery<Organization>({
    queryKey: ["/api/organizations", user?.organizationId],
    enabled: !!user?.organizationId,
  });

  return (
    <div className={cn("container mx-auto min-w-0 space-y-4 md:space-y-6", pagePad)} data-testid="page-bm-hub">
      {blockManagementEnabled ? (
        <ControlRoom organization={organization} />
      ) : (
        <>
          <PageHeader icon={Building2} title="Block Management" description="Everything about your blocks in one place" />
          <Card className={cn(surfaceClass.panel)}>
            <CardContent className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 backdrop-blur-sm">
                <Building2 className="h-8 w-8 text-primary" />
              </div>
              <h3 className="text-xl font-semibold">Block Management is off</h3>
              <p className="mt-2 max-w-md text-sm text-muted-foreground">
                Turn it on in Settings → Internal Modules, then open this page again.
              </p>
              <Link href="/settings" className="mt-6">
                <Button>Open settings</Button>
              </Link>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
