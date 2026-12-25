import type { ReactNode } from "react";

/** An honest empty state: says what is missing and why. Never shows made-up numbers. */
export function EmptyState({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="rounded border border-dashed border-app-border bg-app-panel px-6 py-10">
      <h2 className="text-base font-bold text-app-text">{title}</h2>
      <p className="mt-2 max-w-prose text-sm text-app-muted">{children}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </section>
  );
}
