import { parseDiff, type DiffKind, type DiffLine } from "../lib/diff";

interface Props {
  diff: string | DiffLine[];
  title?: string;
  className?: string;
}

// Additions use the structural blue and removals use amber, so red and green keep their meaning
// (high risk, passed). The +/- marker also carries the meaning, so colour is never the only cue.
const ROW: Record<DiffKind, string> = {
  file: "font-bold text-paper bg-line/10",
  hunk: "text-line",
  add: "text-paper bg-line/20 border-l-2 border-line",
  del: "text-amber bg-amber/10 border-l-2 border-amber",
  ctx: "text-paper/80 border-l-2 border-transparent",
};
const MARK: Record<DiffKind, string> = { file: "", hunk: "", add: "+", del: "-", ctx: " " };
const SR: Record<DiffKind, string> = { file: "", hunk: "", add: "added: ", del: "removed: ", ctx: "" };

/** A coloured unified diff. All text is rendered as plain text. */
export function DiffView({ diff, title = "fixes.diff", className = "" }: Props) {
  const lines = typeof diff === "string" ? parseDiff(diff) : diff;
  return (
    <figure className={`border border-line/40 bg-prussian ${className}`}>
      <figcaption className="flex items-center justify-between border-b border-line/40 px-3 py-1.5 text-[11px] uppercase tracking-widest text-line">
        <span>{title}</span>
        <span>
          {lines.filter((l) => l.kind === "add").length} added, {lines.filter((l) => l.kind === "del").length} removed
        </span>
      </figcaption>
      <div tabIndex={0} role="group" aria-label={`${title}, unified diff`} className="max-h-[32rem] overflow-auto py-2 text-[13px] leading-6">
        {lines.map((l, i) => (
          <div key={i} className={`flex px-3 whitespace-pre ${ROW[l.kind]}`}>
            <span aria-hidden="true" className="w-5 shrink-0 select-none">{MARK[l.kind]}</span>
            <span>
              <span className="sr-only">{SR[l.kind]}</span>
              {l.text || " "}
            </span>
          </div>
        ))}
      </div>
    </figure>
  );
}
