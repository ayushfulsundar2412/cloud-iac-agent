import type { ReactNode } from "react";

interface SheetProps {
  sheetNo: string; // e.g. "S-01"
  title: string;
  date: string;
  children: ReactNode;
  className?: string;
  id?: string;
}

function Bracket({ pos }: { pos: "tl" | "tr" | "bl" | "br" }) {
  const sides = {
    tl: "top-0 left-0 border-t-2 border-l-2",
    tr: "top-0 right-0 border-t-2 border-r-2",
    bl: "bottom-0 left-0 border-b-2 border-l-2",
    br: "bottom-0 right-0 border-b-2 border-r-2",
  }[pos];
  return <span aria-hidden="true" className={`pointer-events-none absolute h-5 w-5 border-line ${sides}`} />;
}

/** A drawing sheet: thin frame, corner brackets and a title block at the bottom right. */
export function Sheet({ sheetNo, title, date, children, className = "", id }: SheetProps) {
  return (
    <section id={id} aria-label={title} className={`relative border border-line/30 bg-sheet/80 p-5 sm:p-8 ${className}`}>
      <Bracket pos="tl" />
      <Bracket pos="tr" />
      <Bracket pos="bl" />
      <Bracket pos="br" />
      {children}
      <dl className="mt-10 ml-auto grid w-full max-w-xl grid-cols-[auto_1fr_auto] border border-line/50 text-[11px] leading-tight sm:grid-cols-[auto_1fr_auto_auto]">
        <div className="border-r border-line/50 px-3 py-2">
          <dt className="text-line uppercase tracking-widest">Sheet</dt>
          <dd className="mt-1 font-bold text-paper">{sheetNo}</dd>
        </div>
        <div className="border-r border-line/50 px-3 py-2">
          <dt className="text-line uppercase tracking-widest">Title</dt>
          <dd className="mt-1 font-bold text-paper">{title}</dd>
        </div>
        <div className="border-line/50 px-3 py-2 sm:border-r">
          <dt className="text-line uppercase tracking-widest">Date</dt>
          <dd className="mt-1 text-paper">{date}</dd>
        </div>
        <div className="col-span-3 border-t border-line/50 px-3 py-2 sm:col-span-1 sm:border-t-0">
          <dt className="text-line uppercase tracking-widest">Drawn by</dt>
          <dd className="mt-1 text-paper">Cloud IaC Agent</dd>
        </div>
      </dl>
    </section>
  );
}
