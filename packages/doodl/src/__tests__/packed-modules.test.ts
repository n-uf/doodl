/**
 * The built package as an app has it, in a node_modules folder: Node loads all of its entries both ways, and a bundler
 * puts what is imported later into a chunk that is loaded later.
 *
 * The bundler is Vite. webpack splits the package the same way. esbuild does not: with `splitting` it counts all that an
 * entry re-exports as reached by everybody who imports a name of it, so its first chunk has the tools, whatever the files are.
 */
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { build, type Options } from "tsup";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import manifest from "../../package.json";
import tsupConfig from "../../tsup.config";

const run = promisify(execFile);
const root = path.resolve(import.meta.dirname, "../..");
const SPECIFIERS = Object.keys(manifest.exports).map((subpath) => `@n-uf/doodl${subpath.slice(1)}`);

/** What is used of Vite. It comes with vitest and is not a dependency of this package. */
interface Vite {
  build(options: object): Promise<{ output: Chunk[] }>;
}
interface Chunk {
  readonly type: string;
  readonly fileName: string;
  readonly isEntry: boolean;
  readonly imports: string[];
  readonly modules: Record<string, { renderedLength: number }>;
}
const loadVite = (): Promise<Vite> => {
  const vitest = createRequire(import.meta.url).resolve("vitest/package.json");
  return import(pathToFileURL(createRequire(vitest).resolve("vite")).href) as Promise<Vite>;
};

let app: string;
let dist: string;

beforeAll(async () => {
  app = await realpath(await mkdtemp(path.join(tmpdir(), "doodl-packed-")));
  const home = path.join(app, "node_modules/@n-uf/doodl");
  dist = path.join(home, "dist");
  await mkdir(home, { recursive: true });
  await cp(path.join(root, "package.json"), path.join(home, "package.json"));
  // The package's own build, made here, so that an old dist/ is not what is tested.
  await build({ ...(tsupConfig as Options), config: false, dts: false, sourcemap: false, silent: true, outDir: dist });
}, 60_000);
afterAll(() => rm(app, { recursive: true, force: true }));

const filesIn = async (dir: string, extension: string): Promise<string[]> =>
  (await readdir(dir, { recursive: true })).filter((file) => file.endsWith(extension)).map((file) => file.split(path.sep).join("/"));

