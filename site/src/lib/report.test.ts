import { describe, expect, it } from "vitest";
import { createApi } from "./api";
import {
  classifyDiff,
  estimateLabel,
  filterFindings,
  layerFile,
  layersOf,
  NO_FILTER,
  parseFinding,
  parseReport,
  parseTerraform,
  parseTerraformFile,
  sortFindings,
  usd,
  type Finding,
} from "./report";

// Shaped like the server's report.json. Invented values, only used here.
const rawFinding = (over: Record<string, unknown> = {}) => ({
  rule_id: "ebs-unattached",
  severity: "medium",
  category: "cost",
  title: "Disk is not attached to anything",
  resource: { id: 8, aws_id: "vol-1", type: "ebs_volume", name: "old-data", app: "billing" },
  evidence: "attached_to = None",
  why_it_matters: "You pay for it.",
  suggested_fix: "Snapshot, then delete.",
  explained_by: "fixed text",
  estimate: { monthly_usd: 20, kind: "estimated", method: "200 GB x $0.10", source: "https://aws.amazon.com/ebs/", as_of: "2026-11-23", upper_bound: false },
  terraform_fix: { status: "needs a person", note: "Deleting a disk is a decision for a person." },
  ...over,
});
const rawReport = () => ({
  scan: { id: 1, account_id: "123456789012", region: "us-east-1" },
  generated_at: "2026-12-22 23:04 UTC",
  summary: {
    resources_checked: 15,
    findings: 2,
    by_severity: { high: 1, medium: 1, low: 0 },
    by_category: { risk: 1, cost: 1 },
    savings: { total_usd: 20, includes_upper_bounds: false, cost_findings: 1, estimated: 1, rows: [{ resource: "old-data", rule_id: "x", title: "Disk", monthly_usd: 20, upper_bound: false }] },
    fixes: { proposed: 1, "needs a person": 1 },
  },
  findings: [
    rawFinding(),
    rawFinding({
      rule_id: "sg-open",
      severity: "high",
      category: "risk",
      title: "Admin ports open to the internet",
      estimate: null,
      resource: { id: 2, aws_id: "sg-1", type: "security_group", name: "admin-access", app: "shared" },
      terraform_fix: { status: "proposed", note: "Closed in the proposed copy." },
    }),
  ],
  coverage: { fully_checked: 13, partly_checked: [{ id: 15, name: "legacy-sg", type: "security_group", missing: ["inbound"] }], no_rules_for_type: { vpc: 1 } },
  terraform: { gaps: ["resource 4: type 'vpc' is not supported yet"] },
});

describe("parseReport", () => {
  it("accepts the server's shape and fills missing fix counts with zero", () => {
    const r = parseReport(rawReport());
    expect(r?.summary.fixes).toEqual({ proposed: 1, blocked: 0, "needs a person": 1, "not yet supported": 0 });
    expect(r?.findings).toHaveLength(2);
    expect(r?.region).toBe("us-east-1");
    expect(r?.gaps).toHaveLength(1);
  });
  it("refuses anything that is not the expected shape", () => {
    expect(parseReport(null)).toBeNull();
    expect(parseReport({})).toBeNull();
    const bad = rawReport();
    bad.findings[0] = rawFinding({ severity: "critical" });
    expect(parseReport(bad)).toBeNull();
    const noSummary = { ...rawReport(), summary: null };
    expect(parseReport(noSummary)).toBeNull();
  });
  it("refuses a finding with a wrong-typed estimate or fix status", () => {
    expect(parseFinding(rawFinding({ estimate: { monthly_usd: "20" } }))).toBeNull();
    expect(parseFinding(rawFinding({ terraform_fix: { status: "done", note: "x" } }))).toBeNull();
    expect(parseFinding(rawFinding({ resource: { id: "8" } }))).toBeNull();
  });
  it("keeps hostile text as plain text values, untouched", () => {
    const f = parseFinding(rawFinding({ title: "<img src=x onerror=alert(1)>" }));
    expect(f?.title).toBe("<img src=x onerror=alert(1)>");
  });
});

describe("terraform parsers", () => {
  it("accepts and refuses", () => {
    expect(parseTerraform({ layers: ["shared"], apply_order: "# x", gaps: [], files: ["GAPS.txt"] })?.layers).toEqual(["shared"]);
    expect(parseTerraform({ layers: "shared", apply_order: "", gaps: [], files: [] })).toBeNull();
    expect(parseTerraformFile({ path: "fixes.diff", text: "--- a" })?.text).toBe("--- a");
    expect(parseTerraformFile({ path: 1, text: "x" })).toBeNull();
  });
});

