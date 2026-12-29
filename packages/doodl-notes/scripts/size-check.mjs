// Size budgets and the namespace-import rule for @n-uf/doodl-notes.
//
//   pnpm --filter @n-uf/doodl-notes size
//
// Builds, from source, into node_modules/.cache/doodl-notes-size (nothing is read from or written to `dist`,
// and the core is bundled from its source, so no build has to run first), minified:
// - the package code without the core (`index.ts`, the core left external): at most 100 kB gzip (it was 25.2 kB; the owner's decision of 2026-12-05: the tight budgets are for the core, which production apps carry, and doodl-notes is a development tool; it measured about 28.5 kB after the note UX basics);
//   (gzip sizes come from pako, not node:zlib, so they are the same on every machine; the Brotli size is printed beside them);
// - `doodl-notes.js` with the core (`src/doodl-notes.ts`, an IIFE): at most 92 kB gzip (92,000 bytes, by the follow-up ruling of the
//   doodl council of 2026-12-24; its hard cap stays 100,000), and nothing in it of the parts of the core that the notes do not use (`UNUSED_CORE`, read from esbuild's metafile);
// - `doodl-notes.loader.js` (`src/doodl-notes-loader.ts`, an IIFE): at most 7,500 bytes gzip (the doodl council's Wave 2 ruling of 2026-12-25), with not
//   a byte of the core in it, and the integrity hash of the `doodl-notes.js` built just before it;
// - both script files hold nothing but ASCII;
// - the React entry (`src/react.ts`) as a production build leaves it, with `process.env.NODE_ENV` set to
//   "production" and react external: at most 300 bytes gzip (184 measured), and none of the overlay in it (the dynamic import is
//   dead code there, so the wrapper is all that is left);
// and checks that no file imports or re-exports `* from "@n-uf/doodl"` (a namespace import defeats tree-shaking),
// and that the core is reached only by its package name or one of its public subpaths (no deep path, no relative path out
// of the package; the built package code imports nothing else, and the `/format` entry nothing at all).
// `src/__tests__/size.test.ts` runs the same checks. Exits 1 when a rule fails.
import { createHash, randomUUID } from "node:crypto";
import { readFile, readdir, rm } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants } from "node:zlib";
import { gzip } from "pako";
import { build } from "tsup";
import { signScripts } from "../../../scripts/sign-scripts.mjs";
import { minifyAgain } from "./minify-again.mjs";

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

/**
 * The Brotli size of a text (quality 11), in bytes: what most servers and CDNs send a script as. For reading beside the gzip
 * size, which is what the budgets are in. (Two texts can change places between the two: a change that is to make a bundle
 * smaller has to do so in both.)
 */
