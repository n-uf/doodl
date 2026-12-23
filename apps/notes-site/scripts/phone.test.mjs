import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { inflateRawSync } from "node:zlib";
import { FRAME_NAME, framed } from "../src/phone/framed.mjs";
import { shareLink } from "../src/phone/share-link.mjs";

const read = (file) => readFile(new URL(file, import.meta.url), "utf8");
const notes = JSON.parse(await read("../../../packages/doodl-notes-demo/site/example-notes.json"));

test("the share link carries the demo's example notes, and is as short as the product allows", async () => {
  const link = shareLink("/demo/", notes);
  const [page, payload] = link.split("#doodl=");
  assert.equal(page, "/demo/");
  assert.match(payload, /^[\w-]+$/);
  assert.deepEqual(JSON.parse(inflateRawSync(Buffer.from(payload, "base64url")).toString()), notes);
  const [, most] = /MAX_LINK_CHARS = (\d+)/.exec(await read("../../../packages/doodl-notes/src/share.ts"));
  assert.ok(link.length + "https://doodl-notes.n-uf.com".length < Number(most));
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
    own,
    matchMedia: (query) => query,
    CSSStyleSheet: class { replaceSync(css) { this.css = css; } },
    document: { head: { styles: [], append(e) { this.styles.push(e.textContent); } }, createElement: () => ({}) },
  };
}

test("the demo changes only in the phone's frame", () => {
  for (const win of [demoWindow({ inFrame: false }), demoWindow({ name: "another" })]) {
    framed(win, FRAME_NAME);
    assert.equal(win.localStorage, win.own);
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
  assert.equal(win.localStorage.getItem("doodl-notes"), null);
  win.localStorage.setItem("doodl-notes", 1);
  assert.equal(win.localStorage.getItem("doodl-notes"), "1");
  assert.equal(win.own.getItem(), "the visitor's own");
  assert.equal(win.vaq[0][1](), null);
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
