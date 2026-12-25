import { describe, expect, it } from "vitest";
import { APP_NAV, CONNECT_SOURCES, PREVIEW_NOTICE } from "./appNav";
import { PATHS } from "./paths";

describe("app sidebar", () => {
  it("lists the six pages in order", () => {
    expect(APP_NAV.map((i) => i.label)).toEqual(["Connect", "Scans", "Findings", "Terraform", "Policies", "Settings"]);
  });
  it("uses real, unique paths under /app that exist in PATHS", () => {
    const known = new Set<string>(Object.values(PATHS));
    const seen = new Set<string>();
    for (const item of APP_NAV) {
      expect(item.path.startsWith("/app/")).toBe(true);
      expect(item.path.includes("#")).toBe(false);
      expect(known.has(item.path)).toBe(true);
      expect(seen.has(item.path)).toBe(false);
      seen.add(item.path);
    }
  });
});

describe("empty-state honesty", () => {
  const texts = [...APP_NAV.flatMap((i) => [i.title, i.empty]), PREVIEW_NOTICE, ...CONNECT_SOURCES.flatMap((s) => [s.name, s.note])];
  it("has copy for every page", () => {
    for (const item of APP_NAV) {
      expect(item.title.length).toBeGreaterThan(0);
      expect(item.empty.length).toBeGreaterThan(0);
    }
  });
  it("shows no numbers or dollar signs, so nothing looks like a result", () => {
    for (const t of texts) {
      expect(t).not.toMatch(/[0-9$]/);
    }
  });
  it("never claims results exist", () => {
    for (const t of texts) {
      expect(t.toLowerCase()).not.toMatch(/sample report|findings found|resources found/);
    }
  });
  it("marks Connect AWS as coming soon and as the only source that is not available", () => {
    const aws = CONNECT_SOURCES.find((s) => s.key === "aws");
    expect(aws?.note.toLowerCase()).toContain("coming soon");
    expect(aws?.available).toBe(false);
    expect(CONNECT_SOURCES.filter((s) => s.available).map((s) => s.key)).toEqual(["sample", "upload"]);
  });
  it("labels the sample as invented", () => {
    expect(CONNECT_SOURCES.find((s) => s.key === "sample")?.note.toLowerCase()).toContain("invented");
  });
  it("has no field for access keys anywhere", () => {
    for (const t of texts) {
      expect(t.toLowerCase()).not.toMatch(/secret key|access key id/);
    }
  });
});
