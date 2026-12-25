// What the built site (dist/) must be, and what src/design/port.ts does with the designs. Build first:
// `pnpm --filter doodl-notes-site build`, then `pnpm --filter doodl-notes-site test`.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { HOME_FAQ } from "../src/data/faq.ts";
import { GREETINGS } from "../src/data/greetings.ts";
import { HOME, INSTALL } from "../src/data/pages.ts";
import { ANALYTICS_INLINE, PACKAGES_ON_NPM, SHARE_IMAGE, SITE_URL } from "../src/data/site.mjs";
import { INKS, MAX_WORDS, readLink, writeLink } from "../src/design/greetings/link.js";
import { HINT_SEEN, edit, homePage, installPage } from "../src/design/port.ts";
import { SAMPLES } from "./greeting-samples.mjs";

const app = fileURLToPath(new URL("..", import.meta.url));
const dist = join(app, "dist");
if (!existsSync(join(dist, "index.html"))) throw new Error("site.test: there is no dist/; run `pnpm --filter doodl-notes-site build` first");

const read = (file) => readFile(join(dist, file), "utf8");
const home = await read("index.html");
const install = await read("install/index.html");
const notFound = await read("404.html");
const llms = await read("llms.txt");
const greetings = Object.fromEntries(await Promise.all(GREETINGS.map(async ({ path }) => [path, await read(`${path.slice(1)}index.html`)])));
const PAGES = { "/": home, "/install/": install, "/404.html": notFound, ...greetings };
/** What the build made of the designs' files, and where each is served. */
const built = JSON.parse(await read("_design/manifest.json"));

const decode = (text) => text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
/** A page as markup only: what is inside its scripts and styles left out. */
const markup = (html) => html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g, "");
/** What a person reads or hears on a page: its text and the values of the attributes that are said or shown. */
const words = (html) => {
  const bare = markup(html);
  const spoken = [...bare.matchAll(/\s(?:aria-label|title|alt|placeholder)="([^"]*)"/g)].map((m) => m[1]);
  return decode([bare.replace(/<[^>]+>/g, ""), ...spoken].join("\n"));
};
const jsonLdOf = (html) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
const nodesOf = (html) => jsonLdOf(html).flatMap((data) => data["@graph"] ?? [data]);
const meta = (html, key) => new RegExp(`<meta (?:name|property)="${key}" content="([^"]*)"`).exec(html)?.[1];

test("the site has its pages, and no longer /live/ or /demo/", () => {
  for (const file of ["index.html", "install/index.html", "404.html", "llms.txt", "sitemap.xml", "robots.txt", "og.png", ...Object.values(built)]) assert.ok(existsSync(join(dist, file)), `dist/${file} is missing`);
  for (const gone of ["live", "demo"]) assert.ok(!existsSync(join(dist, gone)), `dist/${gone} is still there`);
});

test("each page has one h1 and its own head; only the home and /install/ are indexed", async () => {
  for (const [html, page] of [[home, HOME], [install, INSTALL]]) {
    assert.equal(markup(html).match(/<h1[\s>]/g)?.length, 1);
    assert.equal(decode(/<title>([^<]*)<\/title>/.exec(html)[1]), page.title);
    assert.equal(decode(meta(html, "description")), page.description);
    assert.equal(decode(meta(html, "og:description")), page.description);
    assert.equal(decode(meta(html, "twitter:description")), page.description);
    assert.equal(meta(html, "robots"), "index, follow");
    assert.match(html, new RegExp(`<link rel="canonical" href="${SITE_URL}${page.path}">`));
  }
  assert.equal(meta(notFound, "robots"), "noindex");
  assert.doesNotMatch(notFound, /rel="canonical"/);
  assert.match(await read(built["home/pane.html"]), /<meta name="robots" content="noindex">/);
  assert.deepEqual([...(await read("sitemap.xml")).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]), [`${SITE_URL}/`, `${SITE_URL}/install/`]);
});

