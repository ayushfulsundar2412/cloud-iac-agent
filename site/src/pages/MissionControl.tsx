import { useMemo } from "react";
import { missionData } from "../lib/mission";
import { useSnapshotState } from "../lib/useSnapshot";
import { BlueprintGrid } from "../ui/BlueprintGrid";
import { DataProblem } from "../ui/DataProblem";
import { DimensionDivider } from "../ui/DimensionDivider";
import { Sheet } from "../ui/Sheet";
import { Stat } from "../ui/Stat";
import { Pipeline } from "./Pipeline";
import { SeverityBars } from "./SeverityBars";

export function MissionControl() {
  const state = useSnapshotState();
  const snap = state.status === "ready" ? state.snapshot : null;
  const m = useMemo(() => (snap ? missionData(snap) : null), [snap]);

  if (state.status === "error") return <DataProblem errors={state.errors} />;
  if (!snap || !m) return <p className="p-10 text-sm text-line">Loading the sample snapshot...</p>;
  const date = snap.manifest.generated_at.slice(0, 10);

  return (
    <div className="mx-auto max-w-[1500px] space-y-8 px-4 py-8 sm:px-8">
      <BlueprintGrid />

      <Sheet sheetNo="S-01" title="Mission control" date={date}>
        <div className="grid grid-cols-12 gap-x-8 gap-y-10">
          <div className="col-span-12 lg:col-span-7">
            <p className="text-[11px] uppercase tracking-[0.2em] text-line">Inspection binder / sheet 01</p>
            <h1 className="mt-3 font-display text-[clamp(3.25rem,9vw,8.5rem)] leading-[0.88] font-semibold uppercase tracking-tight">
              <span className="font-mono font-bold text-amber tabular-nums">{m.resources}</span> resources.
              <br />
              No blueprint.
            </h1>
            <p className="mt-6 max-w-[52ch] text-sm leading-relaxed text-paper/90">
              A cloud setup built by hand has no drawings. This tool reads one, reports what is risky and what is wasted, and drafts the
              Terraform to adopt it. A person approves every change.
            </p>
            <p className="mt-4 max-w-[60ch] border border-paper/70 px-3 py-2 text-xs leading-relaxed">
              <strong className="mr-2 tracking-widest uppercase">Sample data.</strong>
              An invented estate in account <span className="font-bold">{m.accountId}</span>, region <span className="font-bold">{m.region}</span>.
              Nothing was read from a real cloud account. Dollar figures are estimates, not a bill.
            </p>
          </div>

          <div className="col-span-12 lg:col-span-5 lg:pt-8">
            <SeverityBars rows={m.severity} total={m.findings} />
          </div>

          <div className="col-span-12 grid grid-cols-1 gap-x-10 gap-y-8 sm:grid-cols-3">
            <Stat size="lg" label="Findings" value={String(m.findings)} note="Each comes from a fixed rule, not a model." />
            <Stat size="lg" tone="red" label="High risk" value={String(m.high)} note="Open to the internet or missing basic protection." />
            <Stat
              size="lg"
              tone="amber"
              label="Possible monthly saving"
              prefix={m.savings.upperBound ? "up to" : undefined}
              value={m.savings.usd}
              note={`Estimated from list prices as of ${m.savings.priceAsOf}, ${m.region} only. ${m.savings.estimated} of ${m.savings.costFindings} cost findings priced.`}
            />
          </div>
        </div>
      </Sheet>

      <Sheet sheetNo="S-02" title="Pipeline" date={date}>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-line">Fig. 2 / pipeline</p>
            <h2 className="font-display text-5xl leading-none font-semibold uppercase tracking-wide sm:text-6xl">What each stage produced</h2>
          </div>
          <p className="max-w-[34ch] text-xs leading-relaxed text-line">Run once on the sample estate. Every figure below is read from that run.</p>
        </div>
        <DimensionDivider label="load / check / price / generate / diff" />
        <Pipeline stages={m.stages} />
      </Sheet>
    </div>
  );
}
