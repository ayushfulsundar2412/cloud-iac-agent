import { describe, expect, it } from "vitest";
import { readData } from "../test/fixture";
import { parseDiff, splitFiles } from "./diff";

describe("diff parsing", () => {
  it("types each line", () => {
    const lines = parseDiff("--- a/x\n+++ b/x\n@@ -1,2 +1,2 @@\n keep\n-old\n+new\n");
    expect(lines.map((l) => l.kind)).toEqual(["file", "file", "hunk", "ctx", "del", "add"]);
    expect(lines[4]!.text).toBe("old");
    expect(lines[5]!.text).toBe("new");
  });

  it("never treats text as markup (it stays a plain string)", () => {
    const [l] = parseDiff("+<img src=x onerror=alert(1)>");
    expect(l).toEqual({ kind: "add", text: "<img src=x onerror=alert(1)>" });
  });

  it("handles empty input", () => {
    expect(parseDiff("")).toEqual([]);
    expect(splitFiles([])).toEqual([]);
  });

  it("splits the real diff into one entry per layer", () => {
    const files = splitFiles(parseDiff(readData("terraform/fixes.diff")));
    expect(files.map((f) => f.layer)).toEqual(["billing", "shared", "website"]);
    for (const f of files) expect(f.added + f.removed).toBeGreaterThan(0);
  });
});
