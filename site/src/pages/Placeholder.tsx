import { Link } from "react-router";
import { PATHS } from "../lib/paths";
import { BlueprintGrid } from "../ui/BlueprintGrid";
import { linkButtonClass } from "../ui/Button";

export function Placeholder({ name }: { name: string }) {
  return (
    <div className="mx-auto grid max-w-[1400px] grid-cols-12 gap-6 px-4 py-20 sm:px-8">
      <BlueprintGrid />
      <div className="col-span-12 lg:col-span-7">
        <p className="text-[11px] uppercase tracking-[0.2em] text-line">Not drawn yet</p>
        <h1 className="font-display text-6xl font-semibold uppercase leading-none tracking-wide sm:text-8xl">{name}</h1>
        <p className="mt-4 max-w-prose text-sm text-line">This page is not built yet. Mission control is the first finished sheet.</p>
        <div className="mt-6">
          <Link to={PATHS.sample} className={linkButtonClass("primary")}>Back to mission control</Link>
        </div>
      </div>
    </div>
  );
}
