// doodl-notes and doodl-notes-live as somebody gets them from npm: packs them (and the core), installs the tarballs in empty
// projects, and uses them each way the READMEs name. By hand, before a release that changes what is packed: it installs
// Vite, Next, React and TypeScript from npm, so it needs the network and a few minutes, and CI does not run it.
//
//   pnpm --filter "@n-uf/doodl-notes-live..." build
//   node packages/doodl-notes-live/scripts/try-packed.mjs [--keep] [--no-browsers] [--engines chromium,firefox,webkit] [--only Live]
//
// `--keep` leaves the projects there (the path is printed); `--no-browsers` leaves out what needs a page; `--only` runs the
// checks with these words in their name. Exits 1 when a check fails, and says at which step, with what each of its pages
// shows, logged and could not load.
//
// - Node: each entry with `import` and with `require`, in a process that has to end by itself; `./format` on a notes file;
//   `<DoodlNotes />` rendered on a server;
// - types: `moduleResolution` bundler and node16 (an ES module and a CommonJS file), with the declaration files checked too;
// - Vite: `mount()`; `<DoodlNotes />` with React 18 and 19, in development and in a production build, which must have
//   nothing of the notes or of Live; Next (React 19): the same, from a server layout;
// - script tags in real browsers, with the files on another origin: as unpkg serves them (a bare name redirects to the file
//   the manifest names), as jsDelivr does (no redirect), and a live session of two browsers over a relay on this machine.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import * as playwright from "playwright";
import { checkTarball } from "../../../scripts/release-packages.mjs";
import { OVERLAY_MARKERS } from "../../doodl-notes/scripts/react-apps.mjs";
import { startRelay } from "./relay.mjs";

const packages = join(dirname(fileURLToPath(import.meta.url)), "../..");
const PACKED = ["doodl", "doodl-notes", "doodl-notes-live"];
/** In Live's own code only: the end of its links, and its storage key. */
const LIVE_MARKERS = ["#doodl-live=", "doodl-notes:live"];
const flag = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const engines = (flag("--engines") ?? "chromium,firefox,webkit").split(",");
const only = flag("--only");

const work = mkdtempSync(join(tmpdir(), "doodl-notes-packed-"));
let failed = 0;
const closers = [];
/** The step a check is at, and the pages it opened: what a failure says besides its error. */
let doing = "";
let pages = [];
const step = (name) => void (doing = name);
async function check(name, run) {
  if (only && !name.includes(only)) return console.log(`left  ${name}`);
  doing = "";
  pages = [];
  try {
    const said = await run();
    console.log(`ok    ${name}${said ? `: ${said}` : ""}`);
  } catch (error) {
    failed += 1;
    const lines = [...(doing ? [`while: ${doing}`] : []), ...String(error?.message ?? error).split("\n").slice(0, 25), ...(await Promise.all(pages.map((each) => each.tell()))).flat()];
    console.log(`FAIL  ${name}\n      ${lines.join("\n      ")}`);
  }
  // (Closed already, as a rule. One left open by a failure would be in the next check's way.)
  for (const { close } of pages) await close().catch(() => undefined);
}
/** A check that opens a page: left out with `--no-browsers`. */
const checkPage = (name, run) => (process.argv.includes("--no-browsers") ? console.log(`left  ${name}`) : check(name, run));
const must = (condition, message) => {
  if (!condition) throw new Error(message);
};
/** Runs a command to its end; throws with its output when it fails or does not end. */
function run(command, args, cwd, { timeout = 240_000, env = {} } = {}) {
  const done = spawnSync(command, args, { cwd, encoding: "utf8", timeout, env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", ...env }, maxBuffer: 1 << 26 });
  if (done.error) throw new Error(`${command} ${args.join(" ")}: ${done.error.code === "ETIMEDOUT" ? `did not end within ${timeout / 1000} s` : done.error.message}`);
  if (done.status !== 0) throw new Error(`${command} ${args.join(" ")} (${done.status}):\n${done.stdout}\n${done.stderr}`);
  return done.stdout;
}
function put(dir, files) {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), typeof text === "string" ? text : JSON.stringify(text, null, 2));
  }
}
const filesUnder = (dir) => readdirSync(dir, { recursive: true }).map((name) => join(dir, name)).filter((path) => statSync(path).isFile());

