import { useEffect, type ReactNode } from "react";
import { Link } from "react-router";

export const BRAND = "Cloud IAC";

/** Sets the browser tab title for a page. */
export function useTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} | ${BRAND}` : BRAND;
  }, [title]);
}

const BTN = "inline-flex items-center rounded px-4 py-2 font-mono text-xs font-bold uppercase tracking-widest";
export const PRIMARY = `${BTN} bg-paper text-prussian hover:bg-white`;
export const SECONDARY = `${BTN} border border-line text-paper hover:bg-sheet`;

export function ButtonLink({ to, children, primary = false }: { to: string; children: ReactNode; primary?: boolean }) {
  return (
    <Link to={to} className={primary ? PRIMARY : SECONDARY}>
      {children}
    </Link>
  );
}

export function PageHeading({ eyebrow, children, lead }: { eyebrow?: string; children: ReactNode; lead?: ReactNode }) {
  return (
    <header className="mb-8 max-w-3xl">
      {eyebrow ? <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-line">{eyebrow}</p> : null}
      <h1 className="mt-2 font-display text-4xl font-semibold uppercase leading-tight tracking-wide text-paper sm:text-5xl">{children}</h1>
      {lead ? <p className="mt-4 text-base leading-relaxed text-paper/90">{lead}</p> : null}
    </header>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10 max-w-3xl">
      <h2 className="font-display text-2xl font-semibold uppercase tracking-wide text-paper">{title}</h2>
      <div className="mt-3 space-y-3 text-sm leading-relaxed text-paper/90">{children}</div>
    </section>
  );
}

/** A visible label that a page shows on anything built from invented data. */
export function SampleLabel({ children = "Sample data. Invented estate." }: { children?: ReactNode }) {
  return (
    <span className="inline-block rounded border border-amber px-2 py-0.5 font-mono text-[11px] uppercase tracking-widest text-amber">
      {children}
    </span>
  );
}

export function DraftBanner({ children }: { children: ReactNode }) {
  return (
    <p role="note" className="mb-6 max-w-3xl rounded border border-amber px-4 py-3 text-sm text-amber">
      {children}
    </p>
  );
}

export function List({ items }: { items: readonly string[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5">
      {items.map((i) => (
        <li key={i}>{i}</li>
      ))}
    </ul>
  );
}
