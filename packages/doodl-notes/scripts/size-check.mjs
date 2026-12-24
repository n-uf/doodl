// Size budgets and the namespace-import rule for @n-uf/doodl-notes.
//
//   pnpm --filter @n-uf/doodl-notes size
//
// Builds, from source, into node_modules/.cache/doodl-notes-size (nothing is read from or written to `dist`,
// and the core is bundled from its source, so no build has to run first), minified:
// - the package code without the core (`index.ts`, the core left external): at most 100 kB gzip (it was 25.2 kB; the owner's decision of 2026-12-05: the tight budgets are for the core, which production apps carry, and doodl-notes is a development tool; it measured about 28.5 kB after the note UX basics);
//   (gzip sizes come from pako, not node:zlib, so they are the same on every machine);
// - `doodl-notes.js` with the core (`src/doodl-notes.ts`, an IIFE): at most 100 kB gzip (it was 55 kB; same decision);
// - the React entry (`src/react.ts`) as a production build leaves it, with `process.env.NODE_ENV` set to
//   "production" and react external: at most 300 bytes gzip (184 measured), and none of the overlay in it (the dynamic import is
//   dead code there, so the wrapper is all that is left);
// and checks that no file imports or re-exports `* from "@n-uf/doodl"` (a namespace import defeats tree-shaking),
// and that the core is reached only by its package name (no deep path, no relative path out of the package; the built
// package code imports nothing else, and the `/format` entry nothing at all).
// `src/__tests__/size.test.ts` runs the same checks. Exits 1 when a rule fails.
import { randomUUID } from "node:crypto";
import { readFile, readdir, rm } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { gzip } from "pako";
import { build } from "tsup";
import { signScripts } from "../../../scripts/sign-scripts.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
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
  packageWithoutCore: 100_000,
  embedWithCore: 100_000,
  reactWrapperInProduction: 300,
};

async function bundle(outDir, name, entry, { format, external, production }) {
  await build({
    entry: { [name]: join(root, entry) },
    outDir,
    format: [format],
    platform: "browser",
    target: "es2022",
    minify: true,
    // (Not for doodl-notes.js, as in `tsup.config.ts`.)
    treeshake: external,
    sourcemap: false,
    clean: false,
    dts: false,
    silent: true,
    config: false,
    // (doodl-notes.js with its first line, as it ships.)
    ...(external ? { external: production ? ["@n-uf/doodl", "react"] : ["@n-uf/doodl"] } : { noExternal: [/.*/], esbuildPlugins: [signScripts(manifest)] }),
    esbuildOptions(options) {
      // The core from its TypeScript source: no `pnpm build` of the core first.
      options.conditions = ["@n-uf/source", "module", "browser", "import"];
      // A production build of an app: a bundler replaces this, and what sits behind it is dead code.
      if (production) options.define = { "process.env.NODE_ENV": '"production"' };
      // (doodl-notes.js only, as in `tsup.config.ts`.)
      if (!external) options.mangleProps = /^_[a-z]/;
    },
    outExtension: () => ({ js: ".js" }),
  });
  const code = await readFile(join(outDir, `${name}.js`), "utf8");
  return { code, raw: Buffer.byteLength(code), gzip: gzipBytes(code) };
}

