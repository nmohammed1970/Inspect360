import type { ComponentType, ReactNode, SVGProps } from "react";
import { Link } from "wouter";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { pagePad } from "@/lib/responsive";

type IconComponent = ComponentType<SVGProps<SVGSVGElement> & { className?: string }>;

/**
 * Shared chrome for dedicated create/edit form pages.
 * Sticky actions keep right padding so Ivy/Messages FABs do not cover primary buttons.
 */
export function FormPageLayout({
  icon,
  title,
  description,
  backHref,
  backLabel = "Back",
  children,
  actions,
  className,
  /** Optional width override. Default matches list pages (full container, no max-w cap). */
  maxWidthClassName,
}: {
  icon?: IconComponent;
  title: ReactNode;
  description?: ReactNode;
  backHref: string;
  backLabel?: string;
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
  maxWidthClassName?: string;
}) {
  return (
    <div className={cn("container mx-auto min-w-0 space-y-4 md:space-y-6", pagePad, maxWidthClassName, className)}>
      <PageHeader
        icon={icon}
        leading={
          <Button variant="ghost" size="sm" className="-ml-2" asChild>
            <Link href={backHref}>
              <ArrowLeft className="mr-2 h-4 w-4" />
              {backLabel}
            </Link>
          </Button>
        }
        title={title}
        description={description}
      />
      <div className="space-y-6 rounded-lg border border-border/80 bg-card p-4 shadow-sm md:p-6">
        {children}
      </div>
      {actions ? (
        <div className="sticky bottom-0 z-10 -mx-4 border-t bg-background/95 px-4 py-4 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:-mx-0 sm:rounded-lg sm:border sm:px-6 md:pr-40">
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{actions}</div>
        </div>
      ) : null}
    </div>
  );
}
