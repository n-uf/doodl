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
import { GREETINGS, sentPath } from "../src/data/greetings.ts";
import { HOME, INSTALL } from "../src/data/pages.ts";
import { ANALYTICS_INLINE, PACKAGES_ON_NPM, SHARE_IMAGE, SITE_URL } from "../src/data/site.mjs";
import { INKS, MAX_WORDS, PAPERS, RUN, SIZES, backTo, readLink, writeLink } from "../src/design/greetings/link.js";
import { createGif, indexer, paletteOf } from "../src/design/greetings/gif.js";
import { READY } from "../src/design/greetings/ready.js";
import { STICKERS } from "../src/design/greetings/stickers.js";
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
const cardPages = Object.fromEntries(await Promise.all(GREETINGS.map(async ({ path }) => [sentPath(path), await read(`${sentPath(path).slice(1)}index.html`)])));
const PAGES = { "/": home, "/install/": install, "/404.html": notFound, ...greetings, ...cardPages };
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
    for (const wish of [...page.wishes, ...page.south.wishes]) assert.ok(words(html).includes(wish) && wish.length <= 60 && wish.length <= MAX_WORDS, wish);
    // In the south each card has a twin, but for the plain one, which stays; and there are as many wishes and stickers.
    assert.deepEqual([page.south.cards.length, page.south.wishes.length, page.south.stickers.length, new Set(page.south.stickers).size], [page.cards.length - 1, page.wishes.length, 10, 10]);
    assert.deepEqual(page.cards.map(({ paper }) => !!paper), page.cards.map((_, i) => i === page.cards.length - 1));
    for (const { id, name, pen } of [...page.cards, ...page.south.cards]) {
      assert.match(id, /^[a-z]+$/, "an id that a link can carry");
      assert.ok(html.includes(`<symbol id="card-${id}"`) && html.includes(`<symbol id="hint-${id}"`) && words(html).includes(name), id);
      assert.ok(INKS.some((ink) => ink.name === pen), `${id}: there is no pen "${pen}"`);
    }
    assert.equal(page.stickers.length, 10); assert.equal(new Set(page.stickers).size, 10);
    // The ways into the site stay in sight (the card pages are what people pass on).
    for (const way of ["/", "/install/", page.path === "/christmas/" ? "/new-year/" : "/christmas/"]) assert.ok(addresses(html).includes(way), `${page.path} has no link to ${way}`);
    assert.doesNotMatch([page.title, page.description, ...page.wishes, ...page.south.wishes].join(" "), /\b20\d\d\b/, "nothing to change next year");
  }
  // A card that was sent has an address of its own: a chat shows it as a card for you, and not as an invitation to draw one.
  for (const { path, title, sent, image } of GREETINGS) {
    const html = cardPages[sentPath(path)], png = await readFile(join(dist, new URL(sent.image.url).pathname));
    assert.deepEqual([meta(html, "robots"), meta(html, "og:url"), meta(html, "og:image"), meta(html, "twitter:image")], ["noindex, follow", SITE_URL + sentPath(path), sent.image.url, sent.image.url]);
    for (const [key, said] of [["og:title", sent.title], ["twitter:title", sent.title], ["description", sent.description], ["og:description", sent.description], ["og:image:alt", sent.image.alt]]) assert.equal(decode(meta(html, key)), said);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [sent.image.width, sent.image.height]); assert.match(sent.title, /for you$/); assert.notEqual(sent.title, title); assert.notEqual(sent.image.url, image.url);
    assert.equal(markup(html).replace(/<head>[\s\S]*?<\/head>/, ""), markup(greetings[path]).replace(/<head>[\s\S]*?<\/head>/, ""), "and it is the same page");
  }
  // (robots.txt has to let them be read, or a crawler would never see the noindex, nor a network the card.)
  assert.doesNotMatch(await read("robots.txt"), /Disallow/);
});

