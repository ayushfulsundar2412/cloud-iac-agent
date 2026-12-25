import { describe, expect, it } from "vitest";
import type { ApiResult, ApiScan } from "./api";
import { isTerminal, POLL_MS, stageText, statusText, watchScan, type EventSourceLike, type WatchEnv } from "./scanProgress";

const base: ApiScan = {
  id: 1,
  status: "queued",
  source_kind: "sample",
  region: "us-east-1",
  stage: null,
  progress_pct: null,
  queued_at: null,
  started_at: null,
  finished_at: null,
  error_message: null,
  counts: null,
};
const done: ApiScan = {
  ...base,
  status: "succeeded",
  stage: "done",
  progress_pct: 100,
  counts: { resources: 15, findings: 13, high: 4, medium: 5, low: 4 },
};

class FakeSource implements EventSourceLike {
  listeners = new Map<string, (e: { data?: unknown }) => void>();
  closed = false;
  onerror: ((e: unknown) => void) | null = null;
  addEventListener(type: string, fn: (e: { data?: unknown }) => void) {
    this.listeners.set(type, fn);
  }
  close() {
    this.closed = true;
  }
  emit(type: string, data?: unknown) {
    this.listeners.get(type)?.({ data });
  }
}

function harness(replies: ApiResult<ApiScan>[], withEvents = true) {
  const source = new FakeSource();
  const timers: { fn: () => void; ms: number; cleared: boolean }[] = [];
  let fetches = 0;
  let opened: string | null = null;
  const env: WatchEnv = {
    fetchScan: async () => replies[Math.min(fetches++, replies.length - 1)]!,
    openEvents: (url) => {
      opened = url;
      return withEvents ? source : null;
    },
    setInterval: (fn, ms) => {
      timers.push({ fn, ms, cleared: false });
      return timers.length - 1;
    },
    clearInterval: (h) => {
      timers[h as number]!.cleared = true;
    },
  };
  const seen: ApiScan[] = [];
  const problems: string[] = [];
  const stop = watchScan(1, { onScan: (s) => seen.push(s), onProblem: (p) => problems.push(p.code) }, env);
  return { source, timers, seen, problems, stop, fetches: () => fetches, opened: () => opened };
}
const ok = (scan: ApiScan): ApiResult<ApiScan> => ({ ok: true, data: scan });
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("text helpers", () => {
  it("numbers the stages and never shows an unknown stage string", () => {
    expect(stageText("save_resources")).toBe("Stage 2 of 5: Saving resources");
    expect(stageText("done")).toBe("Done");
    expect(stageText("<script>")).toBeNull();
    expect(stageText(null)).toBeNull();
  });
  it("words every status, with text and not colour", () => {
    expect(statusText("failed")).toBe("Failed");
    expect(isTerminal("running")).toBe(false);
    expect(isTerminal("cancelled")).toBe(true);
  });
});

describe("watchScan", () => {
  it("does not open a stream for a scan that already finished", async () => {
    const h = harness([ok(done)]);
    await tick();
    expect(h.opened()).toBeNull();
    expect(h.seen).toEqual([done]);
  });

  it("follows events, then does one last read for the counts", async () => {
    const h = harness([ok(base), ok(done)]);
    await tick();
    expect(h.opened()).toBe("/api/v1/scans/1/events");
    h.source.emit("progress", JSON.stringify({ status: "running", stage: "save_resources", progress_pct: 30, error_message: null }));
    expect(h.seen.at(-1)).toMatchObject({ status: "running", stage: "save_resources", progress_pct: 30 });
    h.source.emit("progress", JSON.stringify({ status: "succeeded", stage: "done", progress_pct: 100, error_message: null }));
    await tick();
    expect(h.source.closed).toBe(true);
    expect(h.seen.at(-1)?.counts?.findings).toBe(13);
    expect(h.fetches()).toBe(2);
  });

  it("ignores events that are not the expected shape", async () => {
    const h = harness([ok(base), ok(base)]);
    await tick();
    const before = h.seen.length;
    h.source.emit("progress", "not json");
    h.source.emit("progress", JSON.stringify({ status: "exploded" }));
    h.source.emit("progress", JSON.stringify(["x"]));
    await tick();
    expect(h.seen.slice(0, before)).toHaveLength(before);
    expect(h.seen.every((s) => s.status === "queued")).toBe(true); // nothing invented from bad data
  });

  it.each(["timeout", "gone"])("falls back to polling on a %s event", async (type) => {
    const h = harness([ok(base)]);
    await tick();
    h.source.emit(type);
    expect(h.source.closed).toBe(true);
    expect(h.timers).toHaveLength(1);
    expect(h.timers[0]?.ms).toBe(POLL_MS);
  });

  it("falls back to polling when the stream errors, and stops polling when the scan finishes", async () => {
    const h = harness([ok(base), ok({ ...base, status: "running" }), ok(done)]);
    await tick();
    h.source.onerror?.(new Event("error"));
    expect(h.timers).toHaveLength(1);
    h.timers[0]!.fn();
    await tick();
    h.timers[0]!.fn();
    await tick();
    expect(h.seen.at(-1)?.status).toBe("succeeded");
    expect(h.timers[0]?.cleared).toBe(true);
  });

  it("polls when the browser has no EventSource", async () => {
    const h = harness([ok(base)], false);
    await tick();
    expect(h.timers).toHaveLength(1);
  });

  it("keeps trying when the first read fails, and reports the problem", async () => {
    const h = harness([{ ok: false, problem: { code: "network", message: "down", fields: {} } }, ok(done)]);
    await tick();
    expect(h.problems).toEqual(["network"]);
    expect(h.timers).toHaveLength(1);
    h.timers[0]!.fn();
    await tick();
    expect(h.seen.at(-1)?.status).toBe("succeeded");
  });

  it("stops for good on not_found", async () => {
    const h = harness([{ ok: false, problem: { code: "not_found", message: "gone", fields: {} } }]);
    await tick();
    expect(h.problems).toEqual(["not_found"]);
    expect(h.timers).toHaveLength(0);
    expect(h.opened()).toBeNull();
  });

  it("stop() closes the stream, clears the timer and silences later updates", async () => {
    const h = harness([ok(base)]);
    await tick();
    h.source.emit("timeout"); // now polling
    h.stop();
    expect(h.timers[0]?.cleared).toBe(true);
    const seenBefore = h.seen.length;
    h.timers[0]!.fn();
    await tick();
    expect(h.seen).toHaveLength(seenBefore);
  });
});
