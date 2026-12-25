import { useEffect, useRef } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { APP_NAV, PREVIEW_NOTICE } from "../lib/appNav";
import { PATHS } from "../lib/paths";

/** Layout for everything under /app: sidebar on the left, the page on the right. */
export function AppShell() {
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    main.current?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <div className="min-h-screen bg-app-bg font-sans text-[13px] text-app-text sm:text-sm">
      <a href="#app-main" className="sr-only focus:not-sr-only focus:absolute focus:z-30 focus:bg-app-accent focus:p-2 focus:text-app-bg">
        Skip to content
      </a>
      <div className="flex min-h-screen flex-col md:flex-row">
        <aside className="shrink-0 border-b border-app-border bg-app-panel md:w-56 md:border-r md:border-b-0">
          <div className="px-4 py-4">
            <Link to={PATHS.appConnect} className="font-display text-lg font-semibold uppercase tracking-[0.2em] text-app-text">
              Cloud IAC
            </Link>
          </div>
          <nav aria-label="App" className="px-2 pb-3">
            <ul className="flex flex-wrap gap-1 md:flex-col">
              {APP_NAV.map((i) => (
                <li key={i.key}>
                  <NavLink
                    to={i.path}
                    className={({ isActive }) =>
                      `block rounded px-3 py-2 font-mono text-xs uppercase tracking-widest focus-visible:outline-app-accent ${
                        isActive ? "bg-app-raised text-app-text" : "text-app-muted hover:bg-app-raised hover:text-app-text"
                      }`
                    }
                  >
                    {i.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
        </aside>
        <div className="min-w-0 flex-1">
          <div role="note" className="border-b border-app-border bg-app-panel px-6 py-2 font-mono text-[11px] uppercase tracking-widest text-app-muted">
            {PREVIEW_NOTICE}
          </div>
          <main ref={main} id="app-main" tabIndex={-1} className="px-6 py-6 outline-none">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}
