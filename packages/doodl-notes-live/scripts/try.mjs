// Try a live session on the fixture pages of doodl-notes, locally.
//
//   pnpm --filter @n-uf/doodl-notes-live try            # build first: pnpm --filter @n-uf/doodl-notes-live build
//   pnpm --filter @n-uf/doodl-notes-live try -- --port 5331
//
// It serves the pages of doodl-notes' own try script with `live.js` added to each (and `anywhere.js`, "Use on another
// site"). The browsers are introduced by the public relays. Open the page in two browsers (or a normal and a private
// window): press Live in the notes bar in one, and open the link it copied in the other.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startTry } from "../../doodl-notes/scripts/try.mjs";

const dist = join(dirname(fileURLToPath(import.meta.url)), "../dist");

export async function startLiveTry({ port = 5331 } = {}) {
  const pages = await startTry();
  const server = createServer(async (req, res) => {
    const { pathname, search } = new URL(req.url ?? "/", "http://x");
    try {
      if (pathname.startsWith("/live/")) {
        res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" });
        return res.end(await readFile(join(dist, basename(pathname))));
      }
      const from = await fetch(new URL(pathname + search, pages.url));
      const type = from.headers.get("content-type") ?? "text/plain";
      let body = await from.text();
      if (type.startsWith("text/html")) body = body.replace("</body>", '<script type="module" src="/live/live.js"></script><script type="module">import "/live/live.js"; document.body.append(Object.assign(document.createElement("script"), { src: "/anywhere.js" }))</script></body>');
      res.writeHead(from.status, { "content-type": type, "cache-control": "no-store" }).end(body);
    } catch (error) {
      res.writeHead(500).end(String(error));
    }
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(port, "127.0.0.1", resolve));
  return { url: `http://localhost:${port}/`, close: () => Promise.all([pages.close(), new Promise((done) => server.close(done))]) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const flag = process.argv.indexOf("--port");
  const { url } = await startLiveTry(flag > -1 ? { port: Number(process.argv[flag + 1]) } : {});
  console.log(`doodl-notes with live sessions: ${url}`);
}
