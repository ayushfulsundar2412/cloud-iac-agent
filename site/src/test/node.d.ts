// Just enough typing for the tests to read files, so @types/node is not needed.
declare module "node:fs" {
  export function readFileSync(path: URL | string, encoding: "utf-8"): string;
}
