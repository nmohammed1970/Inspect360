import type { Transition } from "framer-motion";

/** Shared spring used by PortfolioEntityCard / entity lifts. */
export const MOTION_SPRING_ENTITY: Transition = {
  type: "spring",
  stiffness: 380,
  damping: 28,
};

/** Slightly softer spring for panels and list rows. */
export const MOTION_SPRING_PANEL: Transition = {
  type: "spring",
  stiffness: 400,
  damping: 32,
};

export const MOTION_LIFT = {
  entity: -4,
  panel: -2,
  row: -1,
} as const;

export type MotionLiftIntensity = keyof typeof MOTION_LIFT;

export function liftTransition(intensity: MotionLiftIntensity): Transition {
  return intensity === "entity" ? MOTION_SPRING_ENTITY : MOTION_SPRING_PANEL;
}
