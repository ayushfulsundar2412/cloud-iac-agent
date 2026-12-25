// Small pure helpers for the "Upload an estate file" step.
import type { ApiProblem, EstatePreview } from "./api";

export const MAX_UPLOAD_BYTES = 1_000_000; // the server enforces the same limit

/** A quick check before reading the file. The server still checks everything again. */
export function precheckFile(file: { name: string; size: number }): string | null {
  if (file.size === 0) return "The file is empty.";
  if (file.size > MAX_UPLOAD_BYTES) return "The file is too large (the limit is 1 MB).";
  if (!/\.json$/i.test(file.name)) return "Choose a .json file.";
  return null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "15 resources, 3 layers found" */
export function previewSummary(p: EstatePreview): string {
  return `${plural(p.resources, "resource", "resources")}, ${plural(p.layers.length, "layer", "layers")} found`;
}

/** Problems as plain lines: "resources[3].key: must be ...". Shown as text only, never as HTML. */
export function problemLines(p: ApiProblem): { path: string; message: string }[] {
  const entries = Object.entries(p.fields);
  if (entries.length === 0) return [{ path: "", message: p.message }];
  return entries.map(([path, message]) => ({ path, message }));
}
