import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { api, type ApiProblem, type ApiScan } from "../lib/api";
import { PATHS } from "../lib/paths";
import { browserWatchEnv, STAGES, stageText, statusText, watchScan } from "../lib/scanProgress";
import { AppNotFound } from "./pages";
import { TerraformView } from "./TerraformView";
import { sourceLabel } from "./ScansPage";

const ACTION =
  "inline-flex items-center rounded border border-app-border px-3 py-1.5 text-xs font-bold text-app-accent hover:bg-app-raised";

function Progress({ scan }: { scan: ApiScan }) {
  const pct = scan.status === "queued" ? 0 : (scan.progress_pct ?? 0);
  return (
    <div className="mt-4 max-w-md">
      <div
        role="progressbar"
        aria-label="Scan progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="h-2 w-full overflow-hidden rounded bg-app-raised"
      >
        <div className="h-full bg-app-accent transition-[width]" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-xs text-app-muted">
        {scan.status === "queued"
          ? "Waiting for a worker. If this does not change, check that the worker is running."
          : (stageText(scan.stage) ?? `Starting (${STAGES.length} stages)`)}
      </p>
    </div>
  );
}

export function ScanDetailPage() {
  const { id: raw } = useParams();
  const id = raw !== undefined && /^[1-9][0-9]{0,9}$/.test(raw) ? Number(raw) : null;
  const [scan, setScan] = useState<ApiScan | null>(null);
  const [problem, setProblem] = useState<ApiProblem | null>(null);

  useEffect(() => {
    if (id === null) return;
    setScan(null);
    setProblem(null);
    return watchScan(
      id,
      {
        onScan: (s) => {
          setScan(s);
          setProblem(null);
        },
        onProblem: setProblem,
      },
      browserWatchEnv((n) => api.getScan(n)),
    );
  }, [id]);

  if (id === null || problem?.code === "not_found") return <AppNotFound />;

  return (
    <>
      <p className="mb-2 text-xs">
        <Link to={PATHS.appScans} className="text-app-accent hover:underline">
          All scans
        </Link>
      </p>
      <h1 className="text-xl font-bold text-app-text">Scan #{id}</h1>

      {problem && !scan ? (
        <p role="alert" className="mt-4 max-w-prose rounded border border-app-border bg-app-panel p-3 text-sm text-app-text">
          {problem.message} Trying again every few seconds.
        </p>
      ) : null}
      {!scan && !problem ? <p className="mt-4 text-sm text-app-muted">Loading...</p> : null}

      {scan ? (
        <section className="mt-3" aria-live="polite">
          <p className="text-sm text-app-muted">
            {sourceLabel(scan)} <span className="mx-1">/</span> {scan.region}
            {scan.source_kind === "sample" ? (
              <span className="ml-3 rounded border border-app-border px-2 py-0.5 font-mono text-[11px] uppercase tracking-widest text-app-text">
                Sample data
              </span>
            ) : null}
          </p>
          <p className="mt-3 text-base font-bold text-app-text">{statusText(scan.status)}</p>

          {scan.status === "queued" || scan.status === "running" ? <Progress scan={scan} /> : null}

          {scan.status === "failed" || scan.status === "cancelled" ? (
            <div className="mt-3 max-w-prose rounded border border-app-border bg-app-panel p-4">
              <p className="text-sm text-app-text">{scan.error_message ?? "The scan did not finish."}</p>
              <div className="mt-3">
                <Link to={PATHS.appConnect} className={ACTION}>
                  Start another scan
                </Link>
              </div>
            </div>
          ) : null}

          {scan.status === "succeeded" ? (
            <div className="mt-4">
              <TerraformView id={id} />
            </div>
          ) : null}
        </section>
      ) : null}
    </>
  );
}