test("a card's link: what was drawn comes back, close to where it was", () => {
  for (const [path, samples] of Object.entries(SAMPLES)) {
    for (const sample of samples) {
      const { url, fits } = writeLink(sample, SITE_URL + path), came = readLink(new URL(url).hash);
      assert.equal(fits, "well");
      assert.deepEqual([came.card, came.paper, came.words, came.name, came.whole, came.sign.length, came.things.length], [sample.card, sample.paper, sample.words, sample.name, true, sample.sign.length, sample.things.length]);
      [...came.sign, ...came.things].forEach((thing, i) => {
        const was = [...sample.sign, ...sample.things][i];
        if (!("points" in was)) return assert.deepEqual(thing, was);
        assert.deepEqual([thing.ink, thing.size, thing.points[0], thing.points.at(-1)], [was.ink, was.size, was.points[0], was.points.at(-1)]);
        for (const { x, y } of thing.points) assert.ok(was.points.some((p) => Math.hypot(p.x - x, p.y - y) < 1), "no point that was not drawn");
      });
    }
  }
  // Words of any language, what leaves the card, a turn either way, and a pen that was pressed.
  const stroke = { ink: 6, size: 2, points: [{ x: -40, y: 1200 }, { x: 980, y: -300 }], pressures: [0.25, 1] };
  const odd = { card: "tree", paper: 8, words: "Щастя & <b>здоров’я</b> 🎄", name: "Їжак 🦔", sign: [stroke], things: [stroke, { art: 3, x: -20, y: 1010, width: 1500, turn: 359 }, { text: "Гоп! <i>", ink: 0, x: -5, y: 990, size: 92, wrap: 760, turn: 180 }] };
  assert.deepEqual(readLink(writeLink(odd, "").url), { ...odd, whole: true });
  assert.equal(readLink(writeLink({ card: "tree", things: [{ ...odd.things[1], turn: -10 }] }, "").url).things[0].turn, 350);
  // A pen that was pressed the same everywhere is as a mouse is, and one that reports more than there is counts as all.
  const pressed = (pressures) => readLink(writeLink({ card: "tree", things: [{ ...stroke, pressures }] }, "").url).things[0].pressures;
  assert.deepEqual([pressed([0.5, 0.5]), pressed([-1, 7])], [undefined, [0, 1]]);
});

test("a card that answers one has it in its link, and a page from before there were answers reads the rest", () => {
  const [mine, , theirs] = SAMPLES["/christmas/"], { url, fits } = writeLink({ ...mine, to: theirs }, SITE_URL + "/christmas/"), alone = writeLink(mine, SITE_URL + "/christmas/").url, came = readLink(new URL(url).hash), { to, ...rest } = came;
  assert.equal(fits, "well"); assert.ok(url.startsWith(`${alone}.${theirs.card}.`), "the card itself is where it always was"); assert.deepEqual(rest, readLink(new URL(alone).hash)); assert.deepEqual({ ...to, whole: true }, readLink(writeLink(theirs, "").url));
  // The other card is there whole or not at all, and never costs anything of this one.
  for (let end = alone.length; end < url.length; end++) { const cut = readLink(new URL(url.slice(0, end)).hash); assert.deepEqual([cut.whole, cut.to], [true, undefined], `cut at ${end}`); }
  for (const behind of [".", ".hello.world", ".See.you", " or.so.it", "?a=b.c.d"]) assert.equal(readLink(new URL(alone).hash + behind).to, undefined, behind);
  // The desk where a card is answered: that card, without the one that it answered.
  const desk = backTo(came, "/christmas/"); assert.ok(desk.startsWith(`/christmas/#back=${mine.card}.`)); assert.deepEqual(readLink(desk.slice("/christmas/".length)), rest);
});

test("a card's link has no long run of letters and digits, at which an iPhone would end it", () => {
  const longest = (url) => Math.max(...url.split(/[^A-Za-z0-9]/).map(({ length }) => length));
  const line = (y) => ({ ink: 3, size: 1, points: Array.from({ length: 60 }, (_, i) => ({ x: 20 + 16 * i, y: y + (i % 2) * 14 })) }), things = [100, 300, 500, 700].map(line);
  const card = { card: "tree", things, to: { card: "snowman", things } }, { url } = writeLink(card, SITE_URL + "/christmas/"), [, own, , theirs] = new URL(url).hash.split(".");
  assert.ok(own.length > 600 && theirs.length > 600, "long enough to matter"); assert.equal(longest(url), RUN); assert.doesNotMatch(url, /\/$|\/\.|\/\/(?!doodl)/);
  for (const samples of Object.values(SAMPLES)) for (const sample of samples) assert.ok(longest(writeLink(sample, "").url) <= RUN);
  // It is the same card as in a link from before, which had nothing between the runs.
  const { hash } = new URL(url), came = readLink(hash); assert.equal(came.whole, true); assert.equal(came.things.length, 4); assert.equal(came.to.things.length, 4); assert.deepEqual(readLink(hash.replaceAll("/", "")), came);
});

