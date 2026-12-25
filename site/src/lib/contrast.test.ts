import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Reads the real colours from index.css, so the test cannot drift from the design.
const css = readFileSync(new URL("../index.css", import.meta.url), "utf-8");
const color = (name: string): string => {
  const m = new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
  if (!m) throw new Error(`colour ${name} not found`);
  return m[1]!;
};

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe("palette contrast (WCAG AA for text is 4.5)", () => {
  for (const bg of ["prussian", "sheet"]) {
    for (const fg of ["paper", "line", "amber", "stamp", "pass"]) {
      it(`${fg} on ${bg}`, () => {
        expect(ratio(color(fg), color(bg))).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
});

describe("app palette contrast (text 4.5, borders and focus 3)", () => {
  for (const bg of ["app-bg", "app-panel", "app-raised"]) {
    for (const fg of ["app-text", "app-muted", "app-accent"]) {
      it(`${fg} on ${bg}`, () => {
        expect(ratio(color(fg), color(bg))).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
  it("accent focus ring is visible on the page background", () => {
    expect(ratio(color("app-accent"), color("app-bg"))).toBeGreaterThanOrEqual(3);
  });
});
