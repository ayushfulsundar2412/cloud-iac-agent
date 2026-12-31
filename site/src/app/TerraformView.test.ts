// Renders the Terraform view to HTML in node, to prove text from a scan can never become markup.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FileText, TerraformBody } from "./TerraformView";

const HOSTILE = "<img src=x onerror=alert(1)>";
const ESCAPED = "&lt;img src=x onerror=alert(1)&gt;";

describe("generated Terraform is shown as text", () => {
  it.each(["current/shared/main.tf", "fixes.diff"])("escapes the text of %s", (path) => {
    const html = renderToStaticMarkup(createElement(FileText, { file: { path, text: `+${HOSTILE}` } }));
    expect(html).not.toContain("<img");
    expect(html).toContain(ESCAPED);
  });
  it("escapes layer names and gaps, and says nothing was applied", () => {
    const info = { layers: [HOSTILE], apply_order: "", gaps: [HOSTILE], files: [] };
    const html = renderToStaticMarkup(createElement(TerraformBody, { id: 7, info }));
    expect(html).not.toContain("<img");
    expect(html).toContain(ESCAPED);
    expect(html).toContain("Generated, not applied");
    expect(html).toContain("Gaps (1)");
  });
});
