// The four tabs of a finished scan. Every string from the server is shown as text (React escapes it).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, reportDownloadUrl, terraformZipUrl, type ApiProblem, type ApiResult } from "../lib/api";
import {
  CATEGORIES,
  classifyDiff,
  estimateLabel,
  filterFindings,
  FIX_STATUSES,
  layerFile,
  layersOf,
  NO_FILTER,
  savingsCaption,
  savingsHeadline,
  SEVERITIES,
  sortFindings,
  usd,
  type Finding,
  type FindingFilter,
  type Report,
  type TerraformInfo,
} from "../lib/report";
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

const useReport = (id: number) => useLoad(useCallback(() => api.getReport(id), [id]));

function Badge({ children }: { children: ReactNode }) {
  return <span className="rounded border border-app-border px-1.5 py-0.5 font-mono text-[11px] uppercase tracking-wider text-app-text">{children}</span>;
}

// ---------- Overview ----------

export function OverviewTab({ id }: { id: number }) {
  const [state, retry] = useReport(id);
  return (
    <Gate state={state} retry={retry} what="the report">
      {(r: Report) => <OverviewView r={r} downloadUrl={reportDownloadUrl(id)} />}
    </Gate>
  );
}

/** The summary of a report. `downloadUrl` is left out where there is nothing to download (the public sample page). */
export function OverviewView({ r, downloadUrl }: { r: Report; downloadUrl?: string }) {
  return (
    <div className="max-w-prose space-y-5">
      <p className="text-sm text-app-text">
        {r.summary.resources_checked} resources checked, {r.summary.findings} findings. Generated {r.generated_at}.
      </p>
      <div className="grid grid-cols-3 gap-3">
        {SEVERITIES.map((s) => (
          <div key={s} className="rounded border border-app-border bg-app-panel p-3">
            <p className={LABEL}>{s}</p>
            <p className="mt-1 text-2xl font-bold text-app-text">{r.summary.by_severity[s]}</p>
          </div>
        ))}
      </div>
      <div className="rounded border border-app-border bg-app-panel p-4">
        <p className={LABEL}>Possible savings</p>
        <p className="mt-1 text-lg font-bold text-app-text">{savingsHeadline(r.summary.savings)}</p>
        <p className="mt-1 text-xs text-app-muted">{savingsCaption(r.summary.savings)}</p>
        <p className="mt-1 text-xs text-app-muted">
          An estimate, not a bill. Prices exist for us-east-1 only, so other regions are not estimated. Snapshot figures are upper
          bounds. Each resource counts only its largest estimate, so nothing is added twice.
        </p>
        {r.summary.savings.rows.length > 0 ? (
          <table className="mt-3 w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-app-border font-mono text-[11px] uppercase tracking-widest text-app-muted">
                <th className="py-1 pr-3 font-normal">Resource</th>
                <th className="py-1 pr-3 font-normal">Finding</th>
                <th className="py-1 text-right font-normal">Per month</th>
              </tr>
            </thead>
            <tbody>
              {r.summary.savings.rows.map((row) => (
                <tr key={`${row.resource}-${row.title}`} className="border-b border-app-border">
                  <td className="py-1 pr-3 font-mono text-xs text-app-text">{row.resource}</td>
                  <td className="py-1 pr-3 text-app-text">{row.title}</td>
                  <td className="py-1 text-right text-app-text">{row.upper_bound ? "up to " : ""}{usd(row.monthly_usd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </div>
      <div className="rounded border border-app-border bg-app-panel p-4">
        <p className={LABEL}>Terraform fixes</p>
        <ul className="mt-2 text-sm text-app-text">
          {FIX_STATUSES.map((s) => (
            <li key={s}>
              {s}: {r.summary.fixes[s]}
            </li>
          ))}
        </ul>
      </div>
      {downloadUrl ? (
        <a href={downloadUrl} className={ACTION} download>
          Download report.md
        </a>
      ) : null}
    </div>
  );
}

// ---------- Findings ----------

export function FindingPanel({ f, onClose }: { f: Finding; onClose: () => void }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => ref.current?.focus(), [f]);
  const safeLink = f.estimate && /^https:\/\//.test(f.estimate.source);
  return (
    <aside
      ref={ref}
      tabIndex={-1}
      aria-label="Finding details"
      onKeyDown={(e) => e.key === "Escape" && onClose()}
      className="rounded border border-app-border bg-app-panel p-4 text-sm text-app-text"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-base font-bold">{f.title}</h2>
        <button type="button" className={ACTION} onClick={onClose}>
          Close
        </button>
      </div>
      <p className="mt-2 flex flex-wrap gap-2">
        <Badge>{f.severity}</Badge>
        <Badge>{f.category}</Badge>
        <Badge>{f.resource.app}</Badge>
      </p>
      <dl className="mt-3 space-y-3">
        <div>
          <dt className={LABEL}>Resource</dt>
          <dd>
            <code className="break-all text-xs">{f.resource.name}</code> ({f.resource.type})
          </dd>
        </div>
        <div>
          <dt className={LABEL}>What was found</dt>
          <dd>
            <code className="break-all text-xs">{f.evidence}</code>
          </dd>
        </div>
        <div>
          <dt className={LABEL}>Why it matters</dt>
          <dd>{f.why_it_matters}</dd>
        </div>
        <div>
          <dt className={LABEL}>Suggested fix</dt>
          <dd>{f.suggested_fix}</dd>
        </div>
        <div>
          <dt className={LABEL}>Terraform fix</dt>
          <dd>
            {f.fix.status}. {f.fix.note}
          </dd>
        </div>
        <div>
          <dt className={LABEL}>Monthly estimate</dt>
          <dd>
            {f.estimate ? (
              <>
                {estimateLabel(f.estimate)} (estimate). {f.estimate.method}. Price source{" "}
                {safeLink ? (
                  <a href={f.estimate.source} target="_blank" rel="noopener noreferrer" className="text-app-accent underline">
                    {f.estimate.source}
                  </a>
                ) : (
                  f.estimate.source
                )}
                , as of {f.estimate.as_of}.
              </>
            ) : (
              "Not estimated."
            )}
          </dd>
        </div>
      </dl>
    </aside>
  );
}

function Select<T extends string>({ label, value, options, onChange }: { label: string; value: T | "all"; options: readonly T[]; onChange: (v: T | "all") => void }) {
  return (
    <label className="text-xs text-app-muted">
      {label}
      <select className={`${FIELD} ml-1`} value={value} onChange={(e) => onChange(e.target.value as T | "all")}>
        <option value="all">All</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
}

export function FindingsTab({ id }: { id: number }) {
  const [state, retry] = useReport(id);
  const [filter, setFilter] = useState<FindingFilter>(NO_FILTER);
  const [open, setOpen] = useState<Finding | null>(null);
  return (
    <Gate state={state} retry={retry} what="the findings">
      {(r: Report) => <FindingsTable findings={r.findings} filter={filter} setFilter={setFilter} open={open} setOpen={setOpen} />}
    </Gate>
  );
}

export function FindingsTable({
  findings,
  filter,
  setFilter,
  open,
  setOpen,
}: {
  findings: Finding[];
  filter: FindingFilter;
  setFilter: (f: FindingFilter) => void;
  open: Finding | null;
  setOpen: (f: Finding | null) => void;
}) {
  const layers = useMemo(() => layersOf(findings), [findings]);
  const rows = useMemo(() => sortFindings(filterFindings(findings, filter)), [findings, filter]);
  if (findings.length === 0) {
    return <EmptyState title="No findings">None of the rules fired on this scan. That is not a promise nothing is wrong: see "Could not check".</EmptyState>;
  }
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
      <div>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <Select label="Severity" value={filter.severity} options={SEVERITIES} onChange={(severity) => setFilter({ ...filter, severity })} />
          <Select label="Category" value={filter.category} options={CATEGORIES} onChange={(category) => setFilter({ ...filter, category })} />
          <label className="text-xs text-app-muted">
            Layer
            <select className={`${FIELD} ml-1`} value={filter.layer} onChange={(e) => setFilter({ ...filter, layer: e.target.value })}>
              <option value="all">All</option>
              {layers.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <Select label="Fix" value={filter.fix} options={FIX_STATUSES} onChange={(fix) => setFilter({ ...filter, fix })} />
          <label className="text-xs text-app-muted">
            Search
            <input
              type="search"
              className={`${FIELD} ml-1`}
              value={filter.query}
              maxLength={80}
              onChange={(e) => setFilter({ ...filter, query: e.target.value })}
            />
          </label>
        </div>
        <p className="mb-2 text-xs text-app-muted" aria-live="polite">
          Showing {rows.length} of {findings.length}
        </p>
        {rows.length === 0 ? (
          <EmptyState
            title="No findings match"
            action={
              <button type="button" className={ACTION} onClick={() => setFilter(NO_FILTER)}>
                Clear filters
              </button>
            }
          >
            Change or clear the filters to see the others.
          </EmptyState>
        ) : (
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-app-border font-mono text-[11px] uppercase tracking-widest text-app-muted">
                <th className="py-2 pr-3 font-normal">Severity</th>
                <th className="py-2 pr-3 font-normal">Type</th>
                <th className="py-2 pr-3 font-normal">Finding</th>
                <th className="py-2 pr-3 font-normal">Resource</th>
                <th className="py-2 pr-3 text-right font-normal">Per month</th>
                <th className="py-2 font-normal">Fix</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((f) => {
                const selected = open === f;
                return (
                  <tr key={`${f.rule_id}-${f.resource.id}`} className={`border-b border-app-border ${selected ? "bg-app-raised" : ""}`}>
                    <td className="py-2 pr-3 font-mono text-xs uppercase text-app-text">{f.severity}</td>
                    <td className="py-2 pr-3 text-app-muted">{f.category}</td>
                    <td className="py-2 pr-3">
                      <button
                        type="button"
                        aria-expanded={selected}
                        onClick={() => setOpen(selected ? null : f)}
                        className="text-left font-bold text-app-accent hover:underline"
                      >
                        {f.title}
                      </button>
                    </td>
                    <td className="py-2 pr-3 font-mono text-xs text-app-text">{f.resource.name}</td>
                    <td className="py-2 pr-3 text-right text-app-text">{estimateLabel(f.estimate)}</td>
                    <td className="py-2 text-app-muted">{f.fix.status}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {open ? <FindingPanel f={open} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

// ---------- Terraform ----------

type View = "current" | "proposed" | "diff";
const VIEWS: readonly { key: View; label: string }[] = [
  { key: "current", label: "Current" },
  { key: "proposed", label: "Proposed" },
  { key: "diff", label: "Diff" },
];

function FileView({ id, path }: { id: number; path: string }) {
  const [state, retry] = useLoad(useCallback(() => api.getTerraformFile(id, path), [id, path]));
  return (
    <Gate state={state} retry={retry} what="the file">
      {(file) =>
        path.endsWith(".diff") ? (
          <pre tabIndex={0} aria-label={path} className="max-h-[32rem] overflow-auto rounded border border-app-border bg-app-panel p-3 font-mono text-xs">
            {classifyDiff(file.text).map((line, i) => (
              <span
                key={i}
                className={`block whitespace-pre ${line.kind === "add" ? "bg-app-raised text-app-text" : line.kind === "del" ? "text-app-muted line-through" : line.kind === "same" ? "text-app-text" : "font-bold text-app-accent"}`}
              >
                {line.text || " "}
              </span>
            ))}
          </pre>
        ) : (
          <pre tabIndex={0} aria-label={path} className="max-h-[32rem] overflow-auto rounded border border-app-border bg-app-panel p-3 font-mono text-xs text-app-text">
            {file.text}
          </pre>
        )
      }
    </Gate>
  );
}

export function TerraformTab({ id }: { id: number }) {
  const [state, retry] = useLoad(useCallback(() => api.getTerraform(id), [id]));
  return (
    <Gate state={state} retry={retry} what="the Terraform">
      {(info) => <TerraformBody id={id} info={info} />}
    </Gate>
  );
}

function TerraformBody({ id, info }: { id: number; info: TerraformInfo }) {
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

// ---------- Could not check ----------

export function ChecksTab({ id }: { id: number }) {
  const [state, retry] = useReport(id);
  return (
    <Gate state={state} retry={retry} what="the coverage">
      {(r: Report) => {
        const none = Object.entries(r.coverage.no_rules_for_type);
        return (
          <div className="max-w-prose space-y-4 text-sm text-app-text">
            <p>
              {r.coverage.fully_checked} resources were fully checked. Unknown is not bad: a missing setting is listed here, never
              turned into a finding.
            </p>
            <div className="rounded border border-app-border bg-app-panel p-4">
              <p className={LABEL}>Partly checked ({r.coverage.partly_checked.length})</p>
              {r.coverage.partly_checked.length === 0 ? (
                <p className="mt-2">Nothing was partly checked.</p>
              ) : (
                <ul className="mt-2 space-y-1">
                  {r.coverage.partly_checked.map((p) => (
                    <li key={`${p.type}-${p.name}`}>
                      <code className="text-xs">{p.name}</code> ({p.type}) had no value for: {p.missing.join(", ")}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="rounded border border-app-border bg-app-panel p-4">
              <p className={LABEL}>No rules for this type yet ({none.length})</p>
              {none.length === 0 ? (
                <p className="mt-2">Every resource type has at least one rule.</p>
              ) : (
                <ul className="mt-2 space-y-1">
                  {none.map(([type, n]) => (
                    <li key={type}>
                      {type}: {n}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        );
      }}
    </Gate>
  );
}