export function brotliBytes(text) {
  return brotliCompressSync(text, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
}

/** In bytes of gzip output. 1 kB = 1000 bytes. */
export const BUDGETS = {
  packageWithoutCore: 100_000,
  // (the `doodl · Council` follow-up ruling of 2026-12-24; 100_000 is the hard cap, which does not move)
  embedWithCore: 92_000,
  loaderEmbed: 7_500,
  reactWrapperInProduction: 300,
};

/** What the package code imports of the core. */
export const CORE_ENTRIES = ["@n-uf/doodl", "@n-uf/doodl/shapes"];

/** The parts of the core that no byte of may be in doodl-notes.js, by their place in the core's source. */
export const UNUSED_CORE =
  /^(?:shapes\/(?:(?:polygon|text|text-markup)(?:\.ts|\/.*)|(?:organic-marker|ink-chrome)\.ts)|shapes\/presets\/standard(?:-(?:shapes|tools|models|painters))?\.ts|shapes\/common\/transform-box-constrained\.ts|shapes\/tools\/(?:create-freehand|polygon|text|eraser|highlighter)-tool\.ts|(?:text-layer|history|keyboard|effects|export|state)\/.*)$/;

/** Bytes (minified, not gzipped) of each source file in the one output of a metafile, the largest first: those of the core by their place in its source, those of this package under `notes/`. */
export function bundledFiles(metafile) {
  const [{ inputs }] = Object.values(metafile.outputs);
  return Object.entries(inputs)
    // (The paths are from the folder the build ran in: this package's, or the repository's.)
    .map(([path, { bytesInOutput }]) => ({ file: path.replace(/^(?:.*\/)?doodl\/src\//, "").replace(/^(?:.*\/)?src\//, "notes/"), bytes: bytesInOutput }))
    .filter(({ bytes }) => bytes > 0)
    .sort((a, b) => b.bytes - a.bytes);
}

/** Of the files of a bundle (`bundledFiles`), those that are not this package's own: the core's. */
export const coreFiles = (files) => files.filter(({ file }) => !file.startsWith("notes/"));

/** The characters of a script that a page of another charset would read wrongly. */
export const nonAscii = (code) => [...code].filter((ch) => ch.codePointAt(0) > 0x7f);

/** What a browser compares a script with (`integrity` on its tag). */
export const integrityOf = (code) => `sha384-${createHash("sha384").update(code).digest("base64")}`;

async function bundle(outDir, name, entry, { format, external, production, define = {} }) {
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
    define,
    // (doodl-notes.js with its first line, as it ships.)
    ...(external ? { external: production ? ["@n-uf/doodl", "react"] : ["@n-uf/doodl"] } : { noExternal: [/.*/], metafile: true, esbuildPlugins: [minifyAgain(), signScripts(manifest)] }),
    esbuildOptions(options) {
      // The core from its TypeScript source: no `pnpm build` of the core first.
      options.conditions = ["@n-uf/source", "module", "browser", "import"];
      // A production build of an app: a bundler replaces this, and what sits behind it is dead code.
      if (production) options.define = { "process.env.NODE_ENV": '"production"' };
    },
    outExtension: () => ({ js: ".js" }),
  });
  const code = await readFile(join(outDir, `${name}.js`), "utf8");
  const files = external ? [] : bundledFiles(JSON.parse(await readFile(join(outDir, `metafile-${format}.json`), "utf8")));
  return { code, raw: Buffer.byteLength(code), gzip: gzipBytes(code), brotli: brotliBytes(code), files };
}

/** Sizes of the bundles, and the code of the `/format` one (for the "no core, no DOM" check) and the `./react` one (for the "no overlay" check). */
export async function measure() {
  // Each call builds into a folder of its own and removes it: tests (and `pnpm size`) may run side by side.
  const dir = join(outDir, `run-${randomUUID()}`);
  try {
    const lib = await bundle(dir, "lib", "index.ts", { format: "esm", external: true });
    const format = await bundle(dir, "format", "src/format.ts", { format: "esm", external: true });
    const embed = await bundle(dir, "embed", "src/doodl-notes.ts", { format: "iife", external: false });
    // (After doodl-notes.js, whose hash it has in it, as in `pnpm build`.)
    const loader = await bundle(dir, "loader", "src/doodl-notes-loader.ts", { format: "iife", external: false, define: { __DOODL_NOTES_INTEGRITY__: JSON.stringify(integrityOf(embed.code)) } });
    const react = await bundle(dir, "react", "src/react.ts", { format: "esm", external: true, production: true });
    return { lib, format, embed, loader, react };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** `read`, or `gone` when what it reads is not there any more: a build beside this one makes files and takes them away while the package is walked. */
async function orGone(read, gone) {
  try {
    return await read;
  } catch (error) {
    if (error.code === "ENOENT") return gone;
    throw error;
  }
}

/** The script files under a folder, as `{ file, text }`. */
export async function* walk(dir) {
  for (const entry of await orGone(readdir(dir, { withFileTypes: true }), [])) {
    // (Dot folders hold generated files, such as the Next fixture app's `.next`.)
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name.startsWith(".")) continue;
    // (tsup writes its config out as this next to it, for as long as it takes to load it.)
    if (/^tsup\.(?:loader\.)?config\.bundled_.*\.mjs$/.test(entry.name)) continue;
    const file = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(file);
    else if (/\.(ts|tsx|mjs|js)$/.test(entry.name)) {
      const text = await orGone(readFile(file, "utf8"), undefined);
      if (text !== undefined) yield { file, text };
    }
  }
}

const NAMESPACE_IMPORT = /\b(?:import|export)\s*\*(?:\s+as\s+[\w$]+)?\s*from\s*["']@n-uf\/doodl(?:\/[\w-]+)?["']/;
const DYNAMIC_IMPORT = /\bimport\s*\(\s*["']@n-uf\/doodl(?:\/[\w-]+)?["']\s*\)/;
const REQUIRE = /\brequire\s*\(\s*["']@n-uf\/doodl(?:\/[\w-]+)?["']\s*\)/;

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
  for await (const { file, text } of walk(root)) {
    // This file holds the patterns in its own text.
    if (file === fileURLToPath(import.meta.url)) continue;
    for (const hit of coreNamespaceImports(text)) found.push(`${relative(root, file)}:${hit.line}: ${hit.text}`);
  }
  return found;
}

// A module specifier as written in an import, an `export … from`, a dynamic `import()` or a `require()`.
const SPECIFIER = /\b(?:from|import|require)\s*\(?\s*["']([^"']+)["']/g;

/** The core's public subpaths: a part of its package name, not a way into its files. */
const SUBPATH = /^@n-uf\/doodl\/(?:render|models|shapes|text-layer|history|keyboard|effects|export|state)$/;

/**
 * The specifiers in `text` (the source of `file`) that reach the core in any way but its package name, `@n-uf/doodl`, or a public subpath of it:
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
    if (leaves || (specifier.startsWith("@n-uf/doodl/") && !SUBPATH.test(specifier))) {
      found.push({ line: text.slice(0, match.index).split("\n").length, text: match[0].replace(/\s+/g, " ") });
    }
  }
  return found;
}

/** Every such place in the package's source, tests and scripts, as `path:line: text`. */
export async function findStrayCoreImports() {
  const found = [];
  for await (const { file, text } of walk(root)) {
    if (file === fileURLToPath(import.meta.url)) continue;
    for (const hit of strayCoreImports(text, file)) {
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
    ["package without the core (index)", sizes.lib, BUDGETS.packageWithoutCore],
    ["doodl-notes.js with the core", sizes.embed, BUDGETS.embedWithCore],
    ["doodl-notes.loader.js", sizes.loader, BUDGETS.loaderEmbed],
    ["./react wrapper in a production build", sizes.react, BUDGETS.reactWrapperInProduction],
  ];
  /** The two sizes, to the byte. */
  const both = ({ gzip, brotli }) => `${gzip} B gzip-9, ${brotli} B Brotli-11`;
  let failed = false;
  for (const [label, size, budget] of rows) {
    const ok = size.gzip <= budget;
    if (!ok) failed = true;
    console.log(`${ok ? "ok  " : "FAIL"} ${label}: ${kb(size.gzip)} gzip (budget ${kb(budget)}): ${both(size)}`);
  }
  console.log(`     /format entry: ${both(sizes.format)}`);
  const unused = sizes.embed.files.filter(({ file }) => UNUSED_CORE.test(file));
  if (unused.length > 0) {
    failed = true;
    console.log("FAIL parts of the core that the notes do not use are in doodl-notes.js:");
    for (const { file, bytes } of unused) console.log(`  ${file}: ${bytes} bytes`);
  } else {
    console.log("ok   nothing of the core's unused parts in doodl-notes.js");
  }
  /** A rule that is kept when `found` is empty. */
  const none = (found, rule) => {
    if (found.length > 0) failed = true;
    console.log(`${found.length > 0 ? "FAIL" : "ok  "} ${rule}${found.map((line) => `\n  ${line}`).join("")}`);
  };
  none(coreFiles(sizes.loader.files).map(({ file, bytes }) => `${file}: ${bytes} bytes`), "nothing of the core in doodl-notes.loader.js");
  for (const [name, { code }] of [["doodl-notes.js", sizes.embed], ["doodl-notes.loader.js", sizes.loader]]) none([...new Set(nonAscii(code))], `only ASCII in ${name}`);
  none(sizes.loader.code.includes(integrityOf(sizes.embed.code)) ? [] : [integrityOf(sizes.embed.code)], "the hash of doodl-notes.js in doodl-notes.loader.js");
  // `--files`: what is in the two scripts, by file.
  if (process.argv.includes("--files")) {
    for (const [name, { raw, files }] of [["doodl-notes.js", sizes.embed], ["doodl-notes.loader.js", sizes.loader]]) {
      console.log(`     ${name}: ${raw} bytes minified`);
      for (const { file, bytes } of files) console.log(`${String(bytes).padStart(8)}  ${file}`);
    }
  }
  if (namespaces.length > 0) {
    failed = true;
    console.log('FAIL namespace imports of "@n-uf/doodl":');
    for (const line of namespaces) console.log(`  ${line}`);
  } else {
    console.log('ok   no `import * from "@n-uf/doodl"`');
  }
  const strays = [
    ...(await findStrayCoreImports()),
    ...strayBundleImports(sizes.lib.code, CORE_ENTRIES).map((line) => `package code: ${line}`),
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
