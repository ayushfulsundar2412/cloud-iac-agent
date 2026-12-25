import { describe, expect, it } from "vitest";
import { PATHS, scanPath } from "./paths";

describe("paths", () => {
  it("are real paths, unique, with no hash", () => {
    const all = Object.values(PATHS);
    for (const p of all) {
      expect(p.startsWith("/")).toBe(true);
      expect(p.includes("#")).toBe(false);
    }
    expect(new Set(all).size).toBe(all.length);
  });
  it("builds a scan path", () => {
    expect(scanPath(7)).toBe("/app/scans/7");
    expect(scanPath("12")).toBe("/app/scans/12");
  });
  it("refuses a bad scan id", () => {
    for (const bad of ["", "0", "-1", "1.5", "abc", "7/../x", "7?x=1", "01", 0, -3]) {
      expect(() => scanPath(bad)).toThrow();
    }
  });
});
