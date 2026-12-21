// Build the demo, then serve `dist/` on a free port, for local tries.
//
//   pnpm --filter @n-uf/doodl-notes-demo serve            # (or `try`) a free port from 5350 up
//   pnpm --filter @n-uf/doodl-notes-demo serve -- --port 5351 --base /demo/
//
// A plain static server: no rewrites, no headers beyond the content type. `--base /demo/` serves the same folder under
// that path (what the site does), to check that nothing depends on the root. The e2e test imports `startDemo`.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { buildDemo } from "./build.mjs";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

/**
 * Build (unless `build` is false), then serve on `port` or the first free one from 5350 to 5369. Resolves `{ url, requests, close }`; `requests` logs every request's URL.
 * @param {{ port?: number, base?: string, build?: boolean }} [options]
 * @returns {Promise<{ url: string, requests: string[], close(): Promise<void> }>}
 */
export async function startDemo({ port, base = "/", build = true } = {}) {
  const dist = build ? await buildDemo() : join(import.meta.dirname, "../dist");
  const requests = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    requests.push(req.url ?? "");
    if (!url.pathname.startsWith(base)) return void res.writeHead(404).end("not found");
    let path = normalize(decodeURIComponent(url.pathname.slice(base.length)));
    if (path.startsWith("..")) return void res.writeHead(404).end("not found");
    if (path === "." || path.endsWith("/")) path = join(path, "index.html");
    try {
      const body = await readFile(join(dist, path));
      res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream", "cache-control": "no-store" }).end(body);
    } catch {
      res.writeHead(404).end("not found");
    }
  });
  let bound;
  for (const candidate of port ? [port] : Array.from({ length: 20 }, (_, i) => 5350 + i)) {
    try {
      await new Promise((resolve, reject) => server.once("error", reject).listen(candidate, "127.0.0.1", () => resolve(server.off("error", reject))));
      bound = candidate;
      break;
    } catch (error) {
      if (error?.code !== "EADDRINUSE") throw error;
    }
  }
  if (!bound) throw new Error("no free port in 5350-5369");
  return {
    url: `http://127.0.0.1:${bound}${base}`,
    requests,
    close: () => new Promise((resolve) => server.close(() => resolve(undefined))),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const value = (flag) => (process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag) + 1] : undefined);
  const { url } = await startDemo({ port: value("--port") ? Number(value("--port")) : undefined, base: value("--base") ?? "/" });
  console.log(`doodl-notes demo: ${url}`);
  console.log("Press + or Alt+Shift+D to add a note; Ctrl-C stops the server.");
}
