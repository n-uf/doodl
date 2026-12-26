// What the site serves besides Astro's pages, written into public/ (none of it is committed; .gitignore lists it):
// - public/_design/: the two designs' scripts (src/design/), minified one by one (they are classic scripts that share
//   their globals), local.js (the Live add-on of this workspace over a wire inside the page, for the home's
//   demonstration), the drawn browsers' page, and the greeting pages' script with doodl in it and their font. Each name
//   carries a hash of what is in the file, so a new page can
//   never run an old script out of a browser's cache; vercel.json lets these be kept for good. manifest.json says
//   which name each got, for the pages.
// - public/: the tool's own built files, as the page loads them and as Download gives them, under their own names
//   (vercel.json has them revalidated each time).
// The packages have to be built first (package.json, `prebuild`).
import { createHash } from "node:crypto";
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

const minify = async (file) => (await transform(await readFile(file, "utf8"), { loader: "js", minify: true, charset: "utf8" })).code;

/** `from`, exactly `times` times, is `to`: an address that a script or page gives by a name that has a hash now. */
function point(text, what, from, to, times = 1) {
  const parts = text.split(from);
  if (parts.length - 1 !== times) throw new Error(`build-design: ${what} should name ${from} ${times} times, it does ${parts.length - 1}`);
  return parts.join(to);
}

/** The sources of local.js are the sketch's (src/design/home/local.*); the add-on is this workspace's own. */
async function local() {
  const source = join(packages, "doodl-notes-live/src");
  const made = await build({
    entryPoints: [join(design, "home/local.src.js")],
    write: false,
    bundle: true,
    minify: true,
    charset: "utf8",
    format: "esm",
    target: "es2022",
    logLevel: "warning",
    alias: { "@live/session": join(source, "session.ts"), "@live/panels": join(source, "panels.ts") },
    // What the add-on wants to remember goes into a store that is thrown away.
    inject: [join(design, "home/local.store.js")],
    define: { sessionStorage: "nowhere", localStorage: "nowhere" },
  });
  const code = made.outputFiles[0].text;
  const found = /wss:\/\/|stun:|RTCPeer|sessionStorage|localStorage/.exec(code);
  if (found) throw new Error(`build-design: local.js asks for the network or storage: ${found[0]}`);
  return code;
}

/** The greeting pages' script, a classic one as the others are; and the phone around the page (`phone.js`), a module that it loads when it is asked for. */
async function greeting(name, format) {
  const made = await build({ entryPoints: [join(design, "greetings", name)], write: false, bundle: true, minify: true, charset: "utf8", format, target: "es2022", loader: { ".css": "text" }, logLevel: "warning" });
  return made.outputFiles[0].text;
}

const scripts = async (folder) => (await readdir(folder)).filter((name) => name.endsWith(".js") && !name.startsWith("local."));

export async function buildDesign() {
  const tool = await toolFiles();
  // What an earlier build left goes: a newer room file, and every hashed name, is another name.
  for (const name of await readdir(out)) if (name.endsWith(".js") || name === "pane.html") await rm(join(out, name));
  for (const folder of ["install", "_design"]) await rm(join(out, folder), { recursive: true, force: true });
  await mkdir(join(out, "_design"));

  const manifest = {};
  async function add(key, text) {
    const dot = key.lastIndexOf(".");
    const hash = createHash("sha256").update(text).digest("hex").slice(0, 10);
    const name = `${key.slice(0, dot).replace("/", "-")}.${hash}${key.slice(dot)}`;
    await writeFile(join(out, "_design", name), text);
    manifest[key] = `/_design/${name}`;
    return name;
  }

  // The leaves first: a file's hash covers the names it gives.
  const wire = await add("home/local.js", await local());
  // (The drawn browser's page stands in _design/, so it asks for the tool from the root.)
  let pane = await minify(join(design, "home/pane.js"));
  pane = point(point(pane, "pane.js", "./local.js", `./${wire}`), "pane.js", "./doodl-notes.js", "/doodl-notes.js");
  const paneScript = await add("home/pane.js", pane);
  const panePage = await add("home/pane.html", point(await readFile(join(design, "home/pane.html"), "utf8"), "pane.html", 'src="pane.js"', `src="${paneScript}"`));
  for (const name of await scripts(join(design, "home"))) {
    if (name === "pane.js") continue;
    let code = await minify(join(design, "home", name));
    if (name === "home.js") code = point(code, name, "./local.js", `./${wire}`);
    if (name === "sim.js") code = point(code, name, "./pane.html", `/_design/${panePage}`, 2);
    await add(`home/${name}`, code);
  }
  for (const name of await scripts(join(design, "install"))) await add(`install/${name}`, await minify(join(design, "install", name)));
  // The greeting pages: one script with this workspace's own doodl in it, and their handwriting (OFL.txt lies beside it).
  await add("greetings/greeting.js", await greeting("greeting.js", "iife"));
  await add("greetings/phone.js", await greeting("phone.js", "esm"));
  const fonts = join(design, "greetings/fonts");
  for (const name of await readdir(fonts)) if (name.endsWith(".woff2")) await add(`greetings/${name}`, await readFile(join(fonts, name)));
  await writeFile(join(out, "_design/manifest.json"), `${JSON.stringify(manifest, null, 1)}\n`);

  for (const file of tool) await copyFile(file, join(out, file.slice(file.lastIndexOf("/") + 1)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await buildDesign();