test("a card's link that was sent on the first day is read for good", () => {
  // Never change this address. A change of the format gets a number of its own (link.js).
  assert.deepEqual(readLink("#card=tree.AgIFSGVsbG8DTWlhAQ4CFCg8AAMJA2TIAcgBAAA8QAToB6AG3AHeAoACSG_YBJADXAAF"), {
    card: "tree", paper: 2, words: "Hello", name: "Mia", whole: true,
    sign: [{ ink: 6, size: 1, points: [{ x: 10, y: 20 }, { x: 40, y: 20 }] }],
    things: [{ ink: 1, size: 1, points: [{ x: 50, y: 100 }, { x: 150, y: 100 }, { x: 150, y: 130 }] }, { art: 4, x: 500, y: 400, width: 220, turn: 350 }, { text: "Ho", ink: 0, x: 300, y: 200, size: 92, wrap: 0, turn: 5 }],
  });
  // The lists that a link counts in: what is there keeps its place, new ones come after it.
  assert.deepEqual(INKS.slice(0, 7).map(({ name }) => name), ["White", "Yellow", "Orange", "Red", "Green", "Blue", "Coal"]);
  assert.deepEqual(SIZES.slice(0, 3).map(({ name }) => name), ["Fine", "Medium", "Broad"]);
  assert.deepEqual(PAPERS.slice(1, 9).map(({ name }) => name), ["Pine", "Berry", "Night", "Violet", "Teal", "Gold", "Rose", "Snow"]);
  assert.deepEqual(STICKERS.slice(0, 20).map(({ id }) => id), ["eyes", "moustache", "santa", "carrot", "star", "heart", "gift", "cane", "holly", "flake", "party", "bow", "shades", "balloon", "cheers", "spark", "cowboy", "sun", "drink", "crab"]);
  // And the cards that were sent have to be there: their ids are in the links.
  const ids = ({ cards, south }) => [...cards, ...south.cards].map(({ id }) => id);
  assert.deepEqual(GREETINGS.map(ids), [["tree", "snowman", "deer", "socks", "snow", "green", "cactus", "melted", "lei", "boots", "sand"], ["year", "sky", "clock", "list", "cat", "violet", "neon", "miami", "never", "towel", "rodeo"]]);
});

test("every card has four drawings that are ready, and each of them fits in a link", () => {
  const cards = GREETINGS.flatMap(({ cards, south }) => [...cards, ...south.cards]); assert.deepEqual(Object.keys(READY).sort(), cards.map(({ id }) => id).sort());
  for (const [card, ideas] of Object.entries(READY)) {
    assert.equal(ideas.length, 4, card); assert.equal(new Set(ideas.map(({ name }) => name)).size, 4, card);
    for (const { name, things } of ideas) {
      const { url, fits } = writeLink({ card, things }, ""), came = readLink(url), what = `${card}: ${name}`; assert.deepEqual([fits, came.things.length, came.whole], ["well", things.length, true], what); assert.ok(things.length > 0 && name.length <= 20, what);
      for (const thing of things) if ("art" in thing) assert.ok(STICKERS[thing.art], `${what}: a sticker that is not there`); else assert.ok(INKS[thing.ink], what);
    }
    assert.equal(writeLink({ card, things: ideas.flatMap(({ things }) => things) }, "").fits, "well", `${card}: all four together`);
  }
});

