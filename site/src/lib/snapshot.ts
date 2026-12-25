import type { Snapshot } from "./types";
import { validateEstate, validateManifest, validateReport, type Result } from "./validate";

export type FetchText = (path: string) => Promise<string>;

const LAYER_NAME = /^[a-z0-9][a-z0-9_-]{0,40}$/;
const TERRAFORM_FILE = /^terraform\/current\/([^/]+)\/main\.tf$/;

export interface ApplyStep {
  step: number;
  layer: string;
  resources: number;
  needs: string[]; // layer names; empty when nothing
}

/** Read the numbered lines of APPLY_ORDER.md, e.g. "3. `billing` (5 resources). Needs: shared." */
export function parseApplyOrder(markdown: string): ApplyStep[] {
  const steps: ApplyStep[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    const m = /^(\d+)\.\s+`([^`]+)`\s+\((\d+)\s+resources?\)\.\s+Needs:\s*(.*?)\.?\s*$/.exec(line);
    if (!m) continue;
    const needs = m[4]!.trim().toLowerCase() === "nothing" ? [] : m[4]!.split(",").map((s) => s.trim());
    steps.push({ step: Number(m[1]), layer: m[2]!, resources: Number(m[3]), needs });
  }
  return steps;
}

function fail<T>(what: string, errors: string[]): Result<T> {
  return { ok: false, errors: [`${what} is not in the expected shape.`, ...errors] };
}

async function getJson(fetchText: FetchText, path: string): Promise<unknown> {
  return JSON.parse(await fetchText(path));
}

/** Load and check every snapshot file. Any problem becomes an error list, never an exception. */
export async function loadSnapshot(fetchText: FetchText): Promise<Result<Snapshot>> {
  try {
    const manifest = validateManifest(await getJson(fetchText, "manifest.json"));
    if (!manifest.ok) return fail("manifest.json", manifest.errors);
    const report = validateReport(await getJson(fetchText, "report.json"));
    if (!report.ok) return fail("report.json", report.errors);
    const estate = validateEstate(await getJson(fetchText, "estate.json"));
    if (!estate.ok) return fail("estate.json", estate.errors);

    const applyCurrent = await fetchText("terraform/current/APPLY_ORDER.md");
    const applyProposed = await fetchText("terraform/proposed/APPLY_ORDER.md");
    const order = parseApplyOrder(applyCurrent).map((s) => s.layer);

    const named = manifest.data.files
      .map((f) => TERRAFORM_FILE.exec(f)?.[1])
      .filter((x): x is string => typeof x === "string");
    const bad = named.filter((n) => !LAYER_NAME.test(n));
    if (bad.length) return { ok: false, errors: ["The manifest lists an unexpected layer folder name."] };
    // apply order first, then any layer the order file did not mention
    const layers = [...order.filter((l) => named.includes(l)), ...named.filter((l) => !order.includes(l))];

    const terraform: Snapshot["terraform"] = { current: {}, proposed: {} };
    for (const layer of layers) {
      terraform.current[layer] = await fetchText(`terraform/current/${layer}/main.tf`);
      terraform.proposed[layer] = await fetchText(`terraform/proposed/${layer}/main.tf`);
    }

    return {
      ok: true,
      data: {
        manifest: manifest.data,
        report: report.data,
        estate: estate.data,
        diff: await fetchText("terraform/fixes.diff"),
        gapsText: await fetchText("terraform/GAPS.txt"),
        layers,
        terraform,
        applyOrder: { current: applyCurrent, proposed: applyProposed },
      },
    };
  } catch (e) {
    const why = e instanceof Error ? e.message : "unknown problem";
    return { ok: false, errors: [`Could not load the snapshot: ${why}`] };
  }
}

/** The browser fetcher: only reads the local data folder next to the page. */
export function browserFetch(base: string): FetchText {
  return async (path) => {
    const res = await fetch(`${base}data/${path}`, { cache: "no-cache" });
    if (!res.ok) throw new Error(`${path} returned ${res.status}`);
    return res.text();
  };
}
