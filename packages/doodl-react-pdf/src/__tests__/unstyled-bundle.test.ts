// @vitest-environment node
/**
 * Which entries bring CSS. `/unstyled` and `/hooks` bring none, and `/components` brings the two stylesheets of the text
 * layer in every 27.x, in the sources and in the built files, whichever name of it an app imports. And the main entries of
 * this package and of `@n-uf/doodl-react` load in Node, with the same helpers for annotation types in both.
 *
 * Each entry is bundled twice: with its packages left out, to see what the entry itself imports, and with all of them in,
 * to see that no CSS comes in by a dependency.
 */
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, symlink } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { build as buildPackage, type Options } from "tsup";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import manifest from "../../package.json";
import tsupConfig from "../../tsup.config";

const run = promisify(execFile);
const root = path.resolve(import.meta.dirname, "../..");
const NAME = "@n-uf/doodl-react-pdf";
const REACT_PDF_CSS = "react-pdf/dist/Page/TextLayer.css";
const TEXT_LAYER_CSS = `${NAME}/styles/text-layer.css`;

/** What is used of esbuild. It comes with tsup and is not a dependency of this package. */
interface Metafile {
  readonly inputs: Record<string, object>;
  readonly outputs: Record<string, { readonly imports: ReadonlyArray<{ readonly path: string; readonly external?: boolean }> }>;
}
interface Esbuild {
  build(options: object): Promise<{ metafile: Metafile }>;
}
const esbuild = createRequire(createRequire(import.meta.url).resolve("tsup/package.json"))("esbuild") as Esbuild;

/** A folder with the package as an app has it: its package.json and `dist`, and the packages that it needs beside it. */
let app: string;
let home: string;

beforeAll(async () => {
  app = await realpath(await mkdtemp(path.join(tmpdir(), "doodl-react-pdf-packed-")));
  home = path.join(app, "node_modules", NAME);
  await mkdir(home, { recursive: true });
  await cp(path.join(root, "package.json"), path.join(home, "package.json"));
  for (const dependency of ["@n-uf/doodl", "@n-uf/doodl-react", "react", "react-dom", "react-pdf", "pdfjs-dist"]) {
    await symlink(await realpath(path.join(root, "node_modules", dependency)), path.join(app, "node_modules", dependency), "dir");
  }
  // The package's own build, written strictly inside the temp `outDir` (independent of cwd and without touching workspace `dist/`).
  const outDir = path.join(home, "dist");
  const entry = Object.fromEntries(
    Object.entries((tsupConfig as Options).entry as Record<string, string>).map(([name, file]) => [name, path.join(root, file)]),
  );
  await buildPackage({
    ...(tsupConfig as Options),
    entry,
    tsconfig: path.join(root, "tsconfig.json"),
    config: false,
    dts: false,
    sourcemap: false,
    silent: true,
    outDir,
    async onSuccess() {
      await cp(path.join(root, "src/styles/text-layer.css"), path.join(outDir, "text-layer.css"));
    },
  });
}, 60_000);
afterAll(() => rm(app, { recursive: true, force: true }));

type From = "sources" | "built files";

/** The CSS files that a bundle of `code` reads, and the CSS that it leaves to be imported. */
async function cssOf(code: string, from: From, packages: "bundle" | "external"): Promise<{ inputs: string[]; imports: string[]; files: number }> {
  // Left out are the packages, but not this one: its entry is what is bundled.
  const leaveOut = {
    name: "leave-packages-out",
    setup(build: { onResolve(filter: { filter: RegExp }, call: (args: { path: string; kind: string; importer: string }) => object | undefined): void }) {
      build.onResolve({ filter: /^[^./]/ }, ({ path: id, importer }) => (path.isAbsolute(id) || importer === "<stdin>" ? undefined : { path: id, external: true }));
    },
  };
  const { metafile } = await esbuild.build({
    stdin: { contents: code, resolveDir: from === "sources" ? root : app, loader: "js" },
    absWorkingDir: app,
    conditions: from === "sources" ? ["@n-uf/source"] : [],
    plugins: packages === "external" ? [leaveOut] : [],
    bundle: true,
    metafile: true,
    write: false,
    outdir: "out",
    format: "esm",
    platform: "browser",
    target: "es2022",
    logLevel: "silent",
  });
  const isCss = (file: string): boolean => file.endsWith(".css");
  const inputs = Object.keys(metafile.inputs);
  const imports = Object.values(metafile.outputs).flatMap((output) => output.imports.filter(({ external }) => external).map((entry) => entry.path));
  return {
    inputs: inputs.filter(isCss).map((file) => path.basename(file)),
    imports: imports.filter(isCss),
    files: inputs.length,
  };
}

const everythingOf = (subpath: string): string => `export * from "${NAME}${subpath}";`;

