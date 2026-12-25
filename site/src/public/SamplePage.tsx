import { useEffect, useState } from "react";
import { api, type ApiProblem } from "../lib/api";
import { PATHS } from "../lib/paths";
import { NO_FILTER, type Finding, type FindingFilter, type Report } from "../lib/report";
import { FindingsTable, OverviewView } from "../app/ScanResults";
import { ButtonLink, PageHeading, SampleLabel, useTitle } from "./ui";

type State = { status: "loading" } | { status: "error"; problem: ApiProblem } | { status: "ready"; report: Report };

export function SamplePage() {
  useTitle("Sample report");
  const [state, setState] = useState<State>({ status: "loading" });
  const [filter, setFilter] = useState<FindingFilter>(NO_FILTER);
  const [open, setOpen] = useState<Finding | null>(null);
  useEffect(() => {
    let live = true;
    void api.getSampleReport().then((r) => {
      if (live) setState(r.ok ? { status: "ready", report: r.data } : { status: "error", problem: r.problem });
    });
    return () => {
      live = false;
    };
  }, []);

  return (
    <>
      <PageHeading
        eyebrow="Sample report"
        lead="This is the real report the tool produces, run on an invented estate. None of these resources exist."
      >
        What a report looks like
      </PageHeading>
      <p className="mb-6">
        <SampleLabel />
      </p>
      {state.status === "loading" ? (
        <p className="text-sm text-line" aria-busy="true">
          Loading the sample...
        </p>
      ) : null}
      {state.status === "error" ? (
        <p role="alert" className="max-w-xl rounded border border-line/60 p-4 text-sm">
          Sample data unavailable. {state.problem.message}
        </p>
      ) : null}
      {state.status === "ready" ? (
        // The report is drawn in the app's own palette, so it looks the same here as it does inside the app.
        <div className="rounded border border-line/40 bg-app-bg p-5 text-[13px] text-app-text sm:text-sm">
          <OverviewView r={state.report} />
          <h2 className="mb-3 mt-8 text-base font-bold">Findings</h2>
          <FindingsTable findings={state.report.findings} filter={filter} setFilter={setFilter} open={open} setOpen={setOpen} />
        </div>
      ) : null}
      <div className="mt-8 flex flex-wrap gap-3">
        <ButtonLink to={PATHS.requestAccess} primary>
          Try it on your own file
        </ButtonLink>
        <ButtonLink to={PATHS.checks}>What we check</ButtonLink>
      </div>
    </>
  );
}
