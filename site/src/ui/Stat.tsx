interface Props {
  label: string;
  value: string;
  prefix?: string; // e.g. "up to" or "$"
  note?: string;
  tone?: "default" | "amber" | "red" | "green";
  size?: "xl" | "lg";
}

const TONE = { default: "text-paper", amber: "text-amber", red: "text-stamp", green: "text-pass" };

/** A huge monospace number with a small label above it. The value is always passed in from the snapshot. */
export function Stat({ label, value, prefix, note, tone = "default", size = "xl" }: Props) {
  const big = size === "xl" ? "text-[clamp(3.5rem,10vw,9rem)]" : "text-[clamp(2.25rem,5vw,4.5rem)]";
  return (
    <div>
      <div className="mb-1 text-[11px] uppercase tracking-[0.2em] text-line">{label}</div>
      <div className={`font-bold leading-[0.95] tabular-nums ${big} ${TONE[tone]}`}>
        {prefix && <span className="mr-2 align-baseline text-[0.28em] font-normal tracking-wider text-line">{prefix}</span>}
        {value}
      </div>
      {note && <div className="mt-2 max-w-[28ch] text-xs leading-snug text-line">{note}</div>}
    </div>
  );
}
