export type DiffKind = "file" | "hunk" | "add" | "del" | "ctx";

export interface DiffLine {
  kind: DiffKind;
  text: string; // the line without its leading +/-/space marker (file and hunk lines keep their text)
}

/** Split unified-diff text into typed lines. Never throws; unknown lines become context. */
export function parseDiff(text: string): DiffLine[] {
  const out: DiffLine[] = [];
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  for (const line of lines) {
    if (line.startsWith("--- ") || line.startsWith("+++ ")) out.push({ kind: "file", text: line });
    else if (line.startsWith("@@")) out.push({ kind: "hunk", text: line });
    else if (line.startsWith("+")) out.push({ kind: "add", text: line.slice(1) });
    else if (line.startsWith("-")) out.push({ kind: "del", text: line.slice(1) });
    else out.push({ kind: "ctx", text: line.startsWith(" ") ? line.slice(1) : line });
  }
  return out;
}

export interface DiffFile {
  from: string; // e.g. current/billing/main.tf
  to: string;
  layer: string | null; // the folder name, when the path looks like <mode>/<layer>/main.tf
  lines: DiffLine[]; // hunks and changes only
  added: number;
  removed: number;
}

/** Group parsed lines per file, so a finding can link to its layer's change. */
export function splitFiles(lines: DiffLine[]): DiffFile[] {
  const files: DiffFile[] = [];
  let current: DiffFile | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const next = lines[i + 1];
    if (line.kind === "file" && line.text.startsWith("--- ") && next?.kind === "file") {
      const from = line.text.slice(4).trim();
      const to = next.text.slice(4).trim();
      const m = /^[^/]+\/([^/]+)\/main\.tf$/.exec(to);
      current = { from, to, layer: m?.[1] ?? null, lines: [], added: 0, removed: 0 };
      files.push(current);
      i++;
      continue;
    }
    if (!current) continue;
    current.lines.push(line);
    if (line.kind === "add") current.added++;
    if (line.kind === "del") current.removed++;
  }
  return files;
}
