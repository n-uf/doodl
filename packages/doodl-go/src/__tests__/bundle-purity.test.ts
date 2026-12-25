/**
 * What a host pays for each subpath, and what never comes with it.
 *
 * Sizes are pako's level-9 gzip, as in scripts/api-report.mjs: of a minified bundle of this package's own sources, without
 * React, react-pdf, pdf.js and the other `@n-uf` packages. What must not be in a bundle is looked for twice, in the files
 * esbuild read and in the imports it left in the output, as a package that is not bundled is only in the latter. The
 * built files are also loaded in Node, where an import has to do nothing.
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build as tsup, type Options } from "tsup";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { options, STYLESHEETS } from "../../tsup.config";

/** What is used here of esbuild, whose types only tsup can see. */
type EsbuildOptions = Parameters<NonNullable<Options["esbuildOptions"]>>[0];
interface EsbuildResult {
  readonly outputFiles: readonly { readonly contents: Uint8Array; readonly text: string }[];
  readonly metafile: {
    readonly inputs: Readonly<Record<string, unknown>>;
    readonly outputs: Readonly<Record<string, { readonly inputs: Readonly<Record<string, { readonly bytesInOutput: number }>>; readonly imports: readonly { readonly path: string }[] }>>;
  };
}

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const own = createRequire(join(ROOT, "package.json"));
// (neither is a dependency of this package: esbuild is tsup's, and pako is the workspace's, the same on every machine)
const { build } = createRequire(own.resolve("tsup/package.json"))("esbuild") as { build: (options: EsbuildOptions) => Promise<EsbuildResult> };
const { gzip } = createRequire(join(ROOT, "../../package.json"))("pako") as { gzip: (data: Uint8Array, options: { level: number }) => Uint8Array };
const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { exports: Record<string, Record<string, string>>; sideEffects: string[] };

const EXTERNAL = ["react", "react-dom", "react-pdf", "pdfjs-dist", "@n-uf/*"];
const ENTRIES = { ".": "index.ts", "./headless": "src/headless/index.ts", "./blocks": "src/blocks/index.ts", "./pdf": "src/pdf/index.ts" } as const;
type Subpath = keyof typeof ENTRIES;

interface Bundle {
  readonly gzip: number;
  readonly code: string;
  /** Every file esbuild read. */
  readonly read: readonly string[];
  /** The files some code of which is in the bundle. */
  readonly held: readonly string[];
  /** Those files with their minified bytes in the bundle, the largest first. */
  readonly modules: readonly (readonly [file: string, bytes: number])[];
  /** What the bundle still imports. */
  readonly imports: readonly string[];
}

/** `names`: left out, all that the subpath exports. `without`: also not bundled. */
async function bundle(subpath: Subpath, names?: readonly string[], without: readonly string[] = []): Promise<Bundle> {
  const result = await build({
    stdin: { contents: `export ${names ? `{ ${names.join(", ")} }` : "*"} from "./${ENTRIES[subpath]}";`, resolveDir: ROOT, sourcefile: "entry.ts", loader: "ts" },
    absWorkingDir: ROOT,
    bundle: true,
    minify: true,
    treeShaking: true,
    metafile: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    jsx: "automatic",
    external: [...EXTERNAL, ...without],
    write: false,
    logLevel: "silent",
  });
  const outputs = Object.values(result.metafile.outputs);
  const modules = outputs
    .flatMap(({ inputs }) => Object.entries(inputs).map(([file, { bytesInOutput }]) => [file, bytesInOutput] as const))
    .filter(([, bytes]) => bytes > 0)
    .sort(([, a], [, b]) => b - a);
  return {
    gzip: gzip(result.outputFiles[0]!.contents, { level: 9 }).length,
    code: result.outputFiles[0]!.text,
    read: Object.keys(result.metafile.inputs),
    held: modules.map(([file]) => file),
    modules,
    imports: outputs.flatMap(({ imports }) => imports.map(({ path }) => path)),
  };
}

