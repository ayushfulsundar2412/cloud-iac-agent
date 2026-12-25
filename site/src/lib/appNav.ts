// The sidebar of the web app, and the honest text each page shows while there is no data.
// Pure data, so tests can check it without a browser.
import { PATHS } from "./paths";

export type AppNavItem = {
  key: "connect" | "scans" | "findings" | "terraform" | "policies" | "settings";
  label: string;
  path: string;
  title: string;
  /** One honest sentence. No numbers, no dollars, nothing that looks like a result. */
  empty: string;
};

export const APP_NAV: readonly AppNavItem[] = [
  {
    key: "connect",
    label: "Connect",
    path: PATHS.appConnect,
    title: "Connect a source",
    empty: "Choose where a scan reads from.",
  },
  {
    key: "scans",
    label: "Scans",
    path: PATHS.appScans,
    title: "No scans yet",
    empty: "A scan appears here once you run one from Connect.",
  },
  {
    key: "findings",
    label: "Findings",
    path: PATHS.appFindings,
    title: "No finished scan yet",
    empty: "Findings for your latest finished scan open here. Run a scan from Connect first.",
  },
  {
    key: "terraform",
    label: "Terraform",
    path: PATHS.appTerraform,
    title: "No finished scan yet",
    empty: "Terraform for your latest finished scan opens here. It is view and download only; we never apply it.",
  },
  {
    key: "policies",
    label: "Policies",
    path: PATHS.appPolicies,
    title: "Policies are not available yet",
    empty: "The rule catalogue will be listed here, read-only at first.",
  },
  {
    key: "settings",
    label: "Settings",
    path: PATHS.appSettings,
    title: "Settings are not available yet",
    empty: "Organisation, members and data deletion arrive with sign-in. There is no sign-in yet.",
  },
];

/** The three sources on the Connect page. Only Connect AWS is not available. */
export const CONNECT_SOURCES = [
  { key: "sample", name: "Try the sample estate", note: "Invented data, not yours.", available: true },
  { key: "upload", name: "Upload an estate file", note: "A JSON file, checked as soon as you choose it.", available: true },
  { key: "aws", name: "Connect AWS", note: "Coming soon. Read-only role, no access keys, ever.", available: false },
] as const;

export const PREVIEW_NOTICE = "Local preview. No sign-in yet. Talks to a server on this computer.";
