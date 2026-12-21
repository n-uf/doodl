// Build the demo into `dist/`, a static folder that works under any base path (every address in the page is relative).
//
//   pnpm --filter @n-uf/doodl-notes-demo build
//
// The scripts are bundled from the source of the sibling packages, the way their `try` scripts do it (the
// `@n-uf/source` condition: the core is read from its TypeScript, so no package build is needed first), minified:
// - `embed.js`: the script-tag entry of doodl-notes (`src/embed.ts`), with the drawing engine;
// - `anywhere.js`: its "Use on another site" add-on (`src/anywhere.ts`);
// - `live.js` (a module) and its chunks: the script-tag entry of doodl-notes-live. Like the package's own build, it is
//   split, so the code that connects to the relays is a chunk that loads only when a session starts.
// Then the page itself, from `site/`, is copied next to them.
import { cp, mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "tsup";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const packages = join(root, "..");
export const dist = join(root, "dist");
const site = join(root, "site");

/** One tsup build with the options the siblings use for a script-tag file. */
async function bundle(entry, format, extra = {}) {
  await build({
    entry,
    outDir: dist,
    format: [format],
    platform: "browser",
    target: "es2022",
    minify: true,
    sourcemap: false,
    clean: false,
    dts: false,
    silent: true,
    config: false,
    noExternal: [/.*/],
    esbuildOptions(options) {
      options.conditions = ["@n-uf/source", "module", "browser", "import"];
    },
    outExtension: () => ({ js: ".js" }),
    ...extra,
  });
}

export async function buildDemo() {
  await rm(dist, { recursive: true, force: true });
  await mkdir(dist, { recursive: true });
  await bundle({ embed: join(packages, "doodl-notes/src/embed.ts"), anywhere: join(packages, "doodl-notes/src/anywhere.ts") }, "iife", { treeshake: true });
  await bundle({ live: join(packages, "doodl-notes-live/src/live.ts") }, "esm", { splitting: true });
  await cp(site, dist, { recursive: true });
  return dist;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await buildDemo();
  console.log(`doodl-notes demo built: ${dist}`);
}
