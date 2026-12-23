// Serves the ImageAnnotation example on localhost (Vite, from the package's sources).
//
//   node packages/doodl-react/fixtures/image-annotation/serve.mjs [port]
//
// then open http://127.0.0.1:<port>/ (default port 5320). Stop it with Ctrl+C
// (or kill the PID / the port's listener, nothing else).
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createViteServer } from "vitest/node";

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.argv[2] ?? 5320);

const server = await createViteServer({
  root,
  configFile: false,
  // The workspace packages resolve to their TypeScript sources: no build needed.
  resolve: {
    conditions: ["@n-uf/source", "module", "browser", "development|production"],
  },
  optimizeDeps: {
    include: ["react", "react/jsx-dev-runtime", "react-dom", "react-dom/client"],
  },
  server: {
    host: "127.0.0.1",
    port,
    strictPort: true,
    fs: { allow: [path.resolve(root, "../../../..")] },
  },
});
await server.listen();
server.printUrls();
