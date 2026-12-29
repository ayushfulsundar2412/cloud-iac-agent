// What a finished scan produced: the report, and the generated Terraform.
// Everything from the server is checked before a page uses it. All text stays text:
// pages render it with React's normal escaping, never as HTML.

export type Severity = "high" | "medium" | "low";
export type Category = "risk" | "cost";
export const SEVERITIES: readonly Severity[] = ["high", "medium", "low"];
export const CATEGORIES: readonly Category[] = ["risk", "cost"];
export const FIX_STATUSES = ["proposed", "blocked", "needs a person", "not yet supported"] as const;
export type FixStatus = (typeof FIX_STATUSES)[number];

export interface Estimate {
  monthly_usd: number;
  upper_bound: boolean;
  method: string;
  source: string;
  as_of: string;
}
export interface Finding {
  rule_id: string;
  severity: Severity;
  category: Category;
  title: string;
  resource: { id: number; aws_id: string; type: string; name: string; app: string };
  evidence: string;
  why_it_matters: string;
  suggested_fix: string;
  estimate: Estimate | null;
  fix: { status: FixStatus; note: string };
}
export interface SavingsRow {
  resource: string;
  title: string;
  monthly_usd: number;
  upper_bound: boolean;
}
export interface Report {
  generated_at: string;
  region: string;
  summary: {
    resources_checked: number;
    findings: number;
    by_severity: Record<Severity, number>;
    savings: {
      total_usd: number;
      includes_upper_bounds: boolean;
      cost_findings: number;
      estimated: number; // how many cost findings could be priced
      rows: SavingsRow[];
    };
    fixes: Record<FixStatus, number>;
  };
  findings: Finding[];
  coverage: {
    fully_checked: number;
    partly_checked: { name: string; type: string; missing: string[] }[];
    no_rules_for_type: Record<string, number>;
  };
  gaps: string[];
}
export interface TerraformInfo {
  layers: string[];
  apply_order: string;
  gaps: string[];
  files: string[];
}
export interface Rule {
  rule_id: string;
  severity: Severity;
  category: Category;
  applies_to: string[];
  title: string;
  why: string;
  fix: string;
}
export interface TerraformFile {
  path: string;
  text: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | null => list.find((x) => x === v) ?? null;

function parseEstimate(v: unknown): Estimate | null | undefined {
  if (v === null) return null;
  if (!isObject(v)) return undefined;
  const { monthly_usd, upper_bound, method, source, as_of } = v;
  if (!isNum(monthly_usd) || typeof upper_bound !== "boolean" || !isStr(method) || !isStr(source) || !isStr(as_of)) return undefined;
  return { monthly_usd, upper_bound, method, source, as_of };
}

export function parseFinding(v: unknown): Finding | null {
  if (!isObject(v) || !isObject(v.resource) || !isObject(v.terraform_fix)) return null;
  const severity = oneOf(SEVERITIES, v.severity);
  const category = oneOf(CATEGORIES, v.category);
  const status = oneOf(FIX_STATUSES, v.terraform_fix.status);
  const estimate = parseEstimate(v.estimate);
  const r = v.resource;
  if (!severity || !category || !status || estimate === undefined) return null;
  if (![v.rule_id, v.title, v.evidence, v.why_it_matters, v.suggested_fix, v.terraform_fix.note].every(isStr)) return null;
  if (!isInt(r.id) || ![r.aws_id, r.type].every(isStr) || !(r.name === null || isStr(r.name))) return null;
  return {
    rule_id: v.rule_id as string,
    severity,
    category,
    title: v.title as string,
    resource: { id: r.id, aws_id: r.aws_id as string, type: r.type as string, name: isStr(r.name) ? r.name : (r.aws_id as string), app: isStr(r.app) ? r.app : "shared" },
    evidence: v.evidence as string,
    why_it_matters: v.why_it_matters as string,
    suggested_fix: v.suggested_fix as string,
    estimate,
    fix: { status, note: v.terraform_fix.note as string },
  };
}

export function parseReport(v: unknown): Report | null {
  if (!isObject(v) || !isObject(v.summary) || !isObject(v.scan) || !isObject(v.coverage) || !isObject(v.terraform)) return null;
  const s = v.summary;
  if (!isObject(s.by_severity) || !isObject(s.savings) || !isObject(s.fixes) || !Array.isArray(v.findings)) return null;
  const sev = SEVERITIES.map((k) => (s.by_severity as Record<string, unknown>)[k]);
  const fixes = FIX_STATUSES.map((k) => (s.fixes as Record<string, unknown>)[k] ?? 0);
  if (!sev.every(isInt) || !fixes.every(isInt) || !isInt(s.resources_checked) || !isInt(s.findings)) return null;
  const sv = s.savings;
  if (!isNum(sv.total_usd) || typeof sv.includes_upper_bounds !== "boolean" || !Array.isArray(sv.rows)) return null;
  if (!isInt(sv.cost_findings) || !isInt(sv.estimated)) return null;
  const rows: SavingsRow[] = [];
  for (const row of sv.rows) {
    if (!isObject(row) || !isStr(row.resource) || !isStr(row.title) || !isNum(row.monthly_usd) || typeof row.upper_bound !== "boolean") return null;
    rows.push({ resource: row.resource, title: row.title, monthly_usd: row.monthly_usd, upper_bound: row.upper_bound });
  }
  const findings: Finding[] = [];
  for (const raw of v.findings) {
    const f = parseFinding(raw);
    if (!f) return null;
    findings.push(f);
  }
  const c = v.coverage;
  if (!isInt(c.fully_checked) || !Array.isArray(c.partly_checked) || !isObject(c.no_rules_for_type)) return null;
  const partly: Report["coverage"]["partly_checked"] = [];
  for (const p of c.partly_checked) {
    if (!isObject(p) || !(p.name === null || isStr(p.name)) || !isStr(p.type) || !strings(p.missing)) return null;
    partly.push({ name: isStr(p.name) ? p.name : `resource ${String(p.id)}`, type: p.type, missing: p.missing });
  }
  const none: Record<string, number> = {};
  for (const [k, n] of Object.entries(c.no_rules_for_type)) {
    if (!isInt(n)) return null;
    none[k] = n;
  }
  if (!strings(v.terraform.gaps) || !isStr(v.generated_at) || !isStr(v.scan.region)) return null;
  return {
    generated_at: v.generated_at,
    region: v.scan.region,
    summary: {
      resources_checked: s.resources_checked,
      findings: s.findings,
      by_severity: { high: sev[0], medium: sev[1], low: sev[2] } as Record<Severity, number>,
      savings: {
        total_usd: sv.total_usd,
        includes_upper_bounds: sv.includes_upper_bounds,
        cost_findings: sv.cost_findings,
        estimated: sv.estimated,
        rows,
      },
      fixes: Object.fromEntries(FIX_STATUSES.map((k, i) => [k, fixes[i]])) as Record<FixStatus, number>,
    },
    findings,
    coverage: { fully_checked: c.fully_checked, partly_checked: partly, no_rules_for_type: none },
    gaps: v.terraform.gaps,
  };
}

export function parseRules(v: unknown): Rule[] | null {
  if (!isObject(v) || !Array.isArray(v.items)) return null;
  const out: Rule[] = [];
  for (const raw of v.items) {
    if (!isObject(raw)) return null;
    const severity = oneOf(SEVERITIES, raw.severity);
    const category = oneOf(CATEGORIES, raw.category);
    if (!severity || !category || !strings(raw.applies_to)) return null;
    if (![raw.rule_id, raw.title, raw.why, raw.fix].every(isStr)) return null;
    out.push({
      rule_id: raw.rule_id as string,
      severity,
      category,
      applies_to: raw.applies_to,
      title: raw.title as string,
      why: raw.why as string,
      fix: raw.fix as string,
    });
  }
  return out;
}

export function parseTerraform(v: unknown): TerraformInfo | null {
  if (!isObject(v) || !strings(v.layers) || !isStr(v.apply_order) || !strings(v.gaps) || !strings(v.files)) return null;
  return { layers: v.layers, apply_order: v.apply_order, gaps: v.gaps, files: v.files };
}

export function parseTerraformFile(v: unknown): TerraformFile | null {
  return isObject(v) && isStr(v.path) && isStr(v.text) ? { path: v.path, text: v.text } : null;
}

// ---------- pure helpers the pages use ----------

export function usd(n: number): string {
  return `$${n.toFixed(2)}`;
}

/** The total, in words. A zero is never shown when nothing was found or nothing could be priced. */
export function savingsHeadline(s: Report["summary"]["savings"]): string {
  if (s.cost_findings === 0) return "No cost findings";
  if (s.estimated === 0) return "Not estimated";
  return `${s.includes_upper_bounds ? "Up to " : ""}${usd(s.total_usd)} per month`;
}

/** What the total is based on. */
export function savingsCaption(s: Report["summary"]["savings"]): string {
  if (s.cost_findings === 0) return "No cost rule fired on this scan.";
  if (s.estimated === 0) return "No cost finding had both the data and a known price.";
  return `Estimated from ${s.estimated} of ${s.cost_findings} cost findings, using published list prices.`;
}

/** "$20.00", "up to $10.00", or "-" when no estimate exists. */
export function estimateLabel(e: Estimate | null): string {
  if (!e) return "-";
  return e.upper_bound ? `up to ${usd(e.monthly_usd)}` : usd(e.monthly_usd);
}

export interface FindingFilter {
  severity: Severity | "all";
  category: Category | "all";
  layer: string; // "all" or a layer name
  fix: FixStatus | "all";
  query: string;
}
export const NO_FILTER: FindingFilter = { severity: "all", category: "all", layer: "all", fix: "all", query: "" };

export function filterFindings(findings: readonly Finding[], f: FindingFilter): Finding[] {
  const q = f.query.trim().toLowerCase();
  return findings.filter(
    (x) =>
      (f.severity === "all" || x.severity === f.severity) &&
      (f.category === "all" || x.category === f.category) &&
      (f.layer === "all" || x.resource.app === f.layer) &&
      (f.fix === "all" || x.fix.status === f.fix) &&
      (q === "" || [x.title, x.resource.name, x.resource.aws_id, x.rule_id, x.evidence].some((t) => t.toLowerCase().includes(q))),
  );
}

/** High first, then by larger estimate, then by title, so the order is the same every time. */
export function sortFindings(findings: readonly Finding[]): Finding[] {
  const rank = (s: Severity) => SEVERITIES.indexOf(s);
  return [...findings].sort(
    (a, b) =>
      rank(a.severity) - rank(b.severity) ||
      (b.estimate?.monthly_usd ?? 0) - (a.estimate?.monthly_usd ?? 0) ||
      a.title.localeCompare(b.title) ||
      a.resource.name.localeCompare(b.resource.name),
  );
}

export function layersOf(findings: readonly Finding[]): string[] {
  return [...new Set(findings.map((f) => f.resource.app))].sort();
}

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
