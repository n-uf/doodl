import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { HOME_MARKER, MARKER, copyDemo, injectHead, injectHome } from "./copy-demo.mjs";
import { ANALYTICS_INLINE, ANALYTICS_SRC } from "../src/data/site.mjs";

const page = (head = MARKER, home = HOME_MARKER) => `<!doctype html><html><head><title>Try &amp; see</title>
<meta name="description" content="A &quot;sample&quot; page.">
${head}
</head><body>${home}<h1>Sample</h1></body></html>`;

test("the marker becomes the site's tags, and the page's own title and description stay", () => {
  const out = injectHead(page());
  assert.ok(!out.includes(MARKER));
  assert.equal(out.match(/rel="canonical"/g)?.length, 1);
  assert.match(out, /<link rel="canonical" href="https:\/\/doodl-notes\.n-uf\.com\/demo\/">/);
  assert.equal(out.match(/name="robots"/g)?.length, 1);
  assert.match(out, /<title>Try &amp; see<\/title>/);
  assert.match(out, /<meta name="description" content="A &quot;sample&quot; page\.">/);
  assert.match(out, /og:title" content="Try &amp; see"/);
  assert.match(out, /og:description" content="A &quot;sample&quot; page\."/);
  const data = JSON.parse(/ld\+json">(.+?)<\/script>/.exec(out)[1]);
  assert.ok(data["@graph"].some((n) => n["@id"] === "https://n-uf.com/#org" && n.name === "n-uf"));
});

test("the script for the phone's frame comes after the one for analytics, and before what they are for", () => {
  const out = injectHead(page(`${MARKER}<script src="./embed.js"></script>`));
  const order = [ANALYTICS_INLINE, "(function framed(", ANALYTICS_SRC, "./embed.js"].map((part) => out.indexOf(part));
  assert.ok(order[0] > 0);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

test("a missing, doubled or misplaced marker fails", () => {
  assert.throws(() => injectHead(page("")), /found 0/);
  assert.throws(() => injectHead(page(MARKER + MARKER)), /found 2/);
  assert.throws(() => injectHead(page("").replace("<body>", `<body>${MARKER}`)), /not inside/);
  assert.throws(() => injectHead(page().replace("</head>", "")), /no <\/head>/);
});

test("the strip's marker becomes one link to the site's home, and has to be there once", () => {
  const out = injectHome(page());
  assert.ok(!out.includes(HOME_MARKER));
  assert.match(out, /<body><a class="strip-home" href="\/"><span aria-hidden="true">←<\/span> doodl-notes<\/a><h1>/);
  assert.throws(() => injectHome(page(MARKER, "")), /site-home --> .*found 0/);
  assert.throws(() => injectHome(page(MARKER, HOME_MARKER + HOME_MARKER)), /found 2/);
});

test("the demo's own page has both markers", async () => {
  const html = await readFile(new URL("../../../packages/doodl-notes-demo/site/index.html", import.meta.url), "utf8");
  assert.match(injectHome(injectHead(html)), /<aside [^>]*data-strip[^>]*>\s*<a class="strip-home" href="\/">/);
});

test("a page that already has one of the site's tags fails", () => {
  assert.throws(() => injectHead(page(`${MARKER}<link rel="canonical" href="/x">`)), /canonical/);
  assert.throws(() => injectHead(page(`${MARKER}<meta name="robots" content="noindex">`)), /robots/);
  assert.throws(() => injectHead(page(`${MARKER}<meta name='twitter:card' content='summary'>`)), /Twitter/);
});

test("the copy replaces an old one, and a bad page leaves the old one alone", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "copy-demo-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const [from, to] = [join(dir, "dist"), join(dir, "demo")];
  await assert.rejects(copyDemo(from, to), /build @n-uf\/doodl-notes-demo first/);
  await mkdir(from);
  await mkdir(to);
  await writeFile(join(to, "stale.js"), "old");
  await writeFile(join(from, "index.html"), page(""));
  await assert.rejects(copyDemo(from, to), /found 0/);
  assert.ok(existsSync(join(to, "stale.js")));
  await writeFile(join(from, "index.html"), page());
  await writeFile(join(from, "embed.js"), "1");
  await copyDemo(from, to);
  assert.match(await readFile(join(to, "index.html"), "utf8"), /rel="canonical"[\s\S]*class="strip-home"/);
  assert.ok(!existsSync(join(to, "stale.js")));
  assert.equal(await readFile(join(to, "embed.js"), "utf8"), "1");
});

test("analytics never sends the query or the fragment, which can carry notes or a session's key", () => {
  const window = {};
  new Function("window", ANALYTICS_INLINE)(window);
  const [name, beforeSend] = window.vaq[0];
  assert.equal(name, "beforeSend");
  const sent = beforeSend({ type: "pageview", url: "https://doodl-notes.n-uf.com/demo/?a=1#doodl=secret" });
  assert.deepEqual(sent, { type: "pageview", url: "https://doodl-notes.n-uf.com/demo/" });
  assert.equal(beforeSend({ type: "pageview", url: "not an address" }), null);
});