// (An install with npm is the point: without it there is nothing to check, and another package manager is no stand-in.)
const npm = spawnSync("npm", ["--version"], { encoding: "utf8" });
if (npm.status !== 0) {
  console.error(`try-packed needs npm on the PATH: ${npm.error?.message ?? npm.stderr}\nWhere Node comes without it: pnpm --package=npm@<version> dlx node packages/doodl-notes-live/scripts/try-packed.mjs`);
  process.exit(1);
}
console.log(`npm ${npm.stdout.trim()}, node ${process.version}`);

// ── Pack ──
const tarballs = {};
for (const name of PACKED) {
  if (!existsSync(join(packages, name, "dist"))) throw new Error(`packages/${name} is not built: pnpm --filter "@n-uf/doodl-notes-live..." build`);
  execFileSync("pnpm", ["pack", "--pack-destination", work], { cwd: join(packages, name), stdio: "ignore" });
  const { version } = JSON.parse(readFileSync(join(packages, name, "package.json"), "utf8"));
  tarballs[`@n-uf/${name}`] = `file:${join(work, `n-uf-${name}-${version}.tgz`)}`;
}
// The release's own look at a tarball. (Its list leaves out a package that waits for its first release; this does not.)
for (const [name, file] of Object.entries(tarballs)) {
  await check(`tarball of ${name}: what has to be in it, and nothing else`, () => {
    const problems = checkTarball(file.slice("file:".length));
    must(problems.length === 0, problems.join("\n"));
  });
}

/** An empty project with the tarballs in it, and React of this version. */
function project(name, react, more = {}) {
  const dir = join(work, name);
  put(dir, {
    "package.json": {
      name,
      private: true,
      dependencies: { "@n-uf/doodl-notes": tarballs["@n-uf/doodl-notes"], "@n-uf/doodl-notes-live": tarballs["@n-uf/doodl-notes-live"], react, "react-dom": react },
      devDependencies: { "@types/react": react, "@types/react-dom": react, "@types/node": "^22", typescript: "^5.9", vite: "^7", ...more },
      // (The core of this checkout, not the one on npm that has the same version until the release.)
      overrides: { "@n-uf/doodl": tarballs["@n-uf/doodl"] },
    },
    "vite.config.mjs": 'export default { esbuild: { jsx: "automatic" }, build: { minify: true, emptyOutDir: true } };\n',
  });
  run("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error"], dir);
  return dir;
}
console.log(`in ${work}`);
const r19 = project("react-19", "^19", { next: "^16" });
const r18 = project("react-18", "^18");
const bin = (dir, name) => join(dir, "node_modules/.bin", name);

// ── Node ──
const ENTRIES = ["@n-uf/doodl-notes", "@n-uf/doodl-notes/format", "@n-uf/doodl-notes/react", "@n-uf/doodl-notes-live"];
for (const entry of ENTRIES) {
  await check(`Node: import and require of ${entry}, and the process ends`, () => {
    const names = run("node", ["--input-type=module", "-e", `console.log(Object.keys(await import(${JSON.stringify(entry)})).length)`], r19, { timeout: 15_000 });
    run("node", ["-e", `require(${JSON.stringify(entry)})`], r19, { timeout: 15_000 });
    return `${names.trim()} names`;
  });
}
await check("Node: ./format reads a notes file and makes the brief", () => {
  put(r19, {
    "notes.json": readFileSync(join(packages, "doodl-notes/src/__tests__/fixtures/example-notes.json"), "utf8"),
    "brief.mjs": 'import { readFile } from "node:fs/promises";\nimport { buildAgentBrief, parseNotes } from "@n-uf/doodl-notes/format";\nprocess.stdout.write(buildAgentBrief(parseNotes(await readFile("notes.json", "utf8"))));\n',
  });
  must(run("node", ["brief.mjs"], r19, { timeout: 15_000 }) === readFileSync(join(packages, "doodl-notes/src/__tests__/fixtures/example-brief.md"), "utf8"), "another brief than the tests expect");
});
for (const [name, dir] of [["18", r18], ["19", r19]]) {
  await check(`server rendering with React ${name}`, () => {
    const code = 'import { createElement as h } from "react"; import { renderToString } from "react-dom/server"; import { DoodlNotes } from "@n-uf/doodl-notes/react"; import { live } from "@n-uf/doodl-notes-live"; console.log(renderToString(h("main", null, "Hi", h(DoodlNotes, { addons: [live()] }))));';
    must(run("node", ["--input-type=module", "-e", code], dir, { timeout: 15_000 }).trim() === "<main>Hi</main>", "it rendered something");
  });
}

