import type { ComponentType, ReactNode, SVGProps } from "react";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { pagePad } from "@/lib/responsive";
import { cn } from "@/lib/utils";

type IconComponent = ComponentType<SVGProps<SVGSVGElement> & { className?: string }>;

export function BmSection({
  title,
  description,
  actions,
  children,
  testId,
  icon,
  toolbar,
}: {
  title: string;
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
  description: string;
  action?: ReactNode;
}) {
  return (
    <Card className="rounded-lg border-border/80 shadow-sm">
      <CardContent className="flex flex-col items-center justify-center py-14 md:py-16 px-6 text-center">
        <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-primary/10">
          <Icon className="h-8 w-8 text-primary" aria-hidden />
        </div>
        <h3 className="text-lg font-semibold tracking-tight md:text-xl">{title}</h3>
        <p className="mt-2 max-w-md text-sm text-muted-foreground leading-relaxed">
          {description}
        </p>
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
