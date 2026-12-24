// Build the demo into `dist/`, a static folder that works under any base path (every address in the page is relative).
//
//   pnpm --filter @n-uf/doodl-notes-demo build
//
// The scripts are bundled from the source of the sibling packages, the way their `try` scripts do it (the
// `@n-uf/source` condition: the core is read from its TypeScript, so no package build is needed first), minified:
// - `doodl-notes.js`: the script-tag entry of doodl-notes (`src/doodl-notes.ts`), with the drawing engine;
// - `doodl-notes-anywhere.js`: its "Use on another site" add-on (`src/doodl-notes-anywhere.ts`);
// - `doodl-notes-live.js` (a module) and its chunks: the script-tag entry of doodl-notes-live. Like the package's own
//   build, it is split, so the code that connects to the relays is a chunk that loads only when a session starts.
// Then the page itself, from `site/`, is copied next to them.
import { existsSync, realpathSync } from "node:fs";
import { cp, mkdir, readFile, readdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "tsup";
import { signScripts } from "../../../scripts/sign-scripts.mjs";
import { minifyAgain } from "../../doodl-notes/scripts/minify-again.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const packages = join(root, "..");
export const dist = join(root, "dist");
const site = join(root, "site");

/**
 * One tsup build of a sibling's script-tag files, with the options it uses itself (its name in the first line too).
 * `passes` are plugins for the finished file, and run before it is signed.
 */
async function bundle(sibling, entry, format, extra = {}, passes = []) {
  const manifest = JSON.parse(await readFile(join(packages, sibling, "package.json"), "utf8"));
  await build({
    esbuildPlugins: [...passes, signScripts(manifest)],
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
      // As in doodl-notes-live's own build (only a split build has chunks).
      options.chunkNames = "doodl-notes-[name]-[hash]";
    },
    outExtension: () => ({ js: ".js" }),
    ...extra,
  });
}

export async function buildDemo() {
  await rm(dist, { recursive: true, force: true });
  await mkdir(dist, { recursive: true });
  // (Two builds, as in the package's own: only `doodl-notes.js` gets the second minifying pass.)
  await bundle("doodl-notes", { "doodl-notes": join(packages, "doodl-notes/src/doodl-notes.ts") }, "iife", {}, [minifyAgain()]);
  await bundle("doodl-notes", { "doodl-notes-anywhere": join(packages, "doodl-notes/src/doodl-notes-anywhere.ts") }, "iife");
  await bundle("doodl-notes-live", { "doodl-notes-live": join(packages, "doodl-notes-live/src/doodl-notes-live.ts") }, "esm", { splitting: true });
  await cp(site, dist, { recursive: true });
  // Fail loudly rather than leave a folder the site would copy half-empty.
  for (const file of ["index.html", "styles.css", "page.js", "doodl-notes.js", "doodl-notes-live.js", "doodl-notes-anywhere.js", "example-notes.json"]) {
    if (!existsSync(join(dist, file))) throw new Error(`doodl-notes-demo build: dist/${file} is missing`);
  }
  // doodl-notes-live.js is split: the code that connects is a chunk next to it, and without it a session could not start.
  if (!(await readdir(dist)).some((name) => /^doodl-notes-room-.+\.js$/.test(name))) throw new Error("doodl-notes-demo build: dist has no doodl-notes-room-*.js chunk");
  return dist;
}

/** Is this file the one `node` was started with? Also through a symlink, and with spaces or other characters that a path writes differently from a URL. */
export const isMain = (url) => {
  try {
    return !!process.argv[1] && url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    // argv[1] is not a file (a REPL, `-e`, a test runner's name): this module was imported.
    return false;
  }
};

if (isMain(import.meta.url)) {
  await buildDemo();
  console.log(`doodl-notes demo built: ${dist}`);
}
