import { HeaderArt } from "@/components/HeaderArt";
import { useState, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  AlarmClock,
  AlertTriangle,
  BarChart3,
  CircleCheck,
  CirclePlus,
  Clock,
  Download,
  Inbox,
  Info,
  RefreshCw,
  Shapes,
  Timer,
  UserX,
  Users,
  type LucideIcon,
} from "lucide-react";
import { colours, plural, Tag, type Look } from "@/components/portal/PortalPage";
import { StatusBadge } from "@/components/StatusBadge";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { cn } from "@/lib/utils";
import { StatusMixChart } from "@/pages/communications/CommunicationsAnalyticsCharts";
import { communicationCaseStatusTone } from "@shared/statusPriorityStyles";
import { AMBER, categoryIcon, GREEN, GREY, NAVY, priorityLook, RED, TEAL } from "./caseLooks";

export type Analytics = {
  windowDays: number;
  volume: {
    totalCreated: number;
    openNow: number;
    resolved: number;
    unassigned: number;
    overdue: number;
  };
  slaPercent: number | null;
  medianFirstResponseMinutes?: number | null;
  reopenedRate?: number | null;
  byCategory: Array<{ key: string | null; label: string; count: number }>;
  byStatus?: Array<{ key: string; count: number }>;
  byTeam?: Array<{ ownerUserId: string | null; name: string; openCount: number; resolvedCount: number; overdueCount: number }>;
  attentionList: Array<{
    id: string;
    reference: string;
    subject: string;
    status: string;
    priority: string;
    ownerUserId?: string | null;
    overdue?: boolean;
    categoryKey?: string | null;
    categoryLabel?: string | null;
  }>;
};

