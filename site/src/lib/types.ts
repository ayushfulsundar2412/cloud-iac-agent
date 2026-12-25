// Types for build/demo/report.json. They mirror build_report() in app/reporting/builder.py.
// If that function changes, change these and lib/validate.ts together.

export type Severity = "high" | "medium" | "low";
export type Category = "risk" | "cost";
export type FixStatus = "proposed" | "blocked" | "needs a person" | "not yet supported";

export const SEVERITIES: readonly Severity[] = ["high", "medium", "low"];
export const CATEGORIES: readonly Category[] = ["risk", "cost"];
export const FIX_STATUSES: readonly FixStatus[] = [
  "proposed",
  "blocked",
  "needs a person",
  "not yet supported",
];

export interface Estimate {
  monthly_usd: number;
  kind: string; // always "estimated"
  method: string;
  source: string;
  as_of: string;
  upper_bound: boolean;
}

export interface TerraformFix {
  status: FixStatus;
  note: string;
}

export interface FindingResource {
  id: number;
  aws_id: string | null;
  type: string;
  name: string | null;
  app: string | null;
}

export interface Finding {
  rule_id: string;
  severity: Severity;
  category: Category;
  title: string;
  resource: FindingResource;
  evidence: string;
  summary: string | null;
  why_it_matters: string;
  suggested_fix: string;
  explained_by: string; // "llm" or "fixed text"
  estimate: Estimate | null;
  terraform_fix: TerraformFix | null;
}

export interface SavingsRow {
  resource: string;
  rule_id: string;
  title: string;
  monthly_usd: number;
  upper_bound: boolean;
}

export interface Savings {
  total_usd: number;
  includes_upper_bounds: boolean;
  cost_findings: number;
  estimated: number;
  rows: SavingsRow[];
}

export interface Summary {
  resources_checked: number;
  findings: number;
  by_severity: Record<Severity, number>;
  by_category: Record<Category, number>;
  savings: Savings;
  fixes: Partial<Record<FixStatus, number>> | null;
}

export interface PartlyChecked {
  id: number;
  name: string | null;
  type: string;
  missing: string[];
}

export interface Coverage {
  fully_checked: number;
  partly_checked: PartlyChecked[];
  no_rules_for_type: Record<string, number>;
}

export interface Report {
  scan: { id: number; account_id: string; region: string };
  generated_at: string;
  summary: Summary;
  findings: Finding[];
  coverage: Coverage;
  terraform: { gaps: string[] } | null;
}

// sample/estate.json (the dependency lines and the resource settings live only there)
export interface EstateResource {
  key: string;
  resource_type: string;
  resource_id: string | null;
  name: string | null;
  app: string | null;
  config: Record<string, unknown>;
}

export interface EstateDependency {
  from: string;
  to: string;
  relationship: string;
}

export interface Estate {
  scan: { account_id: string; region: string };
  resources: EstateResource[];
  dependencies: EstateDependency[];
}

export interface Manifest {
  data_source: "sample";
  generated_at: string;
  git_commit: string;
  report_generated_at: string;
  files: string[];
}

// Everything the site shows, loaded once.
export interface Snapshot {
  manifest: Manifest;
  report: Report;
  estate: Estate;
  diff: string;
  gapsText: string;
  layers: string[]; // folder names, in apply order
  terraform: Record<"current" | "proposed", Record<string, string>>; // mode -> layer -> main.tf
  applyOrder: Record<"current" | "proposed", string>;
}
