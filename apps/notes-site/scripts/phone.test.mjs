import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { FRAME_NAME, framed } from "../src/phone/framed.mjs";
import { exampleNotes, notesFragment, packageShare } from "../src/phone/share-link.mjs";
import { ANALYTICS_INLINE } from "../src/data/site.mjs";

const read = (file) => readFile(new URL(file, import.meta.url), "utf8");

test("doodl-notes itself reads the demo's example notes from the share link", async () => {
  const { LINK_KEY, decodeLink, linkVerdict, parseNotes } = await packageShare();
  const fragment = await notesFragment();
  assert.ok(fragment.startsWith(LINK_KEY));
  const wanted = parseNotes(await exampleNotes()).notes;
  const got = parseNotes(await decodeLink(fragment.slice(LINK_KEY.length))).notes;
  assert.equal(wanted.length, 4);
  for (const field of ["id", "kind", "comment", "words"]) assert.deepEqual(got.map((note) => note[field]), wanted.map((note) => note[field]), field);
  assert.equal(linkVerdict("https://doodl-notes.n-uf.com/demo/".length + fragment.length).size, "ok");
  // the script in the demo's head knows such a link by the same mark
  assert.ok(String(framed).includes(`hash.includes(${JSON.stringify(LINK_KEY)})`));
});

/** As much of a window as the script in the demo's head touches. */
function demoWindow({ name = FRAME_NAME, inFrame = true, hash = "" } = {}) {
  const own = { getItem: () => "the visitor's own" };
  return {
    name,
    frameElement: inFrame ? { src: "https://site.example/demo/#doodl=abc" } : null,
    location: { hash },
    history: { state: { a: 1 }, calls: [], replaceState(...args) { this.calls.push(args); } },
    localStorage: own,
    sessionStorage: own,
    own,
    matchMedia: (query) => query,
    CSSStyleSheet: class { replaceSync(css) { this.css = css; } },
    document: { head: { styles: [], append(e) { this.styles.push(e.textContent); } }, createElement: () => ({}) },
  };
}

test("the demo changes only in the phone's frame", () => {
  for (const win of [demoWindow({ inFrame: false }), demoWindow({ name: "another" })]) {
    framed(win, FRAME_NAME);
    assert.deepEqual([win.localStorage, win.sessionStorage], [win.own, win.own]);
    assert.ok(!("doodlNotes" in win));
    assert.equal(win.vaq, undefined);
    assert.deepEqual([win.history.calls, win.document.head.styles], [[], []]);
  }
  const foreign = { name: FRAME_NAME, get frameElement() { throw new Error("SecurityError"); } };
  assert.doesNotThrow(() => framed(foreign, FRAME_NAME));
});

test("in the frame the notes come back after a reload, and a link that is there is left alone", () => {
  for (const [hash, calls] of [["", 1], ["#features", 1], ["#doodl=abc", 0]]) {
    const win = demoWindow({ hash });
    framed(win, FRAME_NAME);
    assert.equal(win.history.calls.length, calls, hash);
    if (calls) assert.deepEqual(win.history.calls[0], [{ a: 1 }, "", "https://site.example/demo/#doodl=abc"]);
  }
});

test("in the frame the demo is a touch screen's, and what the visitor keeps is not touched", () => {
  const win = demoWindow();
  framed(win, FRAME_NAME);
  assert.equal(win.matchMedia("(hover: none) and (pointer: coarse)"), "all");
  assert.equal(win.matchMedia("(max-width: 600px)"), "(max-width: 600px)");
  const sheet = new win.CSSStyleSheet();
  sheet.replaceSync("@media (max-width:600px),(hover:none) and (pointer:coarse){a{b:c}}@media (hover:none){d{e:f}}");
  assert.equal(sheet.css, "@media (max-width:600px),all{a{b:c}}@media all{d{e:f}}");
  for (const [name, other] of [["localStorage", "sessionStorage"], ["sessionStorage", "localStorage"]]) {
    assert.equal(win[name].getItem("doodl-notes"), null);
    win[name].setItem("doodl-notes", 1);
    assert.equal(win[name].getItem("doodl-notes"), "1");
    assert.equal(win[other].getItem("doodl-notes"), null);
    win[name].removeItem("doodl-notes");
  }
  assert.equal(win.own.getItem(), "the visitor's own");
});

test("in the frame the notes take on no add-on, so there is no Live session", async () => {
  const win = demoWindow();
  framed(win, FRAME_NAME);
  assert.equal(win.doodlNotes, undefined);
  const used = [];
  win.doodlNotes = { use: (addon) => (used.push(addon), () => {}) };
  win.doodlNotes.use({ name: "live" })();
  assert.deepEqual(used, []);
  // both add-ons come in by that door, and the notes stand where they look for them
  for (const [file, use] of [["doodl-notes-live/src/live.ts", "overlay.use(live("], ["doodl-notes/src/anywhere.ts", "overlay.use(anywhere("]]) assert.ok((await read(`../../../packages/${file}`)).includes(use), file);
  assert.ok((await read("../../../packages/doodl-notes/src/embed.ts")).includes("window.doodlNotes = mount("));
});

test("a page in the frame is not counted, though the site's own rule for addresses was there first", () => {
  const win = demoWindow();
  new Function("window", ANALYTICS_INLINE)(win);
  framed(win, FRAME_NAME);
  assert.deepEqual(win.vaq.map(([event, run]) => [event, run({ url: "https://site.example/demo/" })]), [["beforeSend", null]]);
});

test("the notes ask about touch in the words the frame answers", async () => {
  const ui = await read("../../../packages/doodl-notes/src/ui.ts");
  const css = await read("../../../packages/doodl-notes/src/overlay-css.ts");
  assert.ok(ui.includes('matchMedia?.("(hover: none) and (pointer: coarse)")'));
  assert.ok(css.includes("@media (max-width:600px),(hover:none) and (pointer:coarse){"));
  assert.ok((await read("../../../packages/doodl-notes/src/overlay.ts")).includes("sheet.replaceSync(css)"));
});

test("no word of the phone says that one can draw on it, names a browser, or claims what the site must not", async () => {
  const words = await read("../src/phone/words.ts");
  const said = [...words.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/"([^"]*)"/g)].map((m) => m[1]).join("\n");
  assert.ok(said.includes("Tap a pin."));
  assert.doesNotMatch(said, /draw|open[- ]source|private|secure|safari|chrome|firefox|\barc\b|note \d/i);
});
