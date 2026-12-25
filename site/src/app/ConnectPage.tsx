import { useRef, useState } from "react";
import { useNavigate } from "react-router";
import { api, type ApiProblem, type EstatePreview } from "../lib/api";
import { CONNECT_SOURCES } from "../lib/appNav";
import { scanPath } from "../lib/paths";
import { precheckFile, previewSummary, problemLines } from "../lib/uploadFlow";

type Choice = "sample" | "upload" | null;
type Upload =
  | { step: "empty" }
  | { step: "checking"; name: string }
  | { step: "invalid"; name: string; problem: ApiProblem }
  | { step: "ready"; name: string; preview: EstatePreview };

const BUTTON =
  "rounded border border-app-border px-3 py-1.5 text-xs font-bold text-app-accent hover:bg-app-raised disabled:cursor-not-allowed disabled:text-app-muted disabled:opacity-70";

function ProblemText({ problem }: { problem: ApiProblem }) {
  // Text only. React escapes it; it is never inserted as HTML.
  return (
    <ul className="mt-3 space-y-1 text-xs" aria-label="Problems found">
      {problemLines(problem).map((line, i) => (
        <li key={i} className="text-app-text">
          {line.path ? <code className="font-mono text-app-muted">{line.path}</code> : null}
          {line.path ? ": " : ""}
          {line.message}
        </li>
      ))}
    </ul>
  );
}

export function ConnectPage() {
  const navigate = useNavigate();
  const [choice, setChoice] = useState<Choice>(null);
  const [upload, setUpload] = useState<Upload>({ step: "empty" });
  const [starting, setStarting] = useState(false);
  const [startProblem, setStartProblem] = useState<ApiProblem | null>(null);
  const latestCheck = useRef(0); // ignores the answer for a file that was replaced meanwhile

  async function run(request: Parameters<typeof api.createScan>[0]) {
    setStarting(true);
    setStartProblem(null);
    const result = await api.createScan(request);
    setStarting(false);
    if (result.ok) navigate(scanPath(result.data.id));
    else setStartProblem(result.problem);
  }

  async function onFile(file: File | undefined) {
    setStartProblem(null);
    if (!file) return setUpload({ step: "empty" });
    const early = precheckFile(file);
    if (early) {
      return setUpload({ step: "invalid", name: file.name, problem: { code: "precheck", message: early, fields: {} } });
    }
    const ticket = ++latestCheck.current;
    setUpload({ step: "checking", name: file.name });
    const result = await api.validateEstate(await file.text());
    if (ticket !== latestCheck.current) return;
    setUpload(
      result.ok
        ? { step: "ready", name: file.name, preview: result.data }
        : { step: "invalid", name: file.name, problem: result.problem },
    );
  }

  return (
    <>
      <h1 className="mb-5 text-xl font-bold text-app-text">Connect</h1>
      <p className="mb-5 max-w-prose text-sm text-app-muted">Choose where a scan reads from.</p>
      <ul className="grid gap-3 sm:grid-cols-3">
        {CONNECT_SOURCES.map((s) => (
          <li key={s.key} className={`rounded border bg-app-panel p-4 ${choice === s.key ? "border-app-accent" : "border-app-border"}`}>
            <h2 className="text-sm font-bold text-app-text">{s.name}</h2>
            <p className="mt-1 text-xs text-app-muted">{s.note}</p>
            <button
              type="button"
              className={`mt-4 ${BUTTON}`}
              disabled={!s.available}
              aria-pressed={s.available ? choice === s.key : undefined}
              onClick={() => s.key !== "aws" && setChoice(s.key)}
            >
              {s.available ? (choice === s.key ? "Chosen" : "Choose") : "Coming soon"}
            </button>
          </li>
        ))}
      </ul>

      {choice === "sample" ? (
        <section className="mt-5 rounded border border-app-border bg-app-panel p-5" aria-label="Sample estate">
          <p className="inline-block rounded border border-app-border px-2 py-0.5 font-mono text-[11px] uppercase tracking-widest text-app-text">
            Sample data. Invented estate.
          </p>
          <p className="mt-3 max-w-prose text-sm text-app-muted">
            This scans a made-up AWS setup that ships with the project. It is not your account and nothing in it is real.
          </p>
          <div className="mt-4">
            <button type="button" className={BUTTON} disabled={starting} onClick={() => void run({ source: "sample" })}>
              {starting ? "Starting..." : "Run scan"}
            </button>
          </div>
        </section>
      ) : null}

      {choice === "upload" ? (
        <section className="mt-5 rounded border border-app-border bg-app-panel p-5" aria-label="Upload an estate file">
          <label htmlFor="estate-file" className="block text-sm font-bold text-app-text">
            Estate file (.json, up to 1 MB)
          </label>
          <input
            id="estate-file"
            type="file"
            accept=".json,application/json"
            className="mt-2 block text-xs text-app-muted file:mr-3 file:rounded file:border file:border-app-border file:bg-app-raised file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-app-text"
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
          <div role="status" aria-live="polite" className="mt-3 text-sm">
            {upload.step === "empty" ? <p className="text-app-muted">No file chosen.</p> : null}
            {upload.step === "checking" ? <p className="text-app-muted">Checking file...</p> : null}
            {upload.step === "invalid" ? (
              <div>
                <p className="font-bold text-app-text">This file cannot be scanned. Nothing was kept.</p>
                <ProblemText problem={upload.problem} />
              </div>
            ) : null}
            {upload.step === "ready" ? (
              <p className="font-bold text-app-text">{previewSummary(upload.preview)}</p>
            ) : null}
          </div>
          <p className="mt-2 max-w-prose text-xs text-app-muted">
            The first problem found is shown. Fix it and choose the file again to check the rest.
          </p>
          <div className="mt-4">
            <button
              type="button"
              className={BUTTON}
              disabled={upload.step !== "ready" || starting}
              onClick={() => upload.step === "ready" && void run({ source: "upload", upload_id: upload.preview.upload_id })}
            >
              {starting ? "Starting..." : "Run scan"}
            </button>
          </div>
        </section>
      ) : null}

      {startProblem ? (
        <p role="alert" className="mt-4 max-w-prose rounded border border-app-border bg-app-panel p-3 text-sm text-app-text">
          {startProblem.message}
        </p>
      ) : null}
    </>
  );
}
