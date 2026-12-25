import { parseDiff, splitFiles } from "./diff";
import { FIX_STATUSES, SEVERITIES, type Severity, type Snapshot } from "./types";

export const formatUsd = (n: number): string => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

export interface SeverityRow {
  severity: Severity;
  count: number;
  share: number; // 0..1, relative to the largest count
}

export interface StageData {
  id: "load" | "check" | "price" | "generate" | "diff";
  name: string;
  prefix?: string; // e.g. "up to"
  headline: string; // the number, as text
  unit: string;
  details: string[];
}

export interface MissionData {
  resources: number;
  findings: number;
  high: number;
  savings: { usd: string; upperBound: boolean; priceAsOf: string; estimated: number; costFindings: number };
  region: string;
  accountId: string;
  severity: SeverityRow[];
  stages: StageData[];
}

export function missionData(s: Snapshot): MissionData {
  const { report, estate } = s;
  const sum = report.summary;
  const sav = sum.savings;
  const maxCount = Math.max(1, ...SEVERITIES.map((k) => sum.by_severity[k]));
  const asOf = report.findings
    .map((f) => f.estimate?.as_of)
    .filter((d): d is string => typeof d === "string")
    .sort()
    .pop();
  const diffFiles = splitFiles(parseDiff(s.diff));
  const added = diffFiles.reduce((n, f) => n + f.added, 0);
  const removed = diffFiles.reduce((n, f) => n + f.removed, 0);
  const fixes = sum.fixes ?? {};
  const fixText = FIX_STATUSES.map((k) => `${fixes[k] ?? 0} ${k}`);
  const partly = report.coverage.partly_checked.length;
  const gaps = report.terraform?.gaps.length ?? 0;
  const upTo = sav.includes_upper_bounds;

  return {
    resources: sum.resources_checked,
    findings: sum.findings,
    high: sum.by_severity.high,
    savings: {
      usd: formatUsd(sav.total_usd),
      upperBound: upTo,
      priceAsOf: asOf ?? "unknown",
      estimated: sav.estimated,
      costFindings: sav.cost_findings,
    },
    region: report.scan.region,
    accountId: report.scan.account_id,
    severity: SEVERITIES.map((k) => ({ severity: k, count: sum.by_severity[k], share: sum.by_severity[k] / maxCount })),
    stages: [
      {
        id: "load",
        name: "Load",
        headline: String(estate.resources.length),
        unit: "resources read",
        details: [`${estate.dependencies.length} dependency lines`, `${s.layers.length} layers: ${s.layers.join(", ")}`],
      },
      {
        id: "check",
        name: "Check",
        headline: String(sum.findings),
        unit: "findings",
        details: [
          `${sum.by_category.risk} risk, ${sum.by_category.cost} cost`,
          `${report.coverage.fully_checked} fully checked, ${partly} partly checked`,
        ],
      },
      {
        id: "price",
        name: "Price",
        prefix: upTo ? "up to" : undefined,
        headline: formatUsd(sav.total_usd),
        unit: "per month, estimated",
        details: [
          `${sav.estimated} of ${sav.cost_findings} cost findings priced`,
          `list prices as of ${asOf ?? "unknown"}, ${report.scan.region} only`,
        ],
      },
      {
        id: "generate",
        name: "Generate",
        headline: String(s.layers.length),
        unit: "Terraform folders",
        details: ["current and proposed copies", `${gaps} gaps listed, nothing invented`],
      },
      {
        id: "diff",
        name: "Diff",
        headline: `+${added} / -${removed}`,
        unit: "lines in the fix diff",
        details: [`${diffFiles.length} files changed`, fixText.join(", ")],
      },
    ],
  };
}
