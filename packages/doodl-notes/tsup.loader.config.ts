import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { defineConfig } from "tsup";
import { signScripts } from "../../scripts/sign-scripts.mjs";
import manifest from "./package.json";
import { minifyAgain } from "./scripts/minify-again.mjs";
import { script } from "./tsup.config";

/**
 * `dist/doodl-notes.loader.js`, with the integrity hash of `dist/doodl-notes.js` in it. A build of its own, after the other
 * (`pnpm build` runs the two in turn, in this folder): the configs of one file are built side by side, and this one has to
 * read the finished script. It fails when that is not there.
 */
export default defineConfig(() => ({
  ...script,
  entry: { "doodl-notes.loader": "src/doodl-notes-loader.ts" },
  define: { __DOODL_NOTES_INTEGRITY__: JSON.stringify(`sha384-${createHash("sha384").update(readFileSync("dist/doodl-notes.js")).digest("base64")}`) },
  esbuildPlugins: [minifyAgain(), signScripts(manifest)],
}));
