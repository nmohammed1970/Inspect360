import { motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import {
  MOTION_LIFT,
  liftTransition,
  type MotionLiftIntensity,
} from "./motionPresets";

type MotionLiftProps = {
  children: ReactNode;
  intensity?: MotionLiftIntensity;
  className?: string;
  layout?: boolean;
  /** When false, renders a plain div (CSS hover only). */
  enabled?: boolean;
  "data-testid"?: string;
};

/**
 * Framer lift wrapper matching PortfolioEntityCard hover motion.
 * Honors prefers-reduced-motion (no translate).
 */
export function MotionLift({
  children,
  intensity = "entity",
  className,
  layout = false,
  enabled = true,
  "data-testid": testId,
}: MotionLiftProps) {
  const reduceMotion = useReducedMotion();
  const y = MOTION_LIFT[intensity];

  if (!enabled || reduceMotion) {
    return (
      <div className={cn(className)} data-testid={testId}>
        {children}
      </div>
    );
  }

  return (
    <motion.div
      layout={layout}
      whileHover={{ y }}
      transition={liftTransition(intensity)}
      className={cn(className)}
      data-testid={testId}
    >
      {children}
    </motion.div>
  );
}