// ── Types ──
const USE = `import { mount, type MountOptions, type NotesAddon, type NotesDocument } from "@n-uf/doodl-notes";
import { parseNotes } from "@n-uf/doodl-notes/format";
import { DoodlNotes, type DoodlNotesProps } from "@n-uf/doodl-notes/react";
export const document_: NotesDocument = parseNotes("{}");
export const props: DoodlNotesProps = { enabled: true, position: "top-left" };
export const component: (props: DoodlNotesProps) => null = DoodlNotes;
export const options: MountOptions = { onChange: (doc) => doc.notes.length };
export const start = (addon: NotesAddon) => mount({ ...options, addons: [addon] }).getBrief().length;
// @ts-expect-error (the types are there, and not \`any\`)
mount({ position: 7 });
`;
const LIVE = `import { live } from "@n-uf/doodl-notes-live";
import { mount as put } from "@n-uf/doodl-notes";
put({ addons: [live({ relays: ["wss://a.example"], turn: [{ urls: "turn:b.example", username: "c", credential: "d" }] })] });
// @ts-expect-error (a relay is a string)
live({ relays: [1] });
`;
for (const [name, dir] of [["18", r18], ["19", r19]]) {
  put(dir, {
    "types/esm.mts": `${USE}\n${LIVE}`,
    "types/cjs.cts": USE,
    "types/bundler.json": { compilerOptions: { module: "ESNext", moduleResolution: "bundler", target: "ES2022", strict: true, noEmit: true, skipLibCheck: false, types: [] }, files: ["esm.mts"] },
    "types/node16.json": { compilerOptions: { module: "Node16", moduleResolution: "node16", target: "ES2022", strict: true, noEmit: true, skipLibCheck: false, types: [] }, files: ["esm.mts", "cjs.cts"] },
  });
  for (const mode of ["bundler", "node16"]) await check(`types: moduleResolution ${mode}, React ${name}`, () => void run(bin(dir, "tsc"), ["-p", `types/${mode}.json`], dir));
}

