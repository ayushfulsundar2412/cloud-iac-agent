// One place for every page address. Real paths, no "#".
// Pages are added here as they are built (see the product plan).

export const PATHS = {
  home: "/",
  howItWorks: "/how-it-works",
  security: "/security",
  faq: "/faq",
  requestAccess: "/request-access",
  privacy: "/privacy",
  terms: "/terms",
  app: "/app",
  appConnect: "/app/connect",
  appScans: "/app/scans",
  appTerraform: "/app/terraform",
  appSettings: "/app/settings",
} as const;

export type PathName = keyof typeof PATHS;

/** "/app/scans/7". The id must be a positive whole number, anything else is refused. */
export function scanPath(id: number | string): string {
  const text = String(id);
  if (!/^[1-9][0-9]{0,9}$/.test(text)) throw new Error("scan id must be a positive whole number");
  return `/app/scans/${text}`;
}