test("the greeting pages are cards to send: their own head and share card, and no way into search", async () => {
  const sitemap = await read("sitemap.xml");
  for (const page of GREETINGS) {
    const html = greetings[page.path];
    assert.equal(meta(html, "robots"), "noindex, follow");
    assert.ok(!sitemap.includes(page.path) && !llms.includes(page.path), `${page.path} is offered to search`);
    assert.equal(markup(html).match(/<h1[\s>]/g)?.length, 1);
    assert.equal(decode(/<title>([^<]*)<\/title>/.exec(html)[1]), page.title);
    assert.equal(meta(html, "og:url"), SITE_URL + page.path);
    assert.equal(meta(html, "og:image"), page.image.url);
    assert.equal(meta(html, "twitter:image"), page.image.url);
    const png = await readFile(join(dist, new URL(page.image.url).pathname));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [page.image.width, page.image.height]);
    for (const wish of page.wishes) assert.ok(words(html).includes(wish) && wish.length <= MAX_WORDS, wish);
    for (const { id, name, pen } of page.cards) {
      assert.match(id, /^[a-z]+$/, "an id that a link can carry");
      assert.ok(html.includes(`<symbol id="card-${id}"`) && html.includes(`<symbol id="hint-${id}"`) && words(html).includes(name), id);
      assert.ok(INKS.some((ink) => ink.name === pen), `${id}: there is no pen "${pen}"`);
    }
    assert.doesNotMatch([page.title, page.description, ...page.wishes].join(" "), /\b20\d\d\b/, "nothing to change next year");
  }
  // (robots.txt has to let them be read, or a crawler would never see the noindex, nor a network the card.)
  assert.doesNotMatch(await read("robots.txt"), /Disallow/);
});

test("a card's link: what was drawn comes back, close to where it was", () => {
  for (const [path, samples] of Object.entries(SAMPLES)) {
    for (const sample of samples) {
      const { url, fits } = writeLink(sample, SITE_URL + path), came = readLink(new URL(url).hash);
      assert.equal(fits, "well");
      assert.deepEqual([came.card, came.words, came.whole, came.strokes.length], [sample.card, sample.words, true, sample.strokes.length]);
      came.strokes.forEach((stroke, i) => {
        const was = sample.strokes[i];
        assert.deepEqual([stroke.ink, stroke.size, stroke.points[0], stroke.points.at(-1)], [was.ink, was.size, was.points[0], was.points.at(-1)]);
        for (const { x, y } of stroke.points) assert.ok(was.points.some((p) => Math.hypot(p.x - x, p.y - y) < 1), "no point that was not drawn");
      });
    }
  }
  // Words of any language, a line that leaves the card, and a pen that was pressed.
  const odd = { card: "tree", words: "Щастя & <b>здоров’я</b> 🎄", strokes: [{ ink: 6, size: 2, points: [{ x: -40, y: 1200 }, { x: 980, y: -300 }], pressures: [0.25, 1] }] };
  assert.deepEqual(readLink(writeLink(odd, "").url), { ...odd, whole: true });
  // A pen that was pressed the same everywhere is as a mouse is, and one that reports more than there is counts as all.
  const pressed = (pressures) => readLink(writeLink({ ...odd, strokes: [{ ...odd.strokes[0], pressures }] }, "").url).strokes[0].pressures;
  assert.deepEqual([pressed([0.5, 0.5]), pressed([-1, 7])], [undefined, [0, 1]]);
});

test("a card's link that was sent on the first day is read for good", () => {
  // Never change this address. A change of the format gets a number of its own (link.js).
  assert.deepEqual(readLink("#card=tree.AQVIZWxsbwIJA2TIAcgBAAA8CwHQD9AP"), {
    card: "tree", words: "Hello", whole: true,
    strokes: [{ ink: 1, size: 1, points: [{ x: 50, y: 100 }, { x: 150, y: 100 }, { x: 150, y: 130 }] }, { ink: 3, size: 1, points: [{ x: 1000, y: 1000 }] }],
  });
});

