import { defineConfig, type Options } from "tsup";
import { signScripts } from "../../scripts/sign-scripts.mjs";
import manifest from "./package.json";

/** A file for a plain <script> tag: one minified IIFE with everything in it, that says whose it is in its first line. */
const script = {
  format: ["iife"],
  platform: "browser",
  target: "es2022",
  dts: false,
  clean: false,
  sourcemap: false,
  minify: true,
  noExternal: ["@n-uf/doodl"],
  esbuildPlugins: [signScripts(manifest)],
  outExtension: () => ({ js: ".js" }),
} satisfies Options;

// `pnpm build` clears `dist` first (`rm -rf dist && tsup`): the configs below run side by side, so none may clean.
// (Four: the library, the React wrapper, and the two script files.)
export default defineConfig([
  {
    // The library: ESM and CJS, the core stays an external dependency.
    entry: { index: "index.ts", format: "src/format.ts" },
    format: ["esm", "cjs"],
    dts: true,
    clean: false,
    sourcemap: true,
    external: ["@n-uf/doodl"],
    outExtension: ({ format }) => ({
      js: format === "esm" ? ".mjs" : ".cjs",
    }),
  },
  {
    // `./react`: the wrapper only. It loads the overlay with a dynamic `import()`, and that import must reach the
    // library's own built entry (`index.mjs` / `index.cjs`, next to it) rather than a copy of the overlay bundled into
    // the wrapper, so the wrapper stays tiny and the overlay is one file for the app. `react` stays external.
    // (The "use client" directive of the source stays at the top of both outputs.)
    entry: { react: "src/react.ts" },
    format: ["esm", "cjs"],
    dts: true,
    clean: false,
    sourcemap: true,
    splitting: false,
    external: ["react", "@n-uf/doodl"],
    esbuildPlugins: [
      {
        name: "overlay-from-the-built-entry",
        setup(build) {
          const extension = build.initialOptions.format === "cjs" ? "cjs" : "mjs";
          build.onResolve({ filter: /^\.\/overlay$/ }, () => ({ path: `./index.${extension}`, external: true }));
        },
      },
    ],
    outExtension: ({ format }) => ({
      js: format === "esm" ? ".mjs" : ".cjs",
    }),
  },
  {
    // `dist/doodl-notes-anywhere.js`: the add-on for a tag next to doodl-notes.js.
    entry: { "doodl-notes-anywhere": "src/doodl-notes-anywhere.ts" },
    ...script,
  },
  {
    // `dist/doodl-notes.js`: one IIFE for a plain <script> tag, with the core bundled in (named imports only, so esbuild
    // drops the unused parts of the core) and minified.
    // (No `treeshake`: that is a second pass, by Rollup, which writes esbuild's minified code out again a little longer.)
    entry: { "doodl-notes": "src/doodl-notes.ts" },
    ...script,
    esbuildOptions(options) {
      // The private members of the core's classes (`_view`, `_onStart`, …) get short names: everything that uses them is in
      // this one file. It takes 1.2 kB off its gzip size. (A name with two underscores, a framework's, is left alone.)
      options.mangleProps = /^_[a-z]/;
    },
  },
]);
