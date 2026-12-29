import { describe, expect, it } from "vitest";
import { EMPTY_ACCESS, LIMITS, toRequestBody, validateAccess } from "./accessForm";
import { createApi } from "./api";
import { DRAFT_NOTICE, FAQ, HERO, HOW_STEPS, PRIVACY, PROOF_POINTS, SECURITY, TERMS } from "./publicContent";
import { parseRules } from "./report";

const allText = [
  ...Object.values(HERO),
  ...PROOF_POINTS.flatMap((p) => [p.title, p.body]),
  ...HOW_STEPS.flatMap((s) => [s.title, s.body]),
  ...FAQ.flatMap((f) => [f.q, f.a]),
  ...SECURITY.never,
  ...SECURITY.planned,
  ...SECURITY.storedToday,
  ...PRIVACY.flatMap((r) => [r.h, r.p]),
  ...TERMS.flatMap((r) => [r.h, r.p]),
];

describe("public copy honesty", () => {
  it("has no dollar figures or percentages of its own (numbers come from the sample report)", () => {
    for (const t of allText) {
      expect(t).not.toMatch(/\$\s?\d|\d\s?%/);
    }
  });
  it("invents no customers, quotes or social proof", () => {
    for (const t of allText) {
      expect(t.toLowerCase()).not.toMatch(/trusted by|our customers|testimonial|case study|loved by|used by \d|soc ?2|iso ?27001|guarantee/);
    }
  });
  it("says plainly that the AWS scanner is not built", () => {
    expect(FAQ[0]?.q).toBe("Is the AWS scanner live?");
    expect(FAQ[0]?.a).toMatch(/^No\./);
    expect(FAQ[0]?.a).toContain("not built yet");
    expect(SECURITY.planned.length).toBeGreaterThan(0);
  });
  it("never asks for keys and says so", () => {
    expect(SECURITY.never.join(" ")).toMatch(/access keys/i);
    expect(FAQ.find((f) => /access keys/i.test(f.q))?.a).toMatch(/^No, and there is no field/);
  });
  it("labels every dollar claim as an estimate", () => {
    const dollars = FAQ.find((f) => /dollar/i.test(f.q))?.a ?? "";
    expect(dollars).toMatch(/estimates/);
    expect(dollars).toMatch(/us-east-1/);
    expect(dollars).toMatch(/up to/);
  });
  it("marks the legal pages as drafts for a lawyer", () => {
    expect(DRAFT_NOTICE).toMatch(/not legal advice/i);
    expect(DRAFT_NOTICE).toMatch(/lawyer/i);
  });
  it("states nothing about cookies or retention that is not true today", () => {
    expect(PRIVACY.map((r) => r.p).join(" ")).toMatch(/still to be decided/);
  });
});

describe("request access form checks", () => {
  const ok = { name: "Ada", email: "ada@example.com", company: "Analytical", role: "Lead", message: "" };
  it("accepts a complete form and an empty message", () => {
    expect(validateAccess(ok)).toEqual({});
  });
  it("asks for each required field", () => {
    const errors = validateAccess(EMPTY_ACCESS);
    expect(Object.keys(errors).sort()).toEqual(["company", "email", "name", "role"]);
  });
  it("treats spaces only as empty", () => {
    expect(validateAccess({ ...ok, name: "   " }).name).toContain("required");
  });
  it("refuses bad emails", () => {
    for (const bad of ["x", "a@b", "a b@c.com", "a@@c.com", "@c.com"]) {
      expect(validateAccess({ ...ok, email: bad }).email).toBeTruthy();
    }
  });
  it("enforces the same length limits as the server", () => {
    expect(validateAccess({ ...ok, name: "x".repeat(LIMITS.name + 1) }).name).toBeTruthy();
    expect(validateAccess({ ...ok, message: "x".repeat(LIMITS.message + 1) }).message).toBeTruthy();
    expect(validateAccess({ ...ok, message: "x".repeat(LIMITS.message) })).toEqual({});
  });
  it("refuses control characters but allows new lines", () => {
    expect(validateAccess({ ...ok, name: "a\u0000b" }).name).toBeTruthy();
    expect(validateAccess({ ...ok, message: "line one\nline two" })).toEqual({});
  });
  it("passes on what a script typed into the trap field", () => {
    expect(toRequestBody(ok, "http://spam.example").website).toBe("http://spam.example");
  });
  it("sends trimmed text and an empty trap field, and no cloud fields", () => {
    const body = toRequestBody({ ...ok, name: "  Ada  " });
    expect(body.name).toBe("Ada");
    expect(body.website).toBe("");
    expect(Object.keys(body).sort()).toEqual(["company", "email", "message", "name", "role", "website"]);
  });
});

describe("api client for public routes", () => {
  const reply = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status });
  const rule = { rule_id: "r", severity: "high", category: "risk", applies_to: ["rds_instance"], title: "T", why: "W", fix: "F" };
  it("checks the rule list", () => {
    expect(parseRules({ items: [rule] })).toHaveLength(1);
    expect(parseRules({ items: [{ ...rule, severity: "urgent" }] })).toBeNull();
    expect(parseRules({ items: [{ ...rule, applies_to: "rds" }] })).toBeNull();
    expect(parseRules({})).toBeNull();
  });
  it("sends the request as JSON and understands the reply", async () => {
    let init: RequestInit | undefined;
    const api = createApi(async (_url, i) => {
      init = i;
      return new Response(JSON.stringify({ received: true }), { status: 201 });
    });
    const r = await api.requestAccess(toRequestBody({ name: "A", email: "a@b.co", company: "C", role: "R", message: "" }));
    expect(r.ok).toBe(true);
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body)).website).toBe("");
  });
  it("passes a rate-limit error through and rejects odd replies", async () => {
    const limited = { error: { code: "rate_limited", message: "Too many requests.", fields: {} } };
    const r = await createApi(reply(limited, 429)).requestAccess(toRequestBody({ ...EMPTY_ACCESS }));
    expect(!r.ok && r.problem.code).toBe("rate_limited");
    const odd = await createApi(reply({ received: "yes" }, 201)).requestAccess(toRequestBody({ ...EMPTY_ACCESS }));
    expect(!odd.ok && odd.problem.code).toBe("bad_response");
  });
});