describe("labels", () => {
  it("formats dollars and estimates, and never invents one", () => {
    expect(usd(3.6)).toBe("$3.60");
    const f = parseReport(rawReport())!.findings;
    expect(estimateLabel(f[0]!.estimate)).toBe("$20.00");
    expect(estimateLabel(f[1]!.estimate)).toBe("-");
    expect(estimateLabel({ monthly_usd: 10, upper_bound: true, method: "", source: "", as_of: "" })).toBe("up to $10.00");
  });
});

describe("filter and sort", () => {
  const findings: Finding[] = parseReport(rawReport())!.findings;
  it("sorts high first, then by larger estimate", () => {
    expect(sortFindings(findings).map((f) => f.severity)).toEqual(["high", "medium"]);
    const low = parseFinding(rawFinding({ severity: "medium", title: "A", estimate: null }))!;
    expect(sortFindings([low, findings[0]!]).map((f) => f.title)).toEqual([findings[0]!.title, "A"]);
  });
  it("filters by each field and by search text, case-insensitively", () => {
    expect(filterFindings(findings, NO_FILTER)).toHaveLength(2);
    expect(filterFindings(findings, { ...NO_FILTER, severity: "high" }).map((f) => f.rule_id)).toEqual(["sg-open"]);
    expect(filterFindings(findings, { ...NO_FILTER, category: "cost" })).toHaveLength(1);
    expect(filterFindings(findings, { ...NO_FILTER, layer: "billing" })).toHaveLength(1);
    expect(filterFindings(findings, { ...NO_FILTER, fix: "proposed" }).map((f) => f.rule_id)).toEqual(["sg-open"]);
    expect(filterFindings(findings, { ...NO_FILTER, query: "ADMIN" })).toHaveLength(1);
    expect(filterFindings(findings, { ...NO_FILTER, query: "zzz" })).toHaveLength(0);
  });
  it("lists layers once, sorted", () => {
    expect(layersOf(findings)).toEqual(["billing", "shared"]);
  });
  it("does not change the list it is given", () => {
    const copy = [...findings];
    sortFindings(findings);
    expect(findings).toEqual(copy);
  });
});

describe("diff and file helpers", () => {
  it("labels diff lines", () => {
    const kinds = classifyDiff("--- current/a\n+++ proposed/a\n@@ -1 +1 @@\n context\n-old\n+new").map((l) => l.kind);
    expect(kinds).toEqual(["meta", "meta", "hunk", "same", "del", "add"]);
  });
  it("builds a layer file path", () => {
    expect(layerFile("proposed", "billing")).toBe("proposed/billing/main.tf");
  });
});

describe("api client for results", () => {
  const reply = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });
  it("returns a checked report", async () => {
    const r = await createApi(reply(rawReport())).getReport(7);
    expect(r.ok && r.data.summary.resources_checked).toBe(15);
  });
  it("turns a wrong-shaped reply into a safe problem", async () => {
    const r = await createApi(reply({ nope: 1 })).getReport(7);
    expect(!r.ok && r.problem.code).toBe("bad_response");
  });
  it("passes the server's not-ready error through", async () => {
    const err = { error: { code: "not_ready", message: "The results are not ready.", fields: {} } };
    const r = await createApi(reply(err, 409)).getTerraform(7);
    expect(!r.ok && r.problem.code).toBe("not_ready");
  });
  it("encodes the file path in the query", async () => {
    let seen = "";
    const api = createApi(async (url) => {
      seen = url;
      return new Response(JSON.stringify({ path: "a", text: "b" }));
    });
    await api.getTerraformFile(7, "current/shared/main.tf");
    expect(seen).toBe("/api/v1/scans/7/terraform/files?path=current%2Fshared%2Fmain.tf");
  });
});

describe("resources without a name", () => {
  const unnamed = { id: 2, aws_id: "sg-1", type: "security_group", name: null, app: "shared" };
  it("shows the AWS id for a finding with no name", () => {
    expect(parseFinding(rawFinding({ resource: unnamed }))?.resource.name).toBe("sg-1");
  });
  it("accepts a partly checked resource with no name", () => {
    const report = rawReport();
    report.coverage.partly_checked = [{ id: 15, name: null as unknown as string, type: "security_group", missing: ["inbound"] }];
    expect(parseReport(report)?.coverage.partly_checked[0]?.name).toBe("resource 15");
  });
});
