import type { ComponentType, ReactNode, SVGProps } from "react";
import { MotionLift, surfaceClass } from "@/components/surface";
import { cn } from "@/lib/utils";

export type MetricDotTone =
  | "success"
  | "warning"
  | "critical"
  | "info"
  | "primary"
  | "muted"
  | "action";

/** @deprecated Prefer MetricDotTone — same values */
export type MetricTone = MetricDotTone;

type IconComponent = ComponentType<SVGProps<SVGSVGElement> & { className?: string }>;

const toneStyles: Record<
  MetricDotTone,
  {
    border: string;
    value: string;
    iconWrap: string;
    icon: string;
  }
> = {
  muted: {
    border: "border-t-border",
    value: "text-foreground",
    iconWrap: "bg-muted",
    icon: "text-muted-foreground",
  },
  primary: {
    border: "border-t-primary",
    value: "text-foreground",
    iconWrap: "bg-primary/10",
    icon: "text-primary",
  },
  info: {
    border: "border-t-[color:var(--brand-info)]",
    value: "text-foreground",
    iconWrap: "bg-[color:var(--brand-info)]/10",
    icon: "text-[color:var(--brand-info)]",
  },
  warning: {
    border: "border-t-[color:var(--brand-warning)]",
    value: "text-foreground",
    iconWrap: "bg-[color:var(--brand-warning)]/15",
    icon: "text-[color:var(--brand-warning)]",
  },
  action: {
    border: "border-t-[color:var(--brand-warning)]",
    value: "text-foreground",
    iconWrap: "bg-[color:var(--brand-warning)]/15",
    icon: "text-[color:var(--brand-warning)]",
  },
  critical: {
    border: "border-t-[color:var(--brand-critical)]",
    value: "text-[color:var(--brand-critical)]",
    iconWrap: "bg-[color:var(--brand-critical)]/10",
    icon: "text-[color:var(--brand-critical)]",
  },
  success: {
    border: "border-t-[color:var(--brand-success)]",
    value: "text-foreground",
    iconWrap: "bg-[color:var(--brand-success)]/10",
    icon: "text-[color:var(--brand-success)]",
  },
};

type MetricSummaryCardProps = {
  value: ReactNode;
  /** Small muted label at top (e.g. "Open") */
  label: string;
  /** Muted caption under the value (e.g. "Assigned") */
  subLabel?: ReactNode;
  /** Accent tone for top border, value colour, and icon chip */
  tone?: MetricDotTone;
  /** @deprecated Use `tone` */
  dot?: MetricDotTone;
  icon?: IconComponent;
  className?: string;
  onClick?: () => void;
  active?: boolean;
  testId?: string;
  valueTestId?: string;
};

/**
 * Shared KPI / summary card — matches Work Orders Summary strip:
 * top accent border, icon chip beside the label, large number (red when critical), optional note.
 */
export function MetricSummaryCard({
  value,
  label,
  subLabel,
  tone,
  dot,
  icon: Icon,
  className,
  onClick,
  active,
  testId,
  valueTestId,
}: MetricSummaryCardProps) {
  const resolvedTone: MetricDotTone = tone ?? dot ?? "muted";
  const styles = toneStyles[resolvedTone];
  const Comp = onClick ? "button" : "div";

  const inner = (
    <Comp
      type={onClick ? "button" : undefined}
      onClick={onClick}
      data-testid={testId}
      className={cn(
        "metric-card relative flex h-full w-full min-w-0 flex-col p-4 text-left",
        surfaceClass.panel,
        styles.border,
        onClick && "cursor-pointer hover:bg-muted/30",
        active && "ring-1 ring-primary/25 bg-primary/[0.03]",
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        {Icon ? (
          <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", styles.iconWrap)}>
            <Icon className={cn("h-4 w-4", styles.icon)} aria-hidden />
          </span>
        ) : null}
        <p className="min-w-0 text-[13px] font-semibold leading-tight text-foreground">{label}</p>
      </div>
      <p
        className={cn(
          "mt-3 font-bold tabular-nums",
          // Words ("Unavailable") are longer than numbers, so they are set smaller.
          typeof value === "string" && /^[a-z]{4}/i.test(value) ? "text-base leading-[26px]" : "text-[26px] leading-none",
          styles.value,
        )}
        data-testid={valueTestId}
      >
        {value}
      </p>
      {subLabel != null && subLabel !== "" ? (
        <p className="mt-2 text-[12.5px] text-muted-foreground leading-snug">{subLabel}</p>
      ) : null}
    </Comp>
  );

  if (!onClick) return inner;

  return (
    <MotionLift intensity="panel" className="h-full min-w-0 w-full">
      {inner}
    </MotionLift>
  );
}
