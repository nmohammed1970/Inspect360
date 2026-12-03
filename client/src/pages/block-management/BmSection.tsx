import type { ComponentType, ReactNode, SVGProps } from "react";
import { Link } from "wouter";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { ContextualLink } from "@/navigation";
import type { NavTrailEntry } from "@/navigation/types";
import { pagePad } from "@/lib/responsive";
import { cn } from "@/lib/utils";

type IconComponent = ComponentType<SVGProps<SVGSVGElement> & { className?: string }>;

export function BmListSection({
  title,
  count,
  children,
}: {
  title: string;
  count?: number;
  children: ReactNode;
}) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {title}
        </h2>
        {typeof count === "number" ? (
          <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
        ) : null}
      </div>
      <div className="space-y-2">{children}</div>
    </div>
  );
}

export function BmMetaChip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border border-border/70 bg-muted/30 px-2 py-0.5 text-[11px] text-muted-foreground",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function BmListCard({
  icon: Icon,
  title,
  subtitle,
  meta,
  badges,
  actions,
  href,
  fromLabel,
  trail,
  onClick,
  className,
}: {
  icon?: IconComponent;
  title: ReactNode;
  subtitle?: ReactNode;
  meta?: ReactNode;
  badges?: ReactNode;
  actions?: ReactNode;
  href?: string;
  /** When set with href, records NavContext via ContextualLink for BM → detail hops. */
  fromLabel?: string;
  trail?: NavTrailEntry[];
  onClick?: () => void;
  className?: string;
}) {
  const body = (
    <Card
      className={cn(
        "rounded-lg border-border/80 shadow-sm transition-colors",
        (href || onClick) && "hover:border-primary/40 hover:bg-muted/20 cursor-pointer",
        className,
      )}
    >
      <CardContent className="py-3.5 px-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 gap-3">
          {Icon ? (
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Icon className="h-4 w-4" aria-hidden />
            </div>
          ) : null}
          <div className="min-w-0 space-y-1.5">
            <div className="font-medium text-sm leading-snug text-foreground">{title}</div>
            {subtitle ? (
              <div className="text-xs text-muted-foreground leading-relaxed">{subtitle}</div>
            ) : null}
            {meta ? <div className="flex flex-wrap gap-1.5 pt-0.5">{meta}</div> : null}
          </div>
        </div>
        <div className="flex flex-col items-stretch gap-2 sm:items-end shrink-0">
          {badges ? <div className="flex flex-wrap gap-1.5 justify-start sm:justify-end">{badges}</div> : null}
          {actions ? (
            <div className="flex flex-wrap gap-2 justify-start sm:justify-end">{actions}</div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );

  if (href && fromLabel) {
    return (
      <ContextualLink
        href={href}
        fromLabel={fromLabel}
        trail={trail}
        className="block min-w-0 no-underline text-inherit"
        onClick={onClick as any}
      >
        {body}
      </ContextualLink>
    );
  }
  if (href) {
    return (
      <Link href={href} className="block min-w-0 no-underline text-inherit" onClick={onClick as any}>
        {body}
      </Link>
    );
  }
  return body;
}

export function BmSection({
  title,
  description,
  actions,
  children,
  testId,
  icon,
  toolbar,
}: {
  title: ReactNode;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  testId?: string;
  icon?: IconComponent;
  /** Optional filter / secondary controls under the header */
  toolbar?: ReactNode;
}) {
  return (
    <div
      className={cn("container mx-auto min-w-0 space-y-4 md:space-y-6", pagePad)}
      data-testid={testId}
    >
      <PageHeader
        icon={icon}
        title={title}
        description={description}
        actions={actions}
      />
      {toolbar ? <div className="min-w-0">{toolbar}</div> : null}
      <div className="space-y-4 md:space-y-5 min-w-0">{children}</div>
    </div>
  );
}

export function BmEmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: IconComponent;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <Card className="rounded-lg border-border/80 shadow-sm">
      <CardContent className="flex flex-col items-center justify-center py-14 md:py-16 px-6 text-center">
        <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-primary/10">
          <Icon className="h-8 w-8 text-primary" aria-hidden />
        </div>
        <h3 className="text-lg font-semibold tracking-tight md:text-xl">{title}</h3>
        {description ? (
          <p className="mt-2 max-w-md text-sm text-muted-foreground leading-relaxed">
            {description}
          </p>
        ) : null}
        {action ? <div className="mt-6">{action}</div> : null}
      </CardContent>
    </Card>
  );
}

export function BmPanel({
  title,
  description,
  children,
  className,
  headerEnd,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
  headerEnd?: ReactNode;
}) {
  return (
    <Card className={cn("rounded-lg border-border/80 shadow-sm overflow-hidden", className)}>
      <div className="flex flex-col gap-1 border-b border-border/70 bg-muted/20 px-4 py-3.5 sm:flex-row sm:items-start sm:justify-between sm:px-5">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold tracking-tight text-foreground md:text-base">
            {title}
          </h2>
          {description ? (
            <p className="mt-0.5 text-xs text-muted-foreground md:text-sm leading-relaxed">
              {description}
            </p>
          ) : null}
        </div>
        {headerEnd ? <div className="shrink-0">{headerEnd}</div> : null}
      </div>
      <CardContent className="p-4 sm:p-5">{children}</CardContent>
    </Card>
  );
}