// ---------------------------------------------------------------------------
// Sizes
// ---------------------------------------------------------------------------

/**
 * `estimate` is what the design council wrote down before there was any code, `ceiling` what is enforced. Five leaf and
 * stylesheet profiles stayed under their pre-code estimates. The four full-feature JS profiles were calibrated by
 * `doodl · Council` on 2026-12-25 (`doodl-go-folio-council.md`, `Follow-up: Post-Implementation Budget Calibration`) at
 * ~5 % above their post-R1 measurements (`24b3da2f`), as regression ratchets (not budget to grow into):
 *
 *   headless-full     10,228 B   -> 10,800 B  (11 hooks; R1 off-page undo, gesture history, stale-quote invalidation)
 *   blocks-stream      8,456 B   ->  8,900 B  (full MarginRail + Stream + Card + Data + Keys tabs + icons)
 *   studio-no-pdf     31,038 B   -> 32,600 B  (27 modules; icons already compacted, zero leaks or extra deps)
 *   studio-pdf-addon   8,687 B   ->  9,200 B  (7,836 B beside the studio -> 8,300 B; lazy peer, ref-counted port, onPassword)
 *
 * Tighten ceilings when `shape-kind.ts` swaps to `@n-uf/doodl-react`'s Wave-2 hoist, and never raise one without approval.
 */
const PROFILES = {
  "headless-mark-index": { subpath: "./headless", names: ["createMarkIndex", "useMarkIndex"], estimate: 2_500, ceiling: 2_500 },
  "headless-full": { subpath: "./headless", names: undefined, estimate: 6_200, ceiling: 10_800 },
  "blocks-tool-rail": { subpath: "./blocks", names: ["ToolRail"], estimate: 2_400, ceiling: 2_400 },
  "blocks-stream": { subpath: "./blocks", names: ["MarginRail", "MarginStream", "MarginCard"], estimate: 6_000, ceiling: 8_900 },
  "studio-no-pdf": { subpath: ".", names: ["DoodleGo"], estimate: 16_000, ceiling: 32_600 },
  "studio-pdf-addon": { subpath: "./pdf", names: ["pdfMode", "PdfDesk", "PdfControls", "PdfFindBar"], estimate: 5_500, ceiling: 9_200 },
} as const satisfies Record<string, { subpath: Subpath; names: readonly string[] | undefined; estimate: number; ceiling: number }>;
const BESIDE_STUDIO_CEILING = 8_300;
const SHEETS = { "styles.css": 7_500, "tokens.css": 1_400, "pdf.css": 1_800 } as const satisfies Record<(typeof STYLESHEETS)[number], number>;

const rows: string[][] = [];
const note = (name: string, bytes: number, estimate: number, ceiling: number | null): void => {
  const diff = `${bytes > estimate ? "+" : "−"}${Math.abs(bytes - estimate)}`;
  rows.push([name, `${bytes}`, `${estimate}`, diff, ceiling === null ? "(not enforced)" : `${ceiling}`]);
};
/** The profiles of which it is said what they are made of: those over their estimate. */
const BROKEN_DOWN: ReadonlySet<string> = new Set(["studio-no-pdf", "headless-full", "blocks-stream", "studio-pdf-addon"]);
const shares: [name: string, modules: Bundle["modules"]][] = [];

afterAll(() => {
  for (const [name, modules] of shares) {
    const total = modules.reduce((sum, [, bytes]) => sum + bytes, 0);
    const top = modules.slice(0, 10).map(([file, bytes]) => `${`${bytes}`.padStart(8)}  ${`${((bytes / total) * 100).toFixed(1)}%`.padStart(5)}  ${file}`);
    console.log(`${name}: the ${top.length} largest of ${modules.length} modules, minified and before gzip (${total} B in all):\n${top.join("\n")}`);
  }
  const all = [["profile", "bytes", "estimate", "against it", "ceiling"], ...rows];
  const widths = all[0]!.map((_, column) => Math.max(...all.map((row) => row[column]!.length)));
  console.log(`Sizes, pako level 9:\n${all.map((row) => row.map((cell, column) => (column ? cell.padStart(widths[column]!) : cell.padEnd(widths[0]!))).join("  ")).join("\n")}`);
});

