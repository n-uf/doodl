// Draw the site's committed pictures again. Run it by hand, never in a build:
//
//   node scripts/render-assets.mjs icons   # public/favicon.ico, favicon-96/-192.png, apple-touch-icon.png, from favicon.svg
//   node scripts/render-assets.mjs og      # public/og.png, the 1200x630 share card: the home's first screen (build first)
//   node scripts/render-assets.mjs greetings # public/og-christmas.png and .gif, og-new-year.png and .gif: the greeting pages' cards (build first)
//   node scripts/render-assets.mjs sent    # public/og-christmas-card.png, og-new-year-card.png: what a chat shows of a card that was sent (build first)
//
// After a changed icon or card, raise its `?v=` in src/data/site.mjs (a greeting's: src/data/greetings.ts): networks and browsers cache them by address.
// It drives the Chrome installed on this machine; sharp is Astro's, not a dependency of this app.
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright";
import { GREETINGS, sentPath } from "../src/data/greetings.ts";
import { createGif, indexer, paletteOf } from "../src/design/greetings/gif.js";
import { writeLink } from "../src/design/greetings/link.js";
import { SAMPLES } from "./greeting-samples.mjs";
import { serveDist } from "./serve-dist.mjs";

const app = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(app, "public");
const require = createRequire(join(app, "package.json"));
const sharp = createRequire(require.resolve("astro/package.json"))("sharp");

const mark = await readFile(join(out, "favicon.svg"), "utf8");

/** Take a picture of `html` at a size. `transparent` keeps the corners of a rounded icon clear. */
async function draw(browser, html, width, height, transparent = false) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(`<!doctype html><style>*{box-sizing:border-box;margin:0}body{width:${width}px;height:${height}px;overflow:hidden}svg{display:block}</style>${html}`);
  const png = await page.screenshot({ omitBackground: transparent });
  await page.close();
  return png;
}

/** An .ico file with PNG images in it. */
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let at = head.length;
  images.forEach(({ size, png }, i) => {
    const entry = 6 + 16 * i;
    head.writeUInt8(size, entry);
    head.writeUInt8(size, entry + 1);
    head.writeUInt16LE(1, entry + 4);
    head.writeUInt16LE(32, entry + 6);
    head.writeUInt32LE(png.length, entry + 8);
    head.writeUInt32LE(at, entry + 12);
    at += png.length;
  });
  return Buffer.concat([head, ...images.map(({ png }) => png)]);
}

async function icons(browser) {
  const at = (size, svg = mark) => draw(browser, svg.replace("<svg ", `<svg width="${size}" height="${size}" `), size, size, true);
  await writeFile(join(out, "favicon.ico"), ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, png: await at(size) })))));
  await writeFile(join(out, "favicon-96.png"), await at(96));
  await writeFile(join(out, "favicon-192.png"), await at(192));
  // iOS shows a full square, and rounds its corners itself: the doodle on a sheet of paper.
  await writeFile(join(out, "apple-touch-icon.png"), await at(180, mark.replace(/>([\s\S]*)<\/svg>/, (_, doodle) => `><rect width="32" height="32" fill="#fff"/><g transform="translate(3.800 3.700) scale(.755)">${doodle}</g></svg>`)));
}

/** The home as it stands after the show: with less motion it is there at once, its three notes drawn and written. */
async function og(browser) {
  const site = await serveDist();
  const context = await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1, reducedMotion: "reduce" });
  // (No first-run hint of the tool on the card.)
  await context.addInitScript(() => localStorage.setItem("doodl-notes:settings", '{"hint":true}'));
  const page = await context.newPage();
  await page.goto(site.url);
  await page.waitForFunction(() => /** @type {any} */ (globalThis).doodlNotes?.getDocument().notes?.length === 3);
  // The clouds move to their places and the notes' words appear.
  await page.waitForTimeout(3000);
  const png = await page.screenshot();
  await writeFile(join(out, "og.png"), await sharp(png).png({ palette: true, quality: 92 }).toBuffer());
  await context.close();
  await site.close();
}

/** Three finished cards on each greeting page's desk, as the page shows them to who opens their links (greeting-samples.mjs). */
async function greetings(browser) {
  const site = await serveDist();
  for (const [path, samples] of Object.entries(SAMPLES)) {
    const context = await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1, reducedMotion: "reduce" });
    const cards = [];
    for (const sample of samples) {
      const page = await context.newPage();
      await page.goto(writeLink(sample, site.url + path).url);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(300); // (the ink is painted when the card has its size)
      cards.push(await page.evaluate(() => { const card = document.getElementById("card"); return { html: card.outerHTML, inks: ["ink", "sigInk"].map((id) => { const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById(id)); return { id, src: canvas.toDataURL() }; }) }; }));
      await page.close();
    }
    // The page's own desk and symbols, with the three cards where its content was.
    const page = await context.newPage();
    await page.goto(writeLink({ card: samples[0].card }, site.url + path).url);
    await page.addStyleTag({ content: `html.got { --side: 372px } header, footer, .again { display: none !important } main.og { position: absolute; inset: 0; display: block; padding: 0 } .og .card { position: absolute; left: 399px; top: 72px; scale: 1.13 } .og .card:nth-child(1) { left: 58px; top: 118px; rotate: -8deg; scale: 1 } .og .card:nth-child(2) { left: 756px; top: 118px; rotate: 8deg; scale: 1 } .og img { position: absolute; inset: 0; width: 100%; height: 100% } .og #read { font-size: 25px; white-space: nowrap } .og .card:nth-child(2) #read { visibility: hidden }` });
    await page.evaluate(async (all) => {
      const desk = document.querySelector("main"); desk.className = "og"; desk.innerHTML = all.map(({ html }) => html).join("");
      await Promise.all([...desk.children].flatMap((card, i) => all[i].inks.map(async ({ id, src }) => { const ink = new Image(); ink.src = src; await ink.decode(); card.querySelector(`#${id}`)?.replaceWith(ink); })));
    }, cards);
    await page.waitForTimeout(300);
    // (Whole colours: 256 of them are too few for three pictures and their shadows.)
    const still = await page.screenshot(), name = `og-${path.replaceAll("/", "")}`;
    await writeFile(join(out, `${name}.png`), await sharp(still).png({ compressionLevel: 9 }).toBuffer());
    await writeFile(join(out, `${name}.gif`), await moving(page, still, await steps(context, writeLink(samples[2], site.url + path).url, samples[2])));
    await context.close();
  }
  await site.close();
}

