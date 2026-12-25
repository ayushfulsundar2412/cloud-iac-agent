import { describe, expect, it } from "vitest";
import { diskFetch, readData } from "../test/fixture";
import { loadSnapshot, parseApplyOrder } from "./snapshot";
import { validateEstate, validateReport } from "./validate";

describe("loading the snapshot", () => {
  it("loads and validates the exported sample data", async () => {
    const r = await loadSnapshot(diskFetch());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.manifest.data_source).toBe("sample");
    expect(r.data.report.summary.resources_checked).toBe(15);
    expect(r.data.report.summary.findings).toBe(13);
    expect(r.data.report.summary.by_severity).toEqual({ high: 4, medium: 5, low: 4 });
    expect(r.data.report.summary.savings.total_usd).toBe(43.65);
    expect(r.data.report.terraform?.gaps).toHaveLength(7);
    expect(r.data.layers).toEqual(["shared", "website", "billing"]);
    expect(Object.keys(r.data.terraform.proposed)).toEqual(r.data.layers);
  });

  it("reports a clear error for broken JSON instead of throwing", async () => {
    const r = await loadSnapshot(diskFetch({ "report.json": "{oops" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]).toMatch(/Could not load/);
  });

  it("reports a clear error for the wrong shape", async () => {
    const report = JSON.parse(readData("report.json"));
    report.summary.by_severity.high = "four";
    const r = await loadSnapshot(diskFetch({ "report.json": JSON.stringify(report) }));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors[0]).toMatch(/report\.json/);
      expect(r.errors.join(" ")).toMatch(/by_severity\.high/);
    }
  });

  it("reports an error when a file is missing", async () => {
    const r = await loadSnapshot(async () => {
      throw new Error("manifest.json returned 404");
    });
    expect(r.ok).toBe(false);
  });

  it("refuses a manifest that is not sample data", async () => {
    const m = JSON.parse(readData("manifest.json"));
    m.data_source = "live";
    const r = await loadSnapshot(diskFetch({ "manifest.json": JSON.stringify(m) }));
    expect(r.ok).toBe(false);
  });

  it("refuses an unsafe layer name from the manifest", async () => {
    const m = JSON.parse(readData("manifest.json"));
    m.files.push("terraform/current/..%2Fsecrets/main.tf");
    const r = await loadSnapshot(diskFetch({ "manifest.json": JSON.stringify(m) }));
    expect(r.ok).toBe(false);
  });
});

describe("validators", () => {
  it("accepts null estimate, null terraform_fix and null terraform", () => {
    const report = JSON.parse(readData("report.json"));
    report.findings[0].estimate = null;
    report.findings[0].terraform_fix = null;
    report.terraform = null;
    report.summary.fixes = null;
    expect(validateReport(report).ok).toBe(true);
  });

  it("rejects an unknown severity and a non-object", () => {
    const report = JSON.parse(readData("report.json"));
    report.findings[0].severity = "critical";
    expect(validateReport(report).ok).toBe(false);
    expect(validateReport("nope").ok).toBe(false);
    expect(validateReport(null).ok).toBe(false);
  });

  it("rejects a dependency that points at an unknown resource", () => {
    const estate = JSON.parse(readData("estate.json"));
    estate.dependencies[0].to = "ghost";
    expect(validateEstate(estate).ok).toBe(false);
  });

  it("estate has 15 resources and 4 dependencies", () => {
    const r = validateEstate(JSON.parse(readData("estate.json")));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.resources).toHaveLength(15);
      expect(r.data.dependencies).toHaveLength(4);
    }
  });
});

describe("apply order", () => {
  it("reads the steps and what each needs", () => {
    const steps = parseApplyOrder(readData("terraform/current/APPLY_ORDER.md"));
    expect(steps.map((s) => s.layer)).toEqual(["shared", "website", "billing"]);
    expect(steps[0]).toMatchObject({ step: 1, resources: 4, needs: [] });
    expect(steps[2]).toMatchObject({ step: 3, resources: 5, needs: ["shared"] });
  });
});
