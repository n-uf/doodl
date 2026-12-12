import { defineConfig } from "tsup";

// Two builds side by side (`pnpm build` clears `dist` first): the library, and `live.js` for a script tag. Both are
// split, so the code that connects is a file of its own that loads when a session starts.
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
    entry: { live: "src/live.ts" },
    format: ["esm"],
    platform: "browser",
    target: "es2022",
    dts: false,
    clean: false,
    minify: true,
    splitting: true,
    noExternal: [/.*/],
    outExtension: () => ({ js: ".js" }),
  },
]);
