import { useState } from "react";
import { Link } from "react-router";
import { parseDiff } from "../lib/diff";
import { PATHS } from "../lib/paths";
import { useSnapshotState } from "../lib/useSnapshot";
import { BlueprintGrid } from "../ui/BlueprintGrid";
import { Button, linkButtonClass } from "../ui/Button";
import { CodePane } from "../ui/CodePane";
import { DiffView } from "../ui/DiffView";
import { DimensionDivider } from "../ui/DimensionDivider";
import { Sheet } from "../ui/Sheet";
import { Stamp } from "../ui/Stamp";
import { Stat } from "../ui/Stat";
import { Tabs } from "../ui/Tabs";

const SAMPLE_CODE = `# Example only: not from the snapshot
resource "aws_s3_bucket" "example" {
  bucket = "example-bucket"
}`;
const SAMPLE_DIFF = `--- current/x/main.tf
+++ proposed/x/main.tf
@@ -1,3 +1,4 @@
 resource "example" "a" {
-  open = true
+  open = false
 }`;

/** A preview of every design-system part. Parts that show numbers use the snapshot when it loaded. */
export function DesignSystem() {
  const state = useSnapshotState();
  const [tab, setTab] = useState("one");
  const snap = state.status === "ready" ? state.snapshot : null;
  const date = snap?.manifest.generated_at.slice(0, 10) ?? "no data";
  const diff = snap ? parseDiff(snap.diff).slice(0, 30) : parseDiff(SAMPLE_DIFF);
  const code = snap ? (snap.terraform.proposed[snap.layers[0] ?? ""] ?? SAMPLE_CODE) : SAMPLE_CODE;

  return (
    <div className="mx-auto grid max-w-[1400px] grid-cols-12 gap-6 px-4 py-10 sm:px-8">
      <BlueprintGrid />
      <header className="col-span-12 lg:col-span-8">
        <p className="text-[11px] uppercase tracking-[0.2em] text-line">Sheet S-00 / design system</p>
        <h1 className="font-display text-6xl font-semibold uppercase leading-none tracking-wide sm:text-8xl">Parts list</h1>
        <p className="mt-4 max-w-prose text-sm text-line">
          Every part the pages are drawn with. Colour has meaning: blue for structure, amber for warnings, red only for high risk, green only for passed checks.
        </p>
      </header>

      <Sheet sheetNo="S-00" title="Parts list" date={date} className="col-span-12">
        <h2 className="font-display text-2xl uppercase tracking-wider text-line">Stamp</h2>
        <div className="mt-4 flex flex-wrap items-center gap-6">
          <Stamp kind="high" />
          <Stamp kind="medium" delay={0.1} />
          <Stamp kind="low" delay={0.2} />
          <Stamp kind="pass" delay={0.3} />
        </div>

        <DimensionDivider label="Stat" />
        <div className="grid grid-cols-12 gap-6">
          <div className="col-span-12 md:col-span-7">
            <Stat label="Resources checked" value={snap ? String(snap.report.summary.resources_checked) : "--"} note={snap ? "Invented sample estate" : "Snapshot not loaded"} />
          </div>
          <div className="col-span-12 md:col-span-5">
            <Stat size="lg" tone="red" label="High risk findings" value={snap ? String(snap.report.summary.by_severity.high) : "--"} />
          </div>
        </div>

        <DimensionDivider label="Button and tabs" />
        <div className="flex flex-wrap gap-3">
          <Button>Primary</Button>
          <Button variant="ghost">Ghost</Button>
          <Link to={PATHS.design} className={linkButtonClass()}>Link button</Link>
        </div>
        <div className="mt-6">
          <Tabs label="Example tabs" idPrefix="demo" value={tab} onChange={setTab} items={[{ id: "one", label: "Shared" }, { id: "two", label: "Billing" }, { id: "three", label: "Website" }]} />
          <div id={`demo-panel-${tab}`} role="tabpanel" aria-labelledby={`demo-tab-${tab}`} className="border border-t-0 border-line/40 p-4 text-sm text-line">
            Panel for tab "{tab}". Use the arrow keys to move between tabs.
          </div>
        </div>

        <DimensionDivider label="CodePane and DiffView" />
        <div className="grid grid-cols-12 gap-6">
          <CodePane className="col-span-12 lg:col-span-6" title={snap ? `proposed/${snap.layers[0]}/main.tf` : "example.tf"} code={code} />
          <DiffView className="col-span-12 lg:col-span-6" diff={diff} title={snap ? "fixes.diff (first 30 lines)" : "example.diff"} />
        </div>
      </Sheet>
    </div>
  );
}
