import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { api, type ApiProblem, type ApiScan } from "../lib/api";
import { PATHS, scanPath } from "../lib/paths";
import { statusText, isTerminal } from "../lib/scanProgress";
import { EmptyState } from "./EmptyState";

const ACTION =
  "inline-flex items-center rounded border border-app-border px-3 py-1.5 text-xs font-bold text-app-accent hover:bg-app-raised";

export const sourceLabel = (s: ApiScan): string => (s.source_kind === "sample" ? "Sample estate (invented)" : "Uploaded file");

export function ScansPage() {
  const [state, setState] = useState<{ status: "loading" } | { status: "error"; problem: ApiProblem } | { status: "ready"; scans: ApiScan[] }>({
    status: "loading",
  });

  const load = useCallback(async () => {
    const result = await api.listScans();
    setState(result.ok ? { status: "ready", scans: result.data.items } : { status: "error", problem: result.problem });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // While anything is queued or running, look again every few seconds.
  const active = state.status === "ready" && state.scans.some((s) => !isTerminal(s.status));
  useEffect(() => {
    if (!active) return;
    const handle = window.setInterval(() => void load(), 3000);
    return () => window.clearInterval(handle);
  }, [active, load]);

  return (
    <>
      <div className="mb-5 flex items-center justify-between">
        <h1 className="text-xl font-bold text-app-text">Scans</h1>
        <Link to={PATHS.appConnect} className={ACTION}>
          New scan
        </Link>
      </div>

      {state.status === "loading" ? (
        <div aria-busy="true" aria-label="Loading scans" className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-9 animate-pulse rounded bg-app-panel" />
          ))}
        </div>
      ) : null}

      {state.status === "error" ? (
        <EmptyState
          title="Could not load scans"
          action={
            <button type="button" className={ACTION} onClick={() => void load()}>
              Retry
            </button>
          }
        >
          {state.problem.message}
        </EmptyState>
      ) : null}

      {state.status === "ready" && state.scans.length === 0 ? (
        <EmptyState title="No scans yet" action={<Link to={PATHS.appConnect} className={ACTION}>Go to Connect</Link>}>
          A scan appears here once you run one from Connect.
        </EmptyState>
      ) : null}

      {state.status === "ready" && state.scans.length > 0 ? (
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-app-border font-mono text-[11px] uppercase tracking-widest text-app-muted">
              <th className="py-2 pr-4 font-normal">Scan</th>
              <th className="py-2 pr-4 font-normal">Source</th>
              <th className="py-2 pr-4 font-normal">Status</th>
              <th className="py-2 pr-4 font-normal">Resources</th>
              <th className="py-2 font-normal">Started</th>
            </tr>
          </thead>
          <tbody>
            {state.scans.map((s) => (
              <tr key={s.id} className="h-9 border-b border-app-border">
                <td className="pr-4">
                  <Link to={scanPath(s.id)} className="font-mono text-app-accent hover:underline">
                    #{s.id}
                  </Link>
                </td>
                <td className="pr-4 text-app-text">{sourceLabel(s)}</td>
                <td className="pr-4 text-app-text">{statusText(s.status)}</td>
                <td className="pr-4 text-app-text">{s.counts ? s.counts.resources : "-"}</td>
                <td className="text-app-muted">{s.started_at ? new Date(s.started_at).toLocaleString() : "Not started"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </>
  );
}
