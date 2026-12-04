import { defineConfig } from "tsup";

// `pnpm build` clears `dist` first (`rm -rf dist && tsup`): the two configs below run side by side, so
// neither may clean.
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
    // `dist/embed.js`: one IIFE for a plain <script> tag, with the core bundled in (named imports only,
    // so unused parts of the core are dropped) and minified.
    entry: { embed: "src/embed.ts" },
    format: ["iife"],
    platform: "browser",
    target: "es2022",
    dts: false,
    clean: false,
    sourcemap: false,
    minify: true,
    treeshake: true,
    noExternal: ["@n-uf/doodl"],
    outExtension: () => ({ js: ".js" }),
  },
]);
