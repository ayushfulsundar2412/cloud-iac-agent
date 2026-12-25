import { motion } from "motion/react";
import type { SeverityRow } from "../lib/mission";
import { Stamp } from "../ui/Stamp";
import { useMotionOk } from "../ui/useMotionOk";

const BAR = { high: "bg-stamp", medium: "bg-amber", low: "bg-line" } as const;

/** Findings by severity as three drawn bars. Bar length = count / largest count. */
export function SeverityBars({ rows, total }: { rows: SeverityRow[]; total: number }) {
  const ok = useMotionOk();
  return (
    <figure className="border border-line/40 bg-prussian/60 p-5">
      <figcaption className="mb-5 flex items-baseline justify-between text-[11px] uppercase tracking-[0.2em] text-line">
        <span>Fig. 1 / findings by severity</span>
        <span>{total} total</span>
      </figcaption>
      <ul className="space-y-6">
        {rows.map((r, i) => (
          <li key={r.severity} className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-4">
            <Stamp kind={r.severity} delay={0.15 * i} />
            <div className="relative h-7 border-l-2 border-line/70" aria-hidden="true">
              <div
                className="absolute inset-0 opacity-60"
                style={{ backgroundImage: "repeating-linear-gradient(90deg, rgba(143,184,222,.35) 0 1px, transparent 1px 10%)" }}
              />
              <motion.div
                className={`absolute inset-y-1 left-0 origin-left ${BAR[r.severity]}`}
                style={{ width: `${Math.max(r.share, 0.02) * 100}%` }}
                initial={ok ? { scaleX: 0 } : false}
                whileInView={{ scaleX: 1 }}
                viewport={{ once: true, amount: 0.8 }}
                transition={{ duration: 0.7, delay: 0.15 * i + 0.1, ease: "easeOut" }}
              />
            </div>
            <span className="text-right text-5xl font-bold leading-none tabular-nums">{r.count}</span>
          </li>
        ))}
      </ul>
      <p className="mt-5 text-[11px] leading-snug text-line">Bar length is each count against the largest count. Red marks high risk only.</p>
    </figure>
  );
}