/** What a GIF shows, read as any program would: its pictures as places in the palette, and how long each stands. */
function readGif(bytes) {
  const short = (at) => bytes[at] | (bytes[at + 1] << 8), [width, height] = [short(6), short(8)], pictures = [], shown = new Uint8Array(width * height), loops = Buffer.from(bytes).includes("NETSCAPE2.0"); let at = 13 + 3 * 2 ** ((bytes[10] & 7) + 1), clock = 0, clear = -1;
  while (bytes[at] !== 0x3b) {
    if (bytes[at] === 0x21) { if (bytes[at + 1] === 0xf9) { clock = short(at + 4) * 10; clear = bytes[at + 3] & 1 ? bytes[at + 6] : -1; } at += 2; while (bytes[at]) at += bytes[at] + 1; at++; continue; }
    assert.equal(bytes[at], 0x2c, `a picture at ${at}`); const [left, top, w, h] = [1, 3, 5, 7].map((by) => short(at + by)), least = bytes[at + 10], data = []; at += 11; while (bytes[at]) { data.push(...bytes.subarray(at + 1, at + 1 + bytes[at])); at += bytes[at] + 1; } at++;
    const CLEAR = 1 << least, out = []; let list = [], size = least + 1, bits = 0, held = 0, before;
    for (const byte of data) {
      held |= byte << bits; bits += 8;
      while (bits >= size) {
        const code = held & ((1 << size) - 1); held >>>= size; bits -= size;
        if (code === CLEAR) { list = Array.from({ length: CLEAR + 2 }, (_, i) => [i]); size = least + 1; before = undefined; continue; }
        if (code === CLEAR + 1) break;
        const entry = list[code] ?? [...before, before[0]]; out.push(...entry); if (before && list.length < 4096) list.push([...before, entry[0]]); if (list.length === 1 << size && size < 12) size++; before = entry;
      }
    }
    assert.equal(out.length, w * h); out.forEach((color, i) => { if (color !== clear) shown[(top + Math.floor(i / w)) * width + left + (i % w)] = color; }); pictures.push({ pixels: shown.slice(), clock });
  }
  return { width, height, loops, pictures };
}

test("the GIF of a card holds each picture point for point, and stands as long as it should", () => {
  let seed = 7; const random = (n) => Math.floor(((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x80000000) * n), [width, height] = [97, 61];
  const colors = Array.from({ length: 300 }, () => [random(256), random(256), random(256), 255]), picture = (colorOf) => Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => colorOf(Math.floor(i / 4))[i % 4]);
  const flat = picture((i) => colors[Math.floor(i / 50) % 9]), patch = flat.slice(); for (let y = 20; y < 40; y++) for (let x = 30; x < 60; x++) patch.set(colors[(x * y) % 300], (y * width + x) * 4);
  const noise = picture(() => colors[random(300)]), all = [flat, patch, patch, noise, flat], palette = paletteOf(all), placed = indexer(palette), gif = createGif(width, height, palette); assert.ok(palette.length <= 255 * 3);
  all.forEach((one, i) => gif.frame(placed(one), 100 + 10 * i)); const read = readGif(gif.done());
  assert.deepEqual([read.width, read.height, read.loops, read.pictures.map(({ clock }) => clock)], [width, height, true, [100, 230, 130, 140]], "the same picture twice stands longer");
  [flat, patch, noise, flat].forEach((one, i) => assert.deepEqual(read.pictures[i].pixels, placed(one), `picture ${i}`));
  // Few colours come back as they were.
  const few = paletteOf([flat]), at = indexer(few)(flat); for (let i = 0; i < at.length; i += 37) assert.deepEqual([...few.subarray(at[i] * 3, at[i] * 3 + 3)], [...flat.subarray(i * 4, i * 4 + 3)]);
});

