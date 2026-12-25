import { useEffect, useRef } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { PATHS } from "../lib/paths";
import { BRAND, SECONDARY } from "./ui";

export const PUBLIC_NAV = [
  { label: "How it works", path: PATHS.howItWorks },
  { label: "Checks", path: PATHS.checks },
  { label: "Security", path: PATHS.security },
  { label: "Sample", path: PATHS.sample },
  { label: "FAQ", path: PATHS.faq },
] as const;

/** Header, page and footer for the public website. The app under /app has its own shell. */
export function PublicLayout() {
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    main.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="min-h-screen bg-prussian font-sans text-paper">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-30 focus:bg-amber focus:p-2 focus:text-prussian">
        Skip to content
      </a>
      <header className="border-b border-line/40">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 gap-y-3 px-6 py-4">
          <Link to={PATHS.home} className="font-display text-xl font-semibold uppercase tracking-[0.2em] text-paper">
            {BRAND}
          </Link>
          <nav aria-label="Main" className="flex flex-1 flex-wrap gap-x-5 gap-y-1">
            {PUBLIC_NAV.map((i) => (
              <NavLink
                key={i.path}
                to={i.path}
                className={({ isActive }) =>
                  `py-1 font-mono text-xs uppercase tracking-widest ${isActive ? "border-b border-paper text-paper" : "text-line hover:text-paper"}`
                }
              >
                {i.label}
              </NavLink>
            ))}
          </nav>
          <Link to={PATHS.requestAccess} className={SECONDARY}>
            Request access
          </Link>
        </div>
      </header>
      <main ref={main} id="main" tabIndex={-1} className="mx-auto max-w-6xl px-6 py-12 outline-none">
        <Outlet />
      </main>
      <footer className="border-t border-line/40">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-6 font-mono text-[11px] uppercase tracking-widest text-line">
          <p>Development preview. Runs on invented sample data. The AWS scanner is not built yet.</p>
          <nav aria-label="Footer" className="flex gap-5">
            <Link to={PATHS.privacy} className="hover:text-paper">
              Privacy
            </Link>
            <Link to={PATHS.terms} className="hover:text-paper">
              Terms
            </Link>
            <Link to={PATHS.appConnect} className="hover:text-paper">
              Open the app (local preview)
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
