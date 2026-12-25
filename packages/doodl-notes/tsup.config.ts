import { defineConfig, type Options } from "tsup";
import { signScripts } from "../../scripts/sign-scripts.mjs";
import manifest from "./package.json";
import { minifyAgain } from "./scripts/minify-again.mjs";

/** A file for a plain <script> tag: one minified IIFE with everything in it, that says whose it is in its first line. */
export const script = {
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

// `pnpm build` makes `src/overlay-css.ts` of `src/overlay.css` and clears `dist` first: the configs below run side by side, so none may clean.
// (Four: the library, the two entries that load it later, and two script files. The third, `doodl-notes.loader.js`, has the hash
// of `doodl-notes.js` in it, so it is built after these: `tsup.loader.config.ts`.)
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
    // `./react`: the wrapper only, and `./lazy`: the button that loads the rest. They load the overlay with a dynamic
    // `import()`, and that import must reach the library's own built entry (`index.mjs` / `index.cjs`, next to them) rather
    // than a copy of the overlay bundled into them, so they stay small and the overlay is one file for the app. In the same
    // way the wrapper's `lazy` reaches `lazy.mjs` / `lazy.cjs`. `react` stays external.
    // (The "use client" directive of the source stays at the top of both outputs.)
    entry: { react: "src/react.ts", lazy: "src/lazy.ts" },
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
          build.onResolve({ filter: /^\.\/lazy$/ }, () => ({ path: `./lazy.${extension}`, external: true }));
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
    esbuildPlugins: [minifyAgain(), signScripts(manifest)],
  },
]);
