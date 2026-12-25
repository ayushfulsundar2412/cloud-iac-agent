// The browser's client for /api/v1. Every reply is checked before the pages use it.
// Anything from the server that is not the expected shape becomes a safe, generic problem.

import { parseReport, parseRules, parseTerraform, parseTerraformFile } from "./report";

export type ScanStatus ="queued" | "running" | "succeeded" | "failed" | "cancelled";
const STATUSES: readonly ScanStatus[] = ["queued", "running", "succeeded", "failed", "cancelled"];
export const TERMINAL: readonly ScanStatus[] = ["succeeded", "failed", "cancelled"];

export interface ScanCounts {
  resources: number;
  findings: number;
  high: number;
  medium: number;
  low: number;
}
export interface ApiScan {
  id: number;
  status: ScanStatus;
  source_kind: "sample" | "upload";
  region: string;
  stage: string | null;
  progress_pct: number | null;
  queued_at: string | null;
  started_at: string | null;
  finished_at: string | null;
  error_message: string | null;
  counts: ScanCounts | null;
}
export interface EstatePreview {
  upload_id: string;
  resources: number;
  layers: string[];
  types: Record<string, number>;
}
export interface ScanPage {
  items: ApiScan[];
  next_cursor: string | null;
}
export interface ApiProblem {
  code: string;
  message: string;
  fields: Record<string, string>;
}
export type ApiResult<T> = { ok: true; data: T } | { ok: false; problem: ApiProblem };
export interface AccessRequestBody {
  name: string;
  email: string;
  company: string;
  role: string;
  message: string;
  /** A trap field for scripts. People never see it, so it is always sent empty. */
  website: string;
}
export type ScanRequest = { source: "sample" } | { source: "upload"; upload_id: string };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const strOrNull = (v: unknown): string | null | undefined => (v === null ? null : typeof v === "string" ? v : undefined);

export function problem(code: string, message: string, fields: Record<string, string> = {}): ApiProblem {
  return { code, message, fields };
}

export function parseProblem(body: unknown): ApiProblem | null {
  if (!isObject(body) || !isObject(body.error)) return null;
  const { code, message, fields } = body.error;
  if (typeof code !== "string" || typeof message !== "string") return null;
  const out: Record<string, string> = {};
  if (isObject(fields)) {
    for (const [k, v] of Object.entries(fields)) if (typeof v === "string") out[k] = v;
  }
  return problem(code, message, out);
}

export function parseCounts(v: unknown): ScanCounts | null {
  if (!isObject(v)) return null;
  const { resources, findings, high, medium, low } = v;
  if (![resources, findings, high, medium, low].every(isInt)) return null;
  return { resources, findings, high, medium, low } as ScanCounts;
}

export function parseScan(v: unknown): ApiScan | null {
  if (!isObject(v)) return null;
  const status = STATUSES.find((s) => s === v.status);
  const kind = v.source_kind === "sample" || v.source_kind === "upload" ? v.source_kind : null;
  const pct = v.progress_pct === null ? null : isInt(v.progress_pct) ? v.progress_pct : undefined;
  const stage = strOrNull(v.stage);
  const queued = strOrNull(v.queued_at);
  const started = strOrNull(v.started_at);
  const finished = strOrNull(v.finished_at);
  const error = strOrNull(v.error_message);
  if (!isInt(v.id) || v.id < 1 || !status || !kind || typeof v.region !== "string") return null;
  if (pct === undefined || stage === undefined || queued === undefined || started === undefined) return null;
  if (finished === undefined || error === undefined) return null;
  const counts = v.counts === null ? null : parseCounts(v.counts);
  if (v.counts !== null && counts === null) return null;
  return {
    id: v.id,
    status,
    source_kind: kind,
    region: v.region,
    stage,
    progress_pct: pct,
    queued_at: queued,
    started_at: started,
    finished_at: finished,
    error_message: error,
    counts,
  };
}