// ── Browsers and servers ──
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css", ".json": "application/json" };
/** `answer(path)`: a file to send, `{ html }`, `{ redirect }`, or undefined. */
async function serve(answer) {
  const asked = [];
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    asked.push(path);
    const found = answer(path);
    const cors = { "access-control-allow-origin": "*" };
    if (found?.html) return res.writeHead(200, { "content-type": TYPES[".html"] }).end(found.html);
    if (found?.redirect) return res.writeHead(302, { ...cors, location: found.redirect }).end();
    if (typeof found !== "string" || !existsSync(found) || !statSync(found).isFile()) return res.writeHead(404, cors).end("not found");
    res.writeHead(200, { ...cors, "content-type": TYPES[extname(found)] ?? "text/plain" }).end(readFileSync(found));
  });
  await new Promise((done) => server.listen(0, "localhost", done));
  closers.push(() => new Promise((done) => server.close(done)));
  return { url: `http://localhost:${server.address().port}`, asked };
}
const inside = (dir) => (path) => join(dir, normalize(path === "/" ? "/index.html" : path));
const browsers = {};
async function openPage(url, engine = "chromium", who = "the page") {
  browsers[engine] ??= await playwright[engine].launch(engine === "chromium" ? { args: ["--disable-features=WebRtcHideLocalIpsWithMdns"], ...(process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {}) } : {});
  const context = await browsers[engine].newContext({ viewport: { width: 1200, height: 800 } });
  if (engine === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(url).origin });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => message.type() === "error" && !/favicon/.test(message.location().url) && errors.push(message.text()));
  /** Every file it asked for, and what did not come: files, and connections to relays. */
  const asked = [];
  const missing = [];
  page.on("request", (request) => asked.push(request.url()));
  page.on("requestfailed", (request) => missing.push(`${request.url()} (${request.failure()?.errorText})`));
  page.on("response", (response) => response.status() >= 400 && !/favicon/.test(response.url()) && missing.push(`${response.url()} (${response.status()})`));
  page.on("websocket", (socket) => socket.on("socketerror", (error) => missing.push(`${socket.url()} (${error})`)));
  const tell = async () => {
    const buttons = await page
      .evaluate(() => [...(document.querySelector("doodl-notes")?.shadowRoot.querySelectorAll("button") ?? [])].filter((button) => button.checkVisibility()).map((button) => button.ariaLabel || button.textContent))
      .catch((error) => [`(not to be read: ${String(error).split("\n")[0]})`]);
    return [`${who}: opened ${url}`, `  is at ${page.url()}`, `  buttons: ${buttons.join(" | ") || "none"}`, `  errors: ${errors.join(" | ") || "none"}`, `  did not load: ${missing.join(" | ") || "nothing"}`];
  };
  const opened = { page, errors, asked, tell, close: () => context.close() };
  pages.push(opened);
  await page.goto(url);
  return opened;
}
const dock = (page) => page.locator("doodl-notes .dock .launcher").waitFor({ timeout: 30_000 });
/** Draws a box with the real mouse and types a comment. */
async function draw(page, comment, [x, y] = [250, 250]) {
  await page.locator("doodl-notes .dock .launcher").click();
  await page.locator('doodl-notes .dock [data-tool="rect"]').click();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 160, y + 90, { steps: 6 });
  await page.mouse.up();
  await page.locator("doodl-notes .comment textarea").fill(comment);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
}
const has = (files, markers) => markers.filter((marker) => files.some((path) => readFileSync(path, "utf8").includes(marker)));

