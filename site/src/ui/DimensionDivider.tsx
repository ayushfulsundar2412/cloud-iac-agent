import { motion } from "motion/react";
import { useId } from "react";
import { useMotionOk } from "./useMotionOk";

interface Props {
  label?: string;
  className?: string;
}

/** A dimension line with end arrows and measurement ticks. Draws itself in once, when seen. */
export function DimensionDivider({ label, className = "" }: Props) {
  const ok = useMotionOk();
  const pid = useId();
  const anim = ok
    ? { initial: { pathLength: 0 }, whileInView: { pathLength: 1 }, viewport: { once: true, amount: 0.6 }, transition: { duration: 0.9, ease: "easeOut" as const } }
    : {};
  return (
    <div className={`relative my-8 text-line ${className}`} role="separator" aria-label={label ?? "divider"}>
      <svg width="100%" height="28" aria-hidden="true" className="block overflow-visible">
        <defs>
          <pattern id={pid} width="50" height="28" patternUnits="userSpaceOnUse">
            <path d="M0.5 14 V4 M10.5 14 V10 M20.5 14 V10 M30.5 14 V10 M40.5 14 V10" stroke="currentColor" strokeWidth="1" fill="none" />
          </pattern>
        </defs>
        <rect x="0" y="0" width="100%" height="28" fill={`url(#${pid})`} opacity="0.7" />
        <motion.line x1="0" y1="14" x2="100%" y2="14" stroke="currentColor" strokeWidth="1.5" {...anim} />
        <path d="M8 9 L0 14 L8 19 M0 4 V24" stroke="currentColor" strokeWidth="1.5" fill="none" />
        <svg x="100%" y="0" width="1" height="28" overflow="visible">
          <path d="M-8 9 L0 14 L-8 19 M0 4 V24" stroke="currentColor" strokeWidth="1.5" fill="none" />
        </svg>
      </svg>
      {label && (
        <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-sheet px-3 py-0.5 text-[11px] uppercase tracking-[0.2em] text-line">
          {label}
        </span>
      )}
    </div>
  );
}
