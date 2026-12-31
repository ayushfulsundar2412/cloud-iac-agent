import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router";
import { api, type ApiProblem } from "../lib/api";
import { APP_NAV, type AppNavItem } from "../lib/appNav";
import { PATHS, scanPath } from "../lib/paths";
import { EmptyState } from "./EmptyState";

function item(key: AppNavItem["key"]): AppNavItem {
  const found = APP_NAV.find((i) => i.key === key);
  if (!found) throw new Error(`missing nav item ${key}`);
  return found;
}

function PageTitle({ children }: { children: string }) {
  return <h1 className="mb-5 text-xl font-bold text-app-text">{children}</h1>;
}

const ACTION_CLASS =
  "inline-flex items-center rounded border border-app-border px-3 py-1.5 text-xs font-bold text-app-accent hover:bg-app-raised";

function GoToConnect() {
  return (
    <Link to={PATHS.appConnect} className={ACTION_CLASS}>
      Go to Connect
    </Link>
  );
}

type Latest = { status: "loading" } | { status: "error"; problem: ApiProblem } | { status: "none" } | { status: "found"; id: number };

/** Looks for the newest scan that finished, so the sidebar's Terraform can open it. */
function useLatestFinishedScan(): Latest {
  const [state, setState] = useState<Latest>({ status: "loading" });
  useEffect(() => {
    let live = true;
    void api.listScans().then((r) => {
      if (!live) return;
      if (!r.ok) return setState({ status: "error", problem: r.problem });
      const done = r.data.items.find((s) => s.status === "succeeded");
      setState(done ? { status: "found", id: done.id } : { status: "none" });
    });
    return () => {
      live = false;
    };
  }, []);
  return state;
}

export function TerraformPage() {
  const page = item("terraform");
  const latest = useLatestFinishedScan();
  if (latest.status === "found") return <Navigate to={scanPath(latest.id)} replace />;
  return (
    <>
      <PageTitle>Terraform</PageTitle>
      {latest.status === "loading" ? (
        <p className="text-sm text-app-muted" aria-busy="true">
          Looking for your latest finished scan...
        </p>
      ) : latest.status === "error" ? (
        <EmptyState title="Could not load scans">{latest.problem.message}</EmptyState>
      ) : (
        <EmptyState title={page.title} action={<GoToConnect />}>{page.empty}</EmptyState>
      )}
    </>
  );
}

export function SettingsPage() {
  const page = item("settings");
  return (
    <>
      <PageTitle>Settings</PageTitle>
      <EmptyState title={page.title}>{page.empty}</EmptyState>
    </>
  );
}

export function AppNotFound() {
  return (
    <>
      <PageTitle>Not found</PageTitle>
      <EmptyState title="This page does not exist" action={<GoToConnect />}>
        Check the address, or use the sidebar.
      </EmptyState>
    </>
  );
}
