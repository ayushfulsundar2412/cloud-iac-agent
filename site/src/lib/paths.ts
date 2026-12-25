// One place for every page address. Real paths, no "#".
// Pages are added here as they are built (see the product plan).

export const PATHS = {
  home: "/",
  howItWorks: "/how-it-works",
  checks: "/checks",
  security: "/security",
  sample: "/sample",
  faq: "/faq",
  requestAccess: "/request-access",
  privacy: "/privacy",
  terms: "/terms",
  app: "/app",
  appConnect: "/app/connect",
  appScans: "/app/scans",
  appFindings: "/app/findings",
  appTerraform: "/app/terraform",
  appPolicies: "/app/policies",
  appSettings: "/app/settings",
} as const;

export type PathName = keyof typeof PATHS;

export const SCAN_TABS = ["findings", "terraform", "checks"] as const;
export type ScanTab = (typeof SCAN_TABS)[number];

/** "/app/scans/7" or "/app/scans/7/findings". The id must be a positive whole number, anything else is refused. */
export function scanPath(id: number | string, tab?: ScanTab): string {
  const text = String(id);
  if (!/^[1-9][0-9]{0,9}$/.test(text)) throw new Error("scan id must be a positive whole number");
  if (tab !== undefined && !SCAN_TABS.includes(tab)) throw new Error("unknown scan tab");
  return tab ? `/app/scans/${text}/${tab}` : `/app/scans/${text}`;
}
