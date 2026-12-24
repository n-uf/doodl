// What the site serves besides Astro's pages, written into public/ (none of it is committed; .gitignore lists it):
// - the two designs' scripts (src/design/), minified one by one: they are classic scripts that share their globals;
// - local.js, the Live add-on of this workspace over a wire inside the page, for the home's demonstration;
// - the tool's own built files, as the page loads them and as Download gives them.
// The packages have to be built first (package.json, `prebuild`).
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build, transform } from "esbuild";

const app = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(app, "public");
const design = join(app, "src/design");
const packages = join(app, "../../packages");

/** The built files of the tool that the site serves, from their packages' dist/. */
async function toolFiles() {
  const notes = join(packages, "doodl-notes/dist");
  const live = join(packages, "doodl-notes-live/dist");
  const rooms = (await readdir(live)).filter((name) => /^doodl-notes-room-[A-Z0-9]+\.js$/.test(name));
  if (rooms.length !== 1) throw new Error(`build-design: ${live} should have one doodl-notes-room-*.js, it has ${rooms.length}`);
  return [
    join(notes, "doodl-notes.js"),
    join(notes, "doodl-notes-anywhere.js"),
    join(live, "doodl-notes-live.js"),
    join(live, rooms[0]),
  ];
}

async function minify(from, to) {
  const { code } = await transform(await readFile(from, "utf8"), { loader: "js", minify: true, charset: "utf8" });
  await writeFile(to, code);
}

/** The sources of local.js are the sketch's (src/design/home/local.*); the add-on is this workspace's own. */
async function local(to) {
  const source = join(packages, "doodl-notes-live/src");
  await build({
    entryPoints: [join(design, "home/local.src.js")],
    outfile: to,
    bundle: true,
    minify: true,
    format: "esm",
    target: "es2022",
    logLevel: "warning",
    alias: { "@live/session": join(source, "session.ts"), "@live/panels": join(source, "panels.ts") },
    // What the add-on wants to remember goes into a store that is thrown away.
    inject: [join(design, "home/local.store.js")],
    define: { sessionStorage: "nowhere", localStorage: "nowhere" },
  });
  const code = await readFile(to, "utf8");
  const found = /wss:\/\/|stun:|RTCPeer|sessionStorage|localStorage/.exec(code);
  if (found) throw new Error(`build-design: local.js asks for the network or storage: ${found[0]}`);
}

const scripts = async (folder) => (await readdir(folder)).filter((name) => name.endsWith(".js") && !name.startsWith("local."));

export async function buildDesign() {
  const tool = await toolFiles();
  // A newer room file has another name: the old one goes.
  for (const name of await readdir(out)) if (name.endsWith(".js") || name === "pane.html") await rm(join(out, name));
  await rm(join(out, "install"), { recursive: true, force: true });
  await mkdir(join(out, "install"), { recursive: true });
  for (const name of await scripts(join(design, "home"))) await minify(join(design, "home", name), join(out, name));
  for (const name of await scripts(join(design, "install"))) await minify(join(design, "install", name), join(out, "install", name));
  await local(join(out, "local.js"));
  await copyFile(join(design, "home/pane.html"), join(out, "pane.html"));
  for (const file of tool) await copyFile(file, join(out, file.slice(file.lastIndexOf("/") + 1)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await buildDesign();