describe.each<From>(["sources", "built files"])("in the %s", (from) => {
  it.each(["/unstyled", "/hooks", ""])(`"${NAME}%s" reads no CSS and imports none`, { timeout: 30_000 }, async (subpath) => {
    for (const packages of ["external", "bundle"] as const) {
      const { inputs, imports, files } = await cssOf(everythingOf(subpath), from, packages);
      expect({ inputs, imports }, packages).toEqual({ inputs: [], imports: [] });
      expect(files, packages).toBeGreaterThan(1);
    }
  });

  it(`"${NAME}/components" brings react-pdf's stylesheet and then its own`, { timeout: 30_000 }, async () => {
    // (the sources have their own by a relative path, the built file by its public name; both wrappers name them in order, with no Set deduplication)
    expect(await cssOf(everythingOf("/components"), from, "external")).toMatchObject(
      from === "sources"
        ? { inputs: ["text-layer.css"], imports: [REACT_PDF_CSS, REACT_PDF_CSS] }
        : { inputs: [], imports: [REACT_PDF_CSS, TEXT_LAYER_CSS, REACT_PDF_CSS, TEXT_LAYER_CSS] },
    );
    expect(await cssOf(everythingOf("/components"), from, "bundle")).toMatchObject({ inputs: ["TextLayer.css", "text-layer.css"], imports: [] });
  });

  // `sideEffects` in package.json is what keeps the stylesheets where an app takes one name.
  it.each([
    ["PdfAnnotationPage", "./src/components/pdf-annotation-page.tsx"],
    ["PdfAnnotationViewer", "./src/components/pdf-annotation-viewer.tsx"],
  ])("an app that imports only %s gets the stylesheets in order from /components, and none from /unstyled", { timeout: 30_000 }, async (name, wrapper) => {
    const code = (subpath: string): string => `import { ${name} } from "${NAME}${subpath}"; globalThis.view = ${name};`;
    expect((await cssOf(code("/components"), from, "bundle")).inputs).toEqual(["TextLayer.css", "text-layer.css"]);
    expect((await cssOf(code("/components"), from, "external")).imports).toEqual(
      from === "sources" ? [REACT_PDF_CSS, REACT_PDF_CSS] : [REACT_PDF_CSS, TEXT_LAYER_CSS, REACT_PDF_CSS, TEXT_LAYER_CSS],
    );
    if (from === "sources") {
      expect((await cssOf(`import "${wrapper}";`, "sources", "bundle")).inputs).toEqual(["TextLayer.css", "text-layer.css"]);
      expect(await cssOf(`import "${wrapper}";`, "sources", "external")).toMatchObject({ inputs: ["text-layer.css"], imports: [REACT_PDF_CSS] });
    }
    expect((await cssOf(code("/unstyled"), from, "bundle")).inputs).toEqual([]);
    expect((await cssOf(code("/unstyled"), from, "external")).imports).toEqual([]);
  });
});

describe("the stylesheet", () => {
  it("is in dist/ as it is in the sources, under both names", async () => {
    const source = await readFile(path.join(root, "src/styles/text-layer.css"), "utf8");
    expect(await readFile(path.join(home, "dist/text-layer.css"), "utf8")).toBe(source);
    expect(manifest.exports["./styles.css"]).toEqual({ "@n-uf/source": "./src/styles/text-layer.css", default: "./dist/text-layer.css" });
    expect(manifest.exports["./styles/text-layer.css"]).toEqual(manifest.exports["./styles.css"]);
  });

  it.each<From>(["sources", "built files"])("is what an app gets by its short name, from the %s", async (from) => {
    expect((await cssOf(`import "${NAME}/styles.css";`, from, "bundle")).inputs).toEqual(["text-layer.css"]);
  });
});

describe("package.json", () => {
  it("names the modules with a stylesheet as side effects, and not the entries without", () => {
    const patterns = manifest.sideEffects.map((glob) => glob.replace("**/", ""));
    for (const name of ["pdf-annotation-page", "pdf-annotation-viewer"]) {
      for (const extension of ["tsx", "js", "mjs", "cjs"]) expect(patterns).toContain(`${name}.${extension}`);
    }
    expect(patterns).toEqual(expect.arrayContaining(["*.css", "components.mjs", "components.cjs"]));
    expect(patterns.filter((pattern) => /unstyled|hooks|core|chunk|index/.test(pattern))).toEqual([]);
  });
});

describe("in Node, without a page", () => {
  const HELPERS = ["ANNOTATION_TYPE_ICONS", "ANNOTATION_TYPE_LABELS", "ANNOTATION_TYPE_ORDER", "compareAnnotationTypes", "getAnnotationDisplayInfo", "getAnnotationType"];

  it("the main entries load with `import` and with `require`, and share the helpers for annotation types", async () => {
    // The seventh name, `AnnotationDisplayInfo`, is a type: api.txt has it as doodl-react's.
    const code = /* js */ `
      import { createRequire } from "node:module";
      const require = createRequire(import.meta.url);
      const page = ["window", "document"].filter((name) => name in globalThis);
      const load = { import: (id) => import(id), require: async (id) => require(id) };
      const shared = {};
      for (const [how, get] of Object.entries(load)) {
        const [react, pdf] = [await get("@n-uf/doodl-react"), await get("${NAME}")];
        shared[how] = ${JSON.stringify(HELPERS)}.filter((name) => react[name] !== undefined && react[name] === pdf[name]);
      }
      console.log(JSON.stringify({ page, shared, after: ["window", "document"].filter((name) => name in globalThis) }));
    `;
    const { stdout } = await run(process.execPath, ["--input-type=module", "--eval", code], { cwd: app });
    expect(JSON.parse(stdout)).toEqual({ page: [], shared: { import: HELPERS, require: HELPERS }, after: [] });
    expect(await readFile(path.join(root, "api.txt"), "utf8")).toContain("\ntype AnnotationDisplayInfo <- @n-uf/doodl-react\n");
  });
});
