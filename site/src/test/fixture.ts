import { readFileSync } from "node:fs";
import type { FetchText } from "../lib/snapshot";

const DATA = new URL("../../public/data/", import.meta.url);

/** Reads the real exported snapshot from disk, with optional per-file overrides. */
export function diskFetch(overrides: Record<string, string> = {}): FetchText {
  return async (path) => {
    if (path in overrides) return overrides[path]!;
    return readData(path);
  };
}

export function readData(path: string): string {
  return readFileSync(new URL(path, DATA), "utf-8");
}
