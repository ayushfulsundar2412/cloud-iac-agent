import { describe, expect, it } from "vitest";
import { createApi, parseCounts, parsePreview, parseProblem, parseScan, parseScanPage, type FetchFn } from "./api";

const scan = {
  id: 7,
  status: "succeeded",
  source_kind: "sample",
  region: "us-east-1",
  stage: "done",
  progress_pct: 100,
  queued_at: "2026-12-25T10:00:00+00:00",
  started_at: "2026-12-25T10:00:01+00:00",
  finished_at: "2026-12-25T10:00:02+00:00",
  error_message: null,
  counts: { resources: 15, findings: 13, high: 4, medium: 5, low: 4 },
};

function reply(status: number, body: unknown, raw = false): Response {
  return new Response(raw ? (body as string) : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
function fakeFetch(res: Response | Error) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fn: FetchFn = async (url, init) => {
    calls.push({ url, init });
    if (res instanceof Error) throw res;
    return res.clone();
  };
  return { fn, calls };
}

describe("parsers", () => {
  it("accepts a good scan and a queued scan with empty times", () => {
    expect(parseScan(scan)?.counts?.findings).toBe(13);
    const queued = parseScan({ ...scan, status: "queued", stage: null, progress_pct: null, started_at: null, finished_at: null, counts: null });
    expect(queued?.status).toBe("queued");
  });
  it.each([
    ["unknown status", { ...scan, status: "done" }],
    ["bad id", { ...scan, id: 0 }],
    ["string id", { ...scan, id: "7" }],
    ["unknown source", { ...scan, source_kind: "aws" }],
    ["counts with a string", { ...scan, counts: { ...scan.counts, high: "4" } }],
    ["missing region", { ...scan, region: undefined }],
    ["null", null],
    ["array", []],
  ])("refuses a scan with %s", (_name, value) => {
    expect(parseScan(value)).toBeNull();
  });
  it("parses a page and refuses a page with one bad item", () => {
    expect(parseScanPage({ items: [scan], next_cursor: null })?.items).toHaveLength(1);
    expect(parseScanPage({ items: [scan, { id: 1 }], next_cursor: null })).toBeNull();
    expect(parseScanPage({ items: [], next_cursor: 5 })).toBeNull();
  });
  it("parses a preview", () => {
    const ok = { upload_id: "u", resources: 15, layers: ["shared", "web"], types: { s3_bucket: 2 } };
    expect(parsePreview(ok)?.resources).toBe(15);
    expect(parsePreview({ ...ok, layers: [1] })).toBeNull();
    expect(parsePreview({ ...ok, types: { a: "x" } })).toBeNull();
  });
  it("parses the error shape and drops non-text fields", () => {
    const p = parseProblem({ error: { code: "invalid_estate", message: "m", fields: { "scan.region": "bad", x: 5 } } });
    expect(p).toEqual({ code: "invalid_estate", message: "m", fields: { "scan.region": "bad" } });
    expect(parseProblem({ detail: "x" })).toBeNull();
    expect(parseCounts({ resources: 1 })).toBeNull();
  });
});

describe("api client", () => {
  it("sends the file text as it is, as JSON", async () => {
    const { fn, calls } = fakeFetch(reply(201, { upload_id: "u1", resources: 3, layers: ["shared"], types: {} }));
    const r = await createApi(fn).validateEstate('{"a": 1}');
    expect(r.ok).toBe(true);
    expect(calls[0]?.url).toBe("/api/v1/estates/validate");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(calls[0]?.init?.body).toBe('{"a": 1}');
    expect((calls[0]?.init?.headers as Record<string, string>)["content-type"]).toBe("application/json");
  });
  it("creates a scan from a sample or an upload", async () => {
    const { fn, calls } = fakeFetch(reply(202, { id: 9, status: "queued" }));
    const api = createApi(fn);
    expect(await api.createScan({ source: "sample" })).toEqual({ ok: true, data: { id: 9 } });
    await api.createScan({ source: "upload", upload_id: "abc" });
    expect(calls[1]?.init?.body).toBe('{"source":"upload","upload_id":"abc"}');
  });
  it("lists with a numeric cursor only", async () => {
    const { fn, calls } = fakeFetch(reply(200, { items: [], next_cursor: null }));
    const api = createApi(fn);
    await api.listScans();
    await api.listScans("12");
    await api.listScans("12&evil=1");
    expect(calls.map((c) => c.url)).toEqual(["/api/v1/scans", "/api/v1/scans?cursor=12", "/api/v1/scans"]);
  });
  it("returns the server's problem, with field paths", async () => {
    const body = { error: { code: "invalid_estate", message: "The estate file is not valid.", fields: { "resources[3].key": "must be x" } } };
    const r = await createApi(fakeFetch(reply(422, body)).fn).validateEstate("{}");
    expect(r).toEqual({ ok: false, problem: body.error });
  });
  it("turns a network failure into one friendly problem", async () => {
    const r = await createApi(fakeFetch(new TypeError("Failed to fetch")).fn).getScan(1);
    expect(r.ok === false && r.problem.code).toBe("network");
  });
  it("treats a proxy 502 with no JSON as unreachable", async () => {
    const r = await createApi(fakeFetch(reply(502, "<html>Bad gateway</html>", true)).fn).getScan(1);
    expect(r.ok === false && r.problem.code).toBe("network");
  });
  it("never shows raw server text for an unknown failure", async () => {
    const r = await createApi(fakeFetch(reply(500, "Traceback: password=hunter2", true)).fn).getScan(1);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain("hunter2");
  });
  it("refuses a 200 reply of the wrong shape", async () => {
    const r = await createApi(fakeFetch(reply(200, { hello: "world" })).fn).getScan(1);
    expect(r.ok === false && r.problem.code).toBe("bad_response");
  });
});
