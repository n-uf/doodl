// Regenerate `site/example-notes.json`: the four notes that "Load example notes" puts on the page.
//
//   pnpm --filter @n-uf/doodl-notes-demo example-notes [-- --out path.json]
//
// It builds the demo, opens it in headless Chromium and draws the notes with the real overlay (a highlight, a box, an
// oval and a pen mark), then writes the overlay's own "Download notes file" output, so the anchors are the ones the
// overlay makes. The box, oval and pen mark are drawn with real mouse input; the highlight is a scripted text selection
// followed by a mouseup (the way the overlay's own tests make one), not a mouse drag. Run it again when the sample page's text or layout changes: the notes anchor to it.
// `DOODL_CHROMIUM` names a browser to use instead of Playwright's own. Only the demo's own server is contacted.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright";
import { startDemo } from "./serve.mjs";

const flag = process.argv.indexOf("--out");
const out = flag > -1 ? process.argv[flag + 1] : join(import.meta.dirname, "../site/example-notes.json");
// The address the file says it came from: the demo's, not this machine's.
const PAGE_URL = "https://doodl-notes.n-uf.com/demo/";

const demo = await startDemo();
const browser = await chromium.launch({ headless: true, ...(process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {}) });
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  // Nothing but the demo's own files.
  await page.route((url) => url.origin !== new URL(demo.url).origin, (route) => route.abort());
  await page.goto(demo.url);
  await page.waitForFunction(() => /** @type {any} */ (window).doodlNotes?.host?.isConnected);

  const state = (/** @type {string[]} */ ...want) => page.waitForFunction((list) => list.includes(/** @type {any} */ (window).doodlNotes.state), want);
  const center = async (/** @type {import("playwright").Locator} */ target) => {
    await target.evaluate((element) => element.scrollIntoView({ block: "center" }));
    await page.waitForTimeout(100);
    return /** @type {{ x: number; y: number; width: number; height: number }} */ (await target.boundingBox());
  };
  /** Type the comment, close the box, and wait for the session to be ready for the next mark. */
  const comment = async (/** @type {string} */ text) => {
    await state("commenting");
    await page.locator(".comment textarea").fill(text);
    await page.keyboard.press("Control+Enter");
    await state("drawing", "highlighting");
  };
  const drag = async (/** @type {{ x: number; y: number }[]} */ points) => {
    const [first, ...rest] = /** @type {[{ x: number; y: number }, ...{ x: number; y: number }[]]} */ (points);
    await page.mouse.move(first.x, first.y);
    await page.mouse.down();
    for (const point of rest) await page.mouse.move(point.x, point.y, { steps: 6 });
    await page.mouse.up();
  };

  await page.evaluate(() => /** @type {any} */ (window).doodlNotes.toggle());
  await state("drawing");

  // 1. A highlight of a sentence in a feature card.
  await page.keyboard.press("h");
  await state("highlighting");
  await center(page.locator("#features .card").nth(1));
  await page.evaluate(() => {
    const paragraph = [...document.querySelectorAll("#features .card p")].find((p) => p.textContent?.startsWith("Reminders go out"));
    const text = /** @type {Text} */ (paragraph?.firstChild);
    const phrase = "Reminders go out at 9:00 on the day an invoice is due";
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, phrase.length);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(range);
    window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  });
  await comment("Can the time be changed? 9:00 is too early for clients in other time zones.");

  // 2. A box round the firm reminder's name and when it goes out.
  await page.keyboard.press("b");
  const head = await center(page.locator("#reminders thead th", { hasText: "Firm" }));
  const when = /** @type {{ y: number; height: number }} */ (await page.locator("#reminders tbody tr").first().locator("td").nth(1).boundingBox());
  await drag([
    { x: head.x - 10, y: head.y - 8 },
    { x: head.x + head.width + 10, y: when.y + when.height + 8 },
  ]);
  await comment("Is a week too soon for this one? Say here that the day can be changed.");

  // 3. An oval round the call to action.
  await page.keyboard.press("o");
  const cta = await center(page.locator(".hero .cta-row .button").first());
  await drag([
    { x: cta.x - 14, y: cta.y - 12 },
    { x: cta.x + cta.width + 14, y: cta.y + cta.height + 12 },
  ]);
  await comment("Say where this goes. A tour, a video, or the features below?");

  // 4. A pen mark: a wavy underline under a question of the FAQ.
  await page.keyboard.press("p");
  const question = await center(page.locator("#faq h3", { hasText: "Can I export my data?" }));
  const baseline = question.y + question.height + 4;
  /** @type {{ x: number; y: number }[]} */
  const wave = [];
  for (let i = 0; i <= 14; i++) wave.push({ x: question.x + (i * 230) / 14, y: baseline + (i % 2 ? 4 : -2) });
  await drag(wave);
  await comment("The answer is one line. Add the file formats.");

  await page.keyboard.press("Escape");
  await state("idle");

  const notes = await page.evaluate(() => /** @type {any} */ (window).doodlNotes.getDocument().notes.length);
  if (notes !== 4) throw new Error(`expected 4 notes, drew ${notes}`);

  // The overlay's own file: what "Download notes file (.json)" writes.
  const [download] = await Promise.all([page.waitForEvent("download"), page.evaluate(() => /** @type {any} */ (window).doodlNotes.downloadNotes())]);
  const file = JSON.parse(await readFile(/** @type {string} */ (await download.path()), "utf8"));
  file.page = { ...file.page, url: PAGE_URL };
  await writeFile(out, JSON.stringify(file, null, 2) + "\n");
  console.log(`wrote ${out}: ${file.notes.length} notes`);
} finally {
  await browser.close();
  await demo.close();
}