test("a card's link that is no card, was cut off, or holds too much", () => {
  for (const hash of ["", "#", "#doodl=abc", "#card=", "#card=tree", "#card=Tree.AQ"]) assert.equal(readLink(hash), undefined, hash);
  for (const [path, samples] of Object.entries(SAMPLES)) for (const sample of samples) {
    const { url } = writeLink(sample, ""), all = readLink(url), start = url.indexOf(".") + 1, count = ({ sign, things }) => [...sign, ...things].reduce((sum, thing) => sum + ("points" in thing ? thing.points.length : 1), 0);
    // The words are at the front, after 2 bytes, each with its length. From there on a cut link has all of them.
    const afterWords = start + Math.ceil(((5 + sample.words.length + sample.name.length) * 4) / 3);
    let before = 0;
    for (let end = start; end < url.length; end++) {
      const cut = readLink(url.slice(0, end)), what = `${path}${sample.card}, cut at ${end}`;
      assert.equal(cut.whole, false, what);
      if (end > afterWords) assert.deepEqual([cut.words, cut.name], [sample.words, sample.name], what);
      assert.ok(count(cut) >= before, `${what}: more of the link is never less of the drawing`); before = count(cut);
      assert.deepEqual(cut.things.slice(0, -1), all.things.slice(0, Math.max(0, cut.things.length - 1)), what);
    }
    assert.ok(before > 0);
    // What a chat put behind it is no part of it.
    for (const behind of [".", ")", "?x=1", "&fbclid=abc", " hello"]) assert.deepEqual(readLink(url + behind), all, behind);
  }
  for (const junk of ["_____", "AQAB_w", "AgAA", "AgAAAAEB_-_____", "AgAAAAFABA"]) assert.equal(readLink(`#card=tree.${junk}`).whole, false, junk);
  // A sticker and a paper of a newer page do not stop the rest.
  assert.deepEqual(readLink(writeLink({ card: "tree", paper: 99, things: [{ art: 900, x: 1, y: 2, width: 3, turn: 4 }, { ink: 1, size: 0, points: [{ x: 5, y: 6 }] }] }, "").url), { card: "tree", paper: 0, words: "", name: "", sign: [], things: [{ art: 900, x: 1, y: 2, width: 3, turn: 4 }, { ink: 1, size: 0, points: [{ x: 5, y: 6 }] }], whole: true });
  // Ink that wanders: first kept a little more loosely, then said to be long, then refused.
  const wander = (strokes) => ({ card: "tree", things: Array.from({ length: strokes }, (_, i) => ({ ink: 1, size: 0, points: Array.from({ length: 40 }, (_, k) => ({ x: 500 + (i % 9) * 40 + 9 * k + 2 * Math.sin(k * 2), y: 200 + i * 3 + 30 * Math.sin(k / 2) })) })) });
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
  assert.deepEqual(redirects.filter(({ has }) => !has), [
    { source: "/live", destination: "/#live-sharing", permanent: true },
    { source: "/live/", destination: "/#live-sharing", permanent: true },
    { source: "/demo", destination: "/", permanent: true },
    { source: "/demo/", destination: "/", permanent: true },
  ]);
});

test("a chat app that plays pictures gets the share card that moves, and every other one the still", async () => {
  const { redirects } = JSON.parse(await readFile(join(app, "vercel.json"), "utf8"));
  for (const { image } of GREETINGS) {
    const { pathname } = new URL(image.url), way = redirects.find(({ source }) => source === pathname); assert.equal(way.destination, pathname.replace(".png", ".gif")); assert.equal(way.permanent, false);
    const [{ type, key, value }] = way.has, plays = (agent) => new RegExp(`^${value}$`).test(agent); assert.deepEqual([type, key], ["header", "user-agent"]);
    for (const agent of ["Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)", "Slack-ImgProxy (+https://api.slack.com/robots)", "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)", "TelegramBot (like TwitterBot)"]) assert.equal(plays(agent), true, agent);
    // (iMessage says that it is Facebook and Twitter.)
    for (const agent of ["WhatsApp/2.23.20.0", "facebookexternalhit/1.1 Facebot Twitterbot/1.0", "Twitterbot/1.0", "LinkedInBot/1.0", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"]) assert.equal(plays(agent), false, agent);
    // As wide as the still is to its height; the first picture is the finished card, for whoever shows only that one.
    const gif = readGif(await readFile(join(dist, way.destination))), [first, second] = gif.pictures; assert.equal(gif.width / gif.height, image.width / image.height); assert.ok(gif.loops && gif.pictures.length > 30);
    assert.ok(first.clock >= 1500 && Buffer.from(first.pixels).equals(Buffer.from(gif.pictures.at(-1).pixels)) && !Buffer.from(first.pixels).equals(Buffer.from(second.pixels)), pathname);
  }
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

// On a phone this box ends the stage before the questions (real.css); e2e/ checks what is then on the screen.
test("the home's stage stands in a box of its own that is closed before the questions", () => {
  const page = markup(home).replace(/<!--[\s\S]*?-->/g, "");
  const [from, stage, to] = ['<div class="scenes">', 'id="stage"', '<section class="ask"'].map((mark) => page.indexOf(mark));
  assert.ok(from > 0 && from < stage && stage < to, `${from} ${stage} ${to}`);
  const box = page.slice(from, to);
  assert.equal(box.match(/<div\b/g).length, box.match(/<\/div>/g).length);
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