/** Sizes of the bundles, and the code of the `/format` one (for the "no core, no DOM" check) and the `./react` one (for the "no overlay" check). */
export async function measure() {
  // Each call builds into a folder of its own and removes it: tests (and `pnpm size`) may run side by side.
  const dir = join(outDir, `run-${randomUUID()}`);
  try {
    const lib = await bundle(dir, "lib", "index.ts", { format: "esm", external: true });
    const format = await bundle(dir, "format", "src/format.ts", { format: "esm", external: true });
    const embed = await bundle(dir, "embed", "src/doodl-notes.ts", { format: "iife", external: false });
    const react = await bundle(dir, "react", "src/react.ts", { format: "esm", external: true, production: true });
    return { lib, format, embed, react };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    // (Dot folders hold generated files, such as the Next fixture app's `.next`.)
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name.startsWith(".")) continue;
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

// A module specifier as written in an import, an `export … from`, a dynamic `import()` or a `require()`.
const SPECIFIER = /\b(?:from|import|require)\s*\(?\s*["']([^"']+)["']/g;

/**
 * The specifiers in `text` (the source of `file`) that reach the core in any way but its package name, `@n-uf/doodl`:
 * a deep path into it (`@n-uf/doodl/dist/…`), or a relative path that leaves the package (`../../doodl/src/…`, a copy
 * of its source). Either one would bundle the core into the package code, or pull in a second copy of it.
 * (The build scripts all packages share, in the repository's `scripts/`, are not the core's.)
 */
export function strayCoreImports(text, file = join(root, "index.ts")) {
  const found = [];
  for (const match of text.matchAll(SPECIFIER)) {
    const specifier = match[1];
    const to = relative(root, join(dirname(file), specifier));
    const leaves = specifier.startsWith(".") && to.startsWith("..") && !to.startsWith(join("..", "..", "scripts", "/"));
    if (leaves || specifier.startsWith("@n-uf/doodl/")) {
      found.push({ line: text.slice(0, match.index).split("\n").length, text: match[0].replace(/\s+/g, " ") });
    }
  }
  return found;
}

/** Every such place in the package's source, tests and scripts, as `path:line: text`. */
export async function findStrayCoreImports() {
  const found = [];
  for await (const file of walk(root)) {
    if (file === fileURLToPath(import.meta.url)) continue;
    for (const hit of strayCoreImports(await readFile(file, "utf8"), file)) {
      found.push(`${relative(root, file)}:${hit.line}: ${hit.text}`);
    }
  }
  return found;
}

/**
 * What a minified ES module imports: `{ specifier, namespace }` for each `from"…"`, bare `import"…"` and `import("…")`
 * (single or double quotes)
 * (`namespace` when it is `import*as x from`). The built package code may import only the core, by name; the
 * `/format` entry nothing at all.
 */
export function bundleImports(code) {
  return [...code.matchAll(/(\*\s*as\s+[\w$]+\s*|\}\s*)from\s*["']([\w@./:-]+)["']|\bimport\s*\(?\s*["']([\w@./:-]+)["']/g)].map((match) => ({
    specifier: match[2] ?? match[3],
    namespace: match[1]?.startsWith("*") ?? false,
  }));
}

/** The imports of a built bundle that are not named imports of one of the `allowed` specifiers, as readable strings. */
export function strayBundleImports(code, allowed) {
  return bundleImports(code)
    .filter(({ specifier, namespace }) => namespace || !allowed.includes(specifier))
    .map(({ specifier, namespace }) => `${namespace ? "import * from" : "import from"} "${specifier}"`);
}

const kb = (bytes) => `${(bytes / 1000).toFixed(1)} kB`;

if (import.meta.url === `file://${process.argv[1]}`) {
  const sizes = await measure();
  const namespaces = await findNamespaceImports();
  const rows = [
    ["package without the core (index)", sizes.lib.gzip, BUDGETS.packageWithoutCore],
    ["doodl-notes.js with the core", sizes.embed.gzip, BUDGETS.embedWithCore],
    ["./react wrapper in a production build", sizes.react.gzip, BUDGETS.reactWrapperInProduction],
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
  const strays = [
    ...(await findStrayCoreImports()),
    ...strayBundleImports(sizes.lib.code, ["@n-uf/doodl"]).map((line) => `package code: ${line}`),
    // The package code does import the core: a bundle read as importing nothing means the check cannot see its imports.
    ...(bundleImports(sizes.lib.code).length > 0 ? [] : ["package code: no import of the core found in the bundle"]),
    ...strayBundleImports(sizes.format.code, []).map((line) => `/format entry: ${line}`),
    // The React entry, as a production build leaves it, imports react and nothing else (not the core, not a deep path).
    ...strayBundleImports(sizes.react.code, ["react"]).map((line) => `./react entry: ${line}`),
  ];
  if (strays.length > 0) {
    failed = true;
    console.log("FAIL stray core imports (the core is imported by its package name, by name, and only by the package code):");
    for (const line of strays) console.log(`  ${line}`);
  } else {
    console.log("ok   no stray core imports (no deep path, no path out of the package; the /format entry imports nothing)");
  }
  process.exit(failed ? 1 : 0);
}
