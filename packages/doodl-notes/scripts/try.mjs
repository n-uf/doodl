// Try the overlay on the fixture pages, locally.
//
//   pnpm --filter @n-uf/doodl-notes try          # build, serve, print the URLs
//   pnpm --filter @n-uf/doodl-notes try -- --port 5321
//
// Builds two bundles into `node_modules/.cache/doodl-notes-try`, with the core bundled in from its source (so no
// core build is needed first):
// - `embed.js`: the real script-tag entry (`src/embed.ts`), minified like the one the package ships;
// - `overlay.js`: `mount` and `unmount` as `window.doodlNotesApi`, for pages and tests that mount by hand.
// It serves them with the fixture pages on a free port in 5320-5329. Stop it with Ctrl-C.
// The e2e tests import `startTry` from here.
//
// Pages: `/` (the pricing page; `?nomount` serves it without the script tag), `/animated.html` (a marquee and a
// carousel animating inline styles), `/spa/`, `/spa/pricing`, `/spa/about` (one document, routed with
// history.pushState), `/hostile.html` (hostile page CSS), `/panel.html` (a scrolling panel, sticky bars, fields, a
// paragraph that reflows), `/hash.html` (a hash-routed app: `#/pricing`, `#/about`; `?routerfirst` loads the router
// before the overlay), `/inputs.html` (every kind of field the site types into, with the site's own key handlers;
// `?keys=off` sets `data-keys="off"` on the script tag).
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "tsup";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fixtureDir = join(root, "src/__browser__/overlay-fixture");
// Under node_modules: ignored by git, and never part of the published `dist`.
const outDir = join(root, "node_modules/.cache/doodl-notes-try");

export const PORTS = [5320, 5321, 5322, 5323, 5324, 5325, 5326, 5327, 5328, 5329];

/**
 * Test switch of engine stage 6a: with `DOODL_FACADE=next` the bundles get the core's entry with `createDoodl` on the
 * facade on the document (`createDoodlNext`, the core's `notes-core-entry.ts`) for `@n-uf/doodl`, so the e2e suite runs
 * the overlay on it before stage 6b swaps `createDoodl` itself. Goes with 6b.
 */
const NEXT_FACADE = process.env.DOODL_FACADE === "next";
const nextFacadeEntry = join(root, "..", "doodl", "src", "__tests__", "facade-parity", "notes-core-entry.ts");
const nextFacadePlugin = {
  name: "doodl-next-facade",
  setup(build) {
    build.onResolve({ filter: /^@n-uf\/doodl$/ }, () => ({ path: nextFacadeEntry }));
  },
};

async function bundle(name, entry, minify) {
  await build({
    entry: { [name]: entry },
    outDir,
    format: ["iife"],
    platform: "browser",
    target: "es2022",
    minify,
    sourcemap: false,
    clean: false,
    dts: false,
    silent: true,
    config: false,
    noExternal: [/.*/],
    esbuildPlugins: NEXT_FACADE ? [nextFacadePlugin] : [],
    esbuildOptions(options) {
      // Bundle the core from its TypeScript source: no `pnpm build` of the core first.
      options.conditions = ["@n-uf/source", "module", "browser", "import"];
    },
    outExtension: () => ({ js: ".js" }),
  });
}

export async function buildFixture() {
  await bundle("overlay", join(fixtureDir, "entry.ts"), false);
  await bundle("embed", join(root, "src/embed.ts"), true);
}

const PAGES = {
  "/": "index.html",
  "/index.html": "index.html",
  "/hostile.html": "hostile.html",
  "/animated.html": "animated.html",
  "/panel.html": "panel.html",
  "/hash.html": "hash.html",
  "/inputs.html": "inputs.html",
};

/** Build, then serve on the first free port (or `port`). Resolves `{ url, close, requests }`; `requests` logs every request (its URL and Referer). */
export async function startTry({ port } = {}) {
  await buildFixture();
  const requests = [];
  const server = createServer(async (req, res) => {
    requests.push({ url: req.url ?? "", referer: req.headers.referer ?? "" });
    const url = new URL(req.url ?? "/", "http://x");
    const path = url.pathname;
    try {
      const page = PAGES[path] ?? (path === "/spa" || path.startsWith("/spa/") ? "spa.html" : undefined);
      if (page) {
        let html = (await readFile(join(fixtureDir, page))).toString("utf8");
        // ?nomount: the same page with a script tag that does nothing instead of the embed one (the baseline for
        // the idle checks: the page has the same elements, and no overlay).
        if (url.searchParams.has("nomount")) html = html.replace('<script src="/embed.js"', '<script src="/overlay.js"');
        // ?position=top-left: the script tag carries data-position (the corner the dock starts in).
        const position = url.searchParams.get("position");
        if (position && /^[a-z-]{1,20}$/.test(position)) html = html.replace('<script src="/embed.js"', `<script src="/embed.js" data-position="${position}"`);
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        res.end(html);
      } else if (path === "/overlay.js" || path === "/embed.js") {
        res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" });
        res.end(await readFile(join(outDir, path.slice(1))));
      } else if (path === "/router.js") {
        res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" });
        res.end(await readFile(join(fixtureDir, "hash-router.js")));
      } else {
        res.writeHead(404).end("not found");
      }
    } catch (error) {
      res.writeHead(500).end(String(error));
    }
  });
  let bound;
  for (const candidate of port ? [port] : PORTS) {
    try {
      await listen(server, candidate);
      bound = candidate;
      break;
    } catch (error) {
      if (error?.code !== "EADDRINUSE") throw error;
    }
  }
  if (!bound) throw new Error("no free port in 5320-5329");
  return {
    url: `http://127.0.0.1:${bound}/`,
    requests,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", reject);
      resolve();
    });
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const flag = process.argv.indexOf("--port");
  const port = flag > -1 ? Number(process.argv[flag + 1]) : undefined;
  const { url } = await startTry({ port });
  console.log(`doodl-notes overlay fixture: ${url}`);
  console.log(`  single-page app:  ${url}spa/pricing    animated styles: ${url}animated.html`);
  console.log("Press Alt+Shift+D (or the Add a note button) to draw; Escape leaves. Ctrl-C stops the server.");
}
