import { MotionConfig } from "motion/react";
import { useEffect, useRef } from "react";
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from "react-router";
import { PATHS } from "./lib/paths";
import { SnapshotProvider, useSnapshotState } from "./lib/useSnapshot";
import { DesignSystem } from "./pages/DesignSystem";
import { MissionControl } from "./pages/MissionControl";
import { Placeholder } from "./pages/Placeholder";
import { DataProblem } from "./ui/DataProblem";

function Header() {
  const state = useSnapshotState();
  const snap = state.status === "ready" ? state.snapshot : null;
  return (
    <header className="sticky top-0 z-20 border-b border-line/40 bg-prussian/95">
      <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-3 px-4 py-2 sm:px-8">
        <Link to={PATHS.home} className="font-display text-xl font-semibold uppercase tracking-[0.2em] text-paper">
          Cloud IAC
        </Link>
        <nav aria-label="Pages" className="flex gap-4 text-[11px] uppercase tracking-widest">
          <NavLink to={PATHS.sample} className={({ isActive }) => (isActive ? "text-paper" : "text-line hover:text-paper")}>
            Sample report
          </NavLink>
          <NavLink to={PATHS.design} className={({ isActive }) => (isActive ? "text-paper" : "text-line hover:text-paper")}>
            Parts list
          </NavLink>
        </nav>
        <div className="flex items-center gap-4 text-[11px] uppercase tracking-widest">
          <span className="border border-paper bg-paper px-2 py-0.5 font-bold text-prussian">Sample data</span>
          <span className="hidden text-line sm:inline">
            {snap ? `snapshot ${snap.manifest.generated_at.slice(0, 10)} / commit ${snap.manifest.git_commit.slice(0, 7)}` : "no snapshot"}
          </span>
        </div>
      </div>
    </header>
  );
}

function Pages() {
  const { pathname } = useLocation();
  const state = useSnapshotState();
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    main.current?.focus({ preventScroll: true });
  }, [pathname]);
  // Temporary: the landing page is not built yet, so "/" shows the sample report like before.
  return (
    <main ref={main} id="main" tabIndex={-1} className="outline-none">
      <Routes>
        <Route path={PATHS.home} element={<MissionControl />} />
        <Route path={PATHS.sample} element={<MissionControl />} />
        <Route path={PATHS.design} element={<DesignSystem />} />
        <Route
          path="*"
          element={state.status === "error" ? <DataProblem errors={state.errors} /> : <Placeholder name="Not found" />}
        />
      </Routes>
    </main>
  );
}

export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <SnapshotProvider>
        <BrowserRouter>
          <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-30 focus:bg-paper focus:p-2 focus:text-prussian">
            Skip to content
          </a>
          <Header />
          <Pages />
        </BrowserRouter>
      </SnapshotProvider>
    </MotionConfig>
  );
}
