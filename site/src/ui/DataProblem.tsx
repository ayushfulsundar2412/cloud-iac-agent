/** Shown when the snapshot is missing or the wrong shape. Plain text only. */
export function DataProblem({ errors }: { errors: string[] }) {
  return (
    <div role="alert" className="mx-auto my-16 max-w-2xl border-2 border-amber bg-prussian p-6">
      <h2 className="font-display text-3xl font-semibold uppercase tracking-wide text-amber">The sample data could not be read</h2>
      <p className="mt-3 text-sm text-paper">
        The page needs the snapshot files in <code className="text-line">site/public/data</code>. To create them, run these two commands
        from the project folder:
      </p>
      <pre className="mt-3 overflow-auto border border-line/40 p-3 text-xs text-paper">python -m scripts.run_demo{"\n"}python -m scripts.export_showcase</pre>
      <ul className="mt-4 list-disc space-y-1 pl-5 text-xs text-line">
        {errors.map((e, i) => (
          <li key={i}>{e}</li>
        ))}
      </ul>
    </div>
  );
}