// ── Vite ──
const html = (script) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>App</title></head><body><div id="root"></div>${script}</body></html>`;
put(r19, { "mount/index.html": html('<script type="module" src="./main.js"></script>'), "mount/main.js": 'import { mount } from "@n-uf/doodl-notes";\nwindow.notes = mount();\n' });
await checkPage("Vite: mount() in a production build", async () => {
  run(bin(r19, "vite"), ["build", "mount", "--config", "vite.config.mjs", "--logLevel", "error"], r19);
  const site = await serve(inside(join(r19, "mount/dist")));
  const { page, errors, close } = await openPage(site.url);
  await dock(page);
  await draw(page, "From the bundle");
  must((await page.evaluate(() => window.notes.getDocument().notes[0]?.comment)) === "From the bundle", "the note is not there");
  must(errors.length === 0, errors.join("\n"));
  await close();
  const js = filesUnder(join(r19, "mount/dist")).filter((path) => path.endsWith(".js"));
  return `${js.reduce((sum, path) => sum + gzipSync(readFileSync(path)).length, 0)} bytes gzip`;
});

const APP = (notes) => `import { createRoot } from "react-dom/client";
import { StrictMode } from "react";
${notes ? 'import { DoodlNotes } from "@n-uf/doodl-notes/react";\nimport { live } from "@n-uf/doodl-notes-live";\nconst addons = process.env.NODE_ENV === "production" ? [] : [live()];' : ""}
createRoot(document.getElementById("root")).render(<StrictMode><h1>App</h1>${notes ? "<DoodlNotes addons={addons} />" : ""}</StrictMode>);
`;
/** A server of a tool (`vite`, `next dev`), stopped at the end with all its workers. */
async function start(command, args, cwd, url) {
  const child = spawn(command, args, { cwd, env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" }, stdio: ["ignore", "pipe", "pipe"], detached: true });
  let log = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => (log += chunk));
  const stop = () => {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      // Gone already.
    }
  };
  closers.push(stop);
  for (const until = Date.now() + 90_000; ; await new Promise((done) => setTimeout(done, 300))) {
    if (await fetch(url).then((answer) => answer.ok, () => false)) return stop;
    if (child.exitCode !== null || Date.now() > until) throw new Error(`${command} ${args.join(" ")} did not start:\n${log.slice(-2000)}`);
  }
}
const freePort = async () => {
  const server = createServer();
  await new Promise((done) => server.listen(0, "localhost", done));
  const { port } = server.address();
  await new Promise((done) => server.close(done));
  return port;
};
for (const [name, dir] of [["18", r18], ["19", r19]]) {
  put(dir, {
    "with/index.html": html('<script type="module" src="./main.jsx"></script>'),
    "with/main.jsx": APP(true),
    "without/index.html": html('<script type="module" src="./main.jsx"></script>'),
    "without/main.jsx": APP(false),
  });
  await checkPage(`Vite, React ${name}: <DoodlNotes /> in development, with Live`, async () => {
    const port = await freePort();
    const stop = await start(bin(dir, "vite"), ["with", "--config", "vite.config.mjs", "--port", String(port), "--strictPort", "--host", "localhost"], dir, `http://localhost:${port}/`);
    const { page, errors, close } = await openPage(`http://localhost:${port}/`);
    await dock(page);
    await page.getByRole("button", { name: /together, live/ }).waitFor();
    must((await page.locator("doodl-notes").count()) === 1, "more than one overlay");
    must(errors.length === 0, errors.join("\n"));
    await close();
    stop();
  });
  await check(`Vite, React ${name}: a production build has nothing of the notes or of Live`, async () => {
    const size = {};
    for (const app of ["with", "without"]) {
      run(bin(dir, "vite"), ["build", app, "--config", "vite.config.mjs", "--logLevel", "error"], dir);
      const js = filesUnder(join(dir, app, "dist")).filter((path) => path.endsWith(".js"));
      must(js.length === 1, `${js.length} files of script`);
      must(has(js, [...OVERLAY_MARKERS, ...LIVE_MARKERS]).length === 0, `it has ${has(js, [...OVERLAY_MARKERS, ...LIVE_MARKERS]).join(", ")}`);
      size[app] = gzipSync(readFileSync(js[0])).length;
    }
    return `${size.with - size.without} bytes gzip more than without it`;
  });
}

// ── Next ──
put(r19, {
  "app/layout.jsx": 'import { DoodlNotes } from "@n-uf/doodl-notes/react";\nexport default function RootLayout({ children }) {\n  return (<html lang="en"><body>{children}<DoodlNotes /></body></html>);\n}\n',
  "app/page.jsx": "export default function Page() {\n  return <h1>Next app</h1>;\n}\n",
  "next.config.mjs": 'export default { turbopack: { root: import.meta.dirname }, distDir: process.env.NEXT_DIST ?? ".next" };\n',
});
await check("Next: a production build has nothing of the notes", () => {
  run(bin(r19, "next"), ["build"], r19, { env: { NODE_ENV: "production" } });
  const js = filesUnder(join(r19, ".next/static")).filter((path) => path.endsWith(".js"));
  must(js.length > 0 && has(js, OVERLAY_MARKERS).length === 0, `it has ${has(js, OVERLAY_MARKERS).join(", ")}`);
});
await checkPage("Next: the page of that build works", async () => {
  const port = await freePort();
  const stop = await start(bin(r19, "next"), ["start", "--port", String(port), "--hostname", "localhost"], r19, `http://localhost:${port}/`);
  const { page, errors, close } = await openPage(`http://localhost:${port}/`);
  await page.getByRole("heading", { name: "Next app" }).waitFor();
  must((await page.locator("doodl-notes").count()) === 0, "the overlay is there");
  must(errors.length === 0, errors.join("\n"));
  await close();
  stop();
});
await checkPage("Next: in development the notes are on the page, from a server layout", async () => {
  const port = await freePort();
  const stop = await start(bin(r19, "next"), ["dev", "--port", String(port), "--hostname", "localhost"], r19, `http://localhost:${port}/`);
  const { page, errors, close } = await openPage(`http://localhost:${port}/`);
  await dock(page);
  must(errors.length === 0, errors.join("\n"));
  await close();
  stop();
});

