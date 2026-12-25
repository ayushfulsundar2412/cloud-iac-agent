import {
  CATEGORIES,
  FIX_STATUSES,
  SEVERITIES,
  type Estate,
  type Manifest,
  type Report,
} from "./types";

export type Result<T> = { ok: true; data: T } | { ok: false; errors: string[] };

type Obj = Record<string, unknown>;

class Checker {
  errors: string[] = [];

  fail(path: string, message: string) {
    if (this.errors.length < 12) this.errors.push(`${path}: ${message}`);
  }

  obj(v: unknown, path: string): Obj | null {
    if (typeof v === "object" && v !== null && !Array.isArray(v)) return v as Obj;
    this.fail(path, "expected an object");
    return null;
  }

  arr(v: unknown, path: string): unknown[] | null {
    if (Array.isArray(v)) return v;
    this.fail(path, "expected a list");
    return null;
  }

  str(v: unknown, path: string): boolean {
    if (typeof v === "string") return true;
    this.fail(path, "expected text");
    return false;
  }

  strOrNull(v: unknown, path: string): boolean {
    return v === null || this.str(v, path);
  }

  num(v: unknown, path: string): boolean {
    if (typeof v === "number" && Number.isFinite(v)) return true;
    this.fail(path, "expected a number");
    return false;
  }

  bool(v: unknown, path: string): boolean {
    if (typeof v === "boolean") return true;
    this.fail(path, "expected true or false");
    return false;
  }

  oneOf(v: unknown, allowed: readonly string[], path: string): boolean {
    if (typeof v === "string" && allowed.includes(v)) return true;
    this.fail(path, `expected one of: ${allowed.join(", ")}`);
    return false;
  }
}

function estimate(c: Checker, v: unknown, path: string) {
  if (v === null) return;
  const o = c.obj(v, path);
  if (!o) return;
  c.num(o.monthly_usd, `${path}.monthly_usd`);
  c.str(o.kind, `${path}.kind`);
  c.str(o.method, `${path}.method`);
  c.str(o.source, `${path}.source`);
  c.str(o.as_of, `${path}.as_of`);
  c.bool(o.upper_bound, `${path}.upper_bound`);
}

function finding(c: Checker, v: unknown, path: string) {
  const f = c.obj(v, path);
  if (!f) return;
  c.str(f.rule_id, `${path}.rule_id`);
  c.oneOf(f.severity, SEVERITIES, `${path}.severity`);
  c.oneOf(f.category, CATEGORIES, `${path}.category`);
  c.str(f.title, `${path}.title`);
  c.str(f.evidence, `${path}.evidence`);
  c.strOrNull(f.summary, `${path}.summary`);
  c.str(f.why_it_matters, `${path}.why_it_matters`);
  c.str(f.suggested_fix, `${path}.suggested_fix`);
  c.str(f.explained_by, `${path}.explained_by`);
  const r = c.obj(f.resource, `${path}.resource`);
  if (r) {
    c.num(r.id, `${path}.resource.id`);
    c.strOrNull(r.aws_id, `${path}.resource.aws_id`);
    c.str(r.type, `${path}.resource.type`);
    c.strOrNull(r.name, `${path}.resource.name`);
    c.strOrNull(r.app, `${path}.resource.app`);
  }
  estimate(c, f.estimate, `${path}.estimate`);
  if (f.terraform_fix !== null) {
    const t = c.obj(f.terraform_fix, `${path}.terraform_fix`);
    if (t) {
      c.oneOf(t.status, FIX_STATUSES, `${path}.terraform_fix.status`);
      c.str(t.note, `${path}.terraform_fix.note`);
    }
  }
}