describe("sizes", () => {
  it.each(Object.entries(PROFILES))("%s", async (name, { subpath, names, estimate, ceiling }) => {
    const { gzip: bytes, modules } = await bundle(subpath, names);
    note(name, bytes, estimate, ceiling);
    if (BROKEN_DOWN.has(name)) shares.push([name, modules]);
    expect(bytes).toBeLessThanOrEqual(ceiling);
  });

  it("the PDF part shares the hooks with the studio, so it adds less than it weighs alone", async () => {
    const { names, estimate } = PROFILES["studio-pdf-addon"];
    const { gzip: bytes } = await bundle("./pdf", names, ["../headless/*"]);
    note("  (beside the studio)", bytes, estimate, BESIDE_STUDIO_CEILING);
    expect(bytes).toBeLessThanOrEqual(BESIDE_STUDIO_CEILING);
  });

  it.each(Object.entries(SHEETS))("%s", (name, ceiling) => {
    const bytes = gzip(readFileSync(join(ROOT, "src/styles", name)), { level: 9 }).length;
    note(name, bytes, ceiling, ceiling);
    expect(bytes).toBeLessThanOrEqual(ceiling);
  });
});

// ---------------------------------------------------------------------------
// What must not come along
// ---------------------------------------------------------------------------

const PDF = [/doodl-react-pdf/, /(^|\/)react-pdf(\/|$)/, /pdfjs-dist/, /(^|\/)src\/pdf\//];
const CSS = /\.css$/;

/** Those of the files read and of the imports left that one of the patterns names. */
const leaks = ({ read, imports }: Bundle, banned: readonly RegExp[]): string[] => [...read, ...imports].filter((path) => banned.some((pattern) => pattern.test(path)));

describe("what a subpath brings", () => {
  it.each([".", "./headless", "./blocks"] as const)("%s: nothing of a PDF, and no stylesheet", async (subpath) => {
    const found = await bundle(subpath);
    expect(found.read.length).toBeGreaterThan(5);
    expect(found.imports).toContain("@n-uf/doodl-react");
    expect(leaks(found, [...PDF, CSS])).toEqual([]);
  });

  it("./headless: no block, no JSX and no marker", async () => {
    const found = await bundle("./headless");
    expect(leaks(found, [/src\/blocks\//, /\.tsx$/, /^@n-uf\/doodl\/shapes$/, /^react\/jsx/])).toEqual([]);
    expect(found.code).not.toContain("organicMarker");
  });

  it("./headless, the marks alone: nothing else of the studio", async () => {
    const found = await bundle("./headless", ["createMarkIndex", "useMarkIndex"]);
    expect(found.held.filter((file) => file !== "entry.ts").sort()).toEqual(["src/headless/mark-index.ts", "src/internal/shape-kind.ts"]);
  });

  it("./blocks, one block alone: no other part of the studio", async () => {
    const found = await bundle("./blocks", ["ToolRail"]);
    // (the entry names every block, so all of them are read; what counts is whose code is there)
    const banned = [/doodle-go/, /blocks\/margin/, /data-panel/, /export-page/, /leader-line/, /marker-look/, /pdf\//, ...PDF, CSS];
    expect(leaks({ ...found, read: found.held }, banned)).toEqual([]);
    expect(found.held).toContain("src/blocks/tool-rail.tsx");
    // The names are those of files that are there: one that was renamed would let its file through
    for (const pattern of banned.slice(0, 6)) expect((await bundle(".")).held.some((file) => pattern.test(file)), `${pattern}`).toBe(true);
  });

  it("./blocks, the margins alone: not the studio around them", async () => {
    const found = await bundle("./blocks", PROFILES["blocks-stream"].names);
    expect(leaks({ ...found, read: found.held }, [/doodle-go/, ...PDF, CSS])).toEqual([]);
  });

  it("./pdf: neither the parts of doodl-react-pdf that import a stylesheet, nor one of its own", async () => {
    const found = await bundle("./pdf");
    expect(found.imports).toEqual(expect.arrayContaining(["react-pdf", "@n-uf/doodl-react-pdf/hooks"]));
    expect(leaks(found, [/doodl-react-pdf\/components/, CSS])).toEqual([]);
    expect(leaks(found, [/doodle-go/, /src\/blocks\//])).toEqual([]);
  });

  it("the check sees a leak in the files, and one in the imports", async () => {
    const found = await bundle("./pdf");
    expect(leaks({ ...found, imports: [] }, PDF)).toContain("src/pdf/pdf-mode.tsx");
    expect(leaks({ ...found, read: [] }, PDF)).toContain("react-pdf");
  });
});

// ---------------------------------------------------------------------------
// The built files
// ---------------------------------------------------------------------------

/** Loads a file as a host would, and says what that did. */
const PROBE = `
const [file, format] = process.argv.slice(2);
globalThis.__did = [];
globalThis.fetch = () => (__did.push("fetch"), new Promise(() => {}));
globalThis.Worker = class { constructor() { __did.push("Worker"); } };
const { createRequire } = await import("node:module");
const { pathToFileURL } = await import("node:url");
const loaded = format === "cjs" ? createRequire(file)(file) : await import(pathToFileURL(file).href);
console.log(JSON.stringify({ did: __did, names: Object.keys(loaded).sort() }));
`;
/** In place of the peers: they say that they were loaded, and who sets a worker. */
const PEERS = {
  "react-pdf": `
__did.push("react-pdf");
exports.pdfjs = { version: "0", GlobalWorkerOptions: new Proxy({}, { set: (target, name, value) => (__did.push("GlobalWorkerOptions." + name), Reflect.set(target, name, value)) }) };
exports.Document = exports.Page = () => null;`,
  "pdfjs-dist": `__did.push("pdfjs-dist");`,
};
/**
 * The same with the real peers, and a host that has set its own worker up. react-pdf writes over that as soon as it is
 * imported, which is how it is seen here also where it is `@n-uf/doodl-react-pdf` that imports it: that one never finds
 * the peers above.
 */
const REAL_PROBE = `
const [file, format] = process.argv.slice(2);
const { createRequire } = await import("node:module");
const { pathToFileURL } = await import("node:url");
const { GlobalWorkerOptions } = await import("pdfjs-dist");
GlobalWorkerOptions.workerSrc = "/host-worker.mjs";
if (format === "cjs") createRequire(file)(file);
else await import(pathToFileURL(file).href);
const after = GlobalWorkerOptions.workerSrc;
// (pdf.js's viewer, which react-pdf 11 brings, needs a page as it is imported)
const { JSDOM } = await import("jsdom");
globalThis.window = new JSDOM("", { pretendToBeVisual: true }).window;
globalThis.document = window.document;
await import("react-pdf");
window.close();
console.log(JSON.stringify({ after, afterReactPdf: GlobalWorkerOptions.workerSrc }));
`;

describe("the built files", () => {
  let dist: string;
  /** The same files, away from the peers that are none. */
  let real: string;
  /** (in a folder of the package, so that they find its dependencies) */
  beforeAll(async () => {
    mkdirSync(join(ROOT, "temp"), { recursive: true });
    dist = mkdtempSync(join(ROOT, "temp/purity-"));
    await tsup({ ...options, config: false, entry: Object.fromEntries(Object.entries(options.entry).map(([name, file]) => [name, join(ROOT, file)])), outDir: dist, dts: false, onSuccess: undefined, silent: true });
    real = mkdtempSync(join(ROOT, "temp/purity-real-"));
    cpSync(dist, real, { recursive: true });
    writeFileSync(join(real, "probe.mjs"), REAL_PROBE);
    for (const [name, code] of Object.entries(PEERS)) {
      mkdirSync(join(dist, "node_modules", name), { recursive: true });
      writeFileSync(join(dist, "node_modules", name, "package.json"), JSON.stringify({ name, main: "index.cjs" }));
      writeFileSync(join(dist, "node_modules", name, "index.cjs"), code);
    }
    writeFileSync(join(dist, "probe.mjs"), PROBE);
  }, 60_000);
  afterAll(() => {
    for (const folder of [dist, real]) if (folder) rmSync(folder, { recursive: true, force: true });
    if (existsSync(join(ROOT, "temp")) && !readdirSync(join(ROOT, "temp")).length) rmSync(join(ROOT, "temp"), { recursive: true });
  });
  const load = (name: string, format: "mjs" | "cjs"): { did: string[]; names: string[] } =>
    JSON.parse(execFileSync(process.execPath, [join(dist, "probe.mjs"), join(dist, `${name}.${format}`), format], { encoding: "utf8" })) as { did: string[]; names: string[] };

  it("are those that package.json names, and only the stylesheets have an effect of their own", () => {
    expect(manifest.sideEffects).toEqual(["**/*.css"]);
    expect(Object.keys(manifest.exports)).toEqual([...Object.keys(ENTRIES), "./styles.css", "./tokens.css", "./pdf.css"]);
    for (const [subpath, source] of Object.entries(ENTRIES)) {
      const name = subpath === "." ? "index" : subpath.slice(2);
      expect(options.entry[name as keyof typeof options.entry]).toBe(source);
      expect(manifest.exports[subpath]).toEqual({ "@n-uf/source": `./${source}`, types: `./dist/${name}.d.ts`, import: `./dist/${name}.mjs`, require: `./dist/${name}.cjs` });
      for (const format of ["mjs", "cjs"]) expect(existsSync(join(dist, `${name}.${format}`)), `${name}.${format}`).toBe(true);
    }
    for (const name of STYLESHEETS) {
      expect(manifest.exports[`./${name}`]).toEqual({ "@n-uf/source": `./src/styles/${name}`, default: `./dist/${name}` });
      expect(existsSync(join(ROOT, "src/styles", name))).toBe(true);
    }
  });

  it("have one context, whichever subpath the provider comes from", () => {
    const holders = readdirSync(dist).filter((file) => /\.mjs$/.test(file) && readFileSync(join(dist, file), "utf8").includes("useStudioContext needs a <StudioProvider>"));
    expect(holders).toHaveLength(1);
  });

  it.each(["index", "headless", "blocks", "pdf"])("%s: importing it asks for nothing, in both formats", { timeout: 30_000 }, (name) => {
    const [esm, cjs] = [load(name, "mjs"), load(name, "cjs")];
    // (the peers say of themselves that they were loaded: the PDF part loads them with the first file)
    expect([esm.did, cjs.did]).toEqual([[], []]);
    expect(esm.names.length).toBeGreaterThan(3);
    expect(cjs.names).toEqual(esm.names);
  });

  it.each(["mjs", "cjs"] as const)("pdf.%s: with the real react-pdf and pdf.js, importing it leaves the host's worker alone", { timeout: 30_000 }, (format) => {
    const said = execFileSync(process.execPath, [join(real, "probe.mjs"), join(real, `pdf.${format}`), format], { encoding: "utf8", stdio: "pipe" });
    // (the second is the probe's own check: with react-pdf there, the host's worker is gone)
    expect(JSON.parse(said.trim().split("\n").at(-1)!)).toEqual({ after: "/host-worker.mjs", afterReactPdf: "pdf.worker.mjs" });
  });

  it("the probe sees what an import does", () => {
    writeFileSync(join(dist, "bad.mjs"), `import { pdfjs } from "react-pdf"; pdfjs.GlobalWorkerOptions.workerSrc = "x"; void fetch("x"); new Worker("x"); export const a = 1;`);
    expect(load("bad", "mjs")).toEqual({ did: ["react-pdf", "GlobalWorkerOptions.workerSrc", "fetch", "Worker"], names: ["a"] });
  });
});
