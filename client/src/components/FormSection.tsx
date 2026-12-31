import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function FormSection({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("space-y-4 border-t border-border/60 pt-6 first:border-t-0 first:pt-0", className)}>
      <div className="flex items-start gap-2.5">
        <span className="mt-1 h-5 w-1 flex-none rounded-full bg-primary" aria-hidden />
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold tracking-tight text-foreground">{title}</h2>
          {description ? (
            <p className="text-sm text-muted-foreground">{description}</p>
          ) : null}
        </div>
      </div>
      {/* Fields sit two to a row. A page's own grid, a lone child, or running text takes the whole row. */}
      <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2 [&>*:only-child]:col-span-full [&>.grid]:col-span-full [&>ol]:col-span-full [&>p]:col-span-full [&>table]:col-span-full [&>ul]:col-span-full">
        {children}
      </div>
    </section>
  );
}
