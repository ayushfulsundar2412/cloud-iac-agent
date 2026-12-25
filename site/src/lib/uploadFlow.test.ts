import { describe, expect, it } from "vitest";
import { MAX_UPLOAD_BYTES, precheckFile, previewSummary, problemLines } from "./uploadFlow";

describe("precheckFile", () => {
  it("accepts a normal json file, even at exactly the limit", () => {
    expect(precheckFile({ name: "estate.json", size: 2000 })).toBeNull();
    expect(precheckFile({ name: "ESTATE.JSON", size: MAX_UPLOAD_BYTES })).toBeNull();
  });
  it("refuses empty, too large and non-json files", () => {
    expect(precheckFile({ name: "a.json", size: 0 })).toMatch(/empty/);
    expect(precheckFile({ name: "a.json", size: MAX_UPLOAD_BYTES + 1 })).toMatch(/too large/);
    expect(precheckFile({ name: "a.txt", size: 10 })).toMatch(/\.json/);
    expect(precheckFile({ name: "a.json.exe", size: 10 })).toMatch(/\.json/);
  });
});

describe("previewSummary", () => {
  it("reads like the plan: '15 resources, 3 layers found'", () => {
    expect(previewSummary({ upload_id: "u", resources: 15, layers: ["shared", "a", "b"], types: {} })).toBe("15 resources, 3 layers found");
    expect(previewSummary({ upload_id: "u", resources: 1, layers: ["shared"], types: {} })).toBe("1 resource, 1 layer found");
  });
});

describe("problemLines", () => {
  it("lists each field path with its message, kept as plain text", () => {
    const lines = problemLines({ code: "invalid_estate", message: "m", fields: { "resources[3].key": "must be <b>x</b>" } });
    expect(lines).toEqual([{ path: "resources[3].key", message: "must be <b>x</b>" }]);
  });
  it("falls back to the general message when there are no fields", () => {
    expect(problemLines({ code: "network", message: "Could not reach the server.", fields: {} })).toEqual([
      { path: "", message: "Could not reach the server." },
    ]);
  });
});
