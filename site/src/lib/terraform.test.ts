import { describe, expect, it } from "vitest";
import { createApi } from "./api";
import { classifyDiff, layerFile, parseTerraform, parseTerraformFile } from "./terraform";

describe("terraform parsers", () => {
  it("accepts and refuses", () => {
    expect(parseTerraform({ layers: ["shared"], apply_order: "# x", gaps: [], files: ["GAPS.txt"] })?.layers).toEqual(["shared"]);
    expect(parseTerraform({ layers: "shared", apply_order: "", gaps: [], files: [] })).toBeNull();
    expect(parseTerraformFile({ path: "fixes.diff", text: "--- a" })?.text).toBe("--- a");
    expect(parseTerraformFile({ path: 1, text: "x" })).toBeNull();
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
  it("returns checked Terraform", async () => {
    const r = await createApi(reply({ layers: ["shared"], apply_order: "# x", gaps: [], files: [] })).getTerraform(7);
    expect(r.ok && r.data.layers).toEqual(["shared"]);
  });
  it("turns a wrong-shaped reply into a safe problem", async () => {
    const r = await createApi(reply({ nope: 1 })).getTerraform(7);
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
