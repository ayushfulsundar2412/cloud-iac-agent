import { describe, expect, it } from "vitest";
import { diskFetch } from "../test/fixture";
import { formatUsd, missionData } from "./mission";
import { loadSnapshot } from "./snapshot";

async function data() {
  const r = await loadSnapshot(diskFetch());
  if (!r.ok) throw new Error(r.errors.join("; "));
  return { snap: r.data, m: missionData(r.data) };
}

describe("mission control data", () => {
  it("hero numbers match the report", async () => {
    const { snap, m } = await data();
    expect(m.resources).toBe(15);
    expect(m.findings).toBe(13);
    expect(m.high).toBe(4);
    expect(m.savings.usd).toBe("$43.65");
    expect(m.savings.upperBound).toBe(true);
    expect(m.savings.usd).toBe(formatUsd(snap.report.summary.savings.total_usd));
    expect(m.region).toBe("us-east-1");
  });

  it("severity bars scale to the largest count", async () => {
    const { m } = await data();
    expect(m.severity.map((r) => r.count)).toEqual([4, 5, 4]);
    expect(Math.max(...m.severity.map((r) => r.share))).toBe(1);
    expect(m.severity[0]!.share).toBeCloseTo(0.8);
  });

  it("has the five stages in order, each with real output", async () => {
    const { m } = await data();
    expect(m.stages.map((s) => s.id)).toEqual(["load", "check", "price", "generate", "diff"]);
    const by = Object.fromEntries(m.stages.map((s) => [s.id, s]));
    expect(by.load!.headline).toBe("15");
    expect(by.load!.details[0]).toBe("4 dependency lines");
    expect(by.check!.details[0]).toBe("8 risk, 5 cost");
    expect(by.price!.prefix).toBe("up to");
    expect(by.price!.details[0]).toBe("5 of 5 cost findings priced");
    expect(by.price!.details[1]).toContain("2026-11-23");
    expect(by.generate!.headline).toBe("3");
    expect(by.generate!.details[1]).toBe("7 gaps listed, nothing invented");
    expect(by.diff!.details[1]).toBe("3 proposed, 1 blocked, 4 needs a person, 5 not yet supported");
    expect(by.diff!.headline).toMatch(/^\+\d+ \/ -\d+$/);
  });

  it("diff line counts equal the real diff", async () => {
    const { snap, m } = await data();
    const add = snap.diff.split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).length;
    const del = snap.diff.split("\n").filter((l) => l.startsWith("-") && !l.startsWith("---")).length;
    expect(m.stages[4]!.headline).toBe(`+${add} / -${del}`);
  });
});
