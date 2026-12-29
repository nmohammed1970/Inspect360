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
  /** Optional width override. Default matches list pages (full width). */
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
    <div className={cn("container mx-auto min-w-0", pagePad, className)}>
      {/* The page container is made full width by the app shell, so the column is capped here. */}
      <div className={cn("mx-auto min-w-0 space-y-4 md:space-y-6", maxWidthClassName)}>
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
      <div className="space-y-6 surface-glass-panel p-4 md:p-7">
        {children}
      </div>
      {actions ? (
        <div className="sticky bottom-0 z-10 -mx-3.5 border-t bg-white/85 px-3.5 py-4 shadow-card backdrop-blur-lg dark:bg-background/90 sm:-mx-0 sm:rounded-card sm:border sm:px-6 md:pr-40">
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">{actions}</div>
        </div>
      ) : null}
      </div>
    </div>
  );
}
