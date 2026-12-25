// Renders the public pages to HTML in node: they must draw, and carry the labels the honesty rules require.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { StaticRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { PATHS } from "../lib/paths";
import { Landing } from "./Landing";
import { ChecksPage } from "./ChecksPage";
import { Faq, HowItWorks, Privacy, PublicNotFound, Security, Terms } from "./InfoPages";
import { PUBLIC_NAV, PublicLayout } from "./PublicLayout";
import { RequestAccessPage } from "./RequestAccessPage";
import { SamplePage } from "./SamplePage";

const render = (component: () => unknown) =>
  renderToStaticMarkup(createElement(StaticRouter, { location: "/" }, createElement(component as never)));

describe("public site", () => {
  it("has a nav that points only at real public paths", () => {
    const known = new Set<string>(Object.values(PATHS));
    for (const item of PUBLIC_NAV) expect(known.has(item.path)).toBe(true);
    expect(PUBLIC_NAV.map((i) => i.label)).toEqual(["How it works", "Checks", "Security", "Sample", "FAQ"]);
  });
  it("lays out a header, a main area and a footer that say it is a preview", () => {
    const html = render(PublicLayout);
    expect(html).toContain('href="/request-access"');
    expect(html).toContain('id="main"');
    expect(html).toContain("The AWS scanner is not built yet");
    expect(html).toContain("Skip to content");
  });
  it("draws the landing page with its two actions and a sample card that stays labelled", () => {
    const html = render(Landing);
    expect(html).toContain("Your AWS was built by hand.");
    expect(html).toContain('href="/sample"');
    expect(html).toContain('href="/request-access"');
    expect(html).toContain("Sample report (invented data)");
  });
  it("labels the sample page as invented", () => {
    expect(render(SamplePage)).toContain("Sample data. Invented estate.");
  });
  it("draws the information pages", () => {
    expect(render(HowItWorks)).toContain("Not built yet: scanning a real AWS account");
    expect(render(Security)).toContain("planned, not built yet");
    expect(render(Faq)).toContain("Is the AWS scanner live?");
    expect(render(ChecksPage)).toContain("The rules");
    expect(render(PublicNotFound)).toContain("This page does not exist");
  });
  it("marks privacy and terms as drafts", () => {
    for (const page of [Privacy, Terms]) {
      expect(render(page)).toContain("Not legal advice");
    }
  });
  it("has a request form with no AWS key fields and a hidden trap field", () => {
    const html = render(RequestAccessPage);
    const controls = [...html.matchAll(/<(?:input|textarea)\b[^>]*>/g)].map((m) => m[0].toLowerCase());
    expect(controls).toHaveLength(6); // name, email, company, role, message, and the trap
    for (const c of controls) expect(c).not.toMatch(/key|secret|password|token|arn/);
    const labels = [...html.matchAll(/<label\b[^>]*>(.*?)<\/label>/g)].map((m) => m[1]!.toLowerCase());
    for (const l of labels) expect(l).not.toMatch(/key|secret|password|token|arn/);
    for (const label of ["Name", "Work email", "Company", "Role"]) expect(html).toContain(label);
    expect(html).toContain('name="website"');
    expect(html).toContain('tabindex="-1"');
    expect(html).toContain("Please do not paste AWS keys");
  });
});