// ── Script tags, from another origin ──
const installed = join(r19, "node_modules/@n-uf");
const manifestOf = (name) => JSON.parse(readFileSync(join(installed, name, "package.json"), "utf8"));
/** unpkg: a name without a file, or without a version, redirects to the file (`unpkg` in the manifest). */
const unpkg = await serve((path) => {
  const [, name, version, file] = /^\/@n-uf\/([\w-]+)(@[\w.]+)?(\/.+)?$/.exec(path) ?? [];
  if (!name) return undefined;
  const manifest = manifestOf(name);
  if (!version || !file) return { redirect: `/@n-uf/${name}@${manifest.version}${file ?? manifest.unpkg.slice(1)}` };
  return join(installed, name, normalize(file));
});
/** jsDelivr: the file at once, whatever the address leaves out: the one `jsdelivr` names, or else `main`. */
const jsdelivr = await serve((path) => {
  const [, name, file] = /^\/npm\/@n-uf\/([\w-]+)(?:@[\w.]+)?(\/.+)?$/.exec(path) ?? [];
  return name && join(installed, name, normalize(file ?? manifestOf(name).jsdelivr ?? manifestOf(name).main));
});
const tags = {};
const site = await serve((path) => (tags[path] ? { html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Site</title>${tags[path]}</head><body style="min-height:1600px"><h1>Pricing</h1><p>Teams ship faster with notes on the page.</p></body></html>` } : undefined));

const relays = [await startRelay({ delay: 20 }), await startRelay({ delay: 60 })];
closers.push(...relays.map((relay) => () => relay.close()));
const own = `data-relays="${relays.map(({ url }) => url).join(",")}"`;
tags["/unpkg-bare"] = `<script src="${unpkg.url}/@n-uf/doodl-notes"></script><script type="module" src="${unpkg.url}/@n-uf/doodl-notes-live" ${own}></script>`;
tags["/unpkg"] = `<script src="${unpkg.url}/@n-uf/doodl-notes/dist/doodl-notes.js"></script><script type="module" src="${unpkg.url}/@n-uf/doodl-notes-live/dist/doodl-notes-live.js" ${own}></script><script defer src="${unpkg.url}/@n-uf/doodl-notes/dist/doodl-notes-anywhere.js"></script>`;
tags["/jsdelivr"] = `<script src="${jsdelivr.url}/npm/@n-uf/doodl-notes/dist/doodl-notes.js"></script><script type="module" src="${jsdelivr.url}/npm/@n-uf/doodl-notes-live/dist/doodl-notes-live.js" ${own}></script>`;
tags["/jsdelivr-bare"] = `<script src="${jsdelivr.url}/npm/@n-uf/doodl-notes"></script>`;
tags["/jsdelivr-bare-live"] = `<script src="${jsdelivr.url}/npm/@n-uf/doodl-notes"></script><script type="module" src="${jsdelivr.url}/npm/@n-uf/doodl-notes-live" ${own}></script>`;

for (const engine of engines) {
  await checkPage(`script tag, ${engine}: the bare unpkg address, a note, and its share link`, async () => {
    const { page, errors, close } = await openPage(`${site.url}/unpkg-bare`, engine);
    await dock(page);
    await draw(page, "From a CDN");
    const link = await page.evaluate(() => window.doodlNotes.getLink());
    must(/#doodl=[\w-]+$/.test(link ?? ""), `no share link: ${link}`);
    must((await page.evaluate(() => window.doodlNotes.getBrief())).includes("> From a CDN"), "the comment is not in the brief");
    must(errors.length === 0, errors.join("\n"));
    await close();
    const other = await openPage(link, engine);
    await other.page.getByRole("button", { name: "Import to edit" }).waitFor();
    must(other.errors.length === 0, other.errors.join("\n"));
    await other.close();
  });
}
await checkPage("script tag: the bare jsDelivr address", async () => {
  const { page, errors, close } = await openPage(`${site.url}/jsdelivr-bare`);
  await dock(page);
  must(errors.length === 0, errors.join("\n"));
  await close();
});
await checkPage("script tag: Use on another site copies the script from the CDN", async () => {
  const { page, close } = await openPage(`${site.url}/unpkg`);
  await page.getByRole("button", { name: /Use on another site/ }).click();
  await page.getByRole("button", { name: "Copy script" }).click();
  await page.getByRole("button", { name: "Copied" }).waitFor();
  must((await page.evaluate(() => navigator.clipboard.readText())) === readFileSync(join(installed, "doodl-notes/dist/doodl-notes.js"), "utf8"), "another text than the file");
  await close();
});
// jsDelivr does not redirect, so a script at the bare address would look for the room file one folder too high, and a session
// would fail at its start. So that address is not the script's, as the README says: no button, rather than one that fails.
await checkPage("Live, bare jsDelivr address: adds no button, and leaves the notes alone", async () => {
  const { page, errors, asked, close } = await openPage(`${site.url}/jsdelivr-bare-live`);
  await dock(page);
  must(asked.includes(`${jsdelivr.url}/npm/@n-uf/doodl-notes-live`), "the address was not asked for");
  must((await page.getByRole("button", { name: /together, live/ }).count()) === 0, "there is a Live button");
  must(errors.length === 0, errors.join("\n"));
  await close();
});
/** The room files a page asked for. */
const rooms = ({ asked }) => asked.filter((url) => url.includes("-room-"));
for (const [name, cdn] of [["unpkg-bare", unpkg], ["unpkg", unpkg], ["jsdelivr", jsdelivr]]) {
  await checkPage(`Live, ${name}: the room file comes from the CDN, and a note goes to the other browser`, async () => {
    step("Ann opens the page");
    const ann = await openPage(`${site.url}/${name}`, "chromium", "Ann");
    const live = ann.page.getByRole("button", { name: /together, live/ });
    await live.waitFor();
    must(rooms(ann).length === 0, "the room file was loaded with the page");
    step("Ann starts the session and copies the link");
    await live.click();
    await ann.page.getByRole("button", { name: "Start and copy link" }).click();
    await ann.page.getByRole("button", { name: "Link copied" }).waitFor();
    const link = await ann.page.evaluate(() => navigator.clipboard.readText());
    must(link.startsWith(`${site.url}/${name}#doodl-live=`), `not a link to the session: ${link}`);
    step("Bob opens the link and is asked to join");
    const bob = await openPage(link, "chromium", "Bob");
    // (The card is there by itself. A press on the button in the bar would close it.)
    const yes = bob.page.getByRole("button", { name: "Join", exact: true });
    await yes.waitFor();
    must(rooms(bob).length === 0, "the room file was loaded before Join");
    step("Bob joins, and the two meet");
    await yes.click();
    await ann.page.getByRole("button", { name: /Live session, 2 people/ }).waitFor({ timeout: 30_000 });
    step("Ann draws a note");
    await ann.page.keyboard.press("Escape");
    await draw(ann.page, "Seen by both");
    step("Ann's note comes to Bob");
    await bob.page.waitForFunction(() => window.doodlNotes.getDocument().notes.some(({ comment }) => comment === "Seen by both"), undefined, { timeout: 15_000 });
    for (const each of [ann, bob]) must(rooms(each).length > 0 && rooms(each).every((url) => url.startsWith(cdn.url)), `room files: ${rooms(each).join(", ") || "none"}`);
    // (The library logs one at times for a channel that the other side closed, with no message lost: see `src/room.ts`.)
    must([...ann.errors, ...bob.errors].filter((text) => !text.startsWith("Trystero peer error")).length === 0, "errors in the console");
    await ann.close();
    await bob.close();
    return new URL(rooms(bob).at(-1)).pathname;
  });
}

for (const browser of Object.values(browsers)) await browser.close();
for (const close of closers.reverse()) await close();
if (process.argv.includes("--keep")) console.log(`kept: ${work}`);
else rmSync(work, { recursive: true, force: true });
console.log(failed ? `${failed} failed` : "all ok");
process.exit(failed ? 1 : 0);
