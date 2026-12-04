// The React entry (`@n-uf/doodl-notes/react`) in two small real apps, built from source, for the tests:
//
//   - a Vite app   (src/__react-fixtures__/vite-app): dev server, and a production build;
//   - a Next app   (src/__react-fixtures__/next-app): `next dev` (App Router, the component used in a server layout).
//
// Neither app is a workspace member (they have no package.json); they resolve react, react-dom, vite and next from
// this package's devDependencies. `@n-uf/doodl-notes/react` is aliased to a build of `src/react.ts` that has the shape
// of the shipped one: the wrapper `react.js`, and the overlay (with the core, from its source) as the chunk that its
// `import()` loads. So a build of an app can tell whether that chunk was kept.
//
// Used by `src/__e2e__/react.e2e.test.ts` and `src/__tests__/react-production.test.ts`.
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "tsup";
import { build as viteBuild, createServer } from "vite";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cache = join(root, "node_modules/.cache");
export const REACT_ENTRY_DIR = join(cache, "doodl-notes-react-entry");
export const viteRoot = join(root, "src/__react-fixtures__/vite-app");
export const nextRoot = join(root, "src/__react-fixtures__/next-app");

/** Build `src/react.ts` like the shipped one: react external, the overlay a separate chunk, `process.env.NODE_ENV` left for the app's bundler. */
export async function buildReactEntry() {
  await build({
    entry: { react: join(root, "src/react.ts") },
    outDir: REACT_ENTRY_DIR,
    format: ["esm"],
    // Neutral, not browser: esbuild would replace `process.env.NODE_ENV` itself for the browser, and the app's bundler must see it.
    platform: "neutral",
    target: "es2022",
    splitting: true,
    minify: false,
    sourcemap: false,
    clean: true,
    dts: false,
    silent: true,
    config: false,
    external: ["react"],
    // The core from its TypeScript source: no `pnpm build` of the core first.
    noExternal: [/^@n-uf\//],
    esbuildOptions(options) {
      options.conditions = ["@n-uf/source", "module", "browser", "import"];
    },
    outExtension: () => ({ js: ".js" }),
  });
}

/** A Vite dev server on the app. Resolves `{ url, close }`. */
export async function startVite({ port } = {}) {
  await buildReactEntry();
  const server = await createServer({
    configFile: join(viteRoot, "vite.config.mjs"),
    logLevel: "error",
    server: { host: "127.0.0.1", port, strictPort: Boolean(port) },
  });
  await server.listen();
  const address = server.httpServer?.address();
  const bound = typeof address === "object" && address ? address.port : port;
  return { url: `http://127.0.0.1:${bound}/`, close: () => server.close() };
}

/**
 * A production build of the Vite app with its default settings (`<DoodlNotes />` with no props): resolves
 * `{ dir, files, close }`, where `files` is every output file with its text and `close` removes the folder.
 */
export async function buildViteProduction({ development = false } = {}) {
  await buildReactEntry();
  const dir = await mkdtemp(join(tmpdir(), "doodl-notes-vite-"));
  // A production build, whatever runs this (vitest sets NODE_ENV to "test", and Vite would put that in the bundle).
  // `development: true` is the control: the same app built with NODE_ENV "development" must hold the overlay.
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = development ? "development" : "production";
  try {
    await viteBuild({
      configFile: join(viteRoot, "vite.config.mjs"),
      logLevel: "error",
      mode: development ? "development" : "production",
      build: { outDir: dir, emptyOutDir: true, minify: true, sourcemap: false, reportCompressedSize: false },
    });
  } finally {
    if (before === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = before;
  }
  const { readdir, readFile } = await import("node:fs/promises");
  const files = [];
  const walk = async (folder) => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) await walk(path);
      else files.push({ path: path.slice(dir.length + 1), text: await readFile(path, "utf8") });
    }
  };
  await walk(dir);
  return { dir, files, close: () => rm(dir, { recursive: true, force: true }) };
}

/** `next dev` on the Next app. Resolves `{ url, close }` once the first page has compiled and answers. */
export async function startNext({ port }) {
  await buildReactEntry();
  const bin = join(root, "node_modules/next/dist/bin/next");
  const child = spawn(process.execPath, [bin, "dev", "--port", String(port), "--hostname", "localhost"], {
    cwd: nextRoot,
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", NODE_ENV: "development" },
    stdio: ["ignore", "pipe", "pipe"],
    // Its own process group, so that closing it takes its workers too (by group, never by name).
    detached: true,
  });
  let log = "";
  child.stdout.on("data", (chunk) => (log += chunk));
  child.stderr.on("data", (chunk) => (log += chunk));
  const signal = (name) => {
    try {
      process.kill(-child.pid, name);
    } catch {
      // Already gone.
    }
  };
  // Stops the whole group (the server and its workers): asks, waits up to 5 s, then makes sure.
  const close = () =>
    new Promise((resolve) => {
      const done = () => {
        signal("SIGKILL");
        resolve();
      };
      if (child.exitCode !== null) return done();
      child.once("exit", done);
      signal("SIGTERM");
      setTimeout(done, 5000).unref();
    });
  const url = `http://localhost:${port}/`;
  const deadline = Date.now() + 100_000;
  try {
    for (;;) {
      if (child.exitCode !== null) throw new Error(`next dev exited (${child.exitCode}):\n${log.slice(-2000)}`);
      try {
        const response = await fetch(url);
        if (response.ok) break;
        // A build error is not going to fix itself: say so now.
        if (Date.now() > deadline || log.includes("⨯")) throw new Error(`next dev answered ${response.status}:\n${log.slice(-2000)}`);
      } catch (error) {
        if (String(error?.message).startsWith("next dev")) throw error;
        if (Date.now() > deadline) throw new Error(`next dev did not start: ${error}\n${log.slice(-2000)}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  } catch (error) {
    await close();
    throw error;
  }
  return { url, close };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const which = process.argv[2];
  const port = Number(process.argv[3] ?? (which === "next" ? 5341 : 5340));
  const started = which === "next" ? await startNext({ port }) : await startVite({ port });
  console.log(`${which === "next" ? "Next" : "Vite"} fixture app: ${started.url}  (Ctrl-C stops it)`);
}