/** What a chat shows of a card that was sent: a card on its desk that nobody has wiped off yet. (No chat knows which one it is.) */
async function sent(browser) {
  const site = await serveDist();
  for (const { path, cards: [{ id }] } of GREETINGS) {
    // (It lies under snow or gold only for who has not asked for less motion.)
    const context = await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1, reducedMotion: "no-preference" }), page = await context.newPage();
    await page.goto(writeLink({ card: id, words: "A card for you" }, site.url + sentPath(path)).url);
    await page.addStyleTag({ content: `html.got { --side: 452px } header, footer, .send, .again, .bit, #sig { display: none !important } main.desk { position: absolute; inset: 0; display: block; padding: 0 } .words { display: none } .card { position: absolute; left: 356px; top: 36px; rotate: -3deg; animation: none !important } #read { clip-path: none !important; opacity: 1 !important; font-size: 44px; white-space: nowrap; overflow: visible; width: max-content; max-width: none } .says-it { font-size: 41px }` });
    await page.evaluate(() => document.fonts.ready); await page.locator(".cover .wiper").waitFor(); await page.waitForTimeout(1200);
    await writeFile(join(out, new URL(GREETINGS.find((one) => one.path === path).sent.image.url).pathname.slice(1)), await sharp(await page.screenshot({ animations: "disabled" })).png({ compressionLevel: 9 }).toBuffer());
    await context.close();
  }
  await site.close();
}

/** Milliseconds from picture to picture of a share card that moves, and how long the finished one stands: at first, and at last. */
const STEP = 100, FIRST = 1800, LAST = 2600;

/** How a card was made, step by step, as its page plays it (show.js): its two canvases, and how much of the wish is there. */
async function steps(context, address, card) {
  const { outputFiles } = await build({ stdin: { contents: 'export { story } from "./show.js"; export { SIDE, SIGN, paint } from "./shapes.js";', resolveDir: join(app, "src/design/greetings") }, write: false, bundle: true, format: "iife", globalName: "cards", target: "es2022", logLevel: "warning" });
  const page = await context.newPage(); await page.goto(address); await page.evaluate(() => document.fonts.ready); await page.addScriptTag({ content: outputFiles[0].text });
  const all = await page.evaluate(([{ things, sign, words }, step]) => {
    const { SIDE, SIGN, paint, story } = /** @type {any} */ (globalThis).cards, tale = story({ things, sign, words }), canvas = (width, height) => Object.assign(document.createElement("canvas"), { width, height });
    const ink = canvas(840, 840), sig = canvas(560, Math.round((560 * SIGN.height) / SIGN.width)), made = [];
    for (let at = 0; at < tale.length; at += step) { const { drawn, signed, wish } = tale.at(at); paint(ink, drawn, SIDE); paint(sig, signed, SIGN.width); made.push({ ink: ink.toDataURL(), sigInk: sig.toDataURL(), wish }); }
    return made;
  }, [{ things: card.things, sign: card.sign, words: card.words }, STEP]);
  await page.close(); return all;
}

/** The share card as a GIF for the apps that play one (vercel.json sends them here): finished at first, for those that show one picture of it, and then the card in the middle is made again. */
async function moving(page, still, all) {
  const [width, height] = [800, 420], pixels = async (png) => new Uint8ClampedArray((await sharp(png).resize(width, height).ensureAlpha().raw().toBuffer()).buffer);
  const middle = page.locator(".og .card").nth(2), shown = [];
  for (const { wish, ...inks } of all) {
    await middle.evaluate(async (card, [sources, part]) => {
      await Promise.all(Object.entries(sources).map(([id, src]) => { const ink = card.querySelectorAll("img")[id === "ink" ? 0 : 1]; ink.src = src; return ink.decode(); }));
      const read = card.querySelector("#read"); read.style.transition = "none"; read.style.clipPath = `inset(-20% ${110 * (1 - part)}% -20% -10%)`;
    }, [inks, wish]);
    shown.push(await pixels(await page.screenshot()));
  }
  const whole = await pixels(still), palette = paletteOf([whole, shown[0]]), placed = indexer(palette), gif = createGif(width, height, palette);
  gif.frame(placed(whole), FIRST); for (const one of shown) gif.frame(placed(one), STEP); gif.frame(placed(whole), LAST); return gif.done();
}

const jobs = { icons, og, greetings, sent };
const names = process.argv.slice(2);
if (names.length === 0 || names.some((name) => !(name in jobs))) {
  console.error(`usage: node scripts/render-assets.mjs ${Object.keys(jobs).join(" | ")}`);
  process.exit(2);
}
const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const name of names) await jobs[/** @type {keyof typeof jobs} */ (name)](browser);
} finally {
  await browser.close();
}
