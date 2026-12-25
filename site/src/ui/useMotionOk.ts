import { useReducedMotion } from "motion/react";

/** True when animation is allowed. False when the visitor prefers reduced motion. */
export function useMotionOk(): boolean {
  return !useReducedMotion();
}
