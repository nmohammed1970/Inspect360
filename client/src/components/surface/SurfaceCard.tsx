import * as React from "react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { MotionLift } from "./MotionLift";
import type { MotionLiftIntensity } from "./motionPresets";

export type SurfaceIntensity = "entity" | "panel" | "row" | "static";

/** Raw surface classes for non-Card elements (divs, list rows, links). */
const rawSurfaceChrome: Record<SurfaceIntensity, string> = {
  entity:
    "surface-glass rounded-2xl shadow-card transition-shadow duration-200 hover:shadow-card-hover overflow-hidden",
  panel:
    "surface-glass-panel shadow-card transition-shadow duration-200 hover:shadow-card-hover",
  row: "surface-glass-row shadow-sm",
  static: "bg-card border border-card-border rounded-xl shadow-card",
};

/** Card-specific: neutralize shadcn Card bg/border so soft-glass CSS wins. */
const cardSurfaceChrome: Record<SurfaceIntensity, string> = {
  entity: cn(
    "bg-transparent border-[var(--surface-glass-border)]",
    rawSurfaceChrome.entity,
  ),
  panel: cn(
    "bg-transparent border-[var(--surface-glass-border)]",
    rawSurfaceChrome.panel,
  ),
  row: cn(
    "bg-transparent border-[var(--surface-glass-border)]",
    rawSurfaceChrome.row,
  ),
  static: rawSurfaceChrome.static,
};

type SurfaceCardProps = React.ComponentPropsWithoutRef<typeof Card> & {
  intensity?: SurfaceIntensity;
  /** Wrap with MotionLift for entity/panel hover translate. */
  lift?: boolean;
  liftIntensity?: MotionLiftIntensity;
  liftLayout?: boolean;
  liftClassName?: string;
};

/**
 * Soft-glass Card with intensity tiers (T1 entity → T0 static).
 */
export const SurfaceCard = React.forwardRef<HTMLDivElement, SurfaceCardProps>(
  (
    {
      className,
      intensity = "panel",
      lift,
      liftIntensity,
      liftLayout = false,
      liftClassName,
      ...props
    },
    ref,
  ) => {
    const shouldLift =
      lift ?? (intensity === "entity" || intensity === "panel");
    const resolvedLift: MotionLiftIntensity =
      liftIntensity ??
      (intensity === "entity" ? "entity" : intensity === "row" ? "row" : "panel");

    const card = (
      <Card
        ref={ref}
        className={cn(cardSurfaceChrome[intensity], className)}
        {...props}
      />
    );

    if (!shouldLift || intensity === "static") {
      return card;
    }

    return (
      <MotionLift
        intensity={resolvedLift}
        layout={liftLayout}
        className={cn(intensity === "entity" && "h-full", liftClassName)}
      >
        {card}
      </MotionLift>
    );
  },
);
SurfaceCard.displayName = "SurfaceCard";

/** Class helpers for non-Card elements (divs, buttons, list rows). */
export const surfaceClass = {
  entity: rawSurfaceChrome.entity,
  panel: rawSurfaceChrome.panel,
  row: rawSurfaceChrome.row,
  static: rawSurfaceChrome.static,
  mediaZoom: "surface-media-zoom",
  chromeBlur: "surface-chrome-blur",
} as const;
