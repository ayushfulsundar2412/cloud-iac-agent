import { useEffect, useState } from "react";
import { api, type ApiProblem } from "../lib/api";
import { PATHS } from "../lib/paths";
import { HERO, PROOF_POINTS } from "../lib/publicContent";
import { usd, type Report } from "../lib/report";
import { ButtonLink, SampleLabel, useTitle } from "./ui";

type Sample = { status: "loading" } | { status: "error"; problem: ApiProblem } | { status: "ready"; report: Report };

function SampleCard() {
  const [sample, setSample] = useState<Sample>({ status: "loading" });
  useEffect(() => {
    let live = true;
    void api.getSampleReport().then((r) => {
      if (live) setSample(r.ok ? { status: "ready", report: r.data } : { status: "error", problem: r.problem });
    });
    return () => {
      live = false;
    };
  }, []);

  return (
    <aside aria-label="Sample report summary" className="mt-12 max-w-xl rounded border border-line/60 bg-sheet p-5">
      <SampleLabel>Sample report (invented data)</SampleLabel>
      {sample.status === "loading" ? (
        <p className="mt-4 text-sm text-line" aria-busy="true">
          Loading the sample...
        </p>
      ) : null}
      {sample.status === "error" ? <p className="mt-4 text-sm text-paper">Sample data unavailable. The buttons above still work.</p> : null}
      {sample.status === "ready" ? (
        <>
          <p className="mt-4 font-mono text-sm text-paper">
            {sample.report.summary.resources_checked} resources <span className="text-line">|</span> {sample.report.summary.findings} findings{" "}
            <span className="text-line">|</span> {sample.report.summary.savings.includes_upper_bounds ? "up to " : ""}
            {usd(sample.report.summary.savings.total_usd)}/month
          </p>
          <p className="mt-2 text-xs text-line">Estimated, one region (us-east-1). Worked out from the invented sample estate, not a real account.</p>
        </>
      ) : null}
    </aside>
  );
}

export function Landing() {
  useTitle("");
  return (
    <>
      <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-line">{HERO.audience}</p>
      <h1 className="mt-4 max-w-4xl font-display text-5xl font-semibold uppercase leading-[1.05] tracking-wide text-paper sm:text-7xl">{HERO.title}</h1>
      <p className="mt-4 max-w-2xl text-xl leading-relaxed text-paper">{HERO.promise}</p>
      <div className="mt-8 flex flex-wrap gap-3">
        <ButtonLink to={PATHS.sample} primary>
          See a sample report
        </ButtonLink>
        <ButtonLink to={PATHS.requestAccess}>Request access</ButtonLink>
      </div>
      <p className="mt-5 font-mono text-xs uppercase tracking-widest text-amber">{HERO.assurance}</p>
      <SampleCard />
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