test("a card's link that is no card, was cut off, or holds too much", () => {
  for (const hash of ["", "#", "#doodl=abc", "#card=", "#card=tree", "#card=Tree.AQ"]) assert.equal(readLink(hash), undefined, hash);
  const [sample] = SAMPLES["/christmas/"], { url } = writeLink(sample, ""), all = readLink(url).strokes;
  // The wish is at the front: 2 bytes, its letters, the number of strokes. From there on a cut link has all of it.
  const afterWish = "#card=tree.".length + Math.ceil(((3 + sample.words.length) * 4) / 3);
  let before = 0;
  for (let end = "#card=tree.".length; end < url.length; end++) {
    const { words, strokes, whole } = readLink(url.slice(0, end)), points = strokes.reduce((sum, stroke) => sum + stroke.points.length, 0);
    assert.equal(whole, false, `cut at ${end}`);
    if (end > afterWish) assert.equal(words, sample.words, `cut at ${end}`);
    assert.ok(points >= before, `cut at ${end}: more of the link is never less of the drawing`);
    assert.deepEqual(strokes.slice(0, -1), all.slice(0, Math.max(0, strokes.length - 1)), `cut at ${end}`);
    before = points;
  }
  assert.ok(before > 100);
  // What a chat put behind it is no part of it.
  for (const behind of [".", ")", "?x=1", "&fbclid=abc", " hello"]) assert.deepEqual(readLink(url + behind), readLink(url), behind);
  for (const junk of ["_____", "AQAB_w", "AgAA", "AQABB_-_____"]) assert.equal(readLink(`#card=tree.${junk}`).whole, false, junk);
  // Ink that wanders: first kept a little more loosely, then said to be long, then refused.
  const wander = (strokes) => ({ card: "tree", words: "", strokes: Array.from({ length: strokes }, (_, i) => ({ ink: 1, size: 0, points: Array.from({ length: 40 }, (_, k) => ({ x: 500 + (i % 9) * 40 + 9 * k + 2 * Math.sin(k * 2), y: 200 + i * 3 + 30 * Math.sin(k / 2) })) })) });
  assert.deepEqual([20, 90, 300].map((n) => writeLink(wander(n), "").fits), ["well", "long", "no"]);
});

test("the share card is 1200 x 630, at a new address, with its words", async () => {
  const png = await readFile(join(dist, "og.png"));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
  for (const html of [home, install]) {
    assert.equal(meta(html, "og:image"), `${SITE_URL}/og.png?v=2`);
    assert.equal(meta(html, "twitter:image"), SHARE_IMAGE.url);
    assert.equal(meta(html, "og:image:alt"), "doodl-notes: a balloon site with three notes drawn on it");
  }
});

test("the home's questions are on the page word for word as in its JSON-LD: six", () => {
  const text = (part) => decode(part.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, ""));
  const seen = [...markup(home).matchAll(/<details><summary>([\s\S]*?)<\/summary><div class="answer"><p>([\s\S]*?)<\/p>/g)].map((m) => ({ q: text(m[1]), a: text(m[2]) }));
  assert.equal(seen.length, 6);
  assert.deepEqual(seen, HOME_FAQ);
  // The summary is a flex row: the question has to be one piece of it (the browser set measures its word gaps).
  assert.equal(markup(home).match(/<summary><span>(?:[^<]|<span class="nb">[^<]*<\/span>)*<\/span><svg/g)?.length, 6);
  const faq = nodesOf(home).find((node) => node["@type"] === "FAQPage");
  assert.deepEqual(faq.mainEntity.map((q) => ({ q: q.name, a: q.acceptedAnswer.text })), seen);
});

test("structured data: the site and the software on the home, the page and its breadcrumb on /install/", () => {
  assert.deepEqual(nodesOf(home).map((n) => n["@type"]), ["WebSite", "SoftwareSourceCode", "Organization", "FAQPage"]);
  for (const node of nodesOf(home).filter((n) => n.description)) assert.equal(node.description, HOME.description);
  assert.equal("sameAs" in nodesOf(home).find((n) => n["@type"] === "SoftwareSourceCode"), PACKAGES_ON_NPM);
  const types = nodesOf(install).map((n) => n["@type"]);
  for (const type of ["WebPage", "BreadcrumbList", "Organization"]) assert.ok(types.includes(type), type);
  assert.ok(!types.includes("FAQPage"), "no question stands twice on the site");
});

/** The addresses a page really uses (not the ones it shows as code). */
const addresses = (html) => [...markup(html.replace(/<script\b([^>]*)>[\s\S]*?<\/script>/g, "<script$1></script>")).matchAll(/<(?:a|link|img|iframe)\b[^>]*?\s(?:href|src)="([^"]*)"/g), ...html.matchAll(/<script\b[^>]*?\ssrc="([^"]*)"/g)].map((m) => decode(m[1]));
const hasId = (html, id) => new RegExp(`\\sid="${id}"`).test(markup(html));

