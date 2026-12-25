import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { defineConfig, type Options } from "tsup";

type EsbuildPlugin = NonNullable<Options["esbuildPlugins"]>[number];

/** One entry per subpath of `exports`: `src/entries/<name>.ts` is `dist/<name>`. */
const ENTRIES = ["index", "shapes", "render", "models", "text-layer", "history", "keyboard", "effects", "export", "state"];

/**
 * (Every path starts at this file's folder, so the code is the same whatever folder the build is started in. The types
 * need one from which tsup can find `typescript`, as any package's here.)
 */
const ROOT = import.meta.dirname;
const SRC = path.join(ROOT, "src");

/** It has only types, and every import of it is an `import type`: as a module it would be an empty file. */
const TYPES_ONLY = "contracts.ts";

/** Where a file of src/ is in dist/, without its extension: an entry at the top, every other module in its own folder. */
const outputOf = (file: string): string =>
  path
    .relative(SRC, file)
    .replaceAll(path.sep, "/")
    .replace(/^entries\//, "")
    .replace(/\.ts$/, "");

/** Every module of src/ that has code, without the tests. */
const listModules = (): string[] =>
  readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && !file.split(path.sep).includes("__tests__") && file !== TYPES_ONLY)
    .map((file) => path.join(SRC, file));

/**
 * The ES modules: one .mjs for each source file, not a bundle for each entry. An app's bundler splits by file, so
 * a tool that the app imports later goes into a chunk of its own; in one file with the rest it could not.
 *
 * Each import between the files is left as an import and gets the path and the extension of the built file: Node adds
 * none by itself. (esbuild's `bundle: false` would leave them as they are in the source, `"../kernel/schema"`.)
 */
const oneFilePerModule: EsbuildPlugin = {
  name: "one-file-per-module",
  setup(build) {
    const options = build.initialOptions;
    // (not `format`: tsup makes the CommonJS files from ES modules)
    if (options.outExtension?.[".js"] !== ".mjs") return;
    options.entryPoints = Object.fromEntries(listModules().map((file) => [outputOf(file), file]));
    options.splitting = false;
    build.onResolve({ filter: /^\.\.?(\/|$)/ }, ({ kind, path: specifier, importer, resolveDir }) => {
      if (kind === "entry-point") return undefined;
      const target = path.resolve(resolveDir, specifier);
      const file = [`${target}.ts`, path.join(target, "index.ts"), target].find((candidate) => candidate.endsWith(".ts") && existsSync(candidate));
      if (!file) return { errors: [{ text: `no module "${specifier}" for ${importer}` }] };
      const from = path.posix.dirname(outputOf(importer));
      const to = path.posix.relative(from, outputOf(file));
      return { path: `${to.startsWith(".") ? to : `./${to}`}.mjs`, external: true };
    });
  },
};

export default defineConfig({
  entry: Object.fromEntries(ENTRIES.map((name) => [name, path.join(SRC, "entries", `${name}.ts`)])),
  outDir: path.join(ROOT, "dist"),
  tsconfig: path.join(ROOT, "tsconfig.json"),
  format: ["esm", "cjs"],
  dts: true,
  clean: true,
  sourcemap: true,
  // Of the CommonJS files only: code two entries share goes into a chunk of its own, so an app that uses both has it once.
  splitting: true,
  treeshake: true,
  esbuildPlugins: [oneFilePerModule],
  esbuildOptions(options) {
    // (The chunks' names are made from the paths of their files, which esbuild takes from here.)
    options.absWorkingDir = ROOT;
  },
  outExtension: ({ format }) => ({
    js: format === "esm" ? ".mjs" : ".cjs",
  }),
});
