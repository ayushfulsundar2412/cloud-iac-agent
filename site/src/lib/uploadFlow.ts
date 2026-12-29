// Small pure helpers for the "Upload an estate file" step.
import type { ApiProblem, ApiResult, EstatePreview } from "./api";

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

export type Upload =
  | { step: "empty" }
  | { step: "checking"; name: string }
  | { step: "invalid"; name: string; problem: ApiProblem }
  | { step: "ready"; name: string; preview: EstatePreview };

type ChosenFile = { name: string; size: number; text: () => Promise<string> };

/** Handles each file the user chooses, and ignores the answer for a file that was replaced meanwhile. */
export function createFileChecker(
  validate: (text: string) => Promise<ApiResult<EstatePreview>>,
  show: (upload: Upload) => void,
) {
  let latest = 0;
  return async (file: ChosenFile | undefined): Promise<void> => {
    const ticket = ++latest; // every choice cancels the one before, even an empty or refused one
    if (!file) return show({ step: "empty" });
    const early = precheckFile(file);
    if (early) return show({ step: "invalid", name: file.name, problem: { code: "precheck", message: early, fields: {} } });
    show({ step: "checking", name: file.name });
    const result = await validate(await file.text());
    if (ticket !== latest) return;
    show(
      result.ok
        ? { step: "ready", name: file.name, preview: result.data }
        : { step: "invalid", name: file.name, problem: result.problem },
    );
  };
}
