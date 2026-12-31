// The Terraform a finished scan produced.
// Everything from the server is checked before a page uses it. All text stays text:
// pages render it with React's normal escaping, never as HTML.

export interface TerraformInfo {
  layers: string[];
  apply_order: string;
  gaps: string[];
  files: string[];
}
export interface TerraformFile {
  path: string;
  text: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);

export function parseTerraform(v: unknown): TerraformInfo | null {
  if (!isObject(v) || !strings(v.layers) || !isStr(v.apply_order) || !strings(v.gaps) || !strings(v.files)) return null;
  return { layers: v.layers, apply_order: v.apply_order, gaps: v.gaps, files: v.files };
}

export function parseTerraformFile(v: unknown): TerraformFile | null {
  return isObject(v) && isStr(v.path) && isStr(v.text) ? { path: v.path, text: v.text } : null;
}

// ---------- pure helpers the pages use ----------

export type DiffKind = "add" | "del" | "hunk" | "meta" | "same";
/** Labels each line of a unified diff, so the page can colour it. Colour is never the only signal. */
export function classifyDiff(text: string): { kind: DiffKind; text: string }[] {
  return text.split("\n").map((line) => {
    let kind: DiffKind = "same";
    if (line.startsWith("+++") || line.startsWith("---")) kind = "meta";
    else if (line.startsWith("@@")) kind = "hunk";
    else if (line.startsWith("+")) kind = "add";
    else if (line.startsWith("-")) kind = "del";
    return { kind, text: line };
  });
}

/** The file that holds a layer, on one side ("current" or "proposed"). */
export function layerFile(side: "current" | "proposed", layer: string): string {
  return `${side}/${layer}/main.tf`;
}
