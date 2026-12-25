import { motion } from "motion/react";
import type { StageData } from "../lib/mission";
import { useMotionOk } from "../ui/useMotionOk";

/** The five stages as a drawn sequence: nodes on a dimension line, with what each stage produced. */
export function Pipeline({ stages }: { stages: StageData[] }) {
  const ok = useMotionOk();
  return (
    <ol className="relative grid gap-10 lg:grid-cols-5 lg:gap-0" aria-label="Pipeline stages">
      <svg aria-hidden="true" className="absolute top-0 left-0 hidden h-10 w-full text-line lg:block" overflow="visible">
        <motion.line
          x1="20" y1="20" x2="100%" y2="20" stroke="currentColor" strokeWidth="1.5"
          initial={ok ? { pathLength: 0 } : false}
          whileInView={{ pathLength: 1 }}
          viewport={{ once: true, amount: 0.5 }}
          transition={{ duration: 1.4, ease: "easeOut" }}
        />
        <svg x="100%" y="0" width="1" height="40" overflow="visible">
          <path d="M-10 14 L0 20 L-10 26 M0 8 V32" stroke="currentColor" strokeWidth="1.5" fill="none" />
        </svg>
      </svg>
      {stages.map((s, i) => (
        <motion.li
          key={s.id}
          className="relative pl-16 lg:pr-5 lg:pl-0"
          initial={ok ? { opacity: 0, y: 14 } : false}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.4 }}
          transition={{ duration: 0.45, delay: ok ? 0.12 * i : 0 }}
        >
          {i < stages.length - 1 && <span aria-hidden="true" className="absolute top-10 -bottom-10 left-5 w-px bg-line/50 lg:hidden" />}
          <span className="absolute top-0 left-0 flex h-10 w-10 items-center justify-center rounded-full border-2 border-line bg-sheet text-sm font-bold lg:static" aria-hidden="true">
            {String(i + 1).padStart(2, "0")}
          </span>
          <h3 className="mt-0 font-display text-3xl font-semibold uppercase tracking-wider lg:mt-5">
            <span className="sr-only">Stage {i + 1}: </span>
            {s.name}
          </h3>
          <div className="mt-3 text-[11px] uppercase tracking-[0.2em] text-line">{s.unit}</div>
          <div className="mt-1 text-4xl leading-none font-bold tabular-nums xl:text-[2.6rem]">
            {s.prefix && <span className="mr-2 text-sm font-normal tracking-wider text-line">{s.prefix}</span>}
            {s.headline}
          </div>
          <ul className="mt-4 space-y-1.5 border-t border-line/30 pt-3 text-xs leading-snug text-paper/90">
            {s.details.map((d) => (
              <li key={d} className="flex gap-2">
                <span aria-hidden="true" className="text-line">-</span>
                <span>{d}</span>
              </li>
            ))}
          </ul>
        </motion.li>
      ))}
    </ol>
  );
}
