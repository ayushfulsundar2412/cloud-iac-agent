// Renders the findings table to HTML in node, to prove text from a scan can never become markup.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NO_FILTER, parseFinding, type Finding, type Report } from "../lib/report";
import { FindingPanel, FindingsTable, OverviewView } from "./ScanResults";

const HOSTILE = "<img src=x onerror=alert(1)>";
const finding = (): Finding =>
  parseFinding({
    rule_id: "r1",
    severity: "high",
    category: "risk",
    title: HOSTILE,
    resource: { id: 1, aws_id: "sg-1", type: "security_group", name: HOSTILE, app: "shared" },
    evidence: HOSTILE,
    why_it_matters: HOSTILE,
    suggested_fix: HOSTILE,
    estimate: { monthly_usd: 5, upper_bound: true, method: HOSTILE, source: "javascript:alert(1)", as_of: "2026-01-01" },
    terraform_fix: { status: "proposed", note: HOSTILE },
  })!;

describe("scan results render customer text as text", () => {
  it("escapes everything in the table", () => {
    const html = renderToStaticMarkup(
      createElement(FindingsTable, { findings: [finding()], filter: NO_FILTER, setFilter: () => {}, open: null, setOpen: () => {} }),
    );
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).toContain("up to $5.00");
  });
  it("escapes the side panel and never links a non-https source", () => {
    const html = renderToStaticMarkup(createElement(FindingPanel, { f: finding(), onClose: () => {} }));
    expect(html).not.toContain("<img");
    expect(html).not.toContain("href=");
    expect(html).toContain("javascript:alert(1)"); // shown as plain text only
  });
  it("shows an honest empty state with no findings, and a clear-filters path when filters hide all", () => {
    const none = renderToStaticMarkup(createElement(FindingsTable, { findings: [], filter: NO_FILTER, setFilter: () => {}, open: null, setOpen: () => {} }));
    expect(none).toContain("No findings");
    const hidden = renderToStaticMarkup(
      createElement(FindingsTable, { findings: [finding()], filter: { ...NO_FILTER, query: "zzz" }, setFilter: () => {}, open: null, setOpen: () => {} }),
    );
    expect(hidden).toContain("No findings match");
    expect(hidden).toContain("Clear filters");
  });
});

describe("the savings total", () => {
  const overview = (savings: Partial<Report["summary"]["savings"]>) =>
    renderToStaticMarkup(
      createElement(OverviewView, {
        r: {
          generated_at: "t",
          region: "eu-west-1",
          summary: {
            resources_checked: 1,
            findings: 1,
            by_severity: { high: 0, medium: 1, low: 0 },
            savings: { total_usd: 0, includes_upper_bounds: false, cost_findings: 0, estimated: 0, rows: [], ...savings },
            fixes: { proposed: 0, blocked: 0, "needs a person": 1, "not yet supported": 0 },
          },
          findings: [],
          coverage: { fully_checked: 1, partly_checked: [], no_rules_for_type: {} },
          gaps: [],
        },
      }),
    );

  it("never shows a zero when nothing could be priced", () => {
    const html = overview({ cost_findings: 2, estimated: 0 });
    expect(html).toContain("Not estimated");
    expect(html).not.toContain("$0.00");
  });
  it("says there were no cost findings instead of showing a zero", () => {
    const html = overview({});
    expect(html).toContain("No cost findings");
    expect(html).not.toContain("$0.00");
  });
  it("says how many cost findings the total comes from", () => {
    const html = overview({ total_usd: 20, includes_upper_bounds: true, cost_findings: 3, estimated: 2 });
    expect(html).toContain("Up to $20.00 per month");
    expect(html).toContain("Estimated from 2 of 3 cost findings");
  });
});
