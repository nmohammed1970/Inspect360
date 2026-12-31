import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Info,
  Pen,
  PoundSterling,
  SortDesc,
  Wrench,
} from "lucide-react";
import { ContextualLink } from "@/navigation";
import { TenantBand, TenantFilterTiles, type TenantTone } from "@/components/tenant/tenantUi";

export type TenantAlertItem = {
  id: string;
  title: string;
  meta?: string;
  why?: string;
  href: string;
  badge?: string;
  actionLabel?: string;
};

type TenantHomeAlertsProps = {
  inspections: TenantAlertItem[];
  requests: TenantAlertItem[];
  rent: TenantAlertItem[];
  signatures: TenantAlertItem[];
  tenancy: TenantAlertItem[];
  showRequests: boolean;
  showRent: boolean;
  totalAlerts: number;
};

function defaultTab(props: TenantHomeAlertsProps): string {
  if (props.inspections.length) return "inspections";
  if (props.signatures.length) return "signatures";
  if (props.showRequests && props.requests.length) return "requests";
  if (props.showRent && props.rent.length) return "rent";
  if (props.tenancy.length) return "tenancy";
  return "inspections";
}

function tileTone(count: number, active: TenantTone): { tone: TenantTone; countColor: string } {
  if (count <= 0) return { tone: "slate", countColor: "#3E5372" };
  return {
    tone: active,
    countColor: active === "pink" ? "#C42127" : active === "amber" ? "#8F5200" : "#013765",
  };
}

const GROUP_COPY: Record<
  string,
  { heading: (n: number) => string; empty: string; sort?: string; accent: string; icon: typeof ClipboardCheck }
> = {
  inspections: {
    heading: (n) => (n ? `${n} inspection${n === 1 ? "" : "s"} need action` : "No inspections need action"),
    empty: "You're all clear",
    sort: "Oldest first",
    accent: "#F5B13D",
    icon: ClipboardCheck,
  },
  signatures: {
    heading: (n) => (n ? `${n} signature${n === 1 ? "" : "s"} needed` : "No signatures need action"),
    empty: "You're all clear",
    sort: "Oldest first",
    accent: "#F5B13D",
    icon: FileText,
  },
  requests: {
    heading: (n) => (n ? `${n} open request${n === 1 ? "" : "s"}` : "No requests need action"),
    empty: "You're all clear",
    sort: "Most recent first",
    accent: "#6C8EBF",
    icon: Wrench,
  },
  rent: {
    heading: (n) => (n ? `${n} payment${n === 1 ? "" : "s"} overdue` : "No rent items need action"),
    empty: "You're all clear",
    sort: "Most overdue first",
    accent: "#EC6A6F",
    icon: PoundSterling,
  },
  tenancy: {
    heading: (n) => (n ? `${n} tenancy item${n === 1 ? "" : "s"} need action` : "No tenancy items need action"),
    empty: "You're all clear",
    sort: "Soonest first",
    accent: "#F5B13D",
    icon: Calendar,
  },
};

