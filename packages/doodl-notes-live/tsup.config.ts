import { defineConfig } from "tsup";
import { signScripts } from "../../scripts/sign-scripts.mjs";
import manifest from "./package.json";

// Two builds side by side (`pnpm build` clears `dist` first): the library, and `doodl-notes-live.js` for a script tag. Both
// are split, so the code that connects is a file of its own that loads when a session starts.
export default defineConfig([
  {
    entry: { index: "src/index.ts" },
    format: ["esm"],
    dts: true,
    clean: false,
    sourcemap: true,
    splitting: true,
    external: ["@n-uf/doodl-notes", "@trystero-p2p/nostr"],
    outExtension: () => ({ js: ".mjs" }),
  },
  {
    entry: { "doodl-notes-live": "src/doodl-notes-live.ts" },
    format: ["esm"],
    platform: "browser",
    target: "es2022",
    dts: false,
    clean: false,
    minify: true,
    splitting: true,
    noExternal: [/.*/],
    // (The room file has Trystero in it, so it begins with that licence too.)
    esbuildPlugins: [signScripts(manifest)],
    esbuildOptions(options) {
      // A site copies the chunks next to its other files, so their names say whose they are too.
      options.chunkNames = "doodl-notes-[name]-[hash]";
    },
    outExtension: () => ({ js: ".js" }),
  },
]);
