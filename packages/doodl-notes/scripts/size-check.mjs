// Size budgets and the namespace-import rule for @n-uf/doodl-notes.
//
//   pnpm --filter @n-uf/doodl-notes size
//
// Builds, from source, into node_modules/.cache/doodl-notes-size (nothing is read from or written to `dist`,
// and the core is bundled from its source, so no build has to run first), minified:
// - the package code without the core (`index.ts`, the core left external): at most 24.5 kB gzip (the 15 kB design figure is deferred to a later trimming stage);
//   (gzip sizes come from pako, not node:zlib, so they are the same on every machine);
// - `embed.js` with the core (`src/embed.ts`, an IIFE): at most 55 kB gzip;
// and checks that no file imports or re-exports `* from "@n-uf/doodl"` (a namespace import defeats tree-shaking).
// `src/__tests__/size.test.ts` runs the same checks. Exits 1 when a rule fails.
import { randomUUID } from "node:crypto";
import { readFile, readdir, rm } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { gzip } from "pako";
import { build } from "tsup";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "node_modules/.cache/doodl-notes-size");

/**
 * The gzip size of a text, in bytes. Computed with a deflate written in JavaScript (pako, a port of zlib, at level
 * 9), not with `node:zlib`: Node builds link different zlibs (Homebrew's macOS zlib, Chromium's zlib in the
 * official binaries) that differ by about 130 bytes on these bundles, so the same code measured differently on a
 * laptop and in CI. This gives every machine the same number, and one close to what a real zlib (and so a web
 * server) produces. (fflate, another pure-JS deflate, is about 3.7 % larger than any zlib: it would have tightened
 * the budgets by about 800 bytes.)
 */
export function gzipBytes(text) {
  return gzip(new TextEncoder().encode(text), { level: 9 }).length;
}

/** In bytes of gzip output. 1 kB = 1000 bytes. */
export const BUDGETS = {
  packageWithoutCore: 24_500,
  embedWithCore: 55_000,
};

async function bundle(outDir, name, entry, { format, external }) {
  await build({
    entry: { [name]: join(root, entry) },
    outDir,
    format: [format],
    platform: "browser",
    target: "es2022",
    minify: true,
    treeshake: true,
    sourcemap: false,
    clean: false,
    dts: false,
    silent: true,
    config: false,
    ...(external ? { external: ["@n-uf/doodl"] } : { noExternal: [/.*/] }),
    esbuildOptions(options) {
      // The core from its TypeScript source: no `pnpm build` of the core first.
      options.conditions = ["@n-uf/source", "module", "browser", "import"];
    },
    outExtension: () => ({ js: ".js" }),
  });
  const code = await readFile(join(outDir, `${name}.js`), "utf8");
  return { code, raw: Buffer.byteLength(code), gzip: gzipBytes(code) };
}

/** Sizes of the three bundles, and the code of the `/format` one (for the "no core, no DOM" check). */
export async function measure() {
  // Each call builds into a folder of its own and removes it: tests (and `pnpm size`) may run side by side.
  const dir = join(outDir, `run-${randomUUID()}`);
  try {
    const lib = await bundle(dir, "lib", "index.ts", { format: "esm", external: true });
    const format = await bundle(dir, "format", "src/format.ts", { format: "esm", external: true });
    const embed = await bundle(dir, "embed", "src/embed.ts", { format: "iife", external: false });
    return { lib, format, embed };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else if (/\.(ts|tsx|mjs|js)$/.test(entry.name)) yield path;
  }
}

const NAMESPACE_IMPORT = /\b(?:import|export)\s*\*(?:\s+as\s+[\w$]+)?\s*from\s*["']@n-uf\/doodl["']/;
const DYNAMIC_IMPORT = /\bimport\s*\(\s*["']@n-uf\/doodl["']\s*\)/;
const REQUIRE = /\brequire\s*\(\s*["']@n-uf\/doodl["']\s*\)/;

/** The places in `text` that take the core as a namespace: `import * as`, `export *`, `import()`, `require()`. */
export function coreNamespaceImports(text) {
  const found = [];
  for (const pattern of [NAMESPACE_IMPORT, DYNAMIC_IMPORT, REQUIRE]) {
    for (const match of text.matchAll(new RegExp(pattern.source, "g"))) {
      const line = text.slice(0, match.index).split("\n").length;
      found.push({ line, text: match[0].replace(/\s+/g, " ") });
    }
  }
  return found.sort((a, b) => a.line - b.line);
}

/** Every such place in the package's source, tests and scripts, as `path:line: text`. */
export async function findNamespaceImports() {
  const found = [];
  for await (const file of walk(root)) {
    // This file holds the patterns in its own text.
    if (file === fileURLToPath(import.meta.url)) continue;
    const text = await readFile(file, "utf8");
    for (const hit of coreNamespaceImports(text)) found.push(`${relative(root, file)}:${hit.line}: ${hit.text}`);
  }
  return found;
}

const kb = (bytes) => `${(bytes / 1000).toFixed(1)} kB`;

if (import.meta.url === `file://${process.argv[1]}`) {
  const sizes = await measure();
  const namespaces = await findNamespaceImports();
  const rows = [
    ["package without the core (index)", sizes.lib.gzip, BUDGETS.packageWithoutCore],
    ["embed.js with the core", sizes.embed.gzip, BUDGETS.embedWithCore],
  ];
  let failed = false;
  for (const [label, size, budget] of rows) {
    const ok = size <= budget;
    if (!ok) failed = true;
    console.log(`${ok ? "ok  " : "FAIL"} ${label}: ${kb(size)} gzip (budget ${kb(budget)})`);
  }
  console.log(`     /format entry: ${kb(sizes.format.gzip)} gzip`);
  if (namespaces.length > 0) {
    failed = true;
    console.log('FAIL namespace imports of "@n-uf/doodl":');
    for (const line of namespaces) console.log(`  ${line}`);
  } else {
    console.log('ok   no `import * from "@n-uf/doodl"`');
  }
  process.exit(failed ? 1 : 0);
}
