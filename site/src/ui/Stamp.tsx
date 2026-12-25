import { motion } from "motion/react";
import { useMotionOk } from "./useMotionOk";

export type StampKind = "high" | "medium" | "low" | "pass";

const STYLE: Record<StampKind, { text: string; cls: string }> = {
  high: { text: "HIGH", cls: "text-stamp border-stamp bg-stamp/10" },
  medium: { text: "MEDIUM", cls: "text-amber border-amber bg-amber/10" },
  low: { text: "LOW", cls: "text-line border-line bg-line/10" },
  pass: { text: "PASSED", cls: "text-pass border-pass bg-pass/10" },
};

interface Props {
  kind: StampKind;
  label?: string; // override the word, e.g. "CHECKED"
  delay?: number;
}

/** A severity badge that lands once, like a rubber stamp. The word carries the meaning, not only the colour. */
export function Stamp({ kind, label, delay = 0 }: Props) {
  const ok = useMotionOk();
  const s = STYLE[kind];
  const rest = { scale: 1, opacity: 1, rotate: -3 };
  return (
    <motion.span
      className={`inline-block -rotate-3 select-none border-2 px-2.5 py-0.5 font-display text-lg font-semibold tracking-[0.18em] outline outline-1 outline-offset-2 outline-current/40 ${s.cls}`}
      initial={ok ? { scale: 1.9, opacity: 0, rotate: -14 } : false}
      whileInView={rest}
      animate={ok ? undefined : rest}
      viewport={{ once: true, amount: 0.8 }}
      transition={{ type: "spring", stiffness: 520, damping: 24, mass: 0.7, delay }}
    >
      {label ?? s.text}
    </motion.span>
  );
}
