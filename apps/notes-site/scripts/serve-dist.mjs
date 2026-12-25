// The built site over HTTP, on this machine only: the one way every check serves it. A plain static server: no
// rewrites, no redirects (vercel.json's are Vercel's to do), so an address that has no file is a 404.
//
// In a script: `const site = await serveDist()`, then `site.url` and `site.close()`. For a program that takes the
// address as its argument: `node scripts/serve-dist.mjs -- <program> [args…]` runs it with the address added at the
// end, closes the server when it ends and leaves with its exit code. With no program it prints the address and serves.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const DIST = join(dirname(fileURLToPath(import.meta.url)), "../dist");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

/** @returns {Promise<{ url: string, close: () => Promise<void> }>} */
export async function serveDist(root = DIST) {
  await stat(join(root, "index.html")).catch(() => {
    throw new Error(`serve-dist: ${root} has no index.html; build the site first`);
  });
  const server = createServer(async (request, response) => {
    let path = normalize(join(root, decodeURIComponent(new URL(request.url ?? "/", "http://site").pathname)));
    if (path !== root && !path.startsWith(root + sep)) return void response.writeHead(403).end();
    if (path.endsWith(sep) || path === root) path = join(path, "index.html");
    try {
      const body = await readFile(path);
      response.writeHead(200, { "Content-Type": TYPES[extname(path)] ?? "application/octet-stream" }).end(body);
    } catch {
      response.writeHead(404, { "Content-Type": "text/plain" }).end("not found");
    }
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", () => done(undefined)));
  const address = /** @type {import("node:net").AddressInfo} */ (server.address());
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((done) => { server.closeAllConnections(); server.close(() => done()); }),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const site = await serveDist();
  const [program, ...args] = process.argv.slice(process.argv.indexOf("--") < 0 ? process.argv.length : process.argv.indexOf("--") + 1);
  if (!program) console.log(site.url);
  else {
    const child = spawn(program, [...args, `${site.url}/`], { stdio: "inherit" });
    child.on("error", (error) => {
      console.error(error.message);
      process.exit(127);
    });
    child.on("exit", (code, signal) => void site.close().then(() => process.exit(signal ? 1 : code)));
  }
}