describe("the built files", () => {
  it("are one ES module for each source file, with no test among them and none that is only types", async () => {
    const sources = (await filesIn(path.join(root, "src"), ".ts")).filter((file) => !/__tests__\/|\.test\.ts$|^contracts\.ts$/.test(file));
    const expected = sources.map((file) => file.replace(/^entries\//, "").replace(/\.ts$/, ".mjs"));
    const files = await filesIn(dist, ".mjs");
    expect(files.sort()).toEqual(expected.sort());
    for (const file of files) expect(await readFile(path.join(dist, file), "utf8"), file).toMatch(/\bexport\b/);
  });

  it("are the same whatever folder the build is started in", async () => {
    const elsewhere = path.join(app, "elsewhere");
    await mkdir(elsewhere);
    const tsup = path.join(path.dirname(createRequire(import.meta.url).resolve("tsup/package.json")), "dist/cli-default.js");
    const outDir = path.join(app, "dist-elsewhere");
    await run(process.execPath, [tsup, "--config", path.join(root, "tsup.config.ts"), "--no-dts", "--no-sourcemap", "--silent", "--out-dir", outDir], { cwd: elsewhere });
    expect(await readdir(elsewhere)).toEqual([]);
    const files = await filesIn(dist, "js");
    expect((await filesIn(outDir, "js")).sort()).toEqual(files.sort());
    for (const file of files) expect(await readFile(path.join(outDir, file), "utf8"), file).toBe(await readFile(path.join(dist, file), "utf8"));
  }, 60_000);

  it("import each other by the file's full name, as Node asks for", async () => {
    const files = await filesIn(dist, ".mjs");
    let count = 0;
    for (const file of files) {
      const code = await readFile(path.join(dist, file), "utf8");
      for (const [, specifier] of code.matchAll(/(?:from|import)\s*\(?["']([^"']+)["']/g)) {
        expect(specifier, file).toMatch(/^\.\.?\/.*\.mjs$/);
        expect(files, `${file} imports ${specifier}`).toContain(path.posix.join(path.posix.dirname(file), specifier!));
        count++;
      }
    }
    expect(count).toBeGreaterThan(files.length);
  });

  it("load in Node with `import` and with `require`, with the same names", async () => {
    const code = /* js */ `
      import { createRequire } from "node:module";
      const require = createRequire(import.meta.url);
      const names = (module) => Object.keys(module).filter((name) => name !== "default" && name !== "module.exports").sort();
      const loaded = {};
      for (const id of ${JSON.stringify(SPECIFIERS)}) loaded[id] = [names(await import(id)), names(require(id))];
      console.log(JSON.stringify(loaded));
    `;
    const { stdout } = await run(process.execPath, ["--input-type=module", "--eval", code], { cwd: app });
    const loaded = JSON.parse(stdout) as Record<string, [string[], string[]]>;
    expect(Object.keys(loaded)).toHaveLength(10);
    expect(loaded["@n-uf/doodl/render"]?.[0]).toContain("createRenderer");
    expect(loaded["@n-uf/doodl/models"]?.[0]).toContain("createModelSchema");
    for (const [id, [imported, required]] of Object.entries(loaded)) {
      expect(imported.length, id).toBeGreaterThan(0);
      expect(required, id).toEqual(imported);
    }
  });
});

/**
 * Bundles an app that starts with `start.js` and loads `edit.js` later. Gives the bytes of each module of the package,
 * before minifying, in what is loaded at the start and in what is loaded later.
 */
async function split(name: string, start: string, edit: string): Promise<{ start: Map<string, number>; later: Map<string, number> }> {
  const src = path.join(app, name);
  await mkdir(src);
  await writeFile(path.join(src, "start.js"), start);
  await writeFile(path.join(src, "edit.js"), edit);
  const { build: bundle } = await loadVite();
  const { output } = await bundle({
    root: app,
    configFile: false,
    logLevel: "silent",
    build: { write: false, target: "es2022", modulePreload: false, rollupOptions: { input: path.join(src, "start.js") } },
  });
  const chunks = new Map(output.filter(({ type }) => type === "chunk").map((chunk) => [chunk.fileName, chunk]));
  const atStart = new Set<Chunk>();
  // (also the chunks that the first one imports: they are loaded with it)
  const visit = (chunk: Chunk): void => {
    if (atStart.has(chunk)) return;
    atStart.add(chunk);
    for (const file of chunk.imports) if (chunks.has(file)) visit(chunks.get(file)!);
  };
  visit([...chunks.values()].find(({ isEntry }) => isEntry)!);
  const bytes = { start: new Map<string, number>(), later: new Map<string, number>() };
  for (const chunk of chunks.values()) {
    for (const [id, { renderedLength }] of Object.entries(chunk.modules)) {
      const [, file] = /\/doodl\/dist\/(.+)$/.exec(id.split(path.sep).join("/")) ?? [];
      if (file && renderedLength) bytes[atStart.has(chunk) ? "start" : "later"].set(file, renderedLength);
    }
  }
  return bytes;
}

describe("an app that loads a part of the package later", { timeout: 60_000 }, () => {
  it("has the select tool in the later chunk, and no byte of it at the start", async () => {
    const { start, later } = await split(
      "select",
      `import { createSchema, createDocument, mountView } from "@n-uf/doodl";
       globalThis.app = { createSchema, createDocument, mountView, edit: () => import("./edit.js") };`,
      `import { selectTool } from "@n-uf/doodl";
       export const tools = [selectTool()];`
    );
    expect(start.get("view/mount-view.mjs")).toBeGreaterThan(1000);
    expect(start.get("view/select-tool.mjs") ?? 0).toBe(0);
    expect(later.get("view/select-tool.mjs")).toBeGreaterThan(1000);
    expect([...later.keys()].filter((file) => start.has(file))).toEqual([]);
  });

  it("has the drawing tools in the later chunk, and no byte of them at the start", async () => {
    const { start, later } = await split(
      "draw",
      `import { createSchema } from "@n-uf/doodl";
       import { drawingShapes } from "@n-uf/doodl/shapes";
       globalThis.app = { schema: createSchema(drawingShapes), edit: () => import("./edit.js") };`,
      `import { drawingTools } from "@n-uf/doodl/shapes";
       export const tools = drawingTools;`
    );
    const isTool = (file: string): boolean => /^shapes\/(?:tools\/|presets\/.*-tools)/.test(file);
    for (const half of ["model", "paint"]) expect(start.get(`shapes/freehand/${half}.mjs`), half).toBeGreaterThan(500);
    expect([...start.keys()].filter(isTool)).toEqual([]);
    for (const name of ["presets/drawing-tools", "tools/rect-tool", "tools/ellipse-tool", "tools/draw-line", "tools/draw-ink"]) {
      expect(later.get(`shapes/${name}.mjs`), name).toBeGreaterThan(0);
    }
  });

  it("shows a drawing with the painters alone, and has the models and the editor in the later chunk", async () => {
    const { start, later } = await split(
      "show",
      `import { createRenderer, standardPainters } from "@n-uf/doodl/render";
       globalThis.app = { renderer: createRenderer(standardPainters), edit: () => import("./edit.js") };`,
      `import { createDoodl, selectTool } from "@n-uf/doodl";
       import { standardShapes, standardTools } from "@n-uf/doodl/shapes";
       export const open = (canvas) => createDoodl(canvas, { shapes: standardShapes, tools: [selectTool(), ...standardTools] });`
    );
    const isPart = (file: string): boolean => /^(?:render\/|kernel\/(?:by-type|paint-loop|behavior|geometry|styles)\.|shapes\/(?:presets\/standard-painters|common\/(?:paint|box-paint|metrics|path-points)|[\w-]+\/(?:paint|outline|layout))\.)/.test(file);
    expect([...start.keys()].filter((file) => !isPart(file))).toEqual([]);
    for (const name of ["shapes/text/model", "shapes/common/path-geometry", "kernel/document", "view/mount-view"]) expect(later.get(`${name}.mjs`), name).toBeGreaterThan(500);
    // The editor paints with what is there already: nothing comes twice.
    expect([...later.keys()].filter((file) => start.has(file))).toEqual([]);
  });
});