export function parseScanPage(v: unknown): ScanPage | null {
  if (!isObject(v) || !Array.isArray(v.items)) return null;
  const items: ApiScan[] = [];
  for (const raw of v.items) {
    const scan = parseScan(raw);
    if (!scan) return null;
    items.push(scan);
  }
  const next = strOrNull(v.next_cursor);
  return next === undefined ? null : { items, next_cursor: next };
}

export function parsePreview(v: unknown): EstatePreview | null {
  if (!isObject(v) || typeof v.upload_id !== "string" || !isInt(v.resources)) return null;
  if (!Array.isArray(v.layers) || !v.layers.every((l) => typeof l === "string") || !isObject(v.types)) return null;
  const types: Record<string, number> = {};
  for (const [k, n] of Object.entries(v.types)) {
    if (!isInt(n)) return null;
    types[k] = n;
  }
  return { upload_id: v.upload_id, resources: v.resources, layers: v.layers as string[], types };
}

export function parseCreated(v: unknown): { id: number } | null {
  return isObject(v) && isInt(v.id) && v.id >= 1 && v.status === "queued" ? { id: v.id } : null;
}

export function parseReceived(v: unknown): { received: true } | null {
  return isObject(v) && v.received === true ? { received: true } : null;
}

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;
const BASE = "/api/v1";
const UNREACHABLE = "Could not reach the server. Is the API running?";

async function call<T>(fetchFn: FetchFn, path: string, init: RequestInit | undefined, parse: (v: unknown) => T | null): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetchFn(BASE + path, init);
  } catch {
    return { ok: false, problem: problem("network", UNREACHABLE) };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (res.ok) {
    const data = parse(body);
    return data === null
      ? { ok: false, problem: problem("bad_response", "The server sent a reply this page does not understand.") }
      : { ok: true, data };
  }
  const known = parseProblem(body);
  if (known) return { ok: false, problem: known };
  if (res.status === 502 || res.status === 503 || res.status === 504) return { ok: false, problem: problem("network", UNREACHABLE) };
  return { ok: false, problem: problem(`http_${res.status}`, "The request failed. Try again.") };
}

export function createApi(fetchFn: FetchFn = (input, init) => fetch(input, init)) {
  const json = (method: string, body: unknown): RequestInit => ({
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return {
    /** Sends the file's text as it is. The server is the authority on whether it is valid. */
    validateEstate: (fileText: string) =>
      call(fetchFn, "/estates/validate", { method: "POST", headers: { "content-type": "application/json" }, body: fileText }, parsePreview),
    createScan: (request: ScanRequest) => call(fetchFn, "/scans", json("POST", request), parseCreated),
    listScans: (cursor?: string) =>
      call(fetchFn, `/scans${cursor && /^[0-9]+$/.test(cursor) ? `?cursor=${cursor}` : ""}`, undefined, parseScanPage),
    getScan: (id: number) => call(fetchFn, `/scans/${encodeURIComponent(String(id))}`, undefined, parseScan),
    getRules: () => call(fetchFn, "/rules", undefined, parseRules),
    getSampleReport: () => call(fetchFn, "/sample-report", undefined, parseReport),
    requestAccess: (body: AccessRequestBody) => call(fetchFn, "/access-requests", json("POST", body), parseReceived),
    getReport: (id: number) => call(fetchFn, `/scans/${encodeURIComponent(String(id))}/report`, undefined, parseReport),
    getTerraform: (id: number) => call(fetchFn, `/scans/${encodeURIComponent(String(id))}/terraform`, undefined, parseTerraform),
    getTerraformFile: (id: number, path: string) =>
      call(fetchFn, `/scans/${encodeURIComponent(String(id))}/terraform/files?path=${encodeURIComponent(path)}`, undefined, parseTerraformFile),
  };
}

/** Download links. The browser follows them itself, so they are plain addresses. */
export const reportDownloadUrl = (id: number): string => `${BASE}/scans/${encodeURIComponent(String(id))}/report.md`;
export const terraformZipUrl = (id: number): string => `${BASE}/scans/${encodeURIComponent(String(id))}/terraform.zip`;

export type Api = ReturnType<typeof createApi>;
export const api: Api = createApi();