export function validateReport(input: unknown): Result<Report> {
  const c = new Checker();
  const root = c.obj(input, "report");
  if (!root) return { ok: false, errors: c.errors };

  const scan = c.obj(root.scan, "scan");
  if (scan) {
    c.num(scan.id, "scan.id");
    c.str(scan.account_id, "scan.account_id");
    c.str(scan.region, "scan.region");
  }
  c.str(root.generated_at, "generated_at");

  const s = c.obj(root.summary, "summary");
  if (s) {
    c.num(s.resources_checked, "summary.resources_checked");
    c.num(s.findings, "summary.findings");
    for (const [key, names] of [
      ["by_severity", SEVERITIES],
      ["by_category", CATEGORIES],
    ] as const) {
      const group = c.obj(s[key], `summary.${key}`);
      if (group) for (const n of names) c.num(group[n], `summary.${key}.${n}`);
    }
    const sv = c.obj(s.savings, "summary.savings");
    if (sv) {
      c.num(sv.total_usd, "summary.savings.total_usd");
      c.bool(sv.includes_upper_bounds, "summary.savings.includes_upper_bounds");
      c.num(sv.cost_findings, "summary.savings.cost_findings");
      c.num(sv.estimated, "summary.savings.estimated");
      const rows = c.arr(sv.rows, "summary.savings.rows");
      rows?.forEach((row, i) => {
        const p = `summary.savings.rows[${i}]`;
        const r = c.obj(row, p);
        if (!r) return;
        c.str(r.resource, `${p}.resource`);
        c.str(r.rule_id, `${p}.rule_id`);
        c.str(r.title, `${p}.title`);
        c.num(r.monthly_usd, `${p}.monthly_usd`);
        c.bool(r.upper_bound, `${p}.upper_bound`);
      });
    }
    if (s.fixes !== null) {
      const fx = c.obj(s.fixes, "summary.fixes");
      if (fx) for (const [k, n] of Object.entries(fx)) {
        c.oneOf(k, FIX_STATUSES, "summary.fixes key");
        c.num(n, `summary.fixes.${k}`);
      }
    }
  }

  const findings = c.arr(root.findings, "findings");
  findings?.forEach((f, i) => finding(c, f, `findings[${i}]`));

  const cov = c.obj(root.coverage, "coverage");
  if (cov) {
    c.num(cov.fully_checked, "coverage.fully_checked");
    const partly = c.arr(cov.partly_checked, "coverage.partly_checked");
    partly?.forEach((p, i) => {
      const path = `coverage.partly_checked[${i}]`;
      const o = c.obj(p, path);
      if (!o) return;
      c.num(o.id, `${path}.id`);
      c.strOrNull(o.name, `${path}.name`);
      c.str(o.type, `${path}.type`);
      const missing = c.arr(o.missing, `${path}.missing`);
      missing?.forEach((m, j) => c.str(m, `${path}.missing[${j}]`));
    });
    const none = c.obj(cov.no_rules_for_type, "coverage.no_rules_for_type");
    if (none) for (const [k, n] of Object.entries(none)) c.num(n, `coverage.no_rules_for_type.${k}`);
  }

  if (root.terraform !== null) {
    const t = c.obj(root.terraform, "terraform");
    if (t) c.arr(t.gaps, "terraform.gaps")?.forEach((g, i) => c.str(g, `terraform.gaps[${i}]`));
  }

  return c.errors.length ? { ok: false, errors: c.errors } : { ok: true, data: input as Report };
}

export function validateEstate(input: unknown): Result<Estate> {
  const c = new Checker();
  const root = c.obj(input, "estate");
  if (!root) return { ok: false, errors: c.errors };
  const scan = c.obj(root.scan, "scan");
  if (scan) {
    c.str(scan.account_id, "scan.account_id");
    c.str(scan.region, "scan.region");
  }
  const keys = new Set<string>();
  c.arr(root.resources, "resources")?.forEach((r, i) => {
    const p = `resources[${i}]`;
    const o = c.obj(r, p);
    if (!o) return;
    if (c.str(o.key, `${p}.key`)) keys.add(o.key as string);
    c.str(o.resource_type, `${p}.resource_type`);
    c.strOrNull(o.resource_id ?? null, `${p}.resource_id`);
    c.strOrNull(o.name ?? null, `${p}.name`);
    c.strOrNull(o.app ?? null, `${p}.app`);
    c.obj(o.config ?? {}, `${p}.config`);
  });
  c.arr(root.dependencies, "dependencies")?.forEach((d, i) => {
    const p = `dependencies[${i}]`;
    const o = c.obj(d, p);
    if (!o) return;
    c.str(o.from, `${p}.from`);
    c.str(o.to, `${p}.to`);
    c.str(o.relationship, `${p}.relationship`);
    if (typeof o.from === "string" && !keys.has(o.from)) c.fail(`${p}.from`, "no resource has this key");
    if (typeof o.to === "string" && !keys.has(o.to)) c.fail(`${p}.to`, "no resource has this key");
  });
  return c.errors.length ? { ok: false, errors: c.errors } : { ok: true, data: input as Estate };
}

export function validateManifest(input: unknown): Result<Manifest> {
  const c = new Checker();
  const m = c.obj(input, "manifest");
  if (!m) return { ok: false, errors: c.errors };
  if (m.data_source !== "sample") c.fail("data_source", 'must be "sample"');
  c.str(m.generated_at, "generated_at");
  c.str(m.git_commit, "git_commit");
  c.str(m.report_generated_at, "report_generated_at");
  c.arr(m.files, "files")?.forEach((f, i) => c.str(f, `files[${i}]`));
  return c.errors.length ? { ok: false, errors: c.errors } : { ok: true, data: input as Manifest };
}
