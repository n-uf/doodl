// Draw the site's committed pictures again. Run it by hand, never in a build:
//
//   node scripts/render-assets.mjs icons   # public/favicon.ico, favicon-96/-192.png, apple-touch-icon.png, from favicon.svg
//   node scripts/render-assets.mjs og      # public/og.png, the 1200x630 share card: the home's first screen (build first)
//   node scripts/render-assets.mjs greetings # public/og-christmas.png, og-new-year.png: the greeting pages' cards (build first)
//
// After a changed icon or card, raise its `?v=` in src/data/site.mjs (a greeting's: src/data/greetings.ts): networks and browsers cache them by address.
// It drives the Chrome installed on this machine; sharp is Astro's, not a dependency of this app.
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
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
  // iOS rounds the corners itself: a full square.
  await writeFile(join(out, "apple-touch-icon.png"), await at(180, mark.replace('rx="7"', 'rx="0"')));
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

/** A greeting as it stands when everything is drawn: its name, its first wish and the picture, without the buttons and the tool. */
async function greetings(browser) {
  const site = await serveDist();
  for (const name of ["christmas", "new-year"]) {
    const context = await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1, reducedMotion: "reduce" });
    await context.route("**/doodl-notes.js", (route) => route.abort());
    const page = await context.newPage();
    await page.goto(`${site.url}/${name}/`);
    // (Networks show a card small: larger words, and the site's name where the buttons were.)
    await page.addStyleTag({ content: ".side, footer, nav { display: none !important } .card { --pad: 40px; grid-template-rows: auto minmax(0, 1fr) !important; padding: 26px 40px 30px !important } header { position: absolute; right: 40px; top: 32px } .card header .brand { font-size: 24px } .band { padding: 0 0 18px } h1 { font-size: 66px } .wishes { font-size: 25px; margin-top: 4px }" });
    await page.waitForTimeout(300);
    await writeFile(join(out, `og-${name}.png`), await sharp(await page.screenshot()).png({ palette: true, quality: 92 }).toBuffer());
    await context.close();
  }
  await site.close();
}

const jobs = { icons, og, greetings };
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
