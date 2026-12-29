import { describe, expect, it } from "vitest";
import { createFileChecker, MAX_UPLOAD_BYTES, precheckFile, previewSummary, problemLines, type Upload } from "./uploadFlow";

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

describe("createFileChecker", () => {
  const preview = { upload_id: "u", resources: 1, layers: ["shared"], types: {} };
  const file = (name: string) => ({ name, size: 10, text: async () => "{}" });
  /** A server whose answer we release by hand. */
  const slow = () => {
    let answer = () => {};
    const waiting = new Promise<void>((resolve) => (answer = resolve));
    const shown: Upload[] = [];
    const check = createFileChecker(
      async () => (await waiting, { ok: true as const, data: preview }),
      (u) => shown.push(u),
    );
    return { check, shown, answer: () => answer() };
  };

  it("shows a checked file as ready", async () => {
    const s = slow();
    const done = s.check(file("a.json"));
    s.answer();
    await done;
    expect(s.shown.map((u) => u.step)).toEqual(["checking", "ready"]);
  });
  it("ignores the old answer after a refused file is chosen", async () => {
    const s = slow();
    const first = s.check(file("a.json"));
    await s.check(file("notes.txt"));
    s.answer();
    await first;
    expect(s.shown.at(-1)?.step).toBe("invalid");
  });
  it("ignores the old answer after the choice is cleared", async () => {
    const s = slow();
    const first = s.check(file("a.json"));
    await s.check(undefined);
    s.answer();
    await first;
    expect(s.shown.at(-1)?.step).toBe("empty");
  });
});
