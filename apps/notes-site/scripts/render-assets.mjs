// Draw the site's committed pictures again. Run it by hand, never in a build:
//
//   node scripts/render-assets.mjs icons   # public/favicon.ico, favicon-96/-192.png, apple-touch-icon.png, from favicon.svg
//   node scripts/render-assets.mjs og      # public/og.png, the 1200x630 share card, from the card below
//   node scripts/render-assets.mjs shots   # public/img/demo-*.webp, the real demo with its example notes (build it first)
//
// After a changed icon or card, raise its `?v=` in src/data/site.mjs: networks and browsers cache them by address.
// It drives the Chrome installed on this machine with the demo package's Playwright; sharp is Astro's. Neither is a
// dependency of this app.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const app = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(app, "public");
const demoPackage = join(app, "../../packages/doodl-notes-demo");
const require = createRequire(join(app, "package.json"));
const { chromium } = createRequire(join(demoPackage, "package.json"))("playwright");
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

const CARD = `
<style>
  body{font-family:system-ui,sans-serif;color:#1c1a1e;padding:44px;
    background:radial-gradient(60% 70% at 8% 6%,#6f9f84 0,transparent 62%),radial-gradient(60% 60% at 98% 22%,#a0a86a 0,transparent 62%),radial-gradient(80% 70% at 45% 108%,#5f8f98 0,transparent 70%),#6c9279}
  .sheet{position:relative;width:1112px;height:542px;padding:56px 60px;border-radius:32px;background:#f6faf7}
  .brand{display:flex;align-items:center;gap:16px;font-size:34px;font-weight:700;letter-spacing:-.02em}
  .brand svg{width:52px;height:52px}
  h1{margin-top:52px;width:720px;font-size:70px;font-weight:700;line-height:1.16;letter-spacing:-.035em}
  .hl{position:relative;padding:2px 8px;margin:0 -8px;border-radius:6px;background:rgba(255,197,61,.55)}
  .oval{position:relative;display:inline-block}
  .oval::before{content:"";position:absolute;inset:-4px -22px -8px;border:5px solid #3e63dd;border-radius:50%;transform:rotate(-2deg)}
  .pin{position:absolute;width:38px;height:38px;border-radius:50%;font-size:22px;font-weight:700;line-height:38px;letter-spacing:0;text-align:center}
  .url{position:absolute;left:60px;bottom:44px;font-size:26px;color:#55525b}
  .note{position:absolute;right:48px;width:270px;border:3px solid;border-radius:18px;background:#fff;font-size:24px;line-height:1.35;padding:16px 20px 18px}
  .note b{display:flex;align-items:center;gap:10px;margin-bottom:8px;font-size:19px;color:#55525b}
  .note i{width:28px;height:28px;border-radius:50%;font-style:normal;font-size:17px;line-height:28px;text-align:center}
</style>
<div class="sheet">
  <div class="brand">${mark}doodl-notes</div>
  <h1>Draw &nbsp;<span class="oval">notes<span class="pin" style="left:-44px;top:-18px;background:#3e63dd;color:#fff">1</span></span><br>on your website<br>with <span class="hl">one script tag<span class="pin" style="left:-20px;top:-20px;background:#ffc53d;color:#000">2</span></span></h1>
  <p class="url">doodl-notes.n-uf.com</p>
  <div class="note" style="top:132px;border-color:#3e63dd"><b><i style="background:#3e63dd;color:#fff">1</i>Note 1</b>The mark is the note.</div>
  <div class="note" style="top:318px;border-color:#ffc53d"><b><i style="background:#ffc53d;color:#000">2</i>Note 2</b>Then copy them all for your agent.</div>
</div>`;

async function og(browser) {
  const png = await draw(browser, CARD, 1200, 630);
  await writeFile(join(out, "og.png"), await sharp(png).png({ palette: true, quality: 92 }).toBuffer());
}

async function shots(browser) {
  const { startDemo } = await import(join(demoPackage, "scripts/serve.mjs"));
  const demo = await startDemo({ build: false });
  await mkdir(join(out, "img"), { recursive: true });
  for (const colorScheme of /** @type {const} */ (["light", "dark"])) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 810 }, deviceScaleFactor: 1, colorScheme, reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto(demo.url);
    await page.click("[data-load-notes]:enabled");
    await page.waitForFunction(() => /** @type {any} */ (globalThis).doodlNotes.getDocument().notes.length >= 4);
    await page.click("[data-dismiss]");
    await page.getByRole("button", { name: "Got it" }).click({ timeout: 1500 }).catch(() => undefined);
    // Longer than any message of the overlay stays on screen.
    await page.waitForTimeout(11_000);
    // The notes list, then the box of the note on the page's button.
    await page.getByRole("button", { name: "4 notes", exact: true }).click();
    await page.getByRole("button", { name: "Open note 3" }).click();
    await page.mouse.move(10, 400);
    await page.waitForTimeout(800);
    await writeFile(join(out, `img/demo-${colorScheme}.webp`), await sharp(await page.screenshot()).webp({ quality: 84 }).toBuffer());
    await context.close();
  }
  await demo.close();
}

const jobs = { icons, og, shots };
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
