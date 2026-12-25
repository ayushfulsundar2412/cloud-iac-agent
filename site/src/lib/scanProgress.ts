// Live progress for one scan: Server-Sent Events first, polling every 2 seconds if they fail.
import { TERMINAL, type ApiProblem, type ApiResult, type ApiScan, type ScanStatus } from "./api";

export const STAGES = ["load_source", "save_resources", "evaluate_rules", "generate_terraform", "build_report"] as const;
const LABELS: Record<string, string> = {
  load_source: "Loading the source",
  save_resources: "Saving resources",
  evaluate_rules: "Checking the rules",
  generate_terraform: "Writing Terraform",
  build_report: "Building the report",
  done: "Done",
};

export const isTerminal = (status: ScanStatus): boolean => TERMINAL.includes(status);

/** "Stage 2 of 5: Saving resources", or null when there is no stage yet. */
export function stageText(stage: string | null): string | null {
  if (!stage) return null;
  const label = LABELS[stage];
  if (!label) return null; // never show an unknown string from the wire
  const index = STAGES.indexOf(stage as (typeof STAGES)[number]);
  return index >= 0 ? `Stage ${index + 1} of ${STAGES.length}: ${label}` : label;
}

export function statusText(status: ScanStatus): string {
  return { queued: "Queued", running: "Running", succeeded: "Done", failed: "Failed", cancelled: "Cancelled" }[status];
}

export interface EventSourceLike {
  addEventListener(type: string, listener: (event: { data?: unknown }) => void): void;
  close(): void;
  onerror: ((event: unknown) => void) | null;
}
export interface WatchEnv {
  fetchScan: (id: number) => Promise<ApiResult<ApiScan>>;
  openEvents: (url: string) => EventSourceLike | null;
  setInterval: (fn: () => void, ms: number) => unknown;
  clearInterval: (handle: unknown) => void;
}
export interface WatchHandlers {
  onScan: (scan: ApiScan) => void;
  onProblem: (problem: ApiProblem) => void;
}
export const POLL_MS = 2000;

function parseProgress(data: unknown): Partial<ApiScan> | null {
  if (typeof data !== "string") return null;
  try {
    const v: unknown = JSON.parse(data);
    if (typeof v !== "object" || v === null) return null;
    const o = v as Record<string, unknown>;
    const status = (["queued", "running", "succeeded", "failed", "cancelled"] as const).find((s) => s === o.status);
    if (!status) return null;
    return {
      status,
      stage: typeof o.stage === "string" ? o.stage : null,
      progress_pct: typeof o.progress_pct === "number" ? o.progress_pct : null,
      error_message: typeof o.error_message === "string" ? o.error_message : null,
    };
  } catch {
    return null;
  }
}

/** Starts watching. Returns a function that stops everything. */
export function watchScan(id: number, handlers: WatchHandlers, env: WatchEnv): () => void {
  let stopped = false;
  let last: ApiScan | null = null;
  let source: EventSourceLike | null = null;
  let timer: unknown = null;

  const stopTimer = () => {
    if (timer !== null) env.clearInterval(timer);
    timer = null;
  };
  const stop = () => {
    stopped = true;
    stopTimer();
    source?.close();
    source = null;
  };

  const refresh = async (): Promise<void> => {
    const result = await env.fetchScan(id);
    if (stopped) return;
    if (!result.ok) {
      handlers.onProblem(result.problem);
      if (result.problem.code === "not_found") stop();
      return;
    }
    last = result.data;
    handlers.onScan(result.data);
    if (isTerminal(result.data.status)) stop();
  };

  const startPolling = () => {
    source?.close();
    source = null;
    if (stopped || timer !== null) return;
    timer = env.setInterval(() => void refresh(), POLL_MS);
  };

  const openStream = () => {
    if (stopped) return;
    let es: EventSourceLike | null = null;
    try {
      es = env.openEvents(`/api/v1/scans/${encodeURIComponent(String(id))}/events`);
    } catch {
      es = null;
    }
    if (!es) return startPolling();
    source = es;
    es.addEventListener("progress", (event) => {
      if (stopped) return;
      const partial = parseProgress(event.data);
      if (!partial || !last) return void refresh();
      last = { ...last, ...partial };
      handlers.onScan(last);
      if (isTerminal(last.status)) {
        source?.close();
        source = null;
        void refresh(); // one last read, for the counts
      }
    });
    es.addEventListener("timeout", startPolling);
    es.addEventListener("gone", startPolling);
    es.onerror = startPolling;
  };

  void refresh().then(() => {
    if (!stopped && last && !isTerminal(last.status)) openStream();
    else if (!stopped && !last) startPolling(); // first read failed: keep trying
  });
  return stop;
}

export function browserWatchEnv(fetchScan: WatchEnv["fetchScan"]): WatchEnv {
  return {
    fetchScan,
    openEvents: (url) => (typeof EventSource === "undefined" ? null : (new EventSource(url) as unknown as EventSourceLike)),
    setInterval: (fn, ms) => window.setInterval(fn, ms),
    clearInterval: (h) => window.clearInterval(h as number),
  };
}