test("every address on a page leads somewhere", () => {
  const outside = ["https://github.com/n-uf/doodl", "https://github.com/n-uf/doodl/blob/main/LICENSE", "https://n-uf.com", "https://doodl.n-uf.com"];
  for (const [path, html] of Object.entries(PAGES)) {
    for (const address of addresses(html)) {
      if (address.startsWith(SITE_URL) || address.startsWith("data:")) continue;
      if (/^https?:/.test(address)) assert.ok(outside.includes(address), `${path}: ${address} leaves the site`);
      else {
        const url = new URL(address, `https://site${path}`);
        if (url.pathname.startsWith("/_vercel/")) continue; // (Vercel serves it)
        const file = url.pathname.endsWith("/") ? `${url.pathname}index.html` : url.pathname;
        assert.ok(existsSync(join(dist, file)), `${path}: ${address} has no file`);
        if (url.hash) assert.ok(hasId(PAGES[url.pathname], url.hash.slice(1)), `${path}: ${address} has no element`);
      }
    }
  }
  for (const id of ["live-sharing", "questions"]) assert.ok(hasId(home, id), `the home has no #${id}`);
  for (const id of ["tag", "options", "bundler", "live", "anywhere", "source", "limits", "stable"]) assert.ok(hasId(install, id), `/install/ has no #${id}`);
});

test("the old addresses redirect for good, with and without the slash", async () => {
  const { redirects, trailingSlash } = JSON.parse(await readFile(join(app, "vercel.json"), "utf8"));
  assert.equal(trailingSlash, true);
  assert.deepEqual(redirects, [
    { source: "/live", destination: "/#live-sharing", permanent: true },
    { source: "/live/", destination: "/#live-sharing", permanent: true },
    { source: "/demo", destination: "/", permanent: true },
    { source: "/demo/", destination: "/", permanent: true },
  ]);
});

/** Every file of the site that is text, but the tool's own (their packages answer for them). */
async function ours() {
  const all = await readdir(dist, { recursive: true });
  const names = all.filter((name) => /\.(html|js|txt|xml)$/.test(name) && !/^doodl-notes[\w-]*\.js$/.test(name));
  return Promise.all(names.map(async (name) => [name, await read(name)]));
}

