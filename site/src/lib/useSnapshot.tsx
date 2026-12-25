import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { browserFetch, loadSnapshot } from "./snapshot";
import type { Snapshot } from "./types";

export type SnapshotState =
  | { status: "loading" }
  | { status: "ready"; snapshot: Snapshot }
  | { status: "error"; errors: string[] };

const Ctx = createContext<SnapshotState>({ status: "loading" });

export function SnapshotProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SnapshotState>({ status: "loading" });
  useEffect(() => {
    let live = true;
    loadSnapshot(browserFetch(import.meta.env.BASE_URL)).then((r) => {
      if (!live) return;
      setState(r.ok ? { status: "ready", snapshot: r.data } : { status: "error", errors: r.errors });
    });
    return () => {
      live = false;
    };
  }, []);
  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}

export function useSnapshotState(): SnapshotState {
  return useContext(Ctx);
}
