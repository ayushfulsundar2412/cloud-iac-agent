import { useState, type FormEvent } from "react";
import { api } from "../lib/api";
import { EMPTY_ACCESS, LIMITS, toRequestBody, validateAccess, type AccessValues } from "../lib/accessForm";
import { PageHeading, PRIMARY, useTitle } from "./ui";

type Errors = Partial<Record<keyof AccessValues, string>>;
const FIELDS: { key: keyof AccessValues; label: string; type?: string; autoComplete?: string }[] = [
  { key: "name", label: "Name", autoComplete: "name" },
  { key: "email", label: "Work email", type: "email", autoComplete: "email" },
  { key: "company", label: "Company", autoComplete: "organization" },
  { key: "role", label: "Role", autoComplete: "organization-title" },
];
const INPUT = "mt-1 w-full rounded border border-line/60 bg-sheet px-3 py-2 text-sm text-paper";

export function RequestAccessPage() {
  useTitle("Request access");
  const [values, setValues] = useState<AccessValues>(EMPTY_ACCESS);
  const [errors, setErrors] = useState<Errors>({});
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [failure, setFailure] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const trap = String(new FormData(e.currentTarget as HTMLFormElement).get("website") ?? "");
    const found = validateAccess(values);
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length > 0) return;
    setState("sending");
    const result = await api.requestAccess(toRequestBody(values, trap));
    if (result.ok) {
      setState("done");
      return;
    }
    setState("idle");
    const fromServer: Errors = {};
    for (const [field, message] of Object.entries(result.problem.fields)) {
      if (field in EMPTY_ACCESS) fromServer[field as keyof AccessValues] = message;
    }
    setErrors(fromServer);
    setFailure(result.problem.message);
  }

  if (state === "done") {
    return (
      <>
        <PageHeading eyebrow="Request access">Request received</PageHeading>
        <p role="status" className="max-w-xl text-sm leading-relaxed text-paper">
          Thank you. Your request was saved. There is no automatic confirmation email yet, so nothing more will arrive until someone reviews it.
        </p>
      </>
    );
  }

  return (
    <>
      <PageHeading eyebrow="Request access" lead="Access is by request while the product is in development. Tell us who you are and what you run.">
        Request access
      </PageHeading>
      <form onSubmit={submit} noValidate className="max-w-xl space-y-4">
        {FIELDS.map((f) => (
          <div key={f.key}>
            <label htmlFor={`ra-${f.key}`} className="text-sm text-paper">
              {f.label}
            </label>
            <input
              id={`ra-${f.key}`}
              type={f.type ?? "text"}
              autoComplete={f.autoComplete}
              maxLength={LIMITS[f.key]}
              value={values[f.key]}
              onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
              aria-invalid={errors[f.key] ? true : undefined}
              aria-describedby={errors[f.key] ? `ra-${f.key}-error` : undefined}
              className={INPUT}
            />
            {errors[f.key] ? (
              <p id={`ra-${f.key}-error`} className="mt-1 text-sm text-amber">
                {errors[f.key]}
              </p>
            ) : null}
          </div>
        ))}
        <div>
          <label htmlFor="ra-message" className="text-sm text-paper">
            Message (optional)
          </label>
          <textarea
            id="ra-message"
            rows={5}
            maxLength={LIMITS.message}
            value={values.message}
            onChange={(e) => setValues({ ...values, message: e.target.value })}
            aria-invalid={errors.message ? true : undefined}
            aria-describedby="ra-message-note"
            className={INPUT}
          />
          <p id="ra-message-note" className="mt-1 text-xs text-line">
            Please do not paste AWS keys, passwords or tokens here. We will never ask for them.
          </p>
          {errors.message ? <p className="mt-1 text-sm text-amber">{errors.message}</p> : null}
        </div>
        {/* A trap for scripts. People never see it or reach it with the keyboard. */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
          <label htmlFor="ra-website">Leave this empty</label>
          <input id="ra-website" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
        </div>
        {failure ? (
          <p role="alert" className="text-sm text-amber">
            {failure}
          </p>
        ) : null}
        <button type="submit" disabled={state === "sending"} className={`${PRIMARY} disabled:opacity-60`}>
          {state === "sending" ? "Sending..." : "Send request"}
        </button>
      </form>
    </>
  );
}
