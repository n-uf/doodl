// Try the overlay on the fixture page, locally.
//
//   pnpm --filter @n-uf/doodl-notes try          # build, serve, print the URL
//   pnpm --filter @n-uf/doodl-notes try -- --port 5321
//
// Builds `src/__browser__/overlay-fixture/entry.ts` into an IIFE bundle
// (`node_modules/.cache/doodl-notes-try/overlay.js`, with the core bundled in from its source, so no core
// build is needed first) and serves it with the fixture page on a free port in
// 5320-5329. Stop it with Ctrl-C. The e2e test imports `startTry` from here.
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

export async function buildFixture() {
  await build({
    entry: { overlay: join(fixtureDir, "entry.ts") },
    outDir,
    format: ["iife"],
    platform: "browser",
    target: "es2022",
    minify: false,
    sourcemap: false,
    clean: false,
    dts: false,
    silent: true,
    config: false,
    noExternal: [/.*/],
    esbuildOptions(options) {
      // Bundle the core from its TypeScript source: no `pnpm build` of the core first.
      options.conditions = ["@n-uf/source", "module", "browser", "import"];
    },
    outExtension: () => ({ js: ".js" }),
  });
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

/** Build, then serve on the first free port (or `port`). Resolves `{ url, close }`. */
export async function startTry({ port } = {}) {
  await buildFixture();
  const server = createServer(async (req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    try {
      if (path === "/" || path === "/index.html") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(await readFile(join(fixtureDir, "index.html")));
      } else if (path === "/hostile.html") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(await readFile(join(fixtureDir, "hostile.html")));
      } else if (path === "/overlay.js") {
        res.writeHead(200, { "content-type": "text/javascript; charset=utf-8" });
        res.end(await readFile(join(outDir, "overlay.js")));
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
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const flag = process.argv.indexOf("--port");
  const port = flag > -1 ? Number(process.argv[flag + 1]) : undefined;
  const { url } = await startTry({ port });
  console.log(`doodl-notes overlay fixture: ${url}`);
  console.log("Press Alt+Shift+D (or the launcher button) to draw; Escape leaves. Ctrl-C stops the server.");
}
