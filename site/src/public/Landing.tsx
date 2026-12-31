import { PATHS } from "../lib/paths";
import { HERO, PROOF_POINTS } from "../lib/publicContent";
import { ButtonLink, useTitle } from "./ui";

export function Landing() {
  useTitle("");
  return (
    <>
      <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-line">{HERO.audience}</p>
      <h1 className="mt-4 max-w-4xl font-display text-5xl font-semibold uppercase leading-[1.05] tracking-wide text-paper sm:text-7xl">{HERO.title}</h1>
      <p className="mt-4 max-w-2xl text-xl leading-relaxed text-paper">{HERO.promise}</p>
      <div className="mt-8 flex flex-wrap gap-3">
        <ButtonLink to={PATHS.howItWorks} primary>
          See how it works
        </ButtonLink>
        <ButtonLink to={PATHS.requestAccess}>Request access</ButtonLink>
      </div>
      <p className="mt-5 font-mono text-xs uppercase tracking-widest text-amber">{HERO.assurance}</p>
      <ul className="mt-16 grid gap-6 md:grid-cols-3">
        {PROOF_POINTS.map((p) => (
          <li key={p.title} className="rounded border border-line/40 p-5">
            <h2 className="font-display text-2xl font-semibold uppercase tracking-wide text-paper">{p.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-paper/90">{p.body}</p>
          </li>
        ))}
      </ul>
    </>
  );
}
