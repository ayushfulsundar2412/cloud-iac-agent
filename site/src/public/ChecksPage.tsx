import { useCallback, useEffect, useState } from "react";
import { api, type ApiProblem } from "../lib/api";
import type { Rule } from "../lib/report";
import { PageHeading, PRIMARY, useTitle } from "./ui";

type State = { status: "loading" } | { status: "error"; problem: ApiProblem } | { status: "ready"; rules: Rule[] };

export function ChecksPage() {
  useTitle("What we check");
  const [state, setState] = useState<State>({ status: "loading" });
  const load = useCallback(() => {
    setState({ status: "loading" });
    void api.getRules().then((r) => setState(r.ok ? { status: "ready", rules: r.data } : { status: "error", problem: r.problem }));
  }, []);
  useEffect(() => load(), [load]);

  return (
    <>
      <PageHeading
        eyebrow="What we check"
        lead="Fixed rules written in code. No guesses, and a missing setting is never turned into a finding. This list is read from the same code that runs the scans."
      >
        The rules
      </PageHeading>
      {state.status === "loading" ? (
        <p className="text-sm text-line" aria-busy="true">
          Loading the rules...
        </p>
      ) : null}
      {state.status === "error" ? (
        <div role="alert" className="max-w-xl rounded border border-line/60 p-4 text-sm">
          <p>{state.problem.message}</p>
          <button type="button" className={`${PRIMARY} mt-3`} onClick={load}>
            Retry
          </button>
        </div>
      ) : null}
      {state.status === "ready" ? (
        <ul className="grid gap-4 md:grid-cols-2">
          {state.rules.map((r) => (
            <li key={r.rule_id} className="rounded border border-line/40 p-4">
              <p className="flex flex-wrap gap-2 font-mono text-[11px] uppercase tracking-widest">
                <span className="rounded border border-line px-1.5 py-0.5 text-paper">{r.severity}</span>
                <span className="rounded border border-line/60 px-1.5 py-0.5 text-line">{r.category}</span>
                <span className="py-0.5 text-line">{r.applies_to.join(", ")}</span>
              </p>
              <h2 className="mt-2 font-display text-xl font-semibold uppercase tracking-wide text-paper">{r.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-paper/90">
                <strong className="text-paper">Why it matters.</strong> {r.why}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-paper/90">
                <strong className="text-paper">The fix.</strong> {r.fix}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