export function TenantHomeAlerts(props: TenantHomeAlertsProps) {
  const {
    inspections,
    requests,
    rent,
    signatures,
    tenancy,
    showRequests,
    showRent,
    totalAlerts,
  } = props;
  const [tab, setTab] = useState(defaultTab(props));
  const [picked, setPicked] = useState(false);

  useEffect(() => {
    if (!picked) setTab(defaultTab(props));
  }, [
    picked,
    props.inspections.length,
    props.signatures.length,
    props.requests.length,
    props.rent.length,
    props.tenancy.length,
    props.showRequests,
    props.showRent,
  ]);

  const groups: Record<string, TenantAlertItem[]> = {
    inspections,
    signatures,
    requests,
    rent,
    tenancy,
  };

  const tiles = [
    {
      id: "inspections",
      label: "Inspections",
      sub: inspections.length ? `${inspections.length} pending` : "Nothing pending",
      count: inspections.length,
      icon: <ClipboardCheck className="h-4 w-4" />,
      ...tileTone(inspections.length, "amber"),
    },
    {
      id: "signatures",
      label: "Signatures",
      sub: signatures.length ? `${signatures.length} report${signatures.length === 1 ? "" : "s"} to sign` : "Nothing to sign",
      count: signatures.length,
      icon: <Pen className="h-4 w-4" />,
      ...tileTone(signatures.length, "amber"),
    },
    ...(showRequests
      ? [
          {
            id: "requests",
            label: "Requests",
            sub: requests.length ? `${requests.length} open` : "No open cases",
            count: requests.length,
            icon: <Wrench className="h-4 w-4" />,
            ...tileTone(requests.length, "navy" as TenantTone),
          },
        ]
      : []),
    ...(showRent
      ? [
          {
            id: "rent",
            label: "Rent",
            sub: rent.length ? `${rent.length} payment${rent.length === 1 ? "" : "s"} overdue` : "Nothing to do",
            count: rent.length,
            icon: <PoundSterling className="h-4 w-4" />,
            ...tileTone(rent.length, "pink" as TenantTone),
          },
        ]
      : []),
    {
      id: "tenancy",
      label: "Tenancy",
      sub: tenancy.length ? "Needs attention" : "Nothing to do",
      count: tenancy.length,
      icon: <FileText className="h-4 w-4" />,
      ...tileTone(tenancy.length, "amber"),
    },
  ];

  const current = groups[tab] || inspections;
  const copy = GROUP_COPY[tab] || GROUP_COPY.inspections;
  const Icon = copy.icon;

  return (
    <TenantBand
      id="needs-attention"
      icon={<AlertTriangle className="h-5 w-5" />}
      title="Needs attention"
      subtitle="Things only you can do, most urgent first"
      tone="pink"
      extra={
        <span className="tp-pill tp-pill-pink" data-testid="badge-tenant-alerts-total">
          {totalAlerts} {totalAlerts === 1 ? "item" : "items"}
        </span>
      }
    >
      <div className="tp-card tp-ar" id="ar" data-testid="panel-tenant-alerts">
        <div className="tp-card-head">
          <div className="tp-card-icon" style={{ background: "#FCDDDF", color: "#B91C22" }}>
            <AlertTriangle className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="tp-card-title">Action Required</p>
            <p className="tp-subtitle">Pick a category, then work from the top down</p>
          </div>
        </div>
        <div className="ar-body">
          <TenantFilterTiles
            className="tp-atiles"
            tiles={tiles}
            value={tab}
            onChange={(id) => {
              setPicked(true);
              setTab(id);
            }}
          />
          <div className="pbox">
            <div className="lh">
              <p>{copy.heading(current.length)}</p>
              {current.length && copy.sort ? (
                <p className="tp-subtitle">
                  <SortDesc className="mr-1 inline h-3.5 w-3.5" />
                  {copy.sort}
                </p>
              ) : null}
            </div>
            {current.length === 0 ? (
              <div className="ok">
                <CheckCircle2 className="h-4 w-4" />
                {copy.empty}
              </div>
            ) : (
              current.map((item, index) => (
                <div
                  key={item.id}
                  className="item"
                  style={{ borderLeftColor: copy.accent }}
                  data-testid={`alert-${tab}-${item.id}`}
                >
                  <div
                    className="ri"
                    style={{
                      background: tab === "rent" ? "#FCDDDF" : tab === "requests" ? "#DCE5F0" : "#FFEBC7",
                      color: tab === "rent" ? "#B91C22" : tab === "requests" ? "#013765" : "#8F5200",
                    }}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="body">
                    <p className="tp-t">
                      <span className="rank">{index + 1}</span>
                      {item.title}
                    </p>
                    {item.meta ? <p className="tp-s" style={{ marginTop: 2 }}>{item.meta}</p> : null}
                    {item.why ? (
                      <p className="why">
                        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        {item.why}
                      </p>
                    ) : null}
                  </div>
                  <div className="side2">
                    {item.badge ? (
                      <span className={`tp-pill ${tab === "rent" ? "tp-pill-pink" : "tp-pill-amber"}`}>
                        {item.badge}
                      </span>
                    ) : null}
                    <ContextualLink href={item.href} fromLabel="Home" className={index === 0 ? "tp-btn tp-btn-cy" : "tp-btn tp-btn-soft"}>
                      {item.actionLabel || "Open"}
                    </ContextualLink>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </TenantBand>
  );
}
