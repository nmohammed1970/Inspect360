import { HeaderArt } from "@/components/HeaderArt";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "wouter";
import { ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";

export const TENANT_LOAD_SLOW_MS = 8000;

export type TenantTone = "teal" | "navy" | "pink" | "amber" | "green" | "slate" | "purple";

export function TenantPage({
  children,
  className,
  testId,
}: {
  children: ReactNode;
  className?: string;
  testId?: string;
}) {
  return (
    <div className={cn("tp-page min-w-0", className)} data-testid={testId}>
      {children}
    </div>
  );
}

export function TenantPageHeader({
  title,
  subtitle,
  actions,
  testId,
  icon,
  iconTone = "teal",
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  testId?: string;
  icon?: ReactNode;
  iconTone?: TenantTone;
}) {
  return (
    <div className="tp-header">
      <div className="tp-phd">
        {icon ? (
          <div className={cn("tp-phd-icon", `tone-${iconTone}`)} aria-hidden>
            {icon}
          </div>
        ) : null}
        <div className="min-w-0">
          <h1 className="tp-title" data-testid={testId}>
            {title}
          </h1>
          {subtitle ? <div className="tp-subtitle">{subtitle}</div> : null}
        </div>
      </div>
      <HeaderArt />
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function TenantBand({
  icon,
  title,
  subtitle,
  extra,
  children,
  id,
  tone = "teal",
  plain = false,
}: {
  icon?: ReactNode;
  title?: string;
  subtitle?: ReactNode;
  extra?: ReactNode;
  children: ReactNode;
  id?: string;
  tone?: TenantTone;
  plain?: boolean;
}) {
  return (
    <section className="tp-band" id={id}>
      {plain ? null : (
        <div className="tp-band-head">
          {icon ? <div className={cn("tp-band-icon", tone !== "teal" && `tone-${tone}`)}>{icon}</div> : null}
          <div className="min-w-0 flex-1">
            {title ? <p className="tp-band-title">{title}</p> : null}
            {subtitle ? <p className="tp-band-sub">{subtitle}</p> : null}
          </div>
          {extra}
        </div>
      )}
      {children}
    </section>
  );
}

export function TenantKpi({
  label,
  value,
  hint,
  icon,
  critical,
  progress,
  testId,
  tone = "navy",
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  critical?: boolean;
  progress?: number;
  testId?: string;
  tone?: TenantTone;
}) {
  return (
    <div className="tp-kpi" data-testid={testId}>
      <div className="tp-kpi-top">
        <p className="tp-kpi-label">{label}</p>
        {icon ? <div className={cn("tp-kpi-icon", `tone-${tone}`)}>{icon}</div> : null}
      </div>
      <p className={cn("tp-kpi-value", critical && "is-critical")}>{value}</p>
      {hint ? <p className="tp-subtitle">{hint}</p> : null}
      <div className="tp-prog">
        {progress != null ? (
          <span
            style={{
              width: `${Math.max(0, Math.min(100, progress))}%`,
              background: critical ? "#EC6A6F" : "#2FCBC3",
            }}
          />
        ) : null}
      </div>
    </div>
  );
}

export type TenantTile = {
  id: string;
  label: string;
  sub?: string;
  count?: number;
  icon?: ReactNode;
  tone?: TenantTone;
  countColor?: string;
};

export function TenantFilterTiles({
  tiles,
  value,
  onChange,
  className,
}: {
  tiles: TenantTile[];
  value: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  return (
    <div className={cn("tp-tiles", className)} role="tablist">
      {tiles.map((tile) => (
        <button
          key={tile.id}
          type="button"
          role="tab"
          aria-selected={value === tile.id}
          className={cn("tp-tile", value === tile.id && "is-on")}
          onClick={() => onChange(tile.id)}
        >
          <div className={cn("tp-tile-icon", tile.tone && `tone-${tile.tone}`)}>{tile.icon}</div>
          <div className="min-w-0">
            <p className="tp-tile-label">{tile.label}</p>
            {tile.sub ? <p className="tp-tile-sub">{tile.sub}</p> : null}
          </div>
          {tile.count != null ? (
            <span className="tp-tile-count" style={tile.countColor ? { color: tile.countColor } : undefined}>
              {tile.count}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

export function TenantEmpty({
  icon,
  title,
  description,
  action,
  children,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="tp-empty">
      {icon ? <div className="tp-empty-icon">{icon}</div> : null}
      <p className="tp-empty-title">{title}</p>
      {description ? <p className="tp-subtitle">{description}</p> : null}
      {action}
      {children}
    </div>
  );
}

export function TenantFlow({
  steps,
}: {
  steps: Array<{ title: string; detail: string }>;
}) {
  return (
    <div className="tp-flow" aria-label="How this works">
      {steps.map((step, index) => (
        <div key={step.title} className="tp-flow-step">
          <div className="tp-empty-icon h-11 w-11 text-sm font-semibold">{index + 1}</div>
          <div>
            <p className="tp-tile-label">{step.title}</p>
            <p className="tp-tile-sub">{step.detail}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

export function TenantLoading({
  variant = "list",
  onRetry,
}: {
  variant?: "home" | "list" | "rent" | "form";
  onRetry?: () => void;
}) {
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), TENANT_LOAD_SLOW_MS);
    return () => window.clearTimeout(timer);
  }, []);

  if (slow) {
    return (
      <TenantPage>
        <div className="tp-slow" role="alert">
          <p className="tp-empty-title">This is taking longer than usual</p>
          <p className="tp-subtitle">Check your connection, then try again.</p>
          <button type="button" className="tp-btn tp-btn-pri" onClick={() => (onRetry ? onRetry() : window.location.reload())}>
            Try again
          </button>
        </div>
      </TenantPage>
    );
  }

  return (
    <TenantPage>
      <div className="tp-skel" role="status" aria-live="polite">
        <span className="sr-only">Loading</span>
        <span className="tp-skel-bar h-8 w-48" />
        <span className="tp-skel-bar h-4 w-64" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <span className="tp-skel-bar h-24" />
          <span className="tp-skel-bar h-24" />
          <span className="tp-skel-bar h-24" />
          <span className="tp-skel-bar h-24" />
        </div>
        {variant !== "form" ? <span className="tp-skel-bar h-48" /> : <span className="tp-skel-bar h-64" />}
      </div>
    </TenantPage>
  );
}

export function TenantQuickLink({
  href,
  label,
  detail,
  icon,
  bg,
  fg,
  ac,
}: {
  href: string;
  label: string;
  detail: string;
  icon: ReactNode;
  bg: string;
  fg: string;
  ac: string;
}) {
  return (
    <Link
      href={href}
      className="pt"
      style={{ "--bg": bg, "--fg": fg, "--ac": ac } as CSSProperties}
    >
      <span className="top">
        <span className="pic">{icon}</span>
        <span className="go" aria-hidden>
          <ArrowUpRight className="h-4 w-4" />
        </span>
      </span>
      <span className="pl">{label}</span>
      <span className="pd">{detail}</span>
    </Link>
  );
}

export function TenantPropertyArt({ className = "yh-art" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 320 150" aria-hidden="true" fill="none">
      <circle cx="262" cy="36" r="17" fill="#FFEBC7" />
      <path d="M0 150c30-34 74-40 112-22 40-32 98-34 138-8 28-10 52-4 70 12v18H0Z" fill="#C3EEEA" />
      <rect x="36" y="84" width="60" height="66" rx="3" fill="#A9DFDC" />
      <path d="M29 88 66 58l37 30Z" fill="#5FC4BE" />
      <rect x="48" y="98" width="13" height="14" rx="2" fill="#F4FCFB" />
      <rect x="71" y="98" width="13" height="14" rx="2" fill="#F4FCFB" />
      <rect x="204" y="44" width="15" height="30" rx="2" fill="#013765" />
      <rect x="122" y="74" width="104" height="76" rx="3" fill="#FFFFFF" />
      <path d="M110 80 174 30l64 50Z" fill="#013765" />
      <rect x="162" y="106" width="24" height="44" rx="3" fill="#03B5AD" />
      <circle cx="180.5" cy="129" r="1.8" fill="#FFFFFF" />
      <rect x="133" y="92" width="20" height="20" rx="3" fill="#CFE3F3" />
      <path d="M143 92v20M133 102h20" stroke="#FFFFFF" strokeWidth="2" />
      <rect x="195" y="92" width="20" height="20" rx="3" fill="#CFE3F3" />
      <path d="M205 92v20M195 102h20" stroke="#FFFFFF" strokeWidth="2" />
      <circle cx="174" cy="62" r="7" fill="#CFF4F1" />
      <rect x="273" y="108" width="5" height="42" rx="2" fill="#3E5372" />
      <circle cx="275.5" cy="97" r="20" fill="#2FB5AE" />
      <rect x="18" y="122" width="4" height="28" rx="2" fill="#3E5372" />
      <circle cx="20" cy="114" r="13" fill="#2FB5AE" />
      <path d="M238 150c2-13 12-18 20-11 5 2 7 6 7 11Z" fill="#6FD0CA" />
    </svg>
  );
}
