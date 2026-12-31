// The Terraform of a finished scan. Every string from the server is shown as text (React escapes it).
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, terraformZipUrl, type ApiProblem, type ApiResult } from "../lib/api";
import { classifyDiff, layerFile, type TerraformFile, type TerraformInfo } from "../lib/terraform";
import { EmptyState } from "./EmptyState";

const ACTION =
  "inline-flex items-center rounded border border-app-border px-3 py-1.5 text-xs font-bold text-app-accent hover:bg-app-raised";
const FIELD = "rounded border border-app-border bg-app-panel px-2 py-1 text-xs text-app-text";
const LABEL = "font-mono text-[11px] uppercase tracking-widest text-app-muted";

type Load<T> = { status: "loading" } | { status: "error"; problem: ApiProblem } | { status: "ready"; data: T };

function useLoad<T>(fetcher: () => Promise<ApiResult<T>>): [Load<T>, () => void] {
  const [state, setState] = useState<Load<T>>({ status: "loading" });
  const run = useCallback(() => {
    let live = true;
    setState({ status: "loading" });
    void fetcher().then((r) => {
      if (live) setState(r.ok ? { status: "ready", data: r.data } : { status: "error", problem: r.problem });
    });
    return () => {
      live = false;
    };
  }, [fetcher]);
  useEffect(() => run(), [run]);
  return [state, () => void run()];
}

function Gate<T>({ state, retry, what, children }: { state: Load<T>; retry: () => void; what: string; children: (data: T) => ReactNode }) {
  if (state.status === "loading") {
    return (
      <div aria-busy="true" aria-label={`Loading ${what}`} className="space-y-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-9 animate-pulse rounded bg-app-panel" />
        ))}
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <EmptyState
        title={`Could not load ${what}`}
        action={
          <button type="button" className={ACTION} onClick={retry}>
            Retry
          </button>
        }
      >
        {state.problem.message}
      </EmptyState>
    );
  }
  return <>{children(state.data)}</>;
}

type View = "current" | "proposed" | "diff";
const VIEWS: readonly { key: View; label: string }[] = [
  { key: "current", label: "Current" },
  { key: "proposed", label: "Proposed" },
  { key: "diff", label: "Diff" },
];

/** One generated file. A diff is labelled line by line; anything else is shown as it is. */
export function FileText({ file }: { file: TerraformFile }) {
  const box = "max-h-[32rem] overflow-auto rounded border border-app-border bg-app-panel p-3 font-mono text-xs";
  if (!file.path.endsWith(".diff")) {
    return (
      <pre tabIndex={0} aria-label={file.path} className={`${box} text-app-text`}>
        {file.text}
      </pre>
    );
  }
  return (
    <pre tabIndex={0} aria-label={file.path} className={box}>
      {classifyDiff(file.text).map((line, i) => (
        <span
          key={i}
          className={`block whitespace-pre ${line.kind === "add" ? "bg-app-raised text-app-text" : line.kind === "del" ? "text-app-muted line-through" : line.kind === "same" ? "text-app-text" : "font-bold text-app-accent"}`}
        >
          {line.text || " "}
        </span>
      ))}
    </pre>
  );
}

function FileView({ id, path }: { id: number; path: string }) {
  const [state, retry] = useLoad(useCallback(() => api.getTerraformFile(id, path), [id, path]));
  return (
    <Gate state={state} retry={retry} what="the file">
      {(file) => <FileText file={file} />}
    </Gate>
  );
}

export function TerraformView({ id }: { id: number }) {
  const [state, retry] = useLoad(useCallback(() => api.getTerraform(id), [id]));
  return (
    <Gate state={state} retry={retry} what="the Terraform">
      {(info) => <TerraformBody id={id} info={info} />}
    </Gate>
  );
}

export function TerraformBody({ id, info }: { id: number; info: TerraformInfo }) {
  const [view, setView] = useState<View>("current");
  const [layer, setLayer] = useState(info.layers[0] ?? "");
  const path = view === "diff" ? "fixes.diff" : layerFile(view, layer);
  const available = view === "diff" ? info.files.includes("fixes.diff") : info.files.includes(path);
  return (
    <div className="space-y-4">
      <p role="note" className="rounded border border-app-border bg-app-panel p-3 text-sm text-app-text">
        Generated, not applied. Review it and run plan yourself. We never touch your account.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Which version" className="flex overflow-hidden rounded border border-app-border">
          {VIEWS.map((v) => (
            <button
              key={v.key}
              type="button"
              aria-pressed={view === v.key}
              onClick={() => setView(v.key)}
              className={`px-3 py-1.5 text-xs font-bold ${view === v.key ? "bg-app-raised text-app-text" : "text-app-accent hover:bg-app-raised"}`}
            >
              {v.label}
            </button>
          ))}
        </div>
        {view !== "diff" ? (
          <label className="text-xs text-app-muted">
            Layer
            <select className={`${FIELD} ml-1`} value={layer} onChange={(e) => setLayer(e.target.value)}>
              {info.layers.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span className="text-xs text-app-muted">Changes to all layers, current to proposed.</span>
        )}
        <a href={terraformZipUrl(id)} className={ACTION} download>
          Download .zip
        </a>
      </div>
      {available ? <FileView id={id} path={path} /> : <EmptyState title="No file here">This layer has no file for this version.</EmptyState>}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded border border-app-border bg-app-panel p-4">
          <p className={LABEL}>Apply order</p>
          <p className="mt-2 text-sm text-app-text">{info.layers.join(" -> ")}</p>
          <p className="mt-1 text-xs text-app-muted">Each folder is its own Terraform root. Apply one at a time, after reading its plan.</p>
        </div>
        <div className="rounded border border-app-border bg-app-panel p-4">
          <p className={LABEL}>Gaps ({info.gaps.length})</p>
          {info.gaps.length === 0 ? (
            <p className="mt-2 text-sm text-app-text">No gaps.</p>
          ) : (
            <ul className="mt-2 list-disc pl-5 text-sm text-app-text">
              {info.gaps.map((g) => (
                <li key={g}>{g}</li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-app-muted">Missing data is reported here. It is never invented.</p>
        </div>
      </div>
    </div>
  );
}