const sentence = (value: string) => {
  const words = value.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export default function CommunicationsAnalytics() {
  const [days, setDays] = useState(30);
  const { user } = useAuth();
  const { toast } = useToast();

  const query = useQuery<Analytics>({
    queryKey: ["/api/communications/analytics", days],
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/communications/analytics?days=${days}`);
      return res.json();
    },
  });

  const exportMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/communications/analytics/export", { days });
      return res.json();
    },
    onSuccess: (payload) => {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `communications-analytics-${days}d.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast({ title: "Export downloaded (logged)" });
    },
    onError: (e: Error) => toast({ variant: "destructive", title: "Export failed", description: e.message }),
  });

  const userId = user?.id ?? "me";
  const data = query.data;

  return (
    <div className="pp">
      <div className="pp-content">
        <header className="pp-head">
          <div className="cs-head">
            <span className="cs-head-icon"><BarChart3 aria-hidden /></span>
            <div className="min-w-0">
              <h1 className="pp-title" data-testid="text-page-title">Communications analytics</h1>
              <p className="pp-sub">Volume, SLA, and attention across the communications hub</p>
            </div>
          </div>
          <HeaderArt />
          <div className="pp-actions ca-actions">
            <div className="rent-segments ca-period" role="group" aria-label="Period">
              {[7, 30, 90].map((d) => (
                <button key={d} type="button" aria-pressed={days === d} aria-label={`Last ${d} days`} onClick={() => setDays(d)} data-testid={`button-days-${d}`}>
                  {d}d
                </button>
              ))}
            </div>
            <button
              type="button"
              className="pp-btn"
              onClick={() => exportMutation.mutate()}
              disabled={exportMutation.isPending}
              data-testid="button-export"
            >
              <Download aria-hidden />Export
            </button>
            <Link href="/communications" className="pp-btn" data-testid="link-inbox"><Inbox aria-hidden />Inbox</Link>
          </div>
        </header>

        <section className="pp-band" aria-label="Overview">
          <div className="pp-band-head">
            <div className="pp-band-icon" style={{ background: NAVY.bg, color: NAVY.fg }}><BarChart3 aria-hidden /></div>
            <div>
              <h2 className="pp-band-title">Overview</h2>
              <p className="pp-band-sub ca-period-name">Last {days} days</p>
            </div>
          </div>

          {data ? (
            <Overview data={data} userId={userId} />
          ) : query.isError ? (
            <div className="pp-empty" role="alert">
              <div className="pp-empty-icon"><AlertTriangle aria-hidden /></div>
              <p className="pp-empty-title">Couldn't load analytics</p>
              <p className="pp-empty-text">Check your connection and try again.</p>
              <button type="button" className="pp-btn" onClick={() => query.refetch()} data-testid="button-retry"><RefreshCw aria-hidden />Try again</button>
            </div>
          ) : (
            <div aria-busy="true" aria-label="Loading analytics">
              <div className="rent-kpis ca-kpis">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="pp-skeleton" style={{ height: 124 }} />)}</div>
              <div className="rent-two">{[0, 1].map((i) => <div key={i} className="pp-skeleton" style={{ height: 240 }} />)}</div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function Overview({ data, userId }: { data: Analytics; userId: string }) {
  const { volume, slaPercent, attentionList } = data;
  const slaLow = slaPercent != null && slaPercent < 80;
  const late = volume.overdue > 0;
  const figures: Array<{ id: string; label: string; value: ReactNode; note: string; look: Look; bad?: boolean }> = [
    { id: "created", label: "Created", value: volume.totalCreated, note: `Last ${data.windowDays} days`, look: { ...NAVY, icon: CirclePlus } },
    { id: "open", label: "Open now", value: volume.openNow, note: "Active", look: { ...AMBER, icon: Inbox } },
    { id: "sla", label: "SLA %", value: slaPercent != null ? `${slaPercent}%` : "—", note: "First response met", look: { ...(slaLow ? RED : GREEN), icon: Clock }, bad: slaLow },
    { id: "median", label: "Median 1st response", value: data.medianFirstResponseMinutes?.toLocaleString("en-GB") ?? "—", note: "Minutes", look: { ...GREY, icon: Timer } },
    { id: "overdue", label: "Overdue", value: volume.overdue, note: `Unassigned ${volume.unassigned} · Reopen ${data.reopenedRate ?? 0}%`, look: { ...(late ? RED : GREY), icon: AlarmClock }, bad: late },
  ];
  const categories = data.byCategory.filter((row) => row.count > 0);
  const total = categories.reduce((sum, row) => sum + row.count, 0);
  const most = Math.max(1, ...categories.map((row) => row.count));
  const statuses = data.byStatus ?? [{ key: "open", count: volume.openNow }, { key: "resolved", count: volume.resolved }];
  const owners = [...(data.byTeam ?? [])].sort((a, b) => Number(!a.ownerUserId) - Number(!b.ownerUserId) || b.openCount - a.openCount);

  return (
    <>
      <div className="rent-kpis ca-kpis">
        {figures.map(({ id, label, value, note, look, bad }) => (
          <div key={id} className={cn("rent-kpi", bad && "is-late")} style={colours(look)} data-testid={`figure-${id}`}>
            <span className="pp-tile-icon" style={colours(look)}><look.icon aria-hidden /></span>
            <p className="rent-kpi-label">{label}</p>
            <p className="rent-kpi-value">{value}</p>
            <p className="rent-kpi-note">{note}</p>
          </div>
        ))}
      </div>
      <p className="ca-note">
        <Info aria-hidden />
        <span><b>SLA %</b> = cases answered within their first-response time ÷ cases whose first response was due (answered, or now past due).</span>
      </p>

      <div className="rent-two">
        <Card look={{ ...NAVY, icon: Shapes }} title="By category" text="Cases opened in this period, by type">
          {categories.length ? (
            <ul className="ca-bars">
              {categories.map((row) => {
                const Icon = categoryIcon(row.key);
                const share = Math.round((row.count / total) * 100);
                return (
                  <li key={row.key ?? row.label} title={`${row.label}: ${plural(row.count, "case")} (${share}%)`}>
                    <span className="ca-bar-label"><Icon aria-hidden /><span>{row.label}</span></span>
                    <span className="ca-bar" aria-hidden><span style={{ width: `${(row.count / most) * 100}%` }} /></span>
                    <span className="ca-bar-count"><b>{row.count}</b><span>{share}%</span></span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Nothing icon={BarChart3} title="No data in window" text="Cases opened in this period appear here by type." />
          )}
        </Card>

        <Card look={{ ...TEAL, icon: Users }} title="By owner" text="Who is handling this period's cases">
          <table className="ca-owners">
            <thead><tr><th scope="col">Name</th><th scope="col">Open</th><th scope="col">Resolved</th><th scope="col">Overdue</th></tr></thead>
            <tbody>
              {owners.map((row) => (
                <tr key={row.ownerUserId ?? "none"} data-testid={`row-owner-${row.ownerUserId ?? "none"}`}>
                  <th scope="row" className={cn(!row.ownerUserId && "is-unassigned")}>{row.name}{row.ownerUserId === userId ? " (you)" : ""}</th>
                  <td>{row.openCount}</td>
                  <td>{row.resolvedCount}</td>
                  <td className={cn(row.overdueCount > 0 && "rent-late")}>{row.overdueCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {owners.length ? null : <Nothing icon={Users} title="No owners in this window" text="Owners appear here once cases are assigned." />}
        </Card>
      </div>

      <Card
        look={{ ...RED, icon: AlertTriangle }}
        title="Needs attention"
        text="Overdue, urgent or unassigned cases right now"
        aside={attentionList.length ? <span className="pp-pill" style={{ background: RED.bg, color: RED.fg }} data-testid="text-attention-count">{plural(attentionList.length, "case")}</span> : null}
      >
        {attentionList.length ? (
          <ul className="ca-cases">
            {attentionList.map((row) => {
              const Icon = categoryIcon(row.categoryKey);
              const priority = priorityLook(row.priority);
              const href = `/communications/cases/${row.id}`;
              return (
                <li key={row.id} data-testid={`row-case-${row.id}`}>
                  <div className="ca-case">
                    <p className="ca-case-top">
                      <span className="ca-case-ref">{row.reference}</span>
                      <StatusBadge tone={communicationCaseStatusTone(row.status)}>{sentence(row.status)}</StatusBadge>
                    </p>
                    <p className="ca-case-title"><Link href={href}>{row.subject}</Link></p>
                    <div className="pp-tags">
                      {row.overdue ? <Tag look={{ ...RED, icon: AlarmClock }}>SLA overdue</Tag> : null}
                      <Tag look={priority}>{priority.label}</Tag>
                      {row.ownerUserId === null ? <Tag look={{ ...GREY, icon: UserX }}>Unassigned</Tag> : null}
                      {row.categoryLabel ? <span className="ca-case-category"><Icon aria-hidden />{row.categoryLabel}</span> : null}
                    </div>
                  </div>
                  <Link href={href} className="pp-btn" aria-label={`Open ${row.reference}`}><Inbox aria-hidden />Open case</Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="ca-clear">
            <span style={{ background: GREEN.bg, color: GREEN.fg }}><CircleCheck aria-hidden /></span>
            <div>
              <p className="rent-heading">Nothing urgent right now</p>
              <p className="rent-help">Overdue, urgent and unassigned cases will show here.</p>
            </div>
          </div>
        )}
      </Card>

      {statuses.some((row) => row.count > 0) ? (
        <Card look={{ ...NAVY, icon: BarChart3 }} title="By status" text="Cases opened in this period, by where they are now">
          <StatusMixChart rows={statuses} />
        </Card>
      ) : null}
    </>
  );
}

function Card({ look, title, text, aside, children }: { look: Look; title: string; text: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="rent-card ca-card" aria-label={title}>
      <div className="rent-card-head">
        <span className="pp-group-icon" style={{ background: look.bg, color: look.fg }}><look.icon aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <h3 className="rent-heading">{title}</h3>
          <p className="rent-help">{text}</p>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Nothing({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text: string }) {
  return (
    <div className="ca-nothing">
      <div className="pp-empty-icon"><Icon aria-hidden /></div>
      <p className="rent-heading">{title}</p>
      <p className="rent-help">{text}</p>
    </div>
  );
}
