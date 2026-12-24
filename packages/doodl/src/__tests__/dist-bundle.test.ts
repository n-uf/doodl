/**
 * What a bundler leaves out of the published file. `core-bundle.test.ts` and the size budgets bundle
 * the source, where whole files drop out; `dist/index.mjs` is one file, so there each statement has
 * to be free of side effects to go. This builds that file as the package does (tsup, its own config),
 * into a folder of its own, so no earlier build is read, and bundles it as a host would.
 */

import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build as tsup } from "tsup";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

interface Esbuild {
  build(options: Record<string, unknown>): Promise<{ outputFiles: { text: string }[] }>;
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const esbuild = createRequire(createRequire(path.join(root, "package.json")).resolve("tsup/package.json"))(
  "esbuild"
) as Esbuild;

let dist: string;

beforeAll(async () => {
  // (in node_modules: ignored by git, and inside the package, whose config it is)
  dist = await mkdtemp(path.join(root, "node_modules/.dist-bundle-"));
  await tsup({
    config: path.join(root, "tsup.config.ts"),
    entry: [path.join(root, "index.ts")],
    tsconfig: path.join(root, "tsconfig.json"),
    outDir: dist,
    format: ["esm"],
    dts: false,
    sourcemap: false,
    silent: true,
  });
}, 60_000);

afterAll(() => rm(dist, { recursive: true, force: true }));

/** The names of the built file in one bundle, with names and spaces kept. */
async function bundle(names: string, options: Record<string, unknown> = {}): Promise<string> {
  const { outputFiles } = await esbuild.build({
    stdin: { contents: `export { ${names} } from "./index.mjs";`, resolveDir: dist, loader: "js" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    target: "es2022",
    logLevel: "silent",
    ...options,
  });
  return outputFiles[0]!.text;
}

/** The cursors' drawings, and the table of tools (its names are in no other place). */
const TOOLS = ["data:image/svg+xml", "TOOL_CONFIGS", "Unhighlight Text"];
const found = (text: string): string[] => TOOLS.filter((marker) => text.includes(marker));

describe("a bundle of the published file", () => {
  it("with createDoodl has the tools and their cursors (so the markers below are the right ones)", async () => {
    expect(found(await bundle("createDoodl"))).toEqual(TOOLS);
  });

  it("with renderShapes alone has neither, minified or not", async () => {
    expect(found(await bundle("renderShapes"))).toEqual([]);
    expect(found(await bundle("renderShapes", { minify: true }))).toEqual([]);
  });

  it("opens a saved drawing also where a host's build shortens the private names", async () => {
    // (as doodl-notes.js does: a private member that is called by a string would not be found)
    const text = await bundle("importJSONInto, createCoreDoodl", { mangleProps: /^_[a-z]/ });
    const quoted = [...text.matchAll(/\[["'](_[a-z]\w*)["']\]/g)].map((match) => match[1]);
    expect(quoted).toEqual([]);
  });
});