test("no local address and nothing of the sketches is left", async () => {
  for (const [name, text] of await ours()) {
    for (const trace of [/localhost:\d/, /127\.0\.0\.1/, /\/room\//, /\.\/tool\//, /_doodl-hub|\/opt\/projects/]) assert.doesNotMatch(text, trace, `${name}: ${trace}`);
  }
});

test("words the site never says", () => {
  for (const [where, text] of [["/", words(home)], ["/install/", words(install)], ["/404", words(notFound)], ["llms.txt", llms], ...Object.entries(greetings).map(([path, html]) => [path, words(html)])]) {
    for (const word of [/\bprivate\b/i, /\bsecure/i, /serverless/i, /\bMCP\b/, /\b(?:still|go|goes|going) live\b/i, /\blive page\b/i, /\bsite is live\b/i]) assert.doesNotMatch(text, word, `${where}: ${word}`);
  }
});

test("local.js asks no network and keeps nothing", async () => {
  assert.doesNotMatch(await read(built["home/local.js"]), /wss:\/\/|stun:|RTCPeer|sessionStorage|localStorage/);
});

test("the tool's files are the packages' own, byte for byte", async () => {
  const notes = join(app, "../../packages/doodl-notes/dist");
  const live = join(app, "../../packages/doodl-notes-live/dist");
  const room = (await readdir(live)).filter((name) => /^doodl-notes-room-.+\.js$/.test(name));
  assert.equal(room.length, 1);
  assert.deepEqual((await readdir(dist)).filter((name) => /^doodl-notes-room-.+\.js$/.test(name)), room);
  for (const [folder, name] of [[notes, "doodl-notes.js"], [notes, "doodl-notes-anywhere.js"], [live, "doodl-notes-live.js"], [live, room[0]]]) {
    assert.ok((await readFile(join(dist, name))).equals(await readFile(join(folder, name))), `dist/${name} differs from its package's`);
  }
  assert.ok(install.includes(`href="/${room[0]}"`), "/install/ offers the room file of this build");
});

test("while the packages are not on npm, nothing offers them", { skip: PACKAGES_ON_NPM && "they are" }, () => {
  for (const html of [home, install]) {
    assert.doesNotMatch(markup(html), /get-ways|data-next="package"|pane-code|next-code/);
    assert.doesNotMatch(words(html), /\b(?:npm install|pnpm add|yarn add|bun add)\b/);
  }
  assert.match(llms, /Planned npm names, not published yet/);
});

test("the switch for the packages works both ways", async () => {
  const source = (name) => readFile(join(app, "src/design", name, "index.html"), "utf8");
  const [a, b] = [await source("home"), await source("install")];
  const address = (key) => `/_design/${key}`;
  const on = homePage(a, { packages: true, faq: HOME_FAQ, address }).body;
  const off = homePage(a, { packages: false, faq: HOME_FAQ, address }).body;
  assert.equal(on.match(/data-way="(?:tag|npm|pnpm|yarn|bun)"/g).length, 5);
  assert.equal(on.match(/data-code=/g).length, 5);
  assert.ok(!off.includes("get-ways"));
  assert.equal(off.match(/data-code=/g).length, 1);
  assert.ok(!on.includes("one-way") && off.includes('class="get-card one-way"'));
  const room = "doodl-notes-room-TEST.js";
  const all = installPage(b, { packages: true, room, address }).body;
  const tag = installPage(b, { packages: false, room, address }).body;
  for (const part of ["get-ways", 'id="pane-code"', 'id="next-code"', "from a package manager instead of a file"]) assert.ok(all.includes(part) && !tag.includes(part), part);
  assert.ok(tag.includes("These imports use the planned npm names"));
  assert.ok(tag.includes(`href="/${room}"`));
});

test("the home tells the tool that its hint was seen, only where nothing is stored", () => {
  assert.ok(home.indexOf(HINT_SEEN) > 0 && home.indexOf(HINT_SEEN) < home.indexOf(`src="${built["home/home.js"]}"`), "before the script that loads the tool");
  const run = (stored) => {
    const kept = new Map(stored === null ? [] : [["doodl-notes:settings", stored]]);
    new Function("localStorage", HINT_SEEN.replace(/<\/?script>/g, ""))({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) });
    return kept.get("doodl-notes:settings");
  };
  assert.equal(run(null), '{"hint":true}');
  assert.equal(run('{"keys":false}'), '{"keys":false}');
});

test("an edit that no longer finds its place fails", () => {
  assert.throws(() => edit("<a></a>", /<b>/, ""), /expected 1 times, found 0/);
  assert.throws(() => edit("<b><b>", /<b>/, ""), /found 2/);
  assert.throws(() => homePage("<body></body>", { packages: false, faq: [], address: (key) => key }), /design:/);
});

test("no cache can pair a new page with an old file of its own: hashed names for good, fixed names revalidated", async () => {
  for (const [key, at] of Object.entries(built)) {
    assert.match(at, /^\/_design\/[\w-]+\.[0-9a-f]{10}\.(js|html|woff2)$/, key);
    const name = at.slice(at.lastIndexOf("/") + 1);
    assert.equal(createHash("sha256").update(await readFile(join(dist, at))).digest("hex").slice(0, 10), name.split(".")[1], `${name} is not what its name says`);
  }
  // Every script of a page is one of them (the analytics script is Vercel's own), and every style is in its page.
  for (const html of Object.values(PAGES)) {
    for (const [, src] of html.matchAll(/<script\b[^>]*?\ssrc="([^"]*)"/g)) assert.ok(src.startsWith("/_design/") || src === "/_vercel/insights/script.js", src);
    assert.doesNotMatch(html, /<link rel="stylesheet"/);
  }
  const { headers } = JSON.parse(await readFile(join(app, "vercel.json"), "utf8"));
  assert.deepEqual(headers, [
    { source: "/_design/(.*)", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
    { source: "/(doodl-notes.*)", headers: [{ key: "Cache-Control", value: "public, max-age=0, must-revalidate" }] },
  ]);
});

test("doodl-notes.js is under the 90 KB gzipped that the home says", async () => {
  assert.ok(gzipSync(await readFile(join(dist, "doodl-notes.js")), { level: 9 }).length <= 90_000);
});

test("analytics never sends the query or the fragment, which can carry notes or a session's key", () => {
  const window = {};
  new Function("window", ANALYTICS_INLINE)(window);
  const [name, beforeSend] = window.vaq[0];
  assert.equal(name, "beforeSend");
  const sent = beforeSend({ type: "pageview", url: "https://doodl-notes.n-uf.com/?a=1#doodl=secret" });
  assert.deepEqual(sent, { type: "pageview", url: "https://doodl-notes.n-uf.com/" });
  assert.equal(beforeSend({ type: "pageview", url: "not an address" }), null);
});
